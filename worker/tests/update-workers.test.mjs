import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const workerRoot = fileURLToPath(new URL('..', import.meta.url));
const updateScriptPath = join(workerRoot, 'update-workers.sh');

function writeExecutable(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, { mode: 0o755 });
  chmodSync(filePath, 0o755);
}

// run a temp copy of update-workers.sh on a simulated hub with mocked incus and curl shims
function runOnMockHub(t, args, options = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-update-workers-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  const hubBin = join(temp, 'hub-bin');
  const logFile = join(temp, 'events.jsonl');
  const stateFile = join(temp, 'state.json');
  mkdirSync(hubBin, { recursive: true });

  const scriptCopy = join(temp, 'update-workers.sh');
  copyFileSync(updateScriptPath, scriptCopy);
  chmodSync(scriptCopy, 0o755);

  const initialState = {
    existingProfiles: options.existingProfiles ?? ['worker'],
    containers: options.containers ?? [],
    registeredWorkers: options.registeredWorkers ?? [],
    t3HashesBefore: options.t3HashesBefore ?? {},
    t3HashesAfter: options.t3HashesAfter ?? {},
    rebuiltWorkers: [],
    failCurlFor: options.failCurlFor ?? [],
    selfUpdateBody: options.selfUpdateBody ?? readFileSync(updateScriptPath, 'utf8'),
  };
  writeFileSync(stateFile, JSON.stringify(initialState));

  // mock curl on the hub: validate timeout/fail flags and write mock profile JSON or script body to --output
  writeExecutable(join(hubBin, 'curl'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const url = args[0];
const outIdx = args.indexOf('--output');
const outputPath = outIdx === -1 ? '' : args[outIdx + 1];
const state = JSON.parse(fs.readFileSync(${JSON.stringify(stateFile)}, 'utf8'));
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ event: 'curl', url, args }) + '\\n');

if (state.failCurlFor.some(pattern => url.includes(pattern))) {
  process.stderr.write('curl: simulated download error for ' + url + '\\n');
  process.exit(22);
}

const payload = url.endsWith('/update-workers.sh')
  ? state.selfUpdateBody
  : JSON.stringify({ sourceUrl: url }) + '\\n';
