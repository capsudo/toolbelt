import { stubDeviceVerification, workerInventory } from './device-fixture.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const workerRoot = fileURLToPath(new URL('..', import.meta.url));
const workerPublicKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl';

function writeExecutable(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, { mode: 0o755 });
  chmodSync(filePath, 0o755);
}

function runProvisionWithRepoMocks(t, options = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-worker-repo-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  const homeDir = join(temp, 'home');
  const binDir = join(temp, 'bin');
  const logFile = join(temp, 'ssh-calls.jsonl');
  mkdirSync(join(homeDir, '.ssh'), { recursive: true });
  mkdirSync(binDir, { recursive: true });
  writeFileSync(logFile, '');

  writeFileSync(join(homeDir, '.ssh', 'id_ed25519.pub'), 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKey test@workstation\n');

  if (options.gitConfig) {
    mkdirSync(join(homeDir, '.config/git'), { recursive: true });
    writeFileSync(join(homeDir, '.config/git/config'), options.gitConfig);
    writeFileSync(join(homeDir, '.gitconfig'), '[color]\n  ui = auto\n');
  }

  stubDeviceVerification(binDir);
  writeExecutable(join(binDir, 'ssh'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const usesDevNull = args.includes('-n');
const stdin = usesDevNull ? '' : fs.readFileSync(0, 'utf8');
const remoteCmd = args[args.length - 1] || '';
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ args, remoteCmd, stdin }) + '\\n');

${workerInventory} else if (remoteCmd.includes('tailscale status --json')) {
  process.stdout.write(JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'toolbelt-worker.tailnet.ts.net.' } }) + '\\n');
} else if (remoteCmd.includes('t3 auth pairing create')) {
  process.stdout.write(JSON.stringify({ pairUrl: 'https://toolbelt-worker.tailnet.ts.net/pair?token=demo-pair' }) + '\\n');
} else if (remoteCmd.includes('/etc/machine-info') || remoteCmd.includes('worktreesDirectory')) {
  process.stdout.write('no\\n');
} else if (remoteCmd.includes('git clone --') && process.env.MOCK_REPO_FAIL === '1') {
  process.stderr.write('workspace origin does not match requested --repo\\n');
  process.exit(1);
} else if (stdin.startsWith('prepare-key\\n')) {
  process.stdout.write(${JSON.stringify(workerPublicKey + ' worker-comment\n')});
} else if (remoteCmd.includes('t3 project add')) {
  process.stdout.write('Added project mock-id at /toolbelt.\\n');
}
`);

  writeExecutable(join(binDir, 'gh'), `#!${process.execPath}
const fs = require('node:fs');
const ghArgs = process.argv.slice(2);
const stdin = ghArgs.includes('add') ? fs.readFileSync(0, 'utf8') : '';
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ ghArgs, stdin }) + '\\n');
if (ghArgs[0] === 'api' && ghArgs.at(-1).endsWith('/keys')) {
  process.stdout.write(${JSON.stringify((options.keyPages ?? [options.deployKeys ?? []]).map(page => JSON.stringify(page)).join('\n'))});
} else if (ghArgs[0] === 'api') {
  if (${Boolean(options.mockAuthFail)}) { process.exit(1); }
  process.stdout.write(${JSON.stringify(JSON.stringify(options.repoInfo ?? { permissions: { admin: true } }))});
} else if (ghArgs.includes('delete') && ${Boolean(options.mockDeleteFail)}) {
  process.exit(1);
} else if (ghArgs.includes('add') && ${Boolean(options.mockAddFail)}) {
  process.stderr.write('HTTP 403\\n');
  process.exit(1);
}
`);

  writeExecutable(join(binDir, 'curl'), `#!${process.execPath}
