import { stubDeviceVerification } from './device-fixture.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const skipCredentials = ['--no-harness-auth-sync', '--no-ai-memory', '--no-codesync'];
const workerRoot = fileURLToPath(new URL('..', import.meta.url));

test('antigravity_profile_hash matches sha256("antigravity")', () => {
  const expected = createHash('sha256').update('antigravity').digest('hex');
  const syncAuthSource = readFileSync(join(workerRoot, 'sync-worker-auth.sh'), 'utf8');
  assert.match(syncAuthSource, new RegExp(`antigravity_profile_hash="${expected}"`));
});

const AGY_PROFILE_HASH = 'ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32';

function writeExecutable(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, { mode: 0o755 });
  chmodSync(filePath, 0o755);
}

function runProvisionWithMocks(t, options = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-provision-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  const homeDir = join(temp, 'home');
  const binDir = join(temp, 'bin');
  const logFile = join(temp, 'ssh-calls.jsonl');
  writeFileSync(logFile, '');
  mkdirSync(join(homeDir, '.ssh'), { recursive: true });
  mkdirSync(binDir, { recursive: true });

  writeFileSync(join(homeDir, '.ssh', 'id_ed25519.pub'), 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKey test@workstation\n');

  if (options.pcloud !== null) {
    mkdirSync(join(homeDir, '.config/toolbelt'), { recursive: true });
    writeFileSync(join(homeDir, '.config/toolbelt/worker-pcloud.conf'),
      options.pcloud ?? '[pcloud]\ntype = pcloud\ntoken = fake-pcloud-token\nroot_folder_id = d0\n', { mode: 0o600 });
  }

  const t3BaseDir = options.t3CodeHome ?? join(homeDir, '.t3');
  if (options.t3AgyToken !== undefined) {
    const p = join(t3BaseDir, 'userdata', 'providers', 'antigravity', AGY_PROFILE_HASH, 'antigravity-acp', 'antigravity-oauth-token');
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, options.t3AgyToken);
  }

  if (options.cliAgyToken !== undefined) {
    const p = join(homeDir, '.gemini', 'antigravity-cli', 'antigravity-oauth-token');
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, options.cliAgyToken);
  }

  if (options.piAuthJson !== undefined) {
    const p = join(homeDir, '.pi', 'agent', 'auth.json');
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, options.piAuthJson);
  }

  const codexHome = options.customCodexHome ? join(temp, 'custom codex') : join(homeDir, '.codex');
  if (options.codexAuthJson !== undefined) {
    mkdirSync(codexHome, { recursive: true });
    writeFileSync(join(codexHome, 'auth.json'), options.codexAuthJson);
  }

  stubDeviceVerification(binDir);
  // mock ssh records every remote command and piped stdin while simulating a running worker container.
  writeExecutable(join(binDir, 'ssh'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const usesDevNull = args.includes('-n');
const stdin = usesDevNull ? '' : fs.readFileSync(0, 'utf8');
const remoteCmd = args[args.length - 1] || '';
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ args, remoteCmd, stdin }) + '\\n');

