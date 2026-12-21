import { stubDeviceVerification } from './device-fixture.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const workerRoot = fileURLToPath(new URL('..', import.meta.url));
const helperPath = join(workerRoot, 'worker-tailscale.sh');
const provisionScriptPath = join(workerRoot, 'provision-worker.sh');

function writeExecutable(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, { mode: 0o755 });
  chmodSync(filePath, 0o755);
}

// build a fake hub + container environment where ssh_hub runs the real hub bash script and incus executes against a temp rootfs.
function createCertHarness(t) {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-ts-certs-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  const hubHome = join(temp, 'hub-home');
  const containerRoot = join(temp, 'container-root');
  const binDir = join(temp, 'bin');
  const containerBinDir = join(temp, 'container-bin');
  const eventsFile = join(temp, 'events.log');
  mkdirSync(hubHome, { recursive: true });
  mkdirSync(containerRoot, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  mkdirSync(containerBinDir, { recursive: true });
  writeFileSync(eventsFile, '');

  // stub chown, install (stripping -o/-g for unprivileged test user), and systemctl inside the fake container.
  writeExecutable(join(containerBinDir, 'chown'), `#!/usr/bin/env bash
printf 'chown %s\\n' "$*" >> ${JSON.stringify(eventsFile)}
`);
  writeExecutable(join(containerBinDir, 'systemctl'), `#!/usr/bin/env bash
printf 'systemctl %s\\n' "$*" >> ${JSON.stringify(eventsFile)}
`);
  writeExecutable(join(containerBinDir, 'install'), `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
const filtered = [];
for (let i = 0; i < args.length; i++) {
  if ((args[i] === '-o' || args[i] === '-g') && i + 1 < args.length) {
    i++;
  } else {
    filtered.push(args[i]);
  }
}
const result = spawnSync('/usr/bin/install', filtered, { stdio: 'inherit' });
process.exit(result.status ?? 1);
`);

  // stub incus exec to map /var/lib/tailscale to the temp container rootfs and run the real sh -eu -c script.
  writeExecutable(join(binDir, 'incus'), `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
if (args[0] !== 'exec') {
  process.stderr.write('unexpected incus subcommand: ' + args.join(' ') + '\\n');
  process.exit(1);
}
const sepIndex = args.indexOf('--');
const cmdArgs = args.slice(sepIndex + 1);
const rewritten = cmdArgs.map(arg => arg.replaceAll('/var/lib/tailscale', ${JSON.stringify(join(containerRoot, 'var/lib/tailscale'))}));
const containerPath = ${JSON.stringify(containerBinDir)} + ':' + (process.env.PATH || '');
const result = spawnSync(rewritten[0], rewritten.slice(1), {
  stdio: 'inherit',
  env: { ...process.env, PATH: containerPath },
});
process.exit(result.status ?? 1);
`);

  const cleanTestEnv = { ...process.env };
  delete cleanTestEnv.BASH_ENV;

  const runHelper = fnName => spawnSync(
    'bash',
    [
      '--norc',
      '-euo', 'pipefail',
      '-c',
      `
        container_name="demo-worker"
        hub_host="mock-hub"
        ssh_hub() {
          HOME=${JSON.stringify(hubHome)} PATH=${JSON.stringify(`${binDir}:${process.env.PATH || ''}`)} bash --norc -c "$1" </dev/null
        }
        source ${JSON.stringify(helperPath)}
        ${fnName}
      `,
    ],
    { encoding: 'utf8', env: cleanTestEnv },
  );

  return {
    hubCacheDir: join(hubHome, '.local/share/toolbelt/tailscale-certs/demo-worker'),
    hubCacheRoot: join(hubHome, '.local/share/toolbelt/tailscale-certs'),
    containerCertsDir: join(containerRoot, 'var/lib/tailscale/certs'),
    readEvents: () => readFileSync(eventsFile, 'utf8').trim().split('\n').filter(Boolean),
    clearEvents: () => writeFileSync(eventsFile, ''),
    runHelper,
  };
}

test('worker-tailscale.sh caches certs on the hub, restores them on recreate, and preserves newer live certs', t => {
  const harness = createCertHarness(t);

  // 1. first run: no hub cache yet; restore skips cleanly without restarting tailscaled.
  const firstRestore = harness.runHelper('restore_worker_tailscale_certs');
  assert.equal(firstRestore.status, 0, firstRestore.stderr);
  assert.equal(firstRestore.stderr, '');
  assert.deepEqual(harness.readEvents(), []);
  assert.equal(existsSync(harness.containerCertsDir), false);

  // 2. simulate tailscaled issuing certs during HTTPS warmup, then back them up to the hub.
  mkdirSync(harness.containerCertsDir, { recursive: true });
  writeFileSync(join(harness.containerCertsDir, 'demo-worker.tailnet.ts.net.crt'), 'CERT-V1\n', { mode: 0o644 });
  writeFileSync(join(harness.containerCertsDir, 'demo-worker.tailnet.ts.net.key'), 'KEY-V1\n', { mode: 0o600 });
  writeFileSync(join(harness.containerCertsDir, 'acme-account.key.json'), '{"acct":"v1"}\n', { mode: 0o600 });

  const firstBackup = harness.runHelper('backup_worker_tailscale_certs');
  assert.equal(firstBackup.status, 0, firstBackup.stderr);
  assert.match(firstBackup.stderr, /Cached Tailscale HTTPS certs on mock-hub/);

  assert.equal(statSync(harness.hubCacheRoot).mode & 0o777, 0o700);
  assert.equal(statSync(harness.hubCacheDir).mode & 0o777, 0o700);
  assert.deepEqual(readdirSync(harness.hubCacheRoot), ['demo-worker']);
  assert.equal(readFileSync(join(harness.hubCacheDir, 'demo-worker.tailnet.ts.net.crt'), 'utf8'), 'CERT-V1\n');
  assert.equal(readFileSync(join(harness.hubCacheDir, 'demo-worker.tailnet.ts.net.key'), 'utf8'), 'KEY-V1\n');
  assert.equal(readFileSync(join(harness.hubCacheDir, 'acme-account.key.json'), 'utf8'), '{"acct":"v1"}\n');
  assert.equal(statSync(join(harness.hubCacheDir, 'demo-worker.tailnet.ts.net.crt')).mode & 0o777, 0o600);
  assert.equal(statSync(join(harness.hubCacheDir, 'demo-worker.tailnet.ts.net.key')).mode & 0o777, 0o600);

  // 3. delete container certs (simulating container recreation) and restore from hub cache.
  rmSync(harness.containerCertsDir, { recursive: true, force: true });
  harness.clearEvents();

  const recreatedRestore = harness.runHelper('restore_worker_tailscale_certs');
  assert.equal(recreatedRestore.status, 0, recreatedRestore.stderr);
  assert.match(recreatedRestore.stderr, /Restored cached Tailscale HTTPS certs from mock-hub/);
  assert.equal(statSync(harness.containerCertsDir).mode & 0o777, 0o700);
  assert.equal(readFileSync(join(harness.containerCertsDir, 'demo-worker.tailnet.ts.net.crt'), 'utf8'), 'CERT-V1\n');
  assert.equal(readFileSync(join(harness.containerCertsDir, 'demo-worker.tailnet.ts.net.key'), 'utf8'), 'KEY-V1\n');
  assert.equal(readFileSync(join(harness.containerCertsDir, 'acme-account.key.json'), 'utf8'), '{"acct":"v1"}\n');
  assert.equal(statSync(join(harness.containerCertsDir, 'demo-worker.tailnet.ts.net.key')).mode & 0o777, 0o600);
  assert.ok(harness.readEvents().some(e => e.includes('chown -R root:root')));
  assert.ok(harness.readEvents().includes('systemctl restart tailscaled.service'));

  // 4. existing container with renewed certs: restore must not overwrite them; backup refreshes the hub cache.
  writeFileSync(join(harness.containerCertsDir, 'demo-worker.tailnet.ts.net.crt'), 'CERT-V2\n', { mode: 0o600 });
  writeFileSync(join(harness.containerCertsDir, 'demo-worker.tailnet.ts.net.key'), 'KEY-V2\n', { mode: 0o600 });
  harness.clearEvents();

  const liveRestore = harness.runHelper('restore_worker_tailscale_certs');
  assert.equal(liveRestore.status, 0, liveRestore.stderr);
  assert.equal(liveRestore.stderr, '');
  assert.deepEqual(harness.readEvents(), []);
  assert.equal(readFileSync(join(harness.containerCertsDir, 'demo-worker.tailnet.ts.net.crt'), 'utf8'), 'CERT-V2\n');

  const refreshedBackup = harness.runHelper('backup_worker_tailscale_certs');
  assert.equal(refreshedBackup.status, 0, refreshedBackup.stderr);
  assert.equal(readFileSync(join(harness.hubCacheDir, 'demo-worker.tailnet.ts.net.crt'), 'utf8'), 'CERT-V2\n');
  assert.equal(readFileSync(join(harness.hubCacheDir, 'demo-worker.tailnet.ts.net.key'), 'utf8'), 'KEY-V2\n');
  assert.deepEqual(readdirSync(harness.hubCacheRoot), ['demo-worker']);
});

test('worker-tailscale.sh ignores incomplete cert pairs and warns without failing on SSH errors', t => {
  const harness = createCertHarness(t);

  // incomplete cache (cert without key) is skipped rather than restoring broken state.
  mkdirSync(harness.hubCacheDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(harness.hubCacheDir, 'demo-worker.tailnet.ts.net.crt'), 'ONLY-CERT\n', { mode: 0o600 });
  const incompleteRestore = harness.runHelper('restore_worker_tailscale_certs');
  assert.equal(incompleteRestore.status, 0, incompleteRestore.stderr);
  assert.equal(incompleteRestore.stderr, '');
  assert.equal(existsSync(harness.containerCertsDir), false);

  // SSH failures warn and return 0 so provisioning still completes.
  const failing = spawnSync(
    'bash',
    [
      '--norc',
      '-euo', 'pipefail',
      '-c',
      `
        container_name="demo-worker"
        hub_host="mock-hub"
        ssh_hub() { return 1; }
        source ${JSON.stringify(helperPath)}
        restore_worker_tailscale_certs
        backup_worker_tailscale_certs
      `,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(failing.status, 0, failing.stderr);
  assert.match(failing.stderr, /warning: failed to restore cached Tailscale HTTPS certs for demo-worker/);
  assert.match(failing.stderr, /warning: failed to cache Tailscale HTTPS certs for demo-worker on mock-hub/);
});

test('provision-worker.sh integrates cert cache ordering, --no-cert-cache, and skips backup when HTTPS fails', t => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.HUB_HOST;

  const defaultPlan = execFileSync('bash', [provisionScriptPath, 'demo', '--host', 'hub-host', '--print-plan'], { encoding: 'utf8', env: cleanEnv });
  assert.match(defaultPlan, /^cache_tailscale_certs=true$/m);

  const disabledPlan = execFileSync('bash', [provisionScriptPath, 'demo', '--host', 'hub-host', '--no-cert-cache', '--print-plan'], { encoding: 'utf8', env: cleanEnv });
  assert.match(disabledPlan, /^cache_tailscale_certs=false$/m);

  const runProvision = ({ extraArgs = [], curlFails = false } = {}) => {
    const temp = mkdtempSync(join(tmpdir(), 'toolbelt-cert-provision-'));
    t.after(() => rmSync(temp, { recursive: true, force: true }));

    const homeDir = join(temp, 'home');
    const binDir = join(temp, 'bin');
    const logFile = join(temp, 'calls.jsonl');
    mkdirSync(join(homeDir, '.ssh'), { recursive: true });
    mkdirSync(binDir, { recursive: true });
    writeFileSync(join(homeDir, '.ssh', 'id_ed25519.pub'), 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKey test@workstation\n');
    writeFileSync(logFile, '');

    stubDeviceVerification(binDir);
    writeExecutable(join(binDir, 'ssh'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const remoteCmd = args[args.length - 1] || '';
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ tool: 'ssh', remoteCmd }) + '\\n');
if (remoteCmd.includes("incus info '")) {
  process.stdout.write('yes\\n');
} else if (remoteCmd.includes("incus list '") && remoteCmd.includes('-c s --format csv')) {
  process.stdout.write('RUNNING\\n');
} else if (remoteCmd.includes('tailscale status --json')) {
  process.stdout.write(JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'demo-worker.tailnet.ts.net.' } }) + '\\n');
} else if (remoteCmd.includes('/etc/machine-info') || remoteCmd.includes('worktreesDirectory')) {
  process.stdout.write('no\\n');
} else if (remoteCmd.includes('t3 auth pairing create')) {
  process.stdout.write(JSON.stringify({ pairUrl: 'https://demo-worker.tailnet.ts.net/pair?token=demo-pair' }) + '\\n');
} else if (remoteCmd.includes('systemctl restart tailscaled.service')) {
  process.stdout.write('restored');
} else if (remoteCmd.includes('tailscale-certs') && remoteCmd.includes('printf cached')) {
  process.stdout.write('cached');
}
`);

    writeExecutable(join(binDir, 'curl'), `#!${process.execPath}
const fs = require('node:fs');
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ tool: 'curl', remoteCmd: process.argv[process.argv.length - 1] }) + '\\n');
if (${Boolean(curlFails)}) {
  process.exit(28);
}
process.stdout.write('{"label":"demo-worker"}\\n');
`);
    writeExecutable(join(binDir, 'sleep'), '#!/bin/sh\nexit 0\n');

    const result = spawnSync(
      'bash',
      [
        provisionScriptPath,
        'demo',
        '--host', 'mock-hub',
        '--no-sync-profiles',
        '--no-harness-auth-sync',
        '--no-ai-memory',
        '--no-codesync',
        '--no-ssh-config',
        '--no-vscode-trust',
        ...extraArgs,
      ],
      {
        encoding: 'utf8',
        env: { ...cleanEnv, HOME: homeDir, PATH: `${binDir}:${process.env.PATH || ''}` },
      },
    );

    const calls = readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
    return { ...result, calls };
  };

  // default run: restore runs before tailscale status/serve, backup runs after curl and before pairing.
  const enabled = runProvision();
  assert.equal(enabled.status, 0, enabled.stderr);
  assert.match(enabled.stderr, /Restored cached Tailscale HTTPS certs from mock-hub/);
  assert.match(enabled.stderr, /Cached Tailscale HTTPS certs on mock-hub/);
  const restoreIdx = enabled.calls.findIndex(c => c.remoteCmd.includes('systemctl restart tailscaled.service'));
  const statusIdx = enabled.calls.findIndex(c => c.remoteCmd.includes('tailscale status --json'));
  const curlIdx = enabled.calls.findIndex(c => c.tool === 'curl');
  const backupIdx = enabled.calls.findIndex(c => c.remoteCmd.includes('printf cached'));
  const pairingIdx = enabled.calls.findIndex(c => c.remoteCmd.includes('t3 auth pairing create'));
  assert.ok(restoreIdx >= 0 && statusIdx > restoreIdx, 'expected cert restore before tailscale enrollment');
  assert.ok(curlIdx >= 0 && backupIdx > curlIdx && pairingIdx > backupIdx, 'expected cert backup after HTTPS warmup and before pairing');

  // --no-cert-cache skips both restore and backup calls.
  const disabled = runProvision({ extraArgs: ['--no-cert-cache'] });
  assert.equal(disabled.status, 0, disabled.stderr);
  assert.equal(disabled.calls.some(c => c.remoteCmd.includes('tailscale-certs')), false);

  // failed HTTPS warmup aborts before attempting cert backup.
  const failedHttps = runProvision({ curlFails: true });
  assert.notEqual(failedHttps.status, 0);
  assert.equal(failedHttps.calls.some(c => c.remoteCmd.includes('printf cached')), false);
});