process.stdout.write('{"label":"toolbelt-worker"}\\n');
`);

  const env = {
    ...process.env,
    HOME: homeDir,
    XDG_CONFIG_HOME: join(homeDir, '.config'),
    GIT_CONFIG_NOSYSTEM: '1',
    PATH: `${binDir}:${process.env.PATH || ''}`,
    ...(options.mockRepoFail ? { MOCK_REPO_FAIL: '1' } : {}),
  };
  delete env.HUB_HOST;

  const projectArgs = options.projectArg === null ? [] : [options.projectArg ?? 'demo'];
  const result = spawnSync(
    'bash',
    [
      join(workerRoot, 'provision-worker.sh'),
      ...projectArgs,
      '--host', 'mock-hub',
      '--no-sync-profiles',
      '--no-harness-auth-sync',
      '--no-ai-memory',
      '--no-codesync',
      '--no-ssh-config',
      '--no-vscode-trust',
      ...(options.extraArgs ?? []),
    ],
    { encoding: 'utf8', env },
  );

  const calls = readFileSync(logFile, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line));

  return { ...result, calls: calls.filter(c => c.remoteCmd), allCalls: calls };
}

test('worker-repo.sh normalizes --repo slugs and URLs, derives project names, and rejects invalid values', () => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.HUB_HOST;
  const script = join(workerRoot, 'provision-worker.sh');
  const plan = (...args) => execFileSync('bash', [script, '--host', 'hub-host', ...args, '--print-plan'], { encoding: 'utf8', env: cleanEnv });

  // github slug derives project name and expands to a clone URL.
  const fromSlug = plan('--repo', 'capsudo/toolbelt');
  assert.match(fromSlug, /^project=toolbelt$/m);
  assert.match(fromSlug, /^container=toolbelt-worker$/m);
  assert.match(fromSlug, /^repo=git@github\.com:capsudo\/toolbelt\.git$/m);
  assert.match(fromSlug, /^github_deploy_key=capsudo\/toolbelt$/m);

  const withoutDeployKey = plan('--repo', 'capsudo/toolbelt', '--no-deploy-key');
  assert.match(withoutDeployKey, /^repo=https:\/\/github\.com\/capsudo\/toolbelt\.git$/m);
  assert.match(withoutDeployKey, /^github_deploy_key=none$/m);

  // explicit project name overrides the derived slug.
  const withExplicitProject = plan('custom-proj', '--repo', 'capsudo/toolbelt.git/');
  assert.match(withExplicitProject, /^project=custom-proj$/m);
  assert.match(withExplicitProject, /^container=custom-proj-worker$/m);
  assert.match(withExplicitProject, /^repo=git@github\.com:capsudo\/toolbelt\.git$/m);

  // HTTPS URL normalizes uppercase and punctuation when deriving the project slug and trims trailing slash.
  const fromHttps = plan('--repo', 'https://github.com/Capsudo/My_Cool.App.git/');
  assert.match(fromHttps, /^project=my-cool-app$/m);
  assert.match(fromHttps, /^container=my-cool-app-worker$/m);
  assert.match(fromHttps, /^repo=git@github\.com:Capsudo\/My_Cool\.App\.git$/m);

  // SCP-style SSH URL and explicit ssh:// URL are accepted unchanged.
  const fromScp = plan('--repo', 'git@github.com:capsudo/nax-settings.git');
  assert.match(fromScp, /^project=nax-settings$/m);
  assert.match(fromScp, /^repo=git@github\.com:capsudo\/nax-settings\.git$/m);

  const fromSsh = plan('--repo', 'ssh://git@example.com:2222/group/sub/demo.git');
  assert.match(fromSsh, /^project=demo$/m);
  assert.match(fromSsh, /^repo=ssh:\/\/git@example\.com:2222\/group\/sub\/demo\.git$/m);

  // neither project name nor --repo fails.
  assert.throws(() => execFileSync('bash', [script, '--host', 'hub-host', '--print-plan'], { stdio: 'pipe', env: cleanEnv }));

  // invalid or unsafe --repo values are rejected.
  for (const badRepo of [
    '',
    'toolbelt',
    '/tmp/local-repo',
    'file:///etc/passwd',
    'ext::sh -c id',
    '--upload-pack=evil',
    '../escape',
    'capsudo/..',
    'capsudo/.git',
    'https://github.com/',
    'git@github.com:/',
    'https://github.com/a/b;id',
    'https://github.com/a/b c',
    'capsudo/---',
  ]) {
    assert.throws(
      () => execFileSync('bash', [script, '--host', 'hub-host', '--repo', badRepo, '--print-plan'], { stdio: 'pipe', env: cleanEnv }),
      `expected --repo=${JSON.stringify(badRepo)} to be rejected`,
    );
  }
});

test('provision-worker.sh clones --repo over stdin before registering T3 project and stops on clone failure', t => {
  const withRepo = runProvisionWithRepoMocks(t, {
    projectArg: null,
    extraArgs: ['--repo', 'capsudo/toolbelt', '--no-deploy-key'],
  });
  assert.equal(withRepo.status, 0, withRepo.stderr);
  assert.match(withRepo.stdout, /^container: toolbelt-worker$/m);
  assert.match(withRepo.stdout, /^repo: https:\/\/github\.com\/capsudo\/toolbelt\.git$/m);

  const repoCallIndex = withRepo.calls.findIndex(c => c.remoteCmd.includes('git clone --'));
  const addCallIndex = withRepo.calls.findIndex(c => c.remoteCmd.includes('t3 project add'));
  assert.ok(repoCallIndex >= 0, 'expected SSH call cloning or verifying --repo');
  const markerIndex = withRepo.calls.findIndex(c => c.stdin.includes('.ai-memory.toml'));
  assert.ok(addCallIndex > repoCallIndex, 'expected T3 registration after clone');
  assert.ok(markerIndex > addCallIndex, 'expected marker setup after T3 registration');
  assert.match(withRepo.calls[markerIndex].remoteCmd, /--cwd '\/toolbelt'.*'toolbelt'$/);

  const repoCall = withRepo.calls[repoCallIndex];
  assert.match(repoCall.stdin, /^https:\/\/github\.com\/capsudo\/toolbelt\.git$/m);
  assert.match(repoCall.remoteCmd, /incus exec --user 1000 --group 100 --env HOME=\/home\/worker 'toolbelt-worker'/);

  const match = repoCall.remoteCmd.match(/-- sh -eu -c '([\s\S]*)'$/);
  assert.ok(match, `expected sh -eu -c payload in: ${repoCall.remoteCmd}`);
  assert.equal(spawnSync('sh', ['-n'], { input: match[1], encoding: 'utf8' }).status, 0);

  // without --repo, no clone call is made and stdout omits repo:.
  const withoutRepo = runProvisionWithRepoMocks(t);
  assert.equal(withoutRepo.status, 0, withoutRepo.stderr);
  assert.equal(withoutRepo.calls.some(c => c.remoteCmd.includes('git clone --')), false);
  assert.equal(withoutRepo.allCalls.some(c => c.ghArgs), false);
  assert.equal(withRepo.allCalls.some(c => c.ghArgs), false);
  assert.doesNotMatch(withoutRepo.stdout, /^repo:/m);

  // clone/verification failure aborts before t3 project add and pairing.
  const failed = runProvisionWithRepoMocks(t, {
    projectArg: null,
    extraArgs: ['--repo', 'capsudo/toolbelt', '--no-deploy-key'],
    mockRepoFail: true,
  });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /workspace origin does not match/);
  assert.equal(failed.calls.some(c => c.stdin.includes('.ai-memory.toml')), false);
  assert.equal(failed.calls.some(c => c.remoteCmd.includes('t3 project add')), false);
  assert.equal(failed.calls.some(c => c.remoteCmd.includes('t3 auth pairing create')), false);
});

test('provisioning copies only the workstation git identity even without --repo or auth sync', t => {
  const name = "Sam O'Neil $(whoami)";
  const email = 'sam+git@example.invalid';
  const result = runProvisionWithRepoMocks(t, {
    gitConfig: `[user]\n  name = ${name}\n  email = ${email}\n[credential]\n  helper = workstation-only\n`,
  });
  assert.equal(result.status, 0, result.stderr);
  const call = result.calls.find(c => c.remoteCmd.includes('user.name'));
  assert.ok(call, 'expected git identity setup');
  assert.match(call.remoteCmd, /--user 1000 --group 100 --env HOME=\/home\/worker 'demo-worker'/);
  assert.equal(call.stdin, `${name}\n${email}\n`);
  assert.ok(!call.remoteCmd.includes(name) && !call.remoteCmd.includes(email));

  const home = mkdtempSync(join(tmpdir(), 'toolbelt-worker-git-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, '.config'), GIT_CONFIG_NOSYSTEM: '1' };
  const managedConfig = join(home, '.config/git/config');
  mkdirSync(dirname(managedConfig), { recursive: true });
  const settings = '[core]\n  excludesFile = ~/.config/git/ignore\n';
  writeFileSync(managedConfig, settings);
  const script = call.remoteCmd.match(/-- sh -eu -c '([\s\S]*)'$/)[1];
  for (let run = 0; run < 2; run++) {
    execFileSync('sh', ['-eu', '-c', script], { cwd: home, env, input: call.stdin });
  }
  assert.equal(readFileSync(managedConfig, 'utf8'), settings);
  const git = (...args) => execFileSync('git', args, { cwd: home, env, encoding: 'utf8' }).trim();
  assert.equal(git('config', '--get-all', 'user.name'), name);
  assert.equal(git('config', '--get-all', 'user.email'), email);
});

test('provisioning warns and skips an incomplete workstation git identity', t => {
  const result = runProvisionWithRepoMocks(t, { gitConfig: '[user]\n  name = Sam\n' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /warning: .*user\.email/);
  assert.ok(!result.calls.some(c => c.remoteCmd.includes('user.name')));
});

test('worker marker uses the explicit project name without --repo or auth sync and preserves a custom scope', t => {
  const result = runProvisionWithRepoMocks(t, { projectArg: 'demo-app' });
  assert.equal(result.status, 0, result.stderr);
  const call = result.calls.find(c => c.stdin.includes('.ai-memory.toml'));
  assert.ok(call, 'expected marker setup even without --repo');
  assert.match(call.remoteCmd, /incus exec --user 1000 --group 100 .*--cwd '\/demo-app'.*'demo-app'$/);

  const cwd = mkdtempSync(join(tmpdir(), 'toolbelt-marker-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const marker = join(cwd, '.ai-memory.toml');
  assert.equal(call.stdin, readFileSync(join(workerRoot, '../ai-memory/scripts/create-marker.sh'), 'utf8'));
  const run = () => execFileSync('sh', ['-eu', '-s', '--', 'demo-app'], { cwd, input: call.stdin });

  run();
  assert.equal(readFileSync(marker, 'utf8'), 'workspace = "default"\nproject = "demo-app"\n');

  const custom = 'workspace = "other"\nproject = "original"\n';
  writeFileSync(marker, custom);
  run();
  assert.equal(readFileSync(marker, 'utf8'), custom);
});

function createRepoFixture(t) {
  const withRepo = runProvisionWithRepoMocks(t, {
    projectArg: null,
    extraArgs: ['--repo', 'capsudo/toolbelt', '--no-deploy-key'],
  });
  assert.equal(withRepo.status, 0, withRepo.stderr);
  const repoCall = withRepo.calls.find(c => c.remoteCmd.includes('git clone --'));
  const match = repoCall.remoteCmd.match(/-- sh -eu -c '([\s\S]*)'$/);
  assert.ok(match);

  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-repo-script-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  const seed = join(temp, 'seed');
  const bare = join(temp, 'origin.git');
  const workspace = join(temp, 'workspace');
  mkdirSync(seed, { recursive: true });
  mkdirSync(workspace, { recursive: true });

  const gitRun = (cwd, args) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  gitRun(seed, ['init', '-b', 'release']);
  gitRun(seed, ['config', 'user.email', 'test@example.com']);
  gitRun(seed, ['config', 'user.name', 'Test']);
  writeFileSync(join(seed, 'README.md'), 'hello\n');
  gitRun(seed, ['add', 'README.md']);
  gitRun(seed, ['commit', '-m', 'init']);
  gitRun(temp, ['clone', '--bare', seed, bare]);

  const excludes = join(temp, 'global-ignore');
  writeFileSync(excludes, '/.ai-memory.toml\n');
  const runRemoteScript = (targetWorkspace, repoUrl) => {
    const scriptBody = match[1].replace('workspace=/toolbelt', `workspace=${targetWorkspace}`);
    return spawnSync('sh', ['-eu', '-c', scriptBody], {
      env: { ...process.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.excludesFile', GIT_CONFIG_VALUE_0: excludes },
      input: repoCall.stdin.replace('https://github.com/capsudo/toolbelt.git', repoUrl),
      encoding: 'utf8',
    });
  };

  return { temp, bare, seed, workspace, gitRun, runRemoteScript };
}

test('attaching a repository to a marker-only worker tracks the remote default branch and allows retries', t => {
  const { temp, bare, seed, workspace, gitRun, runRemoteScript } = createRepoFixture(t);
  const marker = join(workspace, '.ai-memory.toml');
  const scope = 'workspace = "other"\nproject = "kept"\n';
  writeFileSync(marker, scope);

  const failed = runRemoteScript(workspace, join(temp, 'missing.git'));
  assert.notEqual(failed.status, 0);
  assert.deepEqual(readdirSync(workspace), ['.ai-memory.toml']);

  // an ignored marker must not be overwritten even if the remote tracks one
  writeFileSync(join(seed, '.ai-memory.toml'), 'different scope\n');
  gitRun(seed, ['add', '-f', '.ai-memory.toml']);
  gitRun(seed, ['commit', '-m', 'track marker']);
  const conflict = runRemoteScript(workspace, seed);
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stderr, /\.ai-memory\.toml/);
  assert.deepEqual(readdirSync(workspace), ['.ai-memory.toml']);
  assert.equal(readFileSync(marker, 'utf8'), scope);

  const attached = runRemoteScript(workspace, bare);
  assert.equal(attached.status, 0, attached.stderr);
  assert.equal(readFileSync(marker, 'utf8'), scope);
  assert.equal(readFileSync(join(workspace, 'README.md'), 'utf8'), 'hello\n');
  const git = (...args) => execFileSync('git', args, { cwd: workspace, encoding: 'utf8' }).trim();
  assert.equal(git('branch', '--show-current'), 'release');
  assert.equal(git('rev-parse', '--abbrev-ref', '@{u}'), 'origin/release');
  assert.equal(git('remote', 'get-url', 'origin'), bare);

  writeFileSync(join(workspace, 'README.md'), 'local edits\n');
  const reused = runRemoteScript(workspace, bare);
  assert.equal(reused.status, 0, reused.stderr);
  assert.equal(readFileSync(join(workspace, 'README.md'), 'utf8'), 'local edits\n');
});

test('attaching an empty remote keeps the worker marker and configures origin without a checkout', t => {
  const { temp, workspace, gitRun, runRemoteScript } = createRepoFixture(t);
  const empty = join(temp, 'empty.git');
  gitRun(temp, ['init', '--bare', empty]);
  writeFileSync(join(workspace, '.ai-memory.toml'), 'keep');
  const result = runRemoteScript(workspace, empty);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(workspace).sort(), ['.ai-memory.toml', '.git']);
  assert.equal(execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: workspace, encoding: 'utf8' }).trim(), empty);
});

test('worker-repo.sh remote script clones into empty workspace, verifies origin across URL formats, and rejects mismatches', t => {
  const { temp, bare, workspace, gitRun, runRemoteScript } = createRepoFixture(t);

  // clones into an existing empty workspace directory.
  const first = runRemoteScript(workspace, bare);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(readFileSync(join(workspace, 'README.md'), 'utf8'), 'hello\n');

  // preserves local edits and succeeds when origin matches across HTTPS/SSH/slug/case/.git forms.
  writeFileSync(join(workspace, 'local-note.txt'), 'keep me\n');
  gitRun(workspace, ['remote', 'set-url', 'origin', 'git@github.com:Capsudo/Toolbelt.git']);
  const reuseHttps = runRemoteScript(workspace, 'https://github.com/capsudo/toolbelt.git');
  assert.equal(reuseHttps.status, 0, reuseHttps.stderr);
  const reuseSsh = runRemoteScript(workspace, 'ssh://git@github.com:22/capsudo/toolbelt/');
  assert.equal(reuseSsh.status, 0, reuseSsh.stderr);
  assert.equal(readFileSync(join(workspace, 'local-note.txt'), 'utf8'), 'keep me\n');

  // rejects a mismatched repository origin.
  const mismatch = runRemoteScript(workspace, 'https://github.com/capsudo/other-repo.git');
  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /workspace origin does not match requested --repo/);

  // rejects a non-empty non-git directory.
  const nonEmpty = join(temp, 'non-empty');
  mkdirSync(nonEmpty, { recursive: true });
  writeFileSync(join(nonEmpty, 'stray.txt'), 'data\n');
  writeFileSync(join(nonEmpty, '.ai-memory.toml'), 'keep');
  const refused = runRemoteScript(nonEmpty, bare);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /is not empty and not a git repository; refusing to clone/);
});

test('provisioning uploads only the worker public key to the requested github repository before cloning', t => {
  const result = runProvisionWithRepoMocks(t, {
    projectArg: null,
    extraArgs: ['--repo', 'capsudo/toolbelt'],
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^repo: git@github\.com:capsudo\/toolbelt\.git$/m);

  const keyIndex = result.allCalls.findIndex(c => c.stdin.startsWith('prepare-key\n'));
  const addIndex = result.allCalls.findIndex(c => c.ghArgs?.includes('add'));
  const cloneIndex = result.allCalls.findIndex(c => c.stdin.startsWith('clone\n'));
  assert.ok(keyIndex >= 0 && addIndex > keyIndex && cloneIndex > addIndex);
  assert.deepEqual(result.allCalls[0].ghArgs, ['api', '--hostname', 'github.com', 'repos/capsudo/toolbelt']);
  assert.deepEqual(result.allCalls.find(c => c.ghArgs?.includes('--paginate')).ghArgs,
    ['api', '--hostname', 'github.com', '--paginate', 'repos/capsudo/toolbelt/keys']);
  assert.match(result.allCalls[keyIndex].remoteCmd, /incus exec --user 1000 --group 100 --env HOME=\/home\/worker 'toolbelt-worker'/);
  assert.deepEqual(result.allCalls[addIndex], {
    ghArgs: ['repo', 'deploy-key', 'add', '-', '--repo', 'github.com/capsudo/toolbelt', '--allow-write', '--title', 'toolbelt-worker'],
    stdin: `${workerPublicKey}\n`,
  });
  assert.match(result.allCalls[cloneIndex].stdin, /git@github\.com:capsudo\/toolbelt\.git/);
});

test('provisioning reuses a matching write key and requires approval to replace a read-only key', t => {
  const extraArgs = ['--repo', 'capsudo/toolbelt'];
  for (const readOnly of [false, true]) {
    const result = runProvisionWithRepoMocks(t, {
      extraArgs,
      deployKeys: [{ id: 42, key: `${workerPublicKey} saved-comment`, read_only: readOnly, title: 'renamed key' }],
    });
    assert.equal(result.status, readOnly ? 1 : 0, result.stderr);
    assert.equal(result.allCalls.some(c => c.ghArgs?.includes('add')), false);
    assert.equal(result.calls.some(c => c.stdin.startsWith('clone\n')), !readOnly);
    if (readOnly) {
      assert.match(result.stderr, /--replace-read-only-key 42/);
      assert.equal(result.allCalls.some(c => c.ghArgs?.includes('delete')), false);
    }
  }
});

test('github login and repository admin access are checked before any hub connection', t => {
  for (const options of [{ mockAuthFail: true }, { repoInfo: {} }, { repoInfo: { permissions: { admin: false } } }]) {
    const result = runProvisionWithRepoMocks(t, { ...options, extraArgs: ['--repo', 'capsudo/toolbelt'] });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /capsudo\/toolbelt.*admin|admin.*capsudo\/toolbelt/);
    assert.deepEqual(result.allCalls.map(c => c.ghArgs), [['api', '--hostname', 'github.com', 'repos/capsudo/toolbelt']]);
  }
});

const approvedArgs = ['--repo', 'capsudo/toolbelt', '--replace-read-only-key', '42'];
const readOnlyKey = { id: 42, key: `${workerPublicKey} comment`, read_only: true, title: 'renamed' };

test('replacement approval requires a positive key ID and github deploy-key setup, even for an offline plan', t => {
  for (const args of [approvedArgs.slice(0, -1), [...approvedArgs.slice(0, -1), '0'], [...approvedArgs, '--no-deploy-key'],
    ['--replace-read-only-key', '42'], ['--repo', 'https://example.com/o/r', '--replace-read-only-key', '42']]) {
    const result = runProvisionWithRepoMocks(t, { extraArgs: [...args, '--print-plan'] });
    assert.notEqual(result.status, 0);
    assert.deepEqual(result.allCalls, []);
  }
  const plan = runProvisionWithRepoMocks(t, { extraArgs: [...approvedArgs, '--print-plan'] });
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /^replace_read_only_key=42$/m);
  assert.deepEqual(plan.allCalls, []);
});

test('only the approved matching read-only key is deleted and registered for write before cloning', t => {
  const other = { id: 5, title: 'demo-worker', key: 'ssh-ed25519 other', read_only: true };
  const result = runProvisionWithRepoMocks(t, { extraArgs: approvedArgs, keyPages: [[other], [readOnlyKey]] });
  assert.equal(result.status, 0, result.stderr);
  const changes = result.allCalls.filter(c => c.ghArgs?.[0] === 'repo');
  assert.deepEqual(changes, [
    { ghArgs: ['repo', 'deploy-key', 'delete', '42', '--repo', 'github.com/capsudo/toolbelt'], stdin: '' },
    { ghArgs: ['repo', 'deploy-key', 'add', '-', '--repo', 'github.com/capsudo/toolbelt', '--allow-write', '--title', 'demo-worker'], stdin: `${workerPublicKey}\n` },
  ]);
  assert.ok(result.allCalls.findIndex(c => c.stdin.startsWith('clone\n')) > result.allCalls.indexOf(changes[1]));
});

test('stale, ambiguous or malformed replacement approvals cannot change deploy keys', t => {
  for (const deployKeys of [[], [{ ...readOnlyKey, id: 43 }], [{ ...readOnlyKey, key: 'ssh-ed25519 other' }],
    [readOnlyKey, readOnlyKey], [{ ...readOnlyKey, read_only: null }]]) {
    const result = runProvisionWithRepoMocks(t, { extraArgs: approvedArgs, deployKeys });
    assert.notEqual(result.status, 0);
    assert.equal(result.allCalls.some(c => c.ghArgs?.[0] === 'repo'), false);
    assert.equal(result.calls.some(c => c.stdin.startsWith('clone\n')), false);
  }
});

test('failed replacement stops before cloning without retrying either github change', t => {
  for (const mockDeleteFail of [true, false]) {
    const result = runProvisionWithRepoMocks(t, {
      extraArgs: approvedArgs, deployKeys: [readOnlyKey], mockDeleteFail, mockAddFail: true,
    });
    assert.notEqual(result.status, 0);
    assert.deepEqual(result.allCalls.filter(c => c.ghArgs?.[0] === 'repo').map(c => c.ghArgs[2]),
      mockDeleteFail ? ['delete'] : ['delete', 'add']);
    assert.equal(result.calls.some(c => c.stdin.startsWith('clone\n')), false);
    if (!mockDeleteFail) {
      assert.match(result.stderr, /removed.*42/i);
    }
  }
});

test('provisioning does not clone or pair after a failed deploy-key upload', t => {
  const result = runProvisionWithRepoMocks(t, {
    extraArgs: ['--repo', 'capsudo/toolbelt'],
    mockAddFail: true,
  });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /HTTP 403/);
  assert.equal(result.allCalls.filter(c => c.ghArgs?.includes('add')).length, 1);
  assert.equal(result.calls.some(c => c.stdin.startsWith('clone\n') || c.remoteCmd.includes('t3 auth pairing create')), false);
});

test('a non-github SSH repository uses the supplied URL without running gh', t => {
  const url = 'ssh://git@example.com:2222/group/project.git';
  const result = runProvisionWithRepoMocks(t, { extraArgs: ['--repo', url] });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.allCalls.some(c => c.ghArgs), false);
  assert.ok(result.calls.some(c => c.stdin.includes(url) && c.remoteCmd.includes('git clone --')));
});

test('the worker reuses its private key and configures the same SSH identity in linked worktrees', t => {
  const result = runProvisionWithRepoMocks(t, { projectArg: null, extraArgs: ['--repo', 'capsudo/toolbelt'] });
  assert.equal(result.status, 0, result.stderr);
  const prepareCall = result.calls.find(c => c.stdin.startsWith('prepare-key\n'));
  const cloneCall = result.calls.find(c => c.stdin.startsWith('clone\n'));

  const home = mkdtempSync(join(tmpdir(), 'toolbelt-deploy-key-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const workspace = join(home, 'checkout');
  const worktree = join(home, 'worktree');
  const keyDir = join(home, '.ssh/toolbelt-github-deploy/capsudo/toolbelt');
  const keyFile = join(keyDir, 'id_ed25519');
  const binDir = join(home, 'bin');
  const sshLog = join(home, 'git-ssh-args');
  writeExecutable(join(binDir, 'ssh'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$MOCK_SSH_LOG"\nexec git upload-pack "$MOCK_GIT_ORIGIN"\n');

  const env = { ...process.env, HOME: home, PATH: `${binDir}:${process.env.PATH}`, MOCK_GIT_ORIGIN: workspace, MOCK_SSH_LOG: sshLog };
  const git = (...args) => execFileSync('git', ['-C', workspace, ...args], { encoding: 'utf8', env, stdio: 'pipe' }).trim();
  const runRemote = (call, target = workspace) => spawnSync('sh', ['-eu', '-c', call.remoteCmd.match(/-- sh -eu -c '([^']*)'$/)[1]
    .replace('workspace=/toolbelt', `workspace="${target}"`)], { env, input: call.stdin, encoding: 'utf8' });

  mkdirSync(workspace);
  git('init', '-b', 'main');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'init');
  git('remote', 'add', 'origin', 'https://github.com/capsudo/other.git');

  const mismatch = runRemote(prepareCall);
  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /workspace origin does not match/);
  assert.throws(() => statSync(keyDir), { code: 'ENOENT' });

  git('remote', 'set-url', 'origin', 'https://github.com/capsudo/toolbelt.git');
  const first = runRemote(prepareCall);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /^ssh-ed25519 /);
  assert.equal(statSync(keyFile).mode & 0o777, 0o600);
  assert.match(readFileSync(join(keyDir, 'known_hosts'), 'utf8'), /^github\.com ssh-ed25519 /);
  assert.equal(git('remote', 'get-url', 'origin'), 'https://github.com/capsudo/toolbelt.git');

  const reuse = runRemote(prepareCall);
  assert.equal(reuse.status, 0, reuse.stderr);
  assert.equal(reuse.stdout, first.stdout);

  const updated = runRemote(cloneCall);
  assert.equal(updated.status, 0, updated.stderr);
  assert.equal(git('remote', 'get-url', '--push', 'origin'), 'git@github.com:capsudo/toolbelt.git');
  assert.equal(runRemote(prepareCall).status, 0);
  git('worktree', 'add', '--detach', worktree);
  const sshCommand = git('-C', worktree, 'config', '--local', 'core.sshCommand');
  assert.match(sshCommand, /StrictHostKeyChecking=yes/);
  assert.ok(sshCommand.includes(`-i "${keyFile}"`));

  const marked = join(home, 'marked');
  mkdirSync(marked);
  writeFileSync(join(marked, '.ai-memory.toml'), 'keep');
  const prepared = runRemote(prepareCall, marked);
  assert.equal(prepared.status, 0, prepared.stderr);
  assert.equal(prepared.stdout, first.stdout);
  assert.deepEqual(readdirSync(marked), ['.ai-memory.toml']);
  const attached = runRemote(cloneCall, marked);
  assert.equal(attached.status, 0, attached.stderr);
  assert.equal(git('-C', marked, 'config', '--local', 'core.sshCommand'), sshCommand);
  assert.equal(git('-C', marked, 'rev-parse', 'HEAD'), git('rev-parse', 'HEAD'));
  assert.equal(readFileSync(join(marked, '.ai-memory.toml'), 'utf8'), 'keep');

  const freshCheckout = join(home, 'fresh-checkout');
  const cloned = runRemote(cloneCall, freshCheckout);
  assert.equal(cloned.status, 0, cloned.stderr);
  assert.equal(git('-C', freshCheckout, 'remote', 'get-url', 'origin'), 'git@github.com:capsudo/toolbelt.git');
  assert.equal(git('-C', freshCheckout, 'config', '--local', 'core.sshCommand'), sshCommand);
  const sshArgs = readFileSync(sshLog, 'utf8').trim().split('\n');
  assert.equal(sshArgs[sshArgs.indexOf('-i') + 1], keyFile);
  assert.ok(sshArgs.includes('git@github.com'));
});

test('attach preserves codesync and refuses a remote that tracks any part of it', t => {
  const { bare, seed, workspace, gitRun, runRemoteScript } = createRepoFixture(t);
  writeFileSync(join(workspace, '.ai-memory.toml'), 'keep');
  const folder = join(workspace, 'codesync');
  symlinkSync(seed, folder);
  assert.notEqual(runRemoteScript(workspace, bare).status, 0);
  rmSync(folder);
  mkdirSync(folder);
  writeFileSync(join(folder, 'notes'), 'private');

  mkdirSync(join(seed, 'codesync'));
  writeFileSync(join(seed, 'codesync/other'), 'tracked');
  gitRun(seed, ['add', '-f', 'codesync']);
  gitRun(seed, ['commit', '-m', 'track codesync']);
  const conflict = runRemoteScript(workspace, seed);
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stderr, /codesync/);
  assert.deepEqual(readdirSync(folder), ['notes']);

  const attached = runRemoteScript(workspace, bare);
  assert.equal(attached.status, 0, attached.stderr);
  assert.equal(readFileSync(join(folder, 'notes'), 'utf8'), 'private');
});
