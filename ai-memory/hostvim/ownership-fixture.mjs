// exercise the real ownership supervisor with disposable writers and private HTTP controls; never load application code or open application databases.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, rmdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [root, scenario, phase] = process.argv.slice(2);
assert.match(root ?? '', /^\/data\/\.ownership-lifecycle-test-[a-f0-9-]+$/);
assert.match(scenario ?? '', /^[a-z-]+$/);
assert.match(phase ?? '', /^[a-z-]+$/);
const directory = join(root, scenario);
const bootId = randomUUID();
const log = join(directory, `${phase}-${bootId}.jsonl`);
const critical = join(directory, 'critical-section');
let sequence = 0;
let stopping = false;
function record(event, details = {}) {
  appendFileSync(log, `${JSON.stringify({ event, bootId, phase, pid: process.pid, sequence, timestamp: new Date().toISOString(), ...details })}\n`, { mode: 0o644 });
  const descriptor = openSync(log, 'r');
  try { fsyncSync(descriptor); }
  finally { closeSync(descriptor); }
}

try {
  mkdirSync(critical);
}
catch {
  record('overlap-detected');
  process.exit(70);
}
record('writer-started', { parentPid: process.ppid });
const interval = setInterval(() => { sequence += 1; record('dummy-write'); }, 200);
const server = createServer(async (request, response) => {
  const payload = { maintenance: true, dummyWriter: true, applicationProcessesEnabled: false, bootId, phase, scenario, sequence };
  if (request.url === '/fixture/request-maintenance') {
    record('maintenance-requested');
    response.end(JSON.stringify(payload));
    setTimeout(() => { process.kill(process.ppid, 'SIGUSR2'); }, 100);
  }
  else if (request.url === '/fixture/crash-child') {
    record('child-sigkill-requested');
    response.end(JSON.stringify(payload));
    setTimeout(() => { process.kill(process.pid, 'SIGKILL'); }, 100);
  }
  else if (request.url === '/fixture/crash-supervisor') {
    record('supervisor-sigkill-requested');
    response.end(JSON.stringify(payload));
    setTimeout(() => { process.kill(process.ppid, 'SIGKILL'); }, 100);
  }
  else if (request.url === '/fixture/leak-worker') {
    const ready = join(directory, 'detached-worker-ready');
    const code = `const fs = require('node:fs'); fs.writeFileSync(process.argv[1], String(process.pid)); setInterval(() => { fs.appendFileSync(process.argv[2], 'dummy\\n'); }, 100);`;
    const worker = spawn(process.execPath, ['-e', code, ready, join(directory, 'detached-writes')], { detached: true, stdio: 'ignore' });
    worker.unref();
    const deadline = Date.now() + 5000;
    while (!existsSync(ready) && Date.now() < deadline) { await delay(10); }
    assert.ok(existsSync(ready), 'the detached dummy worker must start before its parent exits');
    record('detached-worker-started', { workerPid: worker.pid });
    response.end(JSON.stringify(payload));
    setTimeout(() => { process.exit(0); }, 100);
  }
  else {
    response.writeHead(stopping ? 503 : 200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(payload));
  }
});

async function shutdown(signal) {
  if (stopping) { return; }
  stopping = true;
  clearInterval(interval);
  record('shutdown-started', { signal });
  server.close();
  await delay(1500);
  record('writer-stopped');
  rmdirSync(critical);
  process.exit(0);
}
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('SIGINT', () => { void shutdown('SIGINT'); });
server.listen(8080, '0.0.0.0', () => { record('ready'); });