if (remoteCmd.includes("incus info '")) {
  process.stdout.write((process.env.MOCK_CONTAINER_EXISTS ?? 'yes') + '\\n');
} else if (remoteCmd.includes("incus list '") && remoteCmd.includes('-c s --format csv')) {
  process.stdout.write('RUNNING\\n');
} else if (remoteCmd.includes('tailscale status --json')) {
  process.stdout.write(JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'demo-worker.tailnet.ts.net.' } }) + '\\n');
} else if (remoteCmd.includes('t3 auth pairing create')) {
  process.stdout.write(JSON.stringify({ pairUrl: 'https://demo-worker.tailnet.ts.net/pair?token=demo-pair' }) + '\\n');
} else if (remoteCmd.includes('/etc/machine-info')) {
  process.stdout.write((process.env.MOCK_LABEL_CHANGED ?? 'no') + '\\n');
} else if (remoteCmd.includes('worktreesDirectory')) {
  process.stdout.write((process.env.MOCK_WORKTREES_CHANGED ?? 'no') + '\\n');
} else if (remoteCmd.includes('t3 project add')) {
  if (process.env.MOCK_PROJECT_ADD_MODE === 'exists') {
    process.stderr.write("ERROR: ProjectAlreadyExistsError: An active project already exists for '/demo'.\\n");
    process.exit(1);
  } else if (process.env.MOCK_PROJECT_ADD_MODE === 'fail') {
    process.stderr.write('ERROR: simulated project add failure\\n');
    process.exit(1);
  }
  process.stdout.write('Added project mock-id (demo) at /demo.\\n');
} else if (remoteCmd.includes('node --input-type=module -') && process.env.MOCK_REFRESH_FAIL === '1') {
  process.stderr.write('warning: simulated refresh timeout\\n');
  process.exit(1);
}
`);

  const curlCountFile = join(temp, 'curl-count.txt');
  writeExecutable(join(binDir, 'curl'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const url = args[args.length - 1] || '';
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ tool: 'curl', args, remoteCmd: url, stdin: '' }) + '\\n');
const count = fs.existsSync(${JSON.stringify(curlCountFile)}) ? Number(fs.readFileSync(${JSON.stringify(curlCountFile)}, 'utf8')) : 0;
fs.writeFileSync(${JSON.stringify(curlCountFile)}, String(count + 1));
const failCount = Number(process.env.MOCK_CURL_FAIL_COUNT || '0');
if (count < failCount) {
  process.exit(28);
}
process.stdout.write('{"label":"demo-worker"}\\n');
`);

    if (options.keyringToken !== undefined) {
    writeExecutable(join(binDir, 'secret-tool'), `#!${process.execPath}
const args = process.argv.slice(2).join(' ');
if (args === 'lookup service gemini username antigravity') {
  process.stdout.write(${JSON.stringify(options.keyringToken)});
  process.exit(0);
}
process.exit(1);
`);
  }

  // restrict PATH when testing absence of secret-tool so a host secret-tool cannot leak into the test.
  const basePathDirs = (process.env.PATH || '').split(':').filter(Boolean);
  let testPath = `${binDir}:${process.env.PATH || ''}`;
  if (options.hideHostSecretTool) {
    const cleanBin = join(temp, 'clean-bin');
    mkdirSync(cleanBin, { recursive: true });
    for (const tool of ['bash', 'sh', 'cat', 'jq', 'sed', 'seq', 'tr', 'awk', 'stat', 'dirname', 'env', 'sleep']) {
      for (const dir of basePathDirs) {
        const candidate = join(dir, tool);
        try {
          if (readFileSync(candidate, { flag: 'r' }).length >= 0) {
            writeExecutable(join(cleanBin, tool), `#!/bin/sh\nexec ${JSON.stringify(candidate)} "$@"\n`);
            break;
          }
        } catch {}
      }
    }
    testPath = `${binDir}:${cleanBin}`;
  }

  if (options.fastSleep) {
    writeExecutable(join(binDir, 'sleep'), '#!/bin/sh\nexit 0\n');
  }

    const env = {
    ...process.env,
    HOME: homeDir,
    CODEX_HOME: options.customCodexHome ? codexHome : '',
    PATH: testPath,
    ...(options.t3CodeHome ? { T3CODE_HOME: options.t3CodeHome } : {}),
    ...(options.mockRefreshFail ? { MOCK_REFRESH_FAIL: '1' } : {}),
    ...(options.mockProjectAddMode ? { MOCK_PROJECT_ADD_MODE: options.mockProjectAddMode } : {}),
    ...(options.mockLabelChanged !== undefined ? { MOCK_LABEL_CHANGED: options.mockLabelChanged } : {}),
    ...(options.mockWorktreesChanged !== undefined ? { MOCK_WORKTREES_CHANGED: options.mockWorktreesChanged } : {}),
    ...(options.mockCurlFailCount !== undefined ? { MOCK_CURL_FAIL_COUNT: String(options.mockCurlFailCount) } : {}),
    ...(options.mockContainerExists !== undefined ? { MOCK_CONTAINER_EXISTS: options.mockContainerExists } : {}),
  };
  delete env.HUB_HOST;
  if (!options.t3CodeHome) delete env.T3CODE_HOME;

  const result = spawnSync(
    'bash',
    [
      join(workerRoot, 'provision-worker.sh'),
      'demo',
      '--host', 'mock-hub',
      '--no-sync-profiles',
      '--no-ssh-config',
      ...(options.extraArgs ?? []),
    ],
    { encoding: 'utf8', env },
  );

  const calls = readFileSync(logFile, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line));

  return { ...result, calls };
}

