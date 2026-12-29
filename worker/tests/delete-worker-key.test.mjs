import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../delete-worker.sh', import.meta.url));

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'delete-worker-key-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const keyRoot = join(home, 'worker/.ssh/toolbelt-github-deploy');
  const keyDir = join(keyRoot, 'owner/example.test');
  mkdirSync(keyDir, { recursive: true });
  const key = join(keyDir, 'id_ed25519');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key]);
  chmodSync(key, 0o600);
  const publicKey = readFileSync(`${key}.pub`, 'utf8').split(' ').slice(0, 2).join(' ');
  rmSync(`${key}.pub`);
  const match = { id: 82, title: 'renamed', key: `${publicKey} comment` };
  const other = { id: 81, title: 'demo-worker', key: 'ssh-ed25519 different' };
  const log = join(home, 'calls');
  writeFileSync(log, '');
  writeFileSync(join(home, 'ssh'), `#!/bin/bash
set -eu
[[ $1 == hub ]]
if [[ $FAIL == banner ]]; then echo 'original none'; fi
shift
exec bash -c "$*"
`, { mode: 0o755 });
  writeFileSync(join(home, 'incus'), `#!/bin/bash
set -eu
case "$1" in
  list)
    uuid=original
    if [[ -f $HOME/replaced ]]; then uuid=replacement; fi
    printf '[{"name":"demo-worker","type":"container","profiles":["worker"],"config":{"volatile.uuid":"%s"}}]' "$uuid" ;;
  exec)
    echo inspect >> "$HOME/calls"
    while [[ $1 != -- ]]; do shift; done
    shift
    export HOME="$HOME/worker"
    exec "$@" ;;
  delete) echo "$*" >> "$HOME/calls" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
  writeFileSync(join(home, 'gh'), `#!/bin/bash
set -eu
echo "$*" >> "$HOME/calls"
case "$1" in
  api) cat "$HOME/pages"; [[ $FAIL != list ]] ;;
  repo)
    if [[ $FAIL == replace ]]; then touch "$HOME/replaced"; fi
    [[ $FAIL != delete ]] ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
  function run({ pages = [[other], [match]], fail = '', options = [] } = {}) {
    writeFileSync(log, '');
    writeFileSync(join(home, 'pages'), pages.map(page => JSON.stringify(page)).join('\n'));
    const result = spawnSync(script, ['demo', '--host', 'hub', '--confirm', 'demo-worker', '--no-ai-memory', '--no-tailscale', ...options], {
      cwd: home, encoding: 'utf8', env: { HOME: home, PATH: `${home}:${process.env.PATH}`, FAIL: fail },
    });
    const calls = readFileSync(log, 'utf8').trim().split('\n');
    assert.doesNotMatch(result.stdout + result.stderr + calls.join('\n'), /PRIVATE KEY/);
    return { ...result, calls };
  }
  return { run, match, other, keyRoot, key };
}

const lookup = 'api --hostname github.com --paginate repos/owner/example.test/keys';
const revoke = 'repo deploy-key delete 82 --repo github.com/owner/example.test';

test('delete-worker matches the derived public key across pages, not the title, before deleting incus', t => {
  const { run } = fixture(t);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, ['inspect', lookup, revoke, 'delete --force demo-worker']);
  assert.deepEqual(result.stderr.match(/\[\d+\/\d+\]/g), ['[1/4]', '[2/4]', '[3/4]', '[4/4]']);
});

test('delete-worker never revokes a different key with the same title on retry', t => {
  const { run, other } = fixture(t);
  const result = run({ pages: [[other]] });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, ['inspect', lookup, 'delete --force demo-worker']);
  assert.match(result.stdout, /no matching deploy key/i);
});

test('delete-worker refuses ambiguous or failed github lookups and stops on failed revocation', t => {
  const { run, match } = fixture(t);
  for (const options of [{ fail: 'list' }, { pages: [] }, { pages: [[match, match]] }, { pages: [[{ ...match, id: null }]] }]) {
    const result = run(options);
    assert.notEqual(result.status, 0);
    assert.deepEqual(result.calls, ['inspect', lookup]);
  }
  const failed = run({ fail: 'delete' });
  assert.notEqual(failed.status, 0);
  assert.deepEqual(failed.stderr.match(/\[\d+\/\d+\]/g), ['[1/4]', '[2/4]']);
  assert.deepEqual(failed.calls, ['inspect', lookup, revoke]);
});

test('delete-worker refuses a replacement container after github revocation', t => {
  const { run } = fixture(t);
  const result = run({ fail: 'replace' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /UUID changed/);
  assert.deepEqual(result.calls, ['inspect', lookup, revoke]);
});

test('delete-worker accepts an explicit skip, but not a broken or ambiguous managed key', t => {
  const { run, key, keyRoot } = fixture(t);
  const skipped = run({ options: ['--no-deploy-key'] });
  assert.equal(skipped.status, 0, skipped.stderr);
  assert.deepEqual(skipped.stderr.match(/\[\d+\/\d+\]/g), ['[1/4]', '[2/4]', '[3/4]', '[4/4]']);
  assert.equal(skipped.stderr.match(/Skipped \(--no-deploy-key\)/g)?.length, 2);
  assert.deepEqual(skipped.calls, ['delete --force demo-worker']);
  mkdirSync(join(keyRoot, 'owner/second'));
  writeFileSync(join(keyRoot, 'owner/second/id_ed25519'), readFileSync(key), { mode: 0o600 });
  const ambiguous = run();
  assert.notEqual(ambiguous.status, 0);
  assert.deepEqual(ambiguous.calls, ['inspect']);
  rmSync(join(keyRoot, 'owner/second'), { recursive: true });
  writeFileSync(key, 'invalid key');
  const broken = run();
  assert.notEqual(broken.status, 0);
  assert.deepEqual(broken.calls, ['inspect']);
});

test('delete-worker rejects extra SSH output instead of treating it as a missing key', t => {
  const { run } = fixture(t);
  const result = run({ fail: 'banner' });
  assert.notEqual(result.status, 0);
  assert.deepEqual(result.calls, ['inspect']);
});
