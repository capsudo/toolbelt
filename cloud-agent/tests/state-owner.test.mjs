import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { once } from 'node:events';

let owner;
try {
  owner = await import('../state-owner.mjs');
}
catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') { throw error; }
}

function requireOwner() {
  assert.equal(typeof owner?.acquireOwnership, 'function', 'exclusive state ownership must be implemented');
  assert.equal(typeof owner?.releaseOwnership, 'function');
  assert.equal(typeof owner?.superviseOwnedCommand, 'function');
  return owner;
}

async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), 'cloud-agent-owner-'));
  try { await run(root, join(root, 'ownership')); }
  finally { await rm(root, { recursive: true, force: true }); }
}

async function waitFor(path) {
  const deadline = Date.now() + 5000;
  while (!existsSync(path)) {
    assert.ok(Date.now() < deadline, 'the isolated child must reach the requested test phase');
    await delay(10);
  }
}

function options(directory, command, overrides = {}) {
  return { directory, command, signals: new EventEmitter(), remainingProcesses: () => [], emit: () => {}, shutdownMilliseconds: 500, settleMilliseconds: 100, ...overrides };
}

test('exclusive ownership is private and can be released and acquired again', async () => {
  const api = requireOwner();
  await fixture(async (root, directory) => {
    const first = api.acquireOwnership(directory);
    assert.equal(statSync(directory).mode & 0o777, 0o700);
    assert.equal(statSync(join(directory, 'owner.json')).mode & 0o777, 0o600);
    assert.throws(() => api.acquireOwnership(directory), { code: 'EOWNERBUSY' });
    api.releaseOwnership(first);
    assert.equal(existsSync(directory), false);
    const second = api.acquireOwnership(directory);
    assert.notEqual(second.id, first.id);
    api.releaseOwnership(second);
  });
});

test('incomplete records and symlinks never permit takeover', async () => {
  const api = requireOwner();
  await fixture(async (root, directory) => {
    mkdirSync(directory);
    assert.throws(() => api.acquireOwnership(directory), { code: 'EOWNERBUSY' });
    writeFileSync(join(directory, 'owner.json'), '{');
    assert.throws(() => api.acquireOwnership(directory), { code: 'EOWNERBUSY' });
    rmSync(directory, { recursive: true });
    symlinkSync(root, directory);
    assert.throws(() => api.acquireOwnership(directory), { code: 'EOWNERBUSY' });
  });
});

test('a different owner or replaced directory is never removed', async () => {
  const api = requireOwner();
  await fixture(async (root, directory) => {
    const lease = api.acquireOwnership(directory);
    assert.throws(() => api.releaseOwnership({ ...lease, id: 'not-the-owner' }));
    assert.equal(existsSync(join(directory, 'owner.json')), true);
    renameSync(directory, join(root, 'preserved-first-owner'));
    const replacement = api.acquireOwnership(directory);
    assert.throws(() => api.releaseOwnership(lease));
    assert.equal(JSON.parse(readFileSync(join(directory, 'owner.json'))).id, replacement.id);
    api.releaseOwnership(replacement);
  });
});

test('unexpected ownership-directory files are preserved', async () => {
  const api = requireOwner();
  await fixture(async (root, directory) => {
    const lease = api.acquireOwnership(directory);
    writeFileSync(join(directory, 'evidence'), 'retain');
    assert.throws(() => api.releaseOwnership(lease));
    assert.equal(readFileSync(join(directory, 'evidence'), 'utf8'), 'retain');
    assert.equal(existsSync(join(directory, 'owner.json')), true);
  });
});

test('a refused replacement never executes its application command', async () => {
  const api = requireOwner();
  await fixture(async (root, directory) => {
    const lease = api.acquireOwnership(directory);
    const marker = join(root, 'must-not-exist');
    const result = await api.superviseOwnedCommand(options(directory, [process.execPath, '-e', `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'unsafe')`]));
    assert.equal(result.exitCode, 75);
    assert.equal(existsSync(marker), false);
    assert.equal(existsSync(directory), true);
    api.releaseOwnership(lease);
  });
});

