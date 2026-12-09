import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

let runtime;
try {
  runtime = await import('../../runtime.mjs');
}
catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') { throw error; }
}

async function waitForLog(path) {
  const end = Date.now() + 3000;
  while (!existsSync(path) || !readFileSync(path, 'utf8').includes('ready')) {
    assert.ok(Date.now() < end, 'the child must report that its signal handler is ready');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

test('the volume lock does not insert a parent that can exit before graceful app shutdown', () => {
  const preparation = readFileSync(new URL('../../start-services.sh', import.meta.url), 'utf8');
  assert.match(preparation, /exec flock --no-fork\s/, 'flock must exec the supervisor so its parent waits for application shutdown');
});

test('initial settings enable Pi without granting automatic thread continuation', () => {
  assert.equal(typeof runtime?.defaultSettings, 'function', 'runtime settings initialization must exist');
  const settings = runtime.defaultSettings();
  assert.equal(settings.providerInstances.pi.driver, 'pi');
  assert.equal(settings.providerInstances.pi.enabled, true);
  assert.equal(settings.continueThreadsAfterServerUpdate, false);
});

test('service output stays in an owner-only log and SIGTERM allows graceful shutdown', async () => {
  assert.equal(typeof runtime?.startService, 'function', 'service supervision must exist');
  const directory = await mkdtemp(join(tmpdir(), 'hostim-runtime-'));
  let service;
  try {
    service = runtime.startService('test', [process.execPath, '-e', 'process.on("SIGTERM", () => { console.log("shutdown"); process.exit(0); }); console.log("ready private-test-output"); setInterval(() => {}, 1000);'], directory);
    await waitForLog(service.logPath);
    assert.equal(statSync(service.logPath).mode & 0o777, 0o600);
    await runtime.stopService(service, 1000);
    assert.equal(service.child.exitCode, 0);
    assert.match(readFileSync(service.logPath, 'utf8'), /shutdown/);
  }
  finally {
    service?.child.kill('SIGKILL');
    await rm(directory, { recursive: true, force: true });
  }
});

test('a child that ignores SIGTERM is killed after the shutdown deadline', async () => {
  assert.equal(typeof runtime?.stopService, 'function', 'bounded shutdown must exist');
  const directory = await mkdtemp(join(tmpdir(), 'hostim-runtime-timeout-'));
  let service;
  try {
    service = runtime.startService('test', [process.execPath, '-e', 'process.on("SIGTERM", () => {}); console.log("ready"); setInterval(() => {}, 1000);'], directory);
    await waitForLog(service.logPath);
    await runtime.stopService(service, 100);
    assert.equal(service.child.signalCode, 'SIGKILL');
  }
  finally {
    service?.child.kill('SIGKILL');
    await rm(directory, { recursive: true, force: true });
  }
});

test('the hosting health check stays up while Home Manager activation is pending', async () => {
  let summary = { ready: false, setupPending: true };
  const proxy = runtime.createProxy(() => summary);
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  try {
    const origin = `http://127.0.0.1:${proxy.address().port}`;
    const health = await fetch(`${origin}/healthz`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ready: false, setupPending: true });
    const page = await fetch(origin);
    assert.equal(page.status, 503);
    assert.match(await page.text(), /Home Manager is activating/);

    summary = { ...summary, setupFailed: true };
    const failed = await fetch(origin);
    assert.equal(failed.status, 503);
    assert.match(await failed.text(), /activation failed.*home-manager\.log/);
    assert.equal((await fetch(`${origin}/healthz`)).status, 200);

    summary = { ready: true };
    const ready = await fetch(`${origin}/healthz`);
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), { ready: true });
  }
  finally {
    await new Promise(resolve => proxy.close(resolve));
  }
});