test('provision-worker.sh copies Antigravity token by priority order, copies Pi auth over stdin, and triggers refresh', t => {
  // Priority 1: T3CODE_HOME isolated ACP token beats CLI file and GNOME Keyring.
  const customT3Home = mkdtempSync(join(tmpdir(), 'toolbelt-t3home-'));
  t.after(() => rmSync(customT3Home, { recursive: true, force: true }));

  const prio1 = runProvisionWithMocks(t, {
    t3CodeHome: customT3Home,
    t3AgyToken: 'fake-agy-token-from-t3-home',
    cliAgyToken: 'fake-agy-token-from-cli',
    keyringToken: 'fake-agy-token-from-keyring',
    piAuthJson: '{"anthropic":{"type":"api_key","key":"fake-pi-secret"}}',
  });
  assert.equal(prio1.status, 0, prio1.stderr);

  const memory = prio1.calls.find(c => c.remoteCmd.includes("python3 -I - ensure 'demo-worker'"));
  assert.ok(memory?.stdin.includes('/admin/api-credentials'));
  const healthIndex = prio1.calls.findIndex(c => c.remoteCmd.includes('http://worker:49374/healthz'));
  assert.ok(healthIndex >= 0);
  assert.equal(healthIndex + 1, prio1.calls.indexOf(memory));
  assert.ok(prio1.calls.indexOf(memory) < prio1.calls.findIndex(c => c.remoteCmd.includes('t3 project add')));

  const setup = prio1.calls.find(c => c.remoteCmd.includes('worker-codesync setup'));
  assert.match(setup?.remoteCmd, /--user 1000 .*worker-codesync setup '\/demo'/);
  assert.ok(prio1.calls.indexOf(setup) > prio1.calls.findIndex(c => c.stdin.includes('.ai-memory.toml')));
  assert.match(setup.stdin, /fake-pcloud-token/);
  assert.doesNotMatch(prio1.stdout + prio1.stderr + JSON.stringify(prio1.calls.map(c => c.args)), /fake-pcloud-token/);
  assert.ok(prio1.calls.some(c => c.remoteCmd.includes('systemctl start worker-codesync.service')));

  const agyCall1 = prio1.calls.find(c => c.remoteCmd.includes('antigravity-oauth-token'));
  assert.ok(agyCall1, 'expected SSH call copying Antigravity token');
  assert.equal(agyCall1.stdin, 'fake-agy-token-from-t3-home');
  assert.match(agyCall1.remoteCmd, new RegExp(`/home/worker/\\.t3/userdata/providers/antigravity/${AGY_PROFILE_HASH}/antigravity-acp/antigravity-oauth-token`));
  assert.match(agyCall1.remoteCmd, /\/home\/worker\/\.gemini\/antigravity-cli\/antigravity-oauth-token/);
  assert.match(agyCall1.remoteCmd, /install -d -m 0700 -o 1000 -g 100/);
  assert.match(agyCall1.remoteCmd, /install -d -m 0755 -o 1000 -g 100/);
  assert.match(agyCall1.remoteCmd, /chown 1000:100/);
  assert.match(agyCall1.remoteCmd, /chmod 0600/);

  const piCall = prio1.calls.find(c => c.remoteCmd.includes('/home/worker/.pi/agent/auth.json'));
  assert.ok(piCall, 'expected SSH call copying Pi auth.json');
  assert.equal(piCall.stdin, '{"anthropic":{"type":"api_key","key":"fake-pi-secret"}}');
  assert.match(piCall.remoteCmd, /install -d -m 0755 -o 1000 -g 100 \/home\/worker\/\.pi \/home\/worker\/\.pi\/agent/);
  assert.match(piCall.remoteCmd, /chown 1000:100/);
  assert.match(piCall.remoteCmd, /chmod 0600/);

  const extractShBody = remoteCmd => {
    const match = remoteCmd.match(/-- sh -eu -c '([\s\S]*)'$/);
    assert.ok(match, `expected sh -eu -c payload in: ${remoteCmd}`);
    return match[1];
  };
  assert.equal(spawnSync('sh', ['-n'], { input: extractShBody(agyCall1.remoteCmd), encoding: 'utf8' }).status, 0);
  assert.equal(spawnSync('sh', ['-n'], { input: extractShBody(piCall.remoteCmd), encoding: 'utf8' }).status, 0);

  const refreshCall = prio1.calls.find(c => c.remoteCmd.includes('node --input-type=module -'));
  assert.ok(refreshCall, 'expected headless Antigravity refresh SSH call');
  assert.match(refreshCall.remoteCmd, /incus exec --user 1000 --group 100 --env HOME=\/home\/worker/);
  assert.match(refreshCall.stdin, /server\.refreshProviders/);

  // verify secrets never leak into SSH args, stdout, or stderr.
  const allArgsText = prio1.calls.map(c => c.args.join(' ')).join('\n');
  for (const secret of ['fake-agy-token-from-t3-home', 'fake-pi-secret']) {
    assert.equal(allArgsText.includes(secret), false, 'secret must not appear in SSH argv');
    assert.equal(prio1.stdout.includes(secret), false, 'secret must not appear in stdout');
    assert.equal(prio1.stderr.includes(secret), false, 'secret must not appear in stderr');
  }

  // Priority 2: CLI token file beats GNOME Keyring when T3 ACP token file is absent.
  const prio2 = runProvisionWithMocks(t, {
    cliAgyToken: 'fake-agy-token-from-cli',
    keyringToken: 'fake-agy-token-from-keyring',
  });
  assert.equal(prio2.status, 0, prio2.stderr);
  const agyCall2 = prio2.calls.find(c => c.remoteCmd.includes('antigravity-oauth-token'));
  assert.equal(agyCall2?.stdin, 'fake-agy-token-from-cli');

  // Priority 3: GNOME Keyring fallback via secret-tool when both files are absent.
  const prio3 = runProvisionWithMocks(t, {
    keyringToken: 'fake-agy-token-from-keyring',
  });
  assert.equal(prio3.status, 0, prio3.stderr);
  const agyCall3 = prio3.calls.find(c => c.remoteCmd.includes('antigravity-oauth-token'));
  assert.equal(agyCall3?.stdin, 'fake-agy-token-from-keyring');
});