test('ownership remains until a graceful child has completed delayed shutdown', async () => {
  const api = requireOwner();
  await fixture(async (root, directory) => {
    const ready = join(root, 'ready');
    const stopping = join(root, 'stopping');
    const done = join(root, 'done');
    const code = `const fs = require('node:fs'); process.on('SIGTERM', () => { fs.writeFileSync(${JSON.stringify(stopping)}, 'stopping'); setTimeout(() => { fs.writeFileSync(${JSON.stringify(done)}, 'done'); process.exit(0); }, 150); }); fs.writeFileSync(${JSON.stringify(ready)}, 'ready'); setInterval(() => {}, 1000);`;
    const settings = options(directory, [process.execPath, '-e', code]);
    const running = api.superviseOwnedCommand(settings);
    await waitFor(ready);
    settings.signals.emit('SIGTERM');
    await waitFor(stopping);
    assert.equal(existsSync(directory), true);
    assert.equal(existsSync(done), false);
    const result = await running;
    assert.equal(result.exitCode, 0);
    assert.equal(result.released, true);
    assert.equal(existsSync(done), true);
    assert.equal(existsSync(directory), false);
    assert.equal(settings.signals.listenerCount('SIGTERM'), 0);
  });
});

for (const [name, command] of [
  ['nonzero child exit', [process.execPath, '-e', 'process.exit(7)']],
  ['child SIGKILL', [process.execPath, '-e', "process.kill(process.pid, 'SIGKILL')"]],
  ['failed child execution', ['/this-cloud-agent-test-executable-does-not-exist']],
]) {
  test(`${name} preserves ownership and refuses another startup`, async () => {
    const api = requireOwner();
    await fixture(async (root, directory) => {
      const result = await api.superviseOwnedCommand(options(directory, command));
      assert.notEqual(result.exitCode, 0);
      assert.equal(result.released, false);
      assert.equal(existsSync(join(directory, 'owner.json')), true);
      assert.throws(() => api.acquireOwnership(directory), { code: 'EOWNERBUSY' });
    });
  });
}

test('a forced shutdown never clears ownership', async () => {
  const api = requireOwner();
  await fixture(async (root, directory) => {
    const ready = join(root, 'ready');
    const settings = options(directory, [process.execPath, '-e', `process.on('SIGTERM', () => {}); require('node:fs').writeFileSync(${JSON.stringify(ready)}, 'ready'); setInterval(() => {}, 1000);`], { shutdownMilliseconds: 50 });
    const running = api.superviseOwnedCommand(settings);
    await waitFor(ready);
    settings.signals.emit('SIGTERM');
    const result = await running;
    assert.equal(result.released, false);
    assert.equal(existsSync(directory), true);
  });
});

test('remaining processes prevent release even when the main child exits zero', async () => {
  const api = requireOwner();
  await fixture(async (root, directory) => {
    const result = await api.superviseOwnedCommand(options(directory, [process.execPath, '-e', 'process.exit(0)'], { remainingProcesses: () => [12345], settleMilliseconds: 25 }));
    assert.equal(result.released, false);
    assert.equal(existsSync(directory), true);
  });
});

test('proc inspection ignores only this supervisor, tini PID 1 and zombies', async () => {
  const api = requireOwner();
  await fixture(async root => {
    for (const [pid, name, state] of [[1, 'tini', 'S'], [10, 'node', 'S'], [11, 'orphan worker', 'S'], [12, 'zombie', 'Z']]) {
      mkdirSync(join(root, String(pid)));
      writeFileSync(join(root, String(pid), 'stat'), `${pid} (${name}) ${state} 1 1 1 0 0 0\n`);
      writeFileSync(join(root, String(pid), 'comm'), `${name}\n`);
    }
    assert.deepEqual(api.findRemainingProcesses({ procDirectory: root, supervisorPid: 10 }), [11]);
    assert.doesNotThrow(() => api.requireContainerSupervisor({ procDirectory: root, parentPid: 1 }));
    assert.throws(() => api.requireContainerSupervisor({ procDirectory: root, parentPid: 11 }));
    writeFileSync(join(root, '1', 'comm'), 'unverified-parent\n');
    assert.throws(() => api.requireContainerSupervisor({ procDirectory: root, parentPid: 1 }));
  });
});