if (outputPath) {
  fs.writeFileSync(outputPath, payload);
} else {
  process.stdout.write(payload);
}
`);

  // mock incus on the hub: simulate profile show/create/edit, list --format json, and exec
  writeExecutable(join(hubBin, 'incus'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(${JSON.stringify(stateFile)}, 'utf8'));
const log = entry => fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(entry) + '\\n');

if (args[0] === 'profile') {
  const op = args[1];
  const name = args[2];
  if (op === 'show') {
    log({ event: 'incus-profile-show', name });
    process.exit(state.existingProfiles.includes(name) ? 0 : 1);
  } else if (op === 'create') {
    log({ event: 'incus-profile-create', name });
    state.existingProfiles.push(name);
    fs.writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify(state));
    process.exit(0);
  } else if (op === 'edit') {
    const stdin = fs.readFileSync(0, 'utf8');
    log({ event: 'incus-profile-edit', name, stdin });
    process.exit(0);
  }
}

if (args[0] === 'list') {
  log({ event: 'incus-list', args });
  process.stdout.write(JSON.stringify(state.containers) + '\\n');
  process.exit(0);
}

if (args[0] === 'file' && args[1] === 'push') {
  const srcPath = args[args.length - 2];
  const dest = args[args.length - 1];
  const content = fs.readFileSync(srcPath, 'utf8');
  log({ event: 'incus-file-push', args, dest, content });
  process.exit(0);
}

if (args[0] === 'exec') {
  const sep = args.indexOf('--');
  const execOpts = args.slice(1, sep);
  const container = execOpts[execOpts.length - 1];
  const cmd = args.slice(sep + 1);
  const joined = cmd.join(' ');

  if (joined.includes('/etc/nix/registry.json')) {
    log({ event: 'incus-check-registry', container, cmd });
    process.exit(state.registeredWorkers.includes(container) ? 0 : 1);
  } else if (joined.includes('t3-settings.json')) {
    const after = state.rebuiltWorkers.includes(container);
    const hash = after ? (state.t3HashesAfter[container] ?? '') : (state.t3HashesBefore[container] ?? '');
    log({ event: 'incus-read-t3-hash', container, phase: after ? 'after' : 'before', hash });
    if (hash) {
      process.stdout.write(hash + '\\n');
    }
    process.exit(0);
  } else if (joined.includes('nixos-rebuild switch')) {
    const flakeRef = cmd[cmd.length - 1];
    state.rebuiltWorkers.push(container);
    fs.writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify(state));
    log({ event: 'incus-rebuild', container, flakeRef, cmd });
    process.exit(0);
  } else if (joined.includes('systemctl --user restart t3-server.service')) {
    log({ event: 'incus-restart-t3', container, execOpts, cmd });
    process.exit(0);
  }
}

log({ event: 'incus-unexpected', args });
process.exit(1);
`);

  const result = spawnSync('bash', [scriptCopy, ...args], {
    cwd: tmpdir(),
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${hubBin}:${process.env.PATH}`,
    },
  });

  const events = readFileSync(logFile, { encoding: 'utf8', flag: 'a+' })
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line));

  return { result, events, scriptCopy };
}

test('update-workers.sh validates arguments and prints plan without running updates', () => {
  const defaultPlan = spawnSync('bash', [updateScriptPath, '--print-plan'], { encoding: 'utf8' });
  assert.equal(defaultPlan.status, 0, defaultPlan.stderr);
  assert.match(defaultPlan.stdout, /^target=all$/m);
  assert.match(defaultPlan.stdout, /^repo=capsudo\/toolbelt$/m);
  assert.match(defaultPlan.stdout, /^ref=master$/m);
  assert.match(defaultPlan.stdout, /^sync_profiles=true$/m);
  assert.match(defaultPlan.stdout, /^update_config=true$/m);
  assert.match(defaultPlan.stdout, /^self_update=true$/m);

  const singleWorkerPlan = spawnSync(
    'bash',
    [updateScriptPath, '--worker', 'foo', '--no-profiles', '--skip-self-update', '--print-plan'],
    { encoding: 'utf8' },
  );
  assert.equal(singleWorkerPlan.status, 0, singleWorkerPlan.stderr);
  assert.match(singleWorkerPlan.stdout, /^target=foo-worker$/m);
  assert.match(singleWorkerPlan.stdout, /^sync_profiles=false$/m);
  assert.match(singleWorkerPlan.stdout, /^self_update=false$/m);

  for (const badArgs of [
    ['--repo', 'not-a-repo', '--print-plan'],
    ['--ref', 'bad..ref', '--print-plan'],
    ['--worker', 'Bad_Name', '--print-plan'],
    ['--no-profiles', '--no-config', '--print-plan'],
    ['--unknown-flag'],
  ]) {
    const failed = spawnSync('bash', [updateScriptPath, ...badArgs], { encoding: 'utf8' });
    assert.notEqual(failed.status, 0, `expected failure for ${badArgs.join(' ')}`);
  }
});

test('update-workers.sh checks self-update, syncs profiles, and updates all running workers', t => {
  const { result, events } = runOnMockHub(t, [], {
    existingProfiles: ['worker'],
    containers: [
      { name: 'foo-worker', status: 'Running', profiles: ['worker'] },
      { name: 'bar-worker', status: 'Running', profiles: ['worker', 'worker-docker'] },
      { name: 'paused-worker', status: 'Stopped', profiles: ['worker'] },
      { name: 'worker-template-build', status: 'Running', profiles: ['worker'] },
      { name: 'unrelated', status: 'Running', profiles: ['default'] },
    ],
    registeredWorkers: ['foo-worker'],
    t3HashesBefore: { 'foo-worker': 'aaa', 'bar-worker': 'bbb' },
    t3HashesAfter: { 'foo-worker': 'aaa', 'bar-worker': 'ccc' },
  });

  assert.equal(result.status, 0, result.stderr);

  // hub checks update-workers.sh first, then fetches both profiles with a bounded timeout
  const curls = events.filter(e => e.event === 'curl');
  assert.equal(curls.length, 3);
  assert.equal(curls[0].url, 'https://raw.githubusercontent.com/capsudo/toolbelt/master/worker/update-workers.sh');
  assert.equal(curls[1].url, 'https://raw.githubusercontent.com/capsudo/toolbelt/master/worker/profiles/worker.json');
  assert.equal(curls[2].url, 'https://raw.githubusercontent.com/capsudo/toolbelt/master/worker/profiles/worker-docker.json');
  assert.ok(curls[0].args.includes('--max-time') && curls[0].args.includes('30'));

  const created = events.filter(e => e.event === 'incus-profile-create').map(e => e.name);
  assert.deepEqual(created, ['worker-docker']);
  const edited = events.filter(e => e.event === 'incus-profile-edit').map(e => e.name);
  assert.deepEqual(edited, ['worker', 'worker-docker']);

  // running workers are rebuilt with matching flake target (clearing any stale marker); stopped workers are flagged for next boot
  const rebuilds = events.filter(e => e.event === 'incus-rebuild');
  assert.deepEqual(
    rebuilds.map(e => ({ container: e.container, flakeRef: e.flakeRef })),
    [
      { container: 'foo-worker', flakeRef: 'worker-config#worker' },
      { container: 'bar-worker', flakeRef: 'github:capsudo/toolbelt/master?dir=worker/nix#worker-docker' },
    ],
  );
  assert.ok(rebuilds.every(e => e.cmd.join(' ').includes('rm -f /var/lib/toolbelt/pending-update')));

  const pushed = events.filter(e => e.event === 'incus-file-push');
  assert.deepEqual(
    pushed.map(e => ({ dest: e.dest, content: e.content.trim() })),
    [{ dest: 'paused-worker/var/lib/toolbelt/pending-update', content: 'worker-config#worker' }],
  );
  assert.ok(pushed[0].args.includes('--create-dirs'));
  assert.match(result.stdout, /flagged stopped worker for update on next boot: paused-worker/);

  // t3-server restarts only in bar-worker where managed t3-settings.json changed
  const restarts = events.filter(e => e.event === 'incus-restart-t3');
  assert.equal(restarts.length, 1);
  assert.equal(restarts[0].container, 'bar-worker');
  assert.ok(restarts[0].execOpts.includes('--user') && restarts[0].execOpts.includes('1000'));
});

test('update-workers.sh supports --worker, custom --ref, --no-profiles, --skip-self-update, and fails on unknown worker', t => {
  const { result, events } = runOnMockHub(
    t,
    ['--worker', 'foo', '--ref', 'test-branch', '--no-profiles', '--skip-self-update'],
    {
      containers: [
        { name: 'foo-worker', status: 'Running', profiles: ['worker'] },
        { name: 'bar-worker', status: 'Running', profiles: ['worker'] },
      ],
      registeredWorkers: ['foo-worker'],
      t3HashesBefore: { 'foo-worker': 'aaa' },
      t3HashesAfter: { 'foo-worker': 'aaa' },
    },
  );

  assert.equal(result.status, 0, result.stderr);
  assert.equal(events.filter(e => e.event === 'curl').length, 0);
  const rebuilds = events.filter(e => e.event === 'incus-rebuild');
  assert.deepEqual(
    rebuilds.map(e => ({ container: e.container, flakeRef: e.flakeRef })),
    [{ container: 'foo-worker', flakeRef: 'github:capsudo/toolbelt/test-branch?dir=worker/nix#worker' }],
  );

  // stopped docker worker with custom --ref gets the explicit github flake ref in its pending-update marker
  const stoppedDocker = runOnMockHub(
    t,
    ['--worker', 'paused', '--ref', 'test-branch', '--no-profiles', '--skip-self-update'],
    {
      containers: [{ name: 'paused-worker', status: 'Stopped', profiles: ['worker', 'worker-docker'] }],
    },
  );
  assert.equal(stoppedDocker.result.status, 0, stoppedDocker.result.stderr);
  assert.deepEqual(
    stoppedDocker.events.filter(e => e.event === 'incus-file-push').map(e => ({ dest: e.dest, content: e.content.trim() })),
    [{ dest: 'paused-worker/var/lib/toolbelt/pending-update', content: 'github:capsudo/toolbelt/test-branch?dir=worker/nix#worker-docker' }],
  );

  const missing = runOnMockHub(t, ['--worker', 'ghost', '--no-profiles', '--skip-self-update'], {
    containers: [{ name: 'foo-worker', status: 'Running', profiles: ['worker'] }],
  });
  assert.notEqual(missing.result.status, 0);
  assert.match(missing.result.stderr, /worker container not found on hub: ghost-worker/);
});

test('update-workers.sh replaces itself and re-execs when newer script is available, and aborts on broken syntax or failed curl', t => {
  const failedProfile = runOnMockHub(t, ['--no-config', '--skip-self-update'], { failCurlFor: ['worker.json'] });
  assert.notEqual(failedProfile.result.status, 0);
  assert.equal(failedProfile.events.filter(e => e.event === 'incus-profile-edit').length, 0);

  // when github has a newer valid script, it replaces itself and re-execs with --skip-self-update and original args
  const selfUpdated = runOnMockHub(t, ['--worker', 'foo', '--no-profiles'], {
    selfUpdateBody: '#!/usr/bin/env bash\nprintf "re-exec-args=%s\\n" "$*"\n',
  });
  assert.equal(selfUpdated.result.status, 0, selfUpdated.result.stderr);
  assert.match(selfUpdated.result.stdout, /re-running with updated version/);
  assert.match(selfUpdated.result.stdout, /^re-exec-args=--skip-self-update --worker foo --no-profiles$/m);

  // when github returns invalid bash syntax, the existing script is preserved and exits nonzero
  const brokenSelfUpdate = runOnMockHub(t, ['--no-config'], {
    selfUpdateBody: '#!/usr/bin/env bash\nif then fi\n',
  });
  assert.notEqual(brokenSelfUpdate.result.status, 0);
  assert.match(readFileSync(brokenSelfUpdate.scriptCopy, 'utf8'), /--skip-self-update/);
  assert.equal(brokenSelfUpdate.events.filter(e => e.event === 'incus-profile-edit').length, 0);
});