test('sync codex auth from CODEX_HOME over stdin as the worker user', t => {
  const auth = '{"tokens":{"refresh_token":"fake-codex-secret"}}\n';
  const result = runProvisionWithMocks(t, { customCodexHome: true, codexAuthJson: auth, hideHostSecretTool: true });
  assert.equal(result.status, 0, result.stderr);
  const call = result.calls.find(c => c.remoteCmd.includes('/home/worker/.codex/auth.json'));
  assert.equal(call?.stdin, auth);
  assert.match(call.remoteCmd, /incus exec --user 1000 --group 100/);
  assert.doesNotMatch(result.stdout + result.stderr + JSON.stringify(result.calls.map(c => c.args)), /fake-codex-secret/);

  const home = mkdtempSync(join(tmpdir(), 'toolbelt-codex-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const body = call.remoteCmd.match(/-- sh -eu -c '([\s\S]*)'$/)[1].replaceAll('/home/worker', home);
  const target = join(home, '.codex', 'auth.json');
  for (const input of ['{"tokens":{}}', auth]) {
    const copy = spawnSync('sh', ['-eu', '-c', body], { input, encoding: 'utf8' });
    assert.equal(copy.status, 0, copy.stderr);
    assert.equal(readFileSync(target, 'utf8'), input);
    assert.equal(statSync(target).mode & 0o777, 0o600);
  }
});

test('provision-worker.sh warns and continues when local auth is missing, refresh fails, or all credential steps are skipped', t => {
  // Missing local auth warns and skips refresh without failing provisioning.
  const missing = runProvisionWithMocks(t, { hideHostSecretTool: true });
  assert.equal(missing.status, 0, missing.stderr);
  assert.match(missing.stderr, /warning: no Antigravity OAuth token found/);
  assert.match(missing.stderr, /warning: Pi auth file not found/);
  assert.match(missing.stderr, /skipping codex auth sync/);
  assert.equal(missing.calls.some(c => c.remoteCmd.includes('/home/worker/.codex/auth.json')), false);
  assert.equal(missing.calls.some(c => c.remoteCmd.includes('antigravity-oauth-token')), false);
  assert.equal(missing.calls.some(c => c.remoteCmd.includes('/home/worker/.pi/agent/auth.json')), false);
  assert.equal(missing.calls.some(c => c.remoteCmd.includes('node --input-type=module -')), false);
  assert.match(missing.stdout, /^pairing: https:\/\/demo-worker\.tailnet\.ts\.net\/pair\?token=demo-pair$/m);

  // Refresh failure logs a warning and still completes provisioning.
  const refreshFail = runProvisionWithMocks(t, {
    cliAgyToken: 'fake-agy-token',
    mockRefreshFail: true,
  });
  assert.equal(refreshFail.status, 0, refreshFail.stderr);
  assert.match(refreshFail.stderr, /warning: Antigravity provider refresh failed/);
  assert.match(refreshFail.stdout, /^pairing: https:\/\/demo-worker\.tailnet\.ts\.net\/pair\?token=demo-pair$/m);

  // skip all three steps even when credentials exist locally
  const optOut = runProvisionWithMocks(t, {
    t3AgyToken: 'fake-agy-token',
    piAuthJson: '{"key":"fake"}',
    extraArgs: skipCredentials,
  });
  assert.equal(optOut.status, 0, optOut.stderr);
  assert.ok(optOut.calls.some(c => c.remoteCmd.includes('worker-codesync prepare')));
  assert.equal(optOut.calls.some(c => c.stdin.includes('fake-pcloud-token')), false);
  assert.equal(optOut.calls.some(c => c.remoteCmd.includes('python3 -I - ensure')), false);
  assert.equal(optOut.calls.some(c => c.remoteCmd.includes('antigravity-oauth-token')), false);
  assert.equal(optOut.calls.some(c => c.remoteCmd.includes('/home/worker/.pi/agent/auth.json')), false);
  assert.equal(optOut.calls.some(c => c.remoteCmd.includes('node --input-type=module -')), false);
});

for (const flag of skipCredentials) {
  test(`only skip the requested credential step with ${flag}`, t => {
    const harness = flag !== '--no-harness-auth-sync';
    const memory = flag !== '--no-ai-memory';
    const codesync = flag !== '--no-codesync';
    const result = runProvisionWithMocks(t, {
      t3AgyToken: 'fake-agy-token',
      piAuthJson: '{"key":"fake"}',
      codexAuthJson: '{"OPENAI_API_KEY":"fake-codex-key"}',
      pcloud: codesync ? undefined : null,
      extraArgs: [flag],
    });
    assert.equal(result.status, 0, result.stderr);
    const called = command => result.calls.some(c => c.remoteCmd.includes(command));
    assert.equal(called('antigravity-oauth-token'), harness);
    assert.equal(called('/home/worker/.pi/agent/auth.json'), harness);
    assert.equal(called('/home/worker/.codex/auth.json'), harness);
    assert.equal(called('node --input-type=module -'), harness);
    assert.equal(called('http://worker:49374/healthz'), memory);
    assert.equal(called('python3 -I - ensure'), memory);
    assert.ok(result.calls.some(c => c.stdin.includes('.ai-memory.toml')));
    assert.equal(called('worker-codesync prepare'), !codesync);
    assert.equal(called('worker-codesync setup'), codesync);
    assert.equal(called('systemctl start worker-codesync.service'), codesync);
  });
}

test('provision-worker.sh registers the worker T3 project idempotently and fails on unexpected errors', t => {
  const created = runProvisionWithMocks(t, { extraArgs: skipCredentials });
  assert.equal(created.status, 0, created.stderr);
  const addCall = created.calls.find(c => c.remoteCmd.includes('t3 project add'));
  assert.ok(addCall, 'expected SSH call registering the T3 project');
  assert.match(addCall.remoteCmd, /incus exec --user 1000 --group 100 --env HOME=\/home\/worker 'demo-worker'/);
  assert.match(addCall.remoteCmd, /--base-dir \/home\/worker\/\.t3/);
  assert.match(addCall.remoteCmd, /--title 'demo'/);
  assert.match(addCall.remoteCmd, /'\/demo'/);

  const existing = runProvisionWithMocks(t, {
    extraArgs: skipCredentials,
    mockProjectAddMode: 'exists',
  });
  assert.equal(existing.status, 0, existing.stderr);
  assert.ok(existing.calls.some(c => c.stdin.includes('.ai-memory.toml')));
  assert.match(existing.stdout, /^pairing: https:\/\/demo-worker\.tailnet\.ts\.net\/pair\?token=demo-pair$/m);

  const failed = runProvisionWithMocks(t, {
    extraArgs: skipCredentials,
    mockProjectAddMode: 'fail',
  });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /failed to register T3 project demo in demo-worker/);
  assert.match(failed.stderr, /simulated project add failure/);
  assert.equal(failed.calls.some(c => c.stdin.includes('.ai-memory.toml')), false);
});

test('provision-worker.sh sets PRETTY_HOSTNAME in /etc/machine-info and restarts t3-server only when it changes', t => {
  const extractShBody = remoteCmd => {
    const match = remoteCmd.match(/-- sh -eu -c '([\s\S]*)'$/);
    assert.ok(match, `expected sh -eu -c payload in: ${remoteCmd}`);
    return match[1];
  };

  const changed = runProvisionWithMocks(t, {
    extraArgs: skipCredentials,
    mockLabelChanged: 'yes',
  });
  assert.equal(changed.status, 0, changed.stderr);
  const labelCall = changed.calls.find(c => c.remoteCmd.includes('/etc/machine-info'));
  assert.ok(labelCall, 'expected SSH call setting /etc/machine-info');
  assert.match(labelCall.remoteCmd, /PRETTY_HOSTNAME=demo-worker/);
  assert.equal(spawnSync('sh', ['-n'], { input: extractShBody(labelCall.remoteCmd), encoding: 'utf8' }).status, 0);

  const restartCall = changed.calls.find(c => c.remoteCmd.includes('systemctl --user restart t3-server.service'));
  assert.ok(restartCall, 'expected t3-server restart when PRETTY_HOSTNAME changed');
  assert.match(restartCall.remoteCmd, /--user 1000 --group 100 --env HOME=\/home\/worker --env XDG_RUNTIME_DIR=\/run\/user\/1000/);

  const waitCallsAfterChange = changed.calls.filter(c => c.remoteCmd.includes('http://127.0.0.1:3773/') && !c.remoteCmd.includes('tailscale serve'));
  assert.equal(waitCallsAfterChange.length, 2, 'expected readiness wait before and after restarting t3-server');

  const unchanged = runProvisionWithMocks(t, {
    extraArgs: skipCredentials,
    mockLabelChanged: 'no',
  });
  assert.equal(unchanged.status, 0, unchanged.stderr);
  assert.equal(unchanged.calls.some(c => c.remoteCmd.includes('systemctl --user restart t3-server.service')), false);
});

test('provision-worker.sh warms up the Tailscale HTTPS endpoint before pairing and fails if it stays unreachable', t => {
  const retried = runProvisionWithMocks(t, {
    extraArgs: skipCredentials,
    mockCurlFailCount: 2,
    fastSleep: true,
  });
  assert.equal(retried.status, 0, retried.stderr);
  const stepNumbers = [...retried.stderr.matchAll(/\n--- \[(\d+\/\d+)\] .+ ---\n/g)].map(match => match[1]);
  assert.deepEqual(stepNumbers, ['1/9', '2/9', '3/9', '4/9', '5/9', '6/9', '7/9', '8/9', '9/9']);
  assert.deepEqual(retried.stderr.split('\n').filter(line => line.includes('T3 HTTPS')), [
    '--- [8/9] Wait for T3 HTTPS at https://demo-worker.tailnet.ts.net ---',
    '  T3 HTTPS not ready (attempt 1/12); retrying in 2s',
    '  T3 HTTPS not ready (attempt 2/12); retrying in 2s',
  ]);
  assert.doesNotMatch(retried.stdout, /--- \[|T3 HTTPS not ready/);

  const curlCalls = retried.calls.filter(c => c.tool === 'curl');
  assert.equal(curlCalls.length, 3, 'expected curl warmup to retry transient failures until HTTP 200');
  assert.equal(curlCalls[0].remoteCmd, 'https://demo-worker.tailnet.ts.net/.well-known/t3/environment');

  const lastCurlIndex = retried.calls.findLastIndex(c => c.tool === 'curl');
  const pairingIndex = retried.calls.findIndex(c => c.remoteCmd.includes('t3 auth pairing create'));
  assert.ok(lastCurlIndex >= 0 && pairingIndex > lastCurlIndex, 'expected HTTPS warmup before minting the pairing link');

  const unreachable = runProvisionWithMocks(t, {
    extraArgs: skipCredentials,
    mockCurlFailCount: 99,
    fastSleep: true,
  });
  assert.notEqual(unreachable.status, 0);
  assert.match(unreachable.stderr, /T3 HTTPS endpoint did not become ready: https:\/\/demo-worker\.tailnet\.ts\.net\/\.well-known\/t3\/environment/);
  assert.doesNotMatch(unreachable.stderr, /--- \[9\/9\]|attempt 12\/12\); retrying/);
  assert.equal(unreachable.calls.filter(c => c.tool === 'curl').length, 12);
  assert.equal(unreachable.calls.some(c => c.remoteCmd.includes('t3 auth pairing create')), false);
});

test('provision-worker.sh resets baked T3 identity only on newly created containers', t => {
  const extractShBody = remoteCmd => {
    const match = remoteCmd.match(/-- sh -eu -c '([\s\S]*)'$/);
    assert.ok(match, `expected sh -eu -c payload in: ${remoteCmd}`);
    return match[1];
  };

  const fresh = runProvisionWithMocks(t, {
    extraArgs: skipCredentials,
    mockContainerExists: 'no',
    mockLabelChanged: 'yes',
  });
  assert.equal(fresh.status, 0, fresh.stderr);
  const resetCall = fresh.calls.find(c => c.remoteCmd.includes('/home/worker/.t3/userdata/environment-id'));
  assert.ok(resetCall, 'expected fresh container to reset baked T3 identity');
  assert.match(resetCall.remoteCmd, /systemctl --user stop t3-server\.service/);
  assert.match(resetCall.remoteCmd, /systemctl --user start t3-server\.service/);
  assert.equal(spawnSync('sh', ['-n'], { input: extractShBody(resetCall.remoteCmd), encoding: 'utf8' }).status, 0);
  assert.equal(fresh.calls.some(c => c.remoteCmd.includes('systemctl --user restart t3-server.service')), false);

  const existing = runProvisionWithMocks(t, {
    extraArgs: skipCredentials,
    mockContainerExists: 'yes',
    mockLabelChanged: 'no',
  });
  assert.equal(existing.status, 0, existing.stderr);
  assert.equal(existing.calls.some(c => c.remoteCmd.includes('/home/worker/.t3/userdata/environment-id')), false);
});

test('provision-worker.sh creates /<project> and /<project>.worktrees, sets T3 worktreesDirectory, and restarts when changed', t => {
  const extractShBody = remoteCmd => {
    const match = remoteCmd.match(/-- sh -eu -c '([\s\S]*)'$/);
    assert.ok(match, `expected sh -eu -c payload in: ${remoteCmd}`);
    return match[1];
  };

  const changed = runProvisionWithMocks(t, {
    extraArgs: skipCredentials,
    mockLabelChanged: 'no',
    mockWorktreesChanged: 'yes',
  });
  assert.equal(changed.status, 0, changed.stderr);

  const mkdirCall = changed.calls.find(c => c.remoteCmd.includes('install -d -m 0755 -o worker -g users'));
  assert.ok(mkdirCall, 'expected SSH call creating /demo and /demo.worktrees');
  assert.match(mkdirCall.remoteCmd, /"\/demo" "\/demo\.worktrees"/);
  assert.equal(spawnSync('sh', ['-n'], { input: extractShBody(mkdirCall.remoteCmd), encoding: 'utf8' }).status, 0);

  const wtCall = changed.calls.find(c => c.remoteCmd.includes('worktreesDirectory'));
  assert.ok(wtCall, 'expected SSH call configuring T3 worktreesDirectory');
  const wtBody = extractShBody(wtCall.remoteCmd);
  assert.equal(spawnSync('sh', ['-n'], { input: wtBody, encoding: 'utf8' }).status, 0);

  // execute the remote shell snippet against a temp settings file to verify jq quoting and idempotency.
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-wt-settings-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const localBody = wtBody.replaceAll('/home/worker/.t3/userdata', temp);

  const firstRun = spawnSync('sh', ['-eu', '-c', localBody], { encoding: 'utf8' });
  assert.equal(firstRun.status, 0, firstRun.stderr);
  assert.equal(firstRun.stdout, 'yes');
  assert.deepEqual(JSON.parse(readFileSync(join(temp, 'settings.json'), 'utf8')), {
    worktreesDirectory: '/demo.worktrees',
  });

  // second run preserves unrelated keys and returns no when already set.
  writeFileSync(join(temp, 'settings.json'), JSON.stringify({ theme: 'dark', worktreesDirectory: '/old' }));
  const updatedRun = spawnSync('sh', ['-eu', '-c', localBody], { encoding: 'utf8' });
  assert.equal(updatedRun.status, 0, updatedRun.stderr);
  assert.equal(updatedRun.stdout, 'yes');
  assert.deepEqual(JSON.parse(readFileSync(join(temp, 'settings.json'), 'utf8')), {
    theme: 'dark',
    worktreesDirectory: '/demo.worktrees',
  });

  const noopRun = spawnSync('sh', ['-eu', '-c', localBody], { encoding: 'utf8' });
  assert.equal(noopRun.status, 0, noopRun.stderr);
  assert.equal(noopRun.stdout, 'no');

  // changing worktreesDirectory restarts t3-server.
  assert.equal(changed.calls.some(c => c.remoteCmd.includes('systemctl --user restart t3-server.service')), true);
});

test('refuse missing and multi-remote pCloud configs before connecting to the hub', t => {
  for (const pcloud of [null, '[pcloud]\ntype = pcloud\ntoken = private\n[other]\ntype = local\n']) {
    const result = runProvisionWithMocks(t, { pcloud });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /worker-pcloud.conf/);
    assert.equal(result.calls.length, 0);
  }
});
