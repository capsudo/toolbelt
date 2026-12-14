import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const workerRoot = fileURLToPath(new URL('..', import.meta.url));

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

  writeFileSync(join(homeDir, '.ssh', 'id_ed25519.pub'), 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKey test@workstation\n');

  writeExecutable(join(binDir, 'ssh'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const usesDevNull = args.includes('-n');
const stdin = usesDevNull ? '' : fs.readFileSync(0, 'utf8');
const remoteCmd = args[args.length - 1] || '';
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ args, remoteCmd, stdin }) + '\\n');

if (remoteCmd.includes("incus info '")) {
  process.stdout.write('yes\\n');
} else if (remoteCmd.includes("incus list '") && remoteCmd.includes('-c s --format csv')) {
  process.stdout.write('RUNNING\\n');
} else if (remoteCmd.includes('tailscale status --json')) {
  process.stdout.write(JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'toolbelt-worker.tailnet.ts.net.' } }) + '\\n');
} else if (remoteCmd.includes('t3 auth pairing create')) {
  process.stdout.write(JSON.stringify({ pairUrl: 'https://toolbelt-worker.tailnet.ts.net/pair?token=demo-pair' }) + '\\n');
} else if (remoteCmd.includes('/etc/machine-info') || remoteCmd.includes('worktreesDirectory')) {
  process.stdout.write('no\\n');
} else if (remoteCmd.includes('git clone --') && process.env.MOCK_REPO_FAIL === '1') {
  process.stderr.write('workspace origin does not match requested --repo\\n');
  process.exit(1);
} else if (remoteCmd.includes('t3 project add')) {
  process.stdout.write('Added project mock-id at /toolbelt.\\n');
}
`);

  writeExecutable(join(binDir, 'curl'), `#!${process.execPath}
process.stdout.write('{"label":"toolbelt-worker"}\\n');
`);

  const env = {
    ...process.env,
    HOME: homeDir,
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
      '--no-sync-auth',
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

test('worker-repo.sh normalizes --repo slugs and URLs, derives project names, and rejects invalid values', () => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.HUB_HOST;
  const script = join(workerRoot, 'provision-worker.sh');
  const plan = (...args) => execFileSync('bash', [script, '--host', 'hub-host', ...args, '--print-plan'], { encoding: 'utf8', env: cleanEnv });

  // github slug derives project name and expands to HTTPS clone URL.
  const fromSlug = plan('--repo', 'capsudo/toolbelt');
  assert.match(fromSlug, /^project=toolbelt$/m);
  assert.match(fromSlug, /^container=toolbelt-worker$/m);
  assert.match(fromSlug, /^repo=https:\/\/github\.com\/capsudo\/toolbelt\.git$/m);

  // explicit project name overrides the derived slug.
  const withExplicitProject = plan('custom-proj', '--repo', 'capsudo/toolbelt.git/');
  assert.match(withExplicitProject, /^project=custom-proj$/m);
  assert.match(withExplicitProject, /^container=custom-proj-worker$/m);
  assert.match(withExplicitProject, /^repo=https:\/\/github\.com\/capsudo\/toolbelt\.git$/m);

  // HTTPS URL normalizes uppercase and punctuation when deriving the project slug and trims trailing slash.
  const fromHttps = plan('--repo', 'https://github.com/Capsudo/My_Cool.App.git/');
  assert.match(fromHttps, /^project=my-cool-app$/m);
  assert.match(fromHttps, /^container=my-cool-app-worker$/m);
  assert.match(fromHttps, /^repo=https:\/\/github\.com\/Capsudo\/My_Cool\.App\.git$/m);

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
    extraArgs: ['--repo', 'capsudo/toolbelt'],
  });
  assert.equal(withRepo.status, 0, withRepo.stderr);
  assert.match(withRepo.stdout, /^container: toolbelt-worker$/m);
  assert.match(withRepo.stdout, /^repo: https:\/\/github\.com\/capsudo\/toolbelt\.git$/m);

  const repoCallIndex = withRepo.calls.findIndex(c => c.remoteCmd.includes('git clone --'));
  const addCallIndex = withRepo.calls.findIndex(c => c.remoteCmd.includes('t3 project add'));
  assert.ok(repoCallIndex >= 0, 'expected SSH call cloning or verifying --repo');
  assert.ok(addCallIndex > repoCallIndex, 'expected --repo clone before t3 project add');

  const repoCall = withRepo.calls[repoCallIndex];
  assert.equal(repoCall.stdin, 'https://github.com/capsudo/toolbelt.git\n');
  assert.match(repoCall.remoteCmd, /incus exec --user 1000 --group 100 --env HOME=\/home\/worker 'toolbelt-worker'/);

  const match = repoCall.remoteCmd.match(/-- sh -eu -c '([\s\S]*)'$/);
  assert.ok(match, `expected sh -eu -c payload in: ${repoCall.remoteCmd}`);
  assert.equal(spawnSync('sh', ['-n'], { input: match[1], encoding: 'utf8' }).status, 0);

  // without --repo, no clone call is made and stdout omits repo:.
  const withoutRepo = runProvisionWithRepoMocks(t);
  assert.equal(withoutRepo.status, 0, withoutRepo.stderr);
  assert.equal(withoutRepo.calls.some(c => c.remoteCmd.includes('git clone --')), false);
  assert.doesNotMatch(withoutRepo.stdout, /^repo:/m);

  // clone/verification failure aborts before t3 project add and pairing.
  const failed = runProvisionWithRepoMocks(t, {
    projectArg: null,
    extraArgs: ['--repo', 'capsudo/toolbelt'],
    mockRepoFail: true,
  });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /workspace origin does not match/);
  assert.equal(failed.calls.some(c => c.remoteCmd.includes('t3 project add')), false);
  assert.equal(failed.calls.some(c => c.remoteCmd.includes('t3 auth pairing create')), false);
});

test('worker-repo.sh remote script clones into empty workspace, verifies origin across URL formats, and rejects mismatches', t => {
  const withRepo = runProvisionWithRepoMocks(t, {
    projectArg: null,
    extraArgs: ['--repo', 'capsudo/toolbelt'],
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
  gitRun(seed, ['init', '-b', 'main']);
  gitRun(seed, ['config', 'user.email', 'test@example.com']);
  gitRun(seed, ['config', 'user.name', 'Test']);
  writeFileSync(join(seed, 'README.md'), 'hello\n');
  gitRun(seed, ['add', 'README.md']);
  gitRun(seed, ['commit', '-m', 'init']);
  gitRun(temp, ['clone', '--bare', seed, bare]);

  const runRemoteScript = (targetWorkspace, repoUrl) => {
    const scriptBody = match[1].replace('workspace=/toolbelt', `workspace=${targetWorkspace}`);
    return spawnSync('sh', ['-eu', '-c', scriptBody], {
      input: `${repoUrl}\n`,
      encoding: 'utf8',
    });
  };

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
  const refused = runRemoteScript(nonEmpty, bare);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /is not empty and not a git repository; refusing to clone/);
});
