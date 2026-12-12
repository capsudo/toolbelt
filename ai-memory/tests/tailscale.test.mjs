import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startService, stopService } from '../runtime.mjs';

const moduleUrl = new URL('../tailscale.mjs', import.meta.url);
let tailscale;
try {
  tailscale = await import(moduleUrl);
}
catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') { throw error; }
}

async function waitFor(condition) {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    assert.ok(Date.now() < deadline, 'the Tailscale controller must reach the expected state');
    await new Promise(resolve => setTimeout(resolve, 30));
  }
}

test('the daemon uses persistent userspace networking and forwarding targets container loopback only', () => {
  assert.equal(typeof tailscale?.tailscaleCommands, 'function', 'Tailscale command configuration must exist');
  const commands = tailscale.tailscaleCommands();
  assert.ok(commands.daemon.includes('--tun=userspace-networking'));
  assert.ok(commands.daemon.includes('--state=/data/tailscale/tailscaled.state'));
  assert.ok(commands.daemon.includes('--socket=/data/tailscale/tailscaled.sock'));
  assert.deepEqual(commands.serve.slice(2), ['serve', '--bg', '--tcp=49374', 'tcp://127.0.0.1:49374']);
  assert.ok(commands.login.includes('--shields-up=true'), 'first login must block incoming connections pending policy verification');
  assert.ok(commands.login.includes('--hostname=worker'));
  assert.ok(commands.login.includes('--accept-dns=false'));
  assert.ok(commands.login.includes('--accept-routes=false'));
  assert.ok(commands.login.includes('--ssh=false'));
  assert.equal(commands.configure.includes('--shields-up=false'), false, 'the controller must never open incoming access automatically');
  assert.equal(Object.values(commands).flat().includes('funnel'), false);
});

test('the controller waits for authorization, retries a daemon crash and stops its child cleanly', { timeout: 15000 }, async () => {
  assert.equal(typeof tailscale?.superviseTailscale, 'function', 'Tailscale supervision must exist');
  const directory = mkdtempSync(join(tmpdir(), 'hostim-tailscale-'));
  const eventsPath = join(directory, 'events.jsonl');
  const events = () => existsSync(eventsPath) ? readFileSync(eventsPath, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
  let controller;

  try {
    const prelude = `#!/usr/bin/env node\nconst fs = require('node:fs');\nconst directory = ${JSON.stringify(directory)};\nconst event = value => fs.appendFileSync(${JSON.stringify(eventsPath)}, JSON.stringify(value) + '\\n');\n`;
    writeFileSync(join(directory, 'tailscaled'), prelude + `event({ type: 'daemon', pid: process.pid }); process.on('SIGTERM', () => { event({ type: 'stopped', pid: process.pid }); process.exit(0); }); setInterval(() => {}, 1000);`, { mode: 0o755 });
    writeFileSync(join(directory, 'tailscale'), prelude + `const args = process.argv.slice(2); if (args.includes('status')) { console.log(JSON.stringify({ BackendState: fs.existsSync(directory + '/authorized') ? 'Running' : 'NeedsLogin', AuthURL: 'private-login-link-must-not-be-logged' })); event({ type: 'status' }); } else { event({ type: args[1], args }); }`, { mode: 0o755 });
    const options = { stateDirectory: directory, binaryDirectory: directory, logDirectory: directory, pollMilliseconds: 30 };
    controller = startService('controller', [process.execPath, '--input-type=module', '-e', `import { superviseTailscale } from ${JSON.stringify(moduleUrl.href)}; await superviseTailscale(${JSON.stringify(options)});`], directory);
    await waitFor(() => events().some(row => row.type === 'status'));
    assert.equal(events().some(row => row.type === 'serve' || row.type === 'up'), false);

    writeFileSync(join(directory, 'authorized'), 'yes');
    await waitFor(() => events().some(row => row.type === 'serve'));
    const firstPid = events().find(row => row.type === 'daemon').pid;
    process.kill(firstPid, 'SIGKILL');
    await waitFor(() => events().filter(row => row.type === 'serve').length === 2);
    await stopService(controller, 2000);
    assert.equal(controller.child.exitCode, 0);
    const secondPid = events().filter(row => row.type === 'daemon')[1].pid;
    assert.ok(events().some(row => row.type === 'stopped' && row.pid === secondPid));
    assert.equal(readFileSync(controller.logPath, 'utf8').includes('private-login-link'), false);
  }
  finally {
    if (controller) { await stopService(controller, 1000); }
    for (const row of events().filter(row => row.type === 'daemon')) {
      try { process.kill(row.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') { throw error; } }
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

test('an unavailable daemon is retried without terminating the controller', { timeout: 5000 }, async () => {
  assert.equal(typeof tailscale?.superviseTailscale, 'function');
  const directory = mkdtempSync(join(tmpdir(), 'hostim-tailscale-missing-'));
  const options = { stateDirectory: directory, binaryDirectory: directory, logDirectory: directory, pollMilliseconds: 30 };
  const controller = startService('controller', [process.execPath, '--input-type=module', '-e', `import { superviseTailscale } from ${JSON.stringify(moduleUrl.href)}; await superviseTailscale(${JSON.stringify(options)});`], directory);

  try {
    await waitFor(() => {
      assert.equal(controller.child.exitCode, null, 'a missing daemon must not terminate the stack controller');
      return readFileSync(controller.logPath, 'utf8').includes('tailscale-daemon-retry');
    });
  }
  finally {
    await stopService(controller, 1000);
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the image installs the verified release and starts the controller as part of the existing stack', () => {
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  const runtime = readFileSync(new URL('../runtime.mjs', import.meta.url), 'utf8');
  const preparation = readFileSync(new URL('../start-services.sh', import.meta.url), 'utf8');
  assert.match(dockerfile, /ARG TAILSCALE_VERSION=1\.104\.6/);
  assert.match(dockerfile, /82a85429f733e52fd1a95dedb2c8dd8cd46d6603504e566a56b1779c9a7a4809/);
  assert.match(dockerfile, /COPY .*tailscale\.mjs/);
  assert.match(runtime, /startService\('tailscale-controller'/);
  assert.match(preparation, /for directory in .*tailscale/);
});
