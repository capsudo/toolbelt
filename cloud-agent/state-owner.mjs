// acquire exclusive volume ownership before application preparation, supervise shutdown, and retain ownership whenever a previous writer might remain.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

function syncDirectory(directory) {
  const descriptor = openSync(directory, 'r');
  try { fsyncSync(descriptor); }
  finally { closeSync(descriptor); }
}

// create one shared directory atomically; an existing or incomplete directory always refuses startup, without consulting clocks or foreign PIDs.
export function acquireOwnership(directory) {
  try {
    mkdirSync(directory, { mode: 0o700 });
  }
  catch (error) {
    if (error.code === 'EEXIST') {
      throw Object.assign(new Error('volume ownership already exists; maintenance and independent shutdown verification are required'), { code: 'EOWNERBUSY' });
    }
    else {
      throw error;
    }
  }

  // persist the ownership record and directory before executing any application command; retain an incomplete directory if an operation fails.
  const id = randomUUID();
  const identity = lstatSync(directory, { bigint: true });
  const descriptor = openSync(join(directory, 'owner.json'), 'wx', 0o600);
  try {
    writeFileSync(descriptor, JSON.stringify({ version: 1, id, pid: process.pid, kernelId: readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(), createdAt: new Date().toISOString() }));
    fsyncSync(descriptor);
  }
  finally { closeSync(descriptor); }
  syncDirectory(directory);
  syncDirectory(dirname(directory));
  return { directory, id, device: identity.dev, inode: identity.ino };
}

// remove only this supervisor's unchanged ownership directory, after its caller has verified that every protected process has stopped.
export function releaseOwnership(ownership) {
  const { directory, id, device, inode } = ownership;
  const current = lstatSync(directory, { bigint: true });
  assert.ok(current.isDirectory() && current.dev === device && current.ino === inode, 'ownership directory identity changed; retain it for inspection');
  const record = JSON.parse(readFileSync(join(directory, 'owner.json'), 'utf8'));
  assert.equal(record.id, id, 'ownership belongs to a different supervisor');
  assert.deepEqual(readdirSync(directory), ['owner.json'], 'unexpected ownership-directory files must be preserved');
  unlinkSync(join(directory, 'owner.json'));
  rmdirSync(directory);
  syncDirectory(dirname(directory));
}

// require the image's tini to be PID 1 so the process inspection covers this container rather than an unrelated host or an SSH session's ancestry.
export function requireContainerSupervisor({ procDirectory = '/proc', parentPid = process.ppid } = {}) {
  assert.equal(parentPid, 1, 'the ownership supervisor must run directly under tini as PID 1');
  assert.equal(readFileSync(join(procDirectory, '1', 'comm'), 'utf8').trim(), 'tini', 'PID 1 must be the image tini');
}

// return remaining container PIDs; even detached descendants or unrelated administration processes prevent release, while zombies have no open database handles.
export function findRemainingProcesses({ procDirectory = '/proc', supervisorPid = process.pid } = {}) {
  const remaining = [];
  for (const name of readdirSync(procDirectory)) {
    if (!/^\d+$/.test(name) || Number(name) === 1 || Number(name) === supervisorPid) { continue; }
    try {
      const stat = readFileSync(join(procDirectory, name, 'stat'), 'utf8');
      const state = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0];
      if (state !== 'Z' && state !== 'X') {
        remaining.push(Number(name));
      }
    }
    catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ESRCH') { throw error; }
    }
  }
  return remaining.sort((a, b) => a - b);
}

// serve maintenance without application processes; ownership that remains prevents HTTP readiness and therefore cannot be mistaken for a completed shutdown.
export function startMaintenanceResponder({ directory, port = 8080, host = '0.0.0.0', signals = process }) {
  const server = createServer((request, response) => {
    const ownershipPresent = existsSync(directory);
    response.writeHead(ownershipPresent ? 503 : 200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ maintenance: true, stateOwnershipMaintenance: true, applicationProcessesEnabled: false, ownershipPresent }));
  });
  const stop = () => { server.close(); };
  signals.on('SIGTERM', stop);
  signals.on('SIGINT', stop);
  server.once('close', () => {
    signals.removeListener('SIGTERM', stop);
    signals.removeListener('SIGINT', stop);
  });
  server.listen(port, host);
  return server;
}

