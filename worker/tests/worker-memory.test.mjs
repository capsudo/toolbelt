import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const credentials = '/admin/api-credentials';
const root = 'fake-root-token';
const token = id => 'aim_' + String(id).padStart(43, 'x');

async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'worker-memory-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const config = join(home, '.config/toolbelt/ai-memory.json');
  mkdirSync(join(home, '.config/toolbelt'), { recursive: true });
  const rows = [];
  const posts = [];
  const requests = [];
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, `Bearer ${root}`);
    requests.push(req.url);
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.method === 'GET') {
      assert.equal(req.url, credentials);
      res.end(JSON.stringify({ credentials: rows }));
    } else {
      posts.push(req.url);
      if (server.failPost) {
        res.writeHead(307, { location: '/unsafe' }).end(root);
      } else if (req.url === credentials) {
        const { username, label } = JSON.parse(body);
        assert.equal(username, 'cap');
        const id = String(rows.length + 1);
        const credential = { id, label, user_id: 'cap-id', preview: `…${token(id).slice(-4)}` };
        rows.push(credential);
        res.end(JSON.stringify({ credential, token: token(id) }));
      } else {
        const credential = rows.find(row => req.url === `${credentials}/${row.id}/revoke`);
        assert.ok(credential);
        credential.revoked_at = Date.now();
        res.end(JSON.stringify({ credential }));
      }
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  writeFileSync(config, JSON.stringify({ serverUrl: `http://127.0.0.1:${server.address().port}`, rootToken: root }), { mode: 0o600 });

  // execute the actual worker shell payload in a separate home per simulated instance
  writeFileSync(join(home, 'incus'), `#!/bin/bash
set -eu
printf '%s\\n' "$*" >> "$HOME/args"
test "$1" = exec
while [[ "$2" != -- ]]; do shift; done
export HOME="$HOME/$1"
mkdir -p "$HOME"
shift 2
if [[ -n "$FAIL_INSTALL" && ! -t 0 ]]; then
  if read -r secret; then echo "$secret" >&2; exit 1; fi
fi
exec "$@"
`, { mode: 0o755 });
  const file = (name = 'demo') => join(home, `${name}-worker/.local/share/ai-memory/auth-token`);
  async function run(action = 'ensure', name = 'demo', failInstall = false) {
    const source = readFileSync(new URL('../worker-memory.py', import.meta.url));
    const child = spawn('python3', ['-I', '-', action, `${name}-worker`], {
      env: { HOME: home, PATH: `${home}:${process.env.PATH}`, FAIL_INSTALL: failInstall ? '1' : '' },
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
    child.stdin.end(source);
    const [status] = await once(child, 'close');
    const args = existsSync(join(home, 'args')) ? readFileSync(join(home, 'args'), 'utf8') : '';
    assert.doesNotMatch(output + args, /fake-root-token|aim_x+/);
    return { status, output };
  }
  return { home, config, file, rows, requests, posts, server, run };
}

test('reuse each worker token and revoke only the recorded token without calling incus', async t => {
  const { home, file, rows, posts, run } = await fixture(t);
  for (const name of ['demo', 'other', 'demo']) {
    const result = await run('ensure', name);
    assert.equal(result.status, 0, result.output);
  }
  assert.deepEqual(rows.map(row => row.label), ['demo-worker', 'other-worker']);
  assert.equal(readFileSync(file(), 'utf8').trim(), token(1));
  assert.equal(statSync(file()).mode & 0o777, 0o600);
  assert.equal(readFileSync(file('other'), 'utf8').trim(), token(2));
  rows.push({ ...rows[0], id: 'foreign' });
  const before = readFileSync(join(home, 'args'), 'utf8');
  const result = await run('revoke');
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(posts, [credentials, credentials, `${credentials}/1/revoke`]);
  assert.equal(readFileSync(join(home, 'args'), 'utf8'), before);
  assert.equal(existsSync(join(home, '.local/share/toolbelt/ai-memory/demo-worker.json')), false);
});

test('reject insecure hub config, unrecognized tokens and existing active labels without issuing keys', async t => {
  const { config, file, rows, requests, posts, run } = await fixture(t);
  chmodSync(config, 0o644);
  assert.notEqual((await run()).status, 0);
  assert.equal(requests.length, 0);
  chmodSync(config, 0o600);
  mkdirSync(join(file(), '..'), { recursive: true });
  writeFileSync(file(), 'existing', { mode: 0o600 });
  assert.notEqual((await run()).status, 0);
  assert.equal(readFileSync(file(), 'utf8'), 'existing');
  rows.push({ label: 'other-worker', id: 'existing', revoked_at: null });
  assert.notEqual((await run('ensure', 'other')).status, 0);
  assert.deepEqual(posts, []);
});

test('failed install revokes the new key; failed revocation keeps the hub record', async t => {
  const { home, file, posts, server, run } = await fixture(t);
  assert.notEqual((await run('ensure', 'demo', true)).status, 0);
  assert.deepEqual(posts, [credentials, `${credentials}/1/revoke`]);
  assert.equal(existsSync(file()), false);
  assert.equal((await run()).status, 0);
  server.failPost = true;
  assert.notEqual((await run('revoke')).status, 0);
  assert.deepEqual(posts.slice(2), [credentials, `${credentials}/2/revoke`]);
  assert.ok(existsSync(join(home, '.local/share/toolbelt/ai-memory/demo-worker.json')));
});

test('do not replace changed, rotated or revoked credentials on rerun', async t => {
  const { file, rows, posts, run } = await fixture(t);
  assert.equal((await run()).status, 0);
  writeFileSync(file(), token(2) + '\n');
  assert.notEqual((await run()).status, 0);
  assert.equal(readFileSync(file(), 'utf8').trim(), token(2));
  writeFileSync(file(), token(1) + '\n');
  const preview = rows[0].preview;
  rows[0].preview = '…zzzz';
  assert.notEqual((await run()).status, 0);
  rows[0].preview = preview;
  rows[0].revoked_at = Date.now();
  assert.notEqual((await run()).status, 0);
  assert.deepEqual(posts, [credentials]);
});

test('require the configured HTTP hostname and ai-memory server tag on the same tailscale peer', async t => {
  const { home, config, requests, run } = await fixture(t);
  writeFileSync(config, JSON.stringify({ serverUrl: 'http://memory.example.ts.net:49374', rootToken: root }));
  const peers = {
    first: { DNSName: 'memory.example.ts.net.', Tags: ['tag:worker'], TailscaleIPs: ['100.67.0.1'] },
    second: { DNSName: 'other.example.ts.net.', Tags: ['tag:ai-memory-server'], TailscaleIPs: ['100.67.0.2'] },
  };
  writeFileSync(join(home, 'tailscale'), `#!/bin/sh\necho '${JSON.stringify({ Peer: peers })}'\n`, { mode: 0o755 });
  const result = await run();
  assert.notEqual(result.status, 0);
  assert.match(result.output, /tag:ai-memory-server/);
  assert.deepEqual(requests, []);
});

async function deletionFixture(t, { provision = true } = {}) {
  const { home, run, posts, server, config } = await fixture(t);
  if (provision) {
    const result = await run();
    assert.equal(result.status, 0, result.output);
  }
  const instance = { name: 'demo-worker', type: 'container', profiles: ['worker', 'worker-docker'], config: { 'volatile.uuid': 'first' } };
  const inventory = join(home, 'inventory');
  writeFileSync(inventory, JSON.stringify([instance]));
  const record = join(home, '.local/share/toolbelt/ai-memory/demo-worker.json');
  const sshConfig = join(home, 'hub config');
  writeFileSync(sshConfig, '');
  writeFileSync(join(home, 'ssh'), `#!/bin/bash
set -eu
[[ $1 == -F && $2 == "$HOME/hub config" && $3 == hub ]]
shift 3
exec bash -c "$*"
`, { mode: 0o755 });
  writeFileSync(join(home, 'incus'), `#!/bin/bash
set -eu
case "$1" in
  list) cat "$HOME/inventory" ;;
  exec)
    while [[ $1 != -- ]]; do shift; done
    shift
    export HOME="$HOME/demo-worker"
    exec "$@" ;;
  stop)
    [[ $* == 'stop demo-worker' ]]
    touch "$HOME/stopped" ;;
  delete)
    if [[ $* == 'delete demo-worker' ]]; then
      test -f "$HOME/stopped"
    else
      [[ $* == 'delete --force demo-worker' ]]
    fi
    test ! -f "$HOME/.local/share/toolbelt/ai-memory/demo-worker.json"
    touch "$HOME/deleted" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
  const script = fileURLToPath(new URL('../delete-worker.sh', import.meta.url));
  const remove = (...options) => promisify(execFile)('bash', [script, 'demo', '--host', 'hub', '--confirm', 'demo-worker', '--no-tailscale', ...options], {
    cwd: home, env: { HOME: home, PATH: `${home}:${process.env.PATH}`, SSH_CONFIG: sshConfig },
  });
  return { home, instance, inventory, remove, posts, server, record, config, deleted: () => existsSync(join(home, 'deleted')) };
}

test('delete-worker revokes the recorded token before deleting the exact worker', async t => {
  const { remove, posts, deleted } = await deletionFixture(t);
  const { stdout } = await remove();
  assert.match(stdout, /Revoked .*demo-worker[\s\S]*Deleted demo-worker/);
  assert.deepEqual(posts, [credentials, `${credentials}/1/revoke`]);
  assert.equal(deleted(), true);
});

test('delete-worker refuses similar names, VMs and unrelated profiles before revocation', async t => {
  const { remove, inventory, instance, posts, deleted } = await deletionFixture(t);
  for (const change of [{ name: 'demo-worker-extra' }, { type: 'virtual-machine' }, { profiles: ['worker-docker'] }]) {
    writeFileSync(inventory, JSON.stringify([{ ...instance, ...change }]));
    await assert.rejects(remove(), /worker profile/);
  }
  assert.deepEqual(posts, [credentials]);
  assert.equal(deleted(), false);
});

test('delete-worker never skips a recorded credential or deletes after failed revocation', async t => {
  const { remove, server, posts, record, deleted } = await deletionFixture(t);
  await assert.rejects(remove('--no-ai-memory'), /credential record/);
  server.failPost = true;
  await assert.rejects(remove(), /HTTP 307/);
  assert.deepEqual(posts, [credentials, `${credentials}/1/revoke`]);
  assert.ok(existsSync(record));
  assert.equal(deleted(), false);
});

test('delete-worker stops if the container was replaced during revocation', async t => {
  const { remove, instance, inventory, server, deleted } = await deletionFixture(t);
  server.once('request', () => {
    instance.config['volatile.uuid'] = 'replacement';
    writeFileSync(inventory, JSON.stringify([instance]));
  });
  await assert.rejects(remove(), /changed/);
  assert.equal(deleted(), false);
});

test('delete-worker requires an explicit exception for workers created without ai-memory', async t => {
  const { remove, config, posts, deleted } = await deletionFixture(t, { provision: false });
  await assert.rejects(remove(), /no hub credential record/);
  assert.equal(deleted(), false);
  rmSync(config);
  await remove('--no-ai-memory');
  assert.equal(deleted(), true);
  assert.deepEqual(posts, []);
});

test('delete removes only the revoked worker token from a persistent home so recreation can issue another', async t => {
  const { home, instance, inventory, remove, deleted } = await deletionFixture(t);
  instance.config['user.toolbelt.data'] = 'demo-data';
  instance.expanded_devices = { data: { type: 'disk', pool: 'default', source: 'demo-data', path: '/home' } };
  instance.status = 'Running';
  writeFileSync(inventory, JSON.stringify([instance]));
  const tokenPath = join(home, 'demo-worker/.local/share/ai-memory/auth-token');
  assert.ok(existsSync(tokenPath));
  await remove();
  assert.ok(deleted());
  assert.equal(existsSync(tokenPath), false);
});

test('reject dependent disks, stopped token cleanup and mismatched persistent tokens before revocation', async t => {
  const { home, instance, inventory, remove, posts, deleted } = await deletionFixture(t);
  instance.config['user.toolbelt.data'] = 'demo-data';
  const disk = { type: 'disk', pool: 'default', source: 'demo-data', path: '/home', dependent: 'true' };
  instance.expanded_devices = { data: disk };
  instance.status = 'Running';
  writeFileSync(inventory, JSON.stringify([instance]));
  await assert.rejects(remove(), /independent/);
  disk.dependent = 'false';
  instance.status = 'Stopped';
  writeFileSync(inventory, JSON.stringify([instance]));
  await assert.rejects(remove(), /start .*worker/);
  instance.status = 'Running';
  writeFileSync(inventory, JSON.stringify([instance]));
  writeFileSync(join(home, 'demo-worker/.local/share/ai-memory/auth-token'), 'not managed');
  await assert.rejects(remove(), /does not match/);
  assert.deepEqual(posts, [credentials]);
  assert.equal(deleted(), false);
});

test('changing the disk to dependent during revocation prevents container deletion', async t => {
  const { instance, inventory, remove, server, deleted } = await deletionFixture(t);
  instance.config['user.toolbelt.data'] = 'demo-data';
  instance.expanded_devices = { data: { type: 'disk', pool: 'default', source: 'demo-data', path: '/home' } };
  instance.status = 'Running';
  writeFileSync(inventory, JSON.stringify([instance]));
  server.once('request', () => {
    instance.expanded_devices.data.dependent = 'true';
    writeFileSync(inventory, JSON.stringify([instance]));
  });
  await assert.rejects(remove(), /independent|changed/);
  assert.equal(deleted(), false);
});
