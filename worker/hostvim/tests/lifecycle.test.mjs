import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../lifecycle-probe.mjs', import.meta.url));

test('detects another live instance and records a delayed SIGTERM shutdown', { timeout: 12000 }, async () => {
  assert.ok(existsSync(script), 'the lifecycle probe must exist');
  const directory = await mkdtemp(join(tmpdir(), 'hostim-lifecycle-test-'));
  const children = [];

  function start(phase) {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, HOSTIM_LIFECYCLE_ROOT: directory, HOSTIM_LIFECYCLE_TRIAL_ID: 'local-test', HOSTIM_LIFECYCLE_PHASE: phase, HOSTIM_LIFECYCLE_PORT: '0', HOSTIM_LIFECYCLE_SHUTDOWN_MS: '750' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    children.push(child);
    const records = [];
    createInterface({ input: child.stdout }).on('line', line => { records.push(JSON.parse(line)); });
    const exited = new Promise(resolveExit => child.on('exit', (code, signal) => resolveExit({ code, signal })));
    return {
      child,
      records,
      exited,
      async wait(event) {
        const end = Date.now() + 6000;
        while (!records.some(record => record.event === event)) {
          assert.ok(Date.now() < end, `missing ${phase} event: ${event}`);
          assert.equal(child.exitCode, null, `probe ${phase} exited early`);
          await new Promise(resolveDelay => setTimeout(resolveDelay, 25));
        }
        return records.find(record => record.event === event);
      },
    };
  }

  try {
    const first = start('a');
    await first.wait('ready');
    const second = start('b');
    const overlap = await second.wait('overlap-observed');
    assert.equal(overlap.peerPhase, 'a');
    assert.ok(overlap.peerSequenceAfter > overlap.peerSequenceBefore);
    assert.notEqual(overlap.bootId, overlap.peerBootId);
    first.child.kill('SIGTERM');
    await first.wait('shutdown-started');
    const finished = await first.wait('shutdown-finished');
    assert.ok(finished.shutdownMilliseconds >= 700);
    assert.equal((await first.exited).code, 0);
    second.child.kill('SIGTERM');
    assert.equal((await second.exited).code, 0);
  }
  finally {
    for (const child of children) {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
    }
    await rm(directory, { recursive: true, force: true });
  }
});