test('an explicit maintenance request stops the child before provider replacement and preserves its restart block', async () => {
  const api = requireOwner();
  assert.equal(typeof api.startMaintenanceResponder, 'function', 'maintenance must be entered before asking the provider to replace a container');
  await fixture(async (root, directory) => {
    const ready = join(root, 'ready');
    const code = `process.on('SIGTERM', () => { setTimeout(() => process.exit(0), 100); }); require('node:fs').writeFileSync(${JSON.stringify(ready)}, 'ready'); setInterval(() => {}, 1000);`;
    const settings = options(directory, [process.execPath, '-e', code]);
    const running = api.superviseOwnedCommand(settings);
    await waitFor(ready);
    settings.signals.emit('SIGUSR2');
    assert.equal(existsSync(`${directory}.maintenance`), true);
    assert.equal(existsSync(directory), true);
    const result = await running;
    assert.equal(result.released, true);
    assert.equal(result.maintenanceRequested, true);
    assert.equal(existsSync(directory), false);
    assert.equal(existsSync(`${directory}.maintenance`), true);
    const forbidden = join(root, 'must-not-start');
    const restart = await api.superviseOwnedCommand(options(directory, [process.execPath, '-e', `require('node:fs').writeFileSync(${JSON.stringify(forbidden)}, 'unsafe')`]));
    assert.equal(restart.maintenanceRequested, true);
    assert.equal(existsSync(forbidden), false);
    assert.equal(existsSync(directory), false);
    assert.equal(settings.signals.listenerCount('SIGUSR2'), 0);
  });
});

test('maintenance responds unready while ownership remains and ready only after ownership is gone', async () => {
  const api = requireOwner();
  assert.equal(typeof api.startMaintenanceResponder, 'function');
  await fixture(async (root, directory) => {
    mkdirSync(directory);
    const server = api.startMaintenanceResponder({ directory, port: 0, host: '127.0.0.1', signals: new EventEmitter() });
    await once(server, 'listening');
    try {
      const url = `http://127.0.0.1:${server.address().port}/healthz`;
      const blocked = await fetch(url);
      assert.equal(blocked.status, 503);
      assert.equal((await blocked.json()).applicationProcessesEnabled, false);
      rmSync(directory, { recursive: true });
      const ready = await fetch(url);
      assert.equal(ready.status, 200);
      assert.equal((await ready.json()).stateOwnershipMaintenance, true);
    }
    finally { await new Promise(resolve => server.close(resolve)); }
  });
});

test('a marker created during acquisition is rechecked before the application command executes', async () => {
  const api = requireOwner();
  assert.equal(typeof api.startMaintenanceResponder, 'function');
  await fixture(async (root, directory) => {
    const marker = join(root, 'must-not-start');
    const settings = options(directory, [process.execPath, '-e', `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'unsafe')`], {
      emit: event => { if (event.event === 'ownership-acquired') { mkdirSync(`${directory}.maintenance`); } },
    });
    const result = await api.superviseOwnedCommand(settings);
    assert.equal(result.maintenanceRequested, true);
    assert.equal(result.released, true);
    assert.equal(existsSync(marker), false);
    assert.equal(existsSync(directory), false);
  });
});

test('the image build context permits every explicitly copied runtime source', () => {
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  const allowed = readFileSync(new URL('../.dockerignore', import.meta.url), 'utf8').split('\n');
  for (const line of dockerfile.split('\n').filter(line => line.startsWith('COPY '))) {
    for (const source of line.trim().split(/\s+/).slice(1, -1)) {
      assert.ok(allowed.includes(`!${source}`), `${source} must not be excluded from the image build context`);
    }
  }
});

test('entrypoint acquires ownership before preparation and packages both startup files', () => {
  const entrypoint = readFileSync(new URL('../entrypoint.sh', import.meta.url), 'utf8');
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(entrypoint, /exec node .*state-owner\.mjs/);
  assert.match(entrypoint, /\/data\/cloud-agent\.owner --/);
  assert.match(entrypoint, /start-services\.sh/);
  assert.doesNotMatch(entrypoint, /chown|install -d|CLOUD_AGENT_PREFLIGHT/);
  assert.match(dockerfile, /COPY .*state-owner\.mjs.*start-services\.sh/);
});