// execute one protected command and return { exitCode, released }; preserve ownership after crashes, forced termination, inspection failure or surviving processes.
// Note: callers supply signal delivery and process inspection for isolated fixtures; the CLI always uses real process signals and the complete container proc tree.
export async function superviseOwnedCommand({ directory, command, signals = process, remainingProcesses = findRemainingProcesses, emit = record => console.log(JSON.stringify(record)), shutdownMilliseconds = 20000, settleMilliseconds = 2000 }) {
  const report = (event, details = {}) => { emit({ suite: 'cloud-agent-owner-v1', event, timestamp: new Date().toISOString(), ...details }); };
  const maintenanceDirectory = `${directory}.maintenance`;
  if (existsSync(maintenanceDirectory)) {
    report('maintenance-startup', { reason: 'maintenance-marker-present' });
    return { exitCode: 0, released: false, maintenanceRequested: true };
  }
  let ownership;
  try {
    assert.ok(Array.isArray(command) && command.length > 0, 'a protected command is required');
    ownership = acquireOwnership(directory);
  }
  catch (error) {
    report('ownership-refused', { reason: error.code === 'EOWNERBUSY' ? 'ownership-exists' : 'acquisition-failed' });
    return { exitCode: error.code === 'EOWNERBUSY' ? 75 : 1, released: false };
  }

  let child;
  let timer;
  let forced = false;
  let terminating = false;
  let maintenanceRequested = false;
  const terminate = signal => {
    if (terminating) { return; }
    terminating = true;
    report('shutdown-requested', { ownerId: ownership.id, signal });
    child?.kill(signal);
    timer = setTimeout(() => {
      forced = true;
      report('shutdown-deadline', { ownerId: ownership.id });
      child?.kill('SIGKILL');
    }, shutdownMilliseconds);
  };
  const onTerm = () => { terminate('SIGTERM'); };
  const onInt = () => { terminate('SIGINT'); };
  const onMaintenance = () => {
    try {
      // persist the restart block before stopping writers; provider replacement is safe only after this same container reports maintenance readiness.
      if (!existsSync(maintenanceDirectory)) { mkdirSync(maintenanceDirectory, { mode: 0o700 }); }
      assert.ok(lstatSync(maintenanceDirectory).isDirectory(), 'the maintenance marker must be a directory');
      syncDirectory(maintenanceDirectory);
      syncDirectory(dirname(maintenanceDirectory));
      maintenanceRequested = true;
      report('maintenance-requested', { ownerId: ownership.id });
      terminate('SIGTERM');
    }
    catch {
      report('maintenance-request-refused', { ownerId: ownership.id, reason: 'restart-block-not-persisted' });
    }
  };
  signals.on('SIGTERM', onTerm);
  signals.on('SIGINT', onInt);
  signals.on('SIGUSR2', onMaintenance);

  try {
    report('ownership-acquired', { ownerId: ownership.id });
    // recheck after acquisition so a process paused before mkdir cannot start applications after another owner has requested maintenance.
    if (existsSync(maintenanceDirectory)) {
      maintenanceRequested = true;
      releaseOwnership(ownership);
      report('ownership-released', { ownerId: ownership.id, reason: 'maintenance-before-child-start' });
      return { exitCode: 0, released: true, maintenanceRequested: true };
    }
    child = spawn(command[0], command.slice(1), { stdio: ['ignore', 'inherit', 'inherit'] });
    const result = await new Promise(resolve => {
      child.once('error', () => { resolve({ code: null, signal: null, spawnFailed: true }); });
      child.once('exit', (code, signal) => { resolve({ code, signal, spawnFailed: false }); });
      report('child-started', { ownerId: ownership.id, pid: child.pid ?? null });
    });
    clearTimeout(timer);

    // retain ownership on every unsuccessful child termination, even if no additional processes are visible now.
    if (forced || result.spawnFailed || result.code !== 0 || result.signal !== null) {
      report('ownership-retained', { ownerId: ownership.id, reason: forced ? 'forced-shutdown' : 'unsuccessful-child-exit' });
      return { exitCode: 1, released: false, maintenanceRequested };
    }

    // wait briefly for tini to reap closing descendants; expiration means refusal, never permission to take ownership.
    const deadline = Date.now() + settleMilliseconds;
    let remaining = remainingProcesses();
    while (remaining.length > 0 && Date.now() < deadline) {
      await delay(20);
      remaining = remainingProcesses();
    }
    if (remaining.length > 0) {
      report('ownership-retained', { ownerId: ownership.id, reason: 'remaining-processes', count: remaining.length });
      return { exitCode: 1, released: false, maintenanceRequested };
    }

    releaseOwnership(ownership);
    report('ownership-released', { ownerId: ownership.id });
    return { exitCode: 0, released: true, maintenanceRequested };
  }
  catch {
    report('ownership-retained', { ownerId: ownership.id, reason: 'supervision-or-verification-failed' });
    return { exitCode: 1, released: false, maintenanceRequested };
  }
  finally {
    clearTimeout(timer);
    signals.removeListener('SIGTERM', onTerm);
    signals.removeListener('SIGINT', onInt);
    signals.removeListener('SIGUSR2', onMaintenance);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [directory, separator, ...command] = process.argv.slice(2);
  try {
    assert.ok(directory && separator === '--' && command.length > 0, 'usage: node state-owner.mjs OWNERSHIP_DIRECTORY -- PROGRAM [ARGUMENTS]');
    requireContainerSupervisor();
    const result = await superviseOwnedCommand({ directory, command });
    if (result.maintenanceRequested) {
      startMaintenanceResponder({ directory });
    }
    else {
      process.exitCode = result.exitCode;
    }
  }
  catch {
    console.error(JSON.stringify({ suite: 'cloud-agent-owner-v1', event: 'startup-refused', reason: 'invalid-command-or-container-supervisor' }));
    process.exitCode = 1;
  }
}
