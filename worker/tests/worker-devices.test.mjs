import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(new URL('..', import.meta.url));
const tags = ['tag:worker', 'tag:ai-memory-client'];
const device = { nodeId: 'nDemo123', name: 'demo-worker.net.ts.net', hostname: 'demo-worker', tags };
const config = { 'volatile.uuid': 'original' };
const row = { name: 'demo-worker', type: 'container', profiles: ['worker'], status: 'Running', config };

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'worker-devices-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const secret = join(home, '.config/toolbelt/worker-tailscale-management.json');
  mkdirSync(join(home, '.config/toolbelt'), { recursive: true });
  writeFileSync(secret, JSON.stringify({ clientId: 'example', clientSecret: 'secret&value' }), { mode: 0o600 });
  const cache = join(home, '.local/share/toolbelt/tailscale-certs/demo-worker');
  mkdirSync(cache, { recursive: true });
  const executable = (name, body) => writeFileSync(join(home, name), '#!/bin/bash\nset -eu\n' + body, { mode: 0o755 });
  executable('ssh', `[[ $1 == hub ]]
echo "ssh $2" >> "$HOME/log"
if [[ $2 == *update-workers.sh* ]]; then
  if [[ $FAIL == replaced ]]; then sed -i s/original/replacement/g "$HOME/list"; fi
  exit 0
fi
exec bash -c "$2"`);
  executable('incus', `case $1 in
  list) cat "$HOME/list" ;;
  config) echo "$*" >> "$HOME/log" ;;
  exec)
    if [[ $* == *healthz* ]]; then echo 200; else cat "$HOME/status"; fi ;;
  delete)
    echo deleted >> "$HOME/log"
    [[ $FAIL != incus ]]
    echo '[]' > "$HOME/list" ;;
  *) exit 1 ;;
esac`);
  executable('curl', `echo "curl $*" >> "$HOME/log"; [[ $FAIL != https ]]`);
  executable('sleep', 'exit 0');
  // replace only the workstation HTTPS transport; execute hub python and the real CLI entry points
  executable('python3', `if [[ $2 == */worker-devices.py ]]; then
  exec "$REAL_PYTHON" -I "$HOME/fake-api.py" "\${@:2}"
fi
exec "$REAL_PYTHON" "$@"`);
  writeFileSync(join(home, 'fake-api.py'), `import http.client, io, json, os, runpy, sys
from pathlib import Path
home = Path.home()
class Transport:
    def __init__(self, host, timeout):
        assert host == 'api.tailscale.com' and timeout <= 30
    def request(self, method, path, body=None, headers=None):
        with (home / 'log').open('a') as log:
            print(method, path, file=log)
        self.status = 200
        if path == '/api/v2/oauth/token':
            assert 'secret%26value' in body and 'client_id=example' in body
            data = {'access_token': 'private-token'}
        else:
            assert headers['Authorization'] == 'Bearer private-token'
            assert path.split('?')[0] in ('/api/v2/device/nDemo123', '/api/v2/device/nDemo123/tags')
            data = json.loads((home / 'device').read_text())
            if method == 'POST':
                assert set(json.loads(body)['tags']) == set(${JSON.stringify(tags)})
                data['tags'] = json.loads(body)['tags']
                (home / 'device').write_text(json.dumps(data))
            if os.environ['FAIL'] == method:
                self.status = 403
                data = {'error': 'private-token'}
        self.data = json.dumps(data).encode()
    def getresponse(self):
        result = io.BytesIO(self.data)
        result.status = self.status
        return result
    def close(self): pass
http.client.HTTPSConnection = Transport
sys.argv.pop(0)
runpy.run_path(sys.argv[0], run_name='__main__')`);
  function run(args, { machine = device, instance = row, fail = '' } = {}) {
    writeFileSync(join(home, 'list'), JSON.stringify([instance]));
    writeFileSync(join(home, 'device'), JSON.stringify(machine));
    writeFileSync(join(home, 'status'), JSON.stringify({ BackendState: 'Running', Self: { ID: device.nodeId, DNSName: device.name + '.', Tags: machine.tags } }));
    writeFileSync(join(home, 'log'), '');
    const result = spawnSync(args[0], args.slice(1), { encoding: 'utf8', cwd: home, env: {
      HOME: home, PATH: `${home}:${process.env.PATH}`, FAIL: fail, HUB_HOST: 'hub',
      REAL_PYTHON: spawnSync('which', ['python3'], { encoding: 'utf8' }).stdout.trim(),
    } });
    const log = readFileSync(join(home, 'log'), 'utf8');
    assert.doesNotMatch(result.stdout + result.stderr + log, /secret&value|secret%26value|private-token/);
    return { ...result, log };
  }
  const manage = (args, opts) => run(['python3', '-I', join(worker, 'worker-devices.py'), ...args], opts);
  const remove = opts => run([join(worker, 'delete-worker.sh'), 'demo', '--confirm', 'demo-worker', '--no-deploy-key', '--no-ai-memory'], opts);
  return { run, manage, remove, cache, secret };
}

test('verify repairs missing tags once, checks the result and records the UUID and node ID', t => {
  const { manage } = fixture(t);
  const result = manage(['verify', 'demo-worker'], { machine: { ...device, tags: ['tag:worker'] } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.log, /POST .*nDemo123\/tags\nGET .*nDemo123/);
  assert.match(result.log, /config set .*original:nDemo123/);
  const valid = manage(['verify', 'demo-worker']);
  assert.equal(valid.status, 0, valid.stderr);
  assert.doesNotMatch(valid.log, /POST .*\/tags/);
});

test('refuse unsafe config, mismatched identities and unexpected tags before writes', t => {
  const { manage, secret } = fixture(t);
  for (const change of [{ nodeId: 'other' }, { hostname: 'other' }, { name: 'other.net.ts.net' }, { tags: ['tag:hub'] }]) {
    const result = manage(['verify', 'demo-worker'], { machine: { ...device, ...change } });
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.log, /POST .*\/tags|config set|DELETE/);
  }
  chmodSync(secret, 0o644);
  const result = manage(['verify', 'demo-worker']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /0600/);
  assert.doesNotMatch(result.log, /POST/);
});

test('delete verifies before incus, removes only the verified node afterwards and clears the cache', t => {
  const { remove, cache } = fixture(t);
  const result = remove();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.log, /GET .*nDemo123[\s\S]*deleted[\s\S]*DELETE .*nDemo123/);
  assert.equal(existsSync(cache), false);
});

test('failed lookup or incus deletion prevents API deletion; report partial cleanup separately', t => {
  const { remove } = fixture(t);
  for (const fail of ['GET', 'incus', 'DELETE']) {
    const result = remove({ fail });
    assert.notEqual(result.status, 0);
    if (fail === 'GET') assert.doesNotMatch(result.log, /deleted/);
    if (fail !== 'DELETE') assert.doesNotMatch(result.log, /DELETE/);
    else assert.match(result.stderr, /pending.*nDemo123/i);
  }
});

test('stopped workers require a UUID-bound record for deletion, never a hostname lookup', t => {
  const { remove } = fixture(t);
  for (const saved of ['', 'replaced:nDemo123', 'original:nDemo123']) {
    const instance = { ...row, status: 'Stopped', config: { ...config, 'user.toolbelt.tailscale': saved } };
    const result = remove({ instance });
    assert.equal(result.status === 0, saved === 'original:nDemo123', result.stderr);
    assert.doesNotMatch(result.log, /incus exec/);
  }
});

test('workstation update verifies the selected worker and skips probes for stopped workers and previews', t => {
  const { manage } = fixture(t);
  const args = ['update', '--host', 'hub', '--worker', 'demo'];
  const result = manage(args);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.log, /update-workers.sh --worker demo[\s\S]*GET .*nDemo123[\s\S]*curl .*https:\/\/demo-worker.net.ts.net\/\.well-known\/t3\/environment/);
  const stopped = manage(args, { instance: { ...row, status: 'Stopped' } });
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.doesNotMatch(stopped.log, /incus exec|curl|POST/);
  for (const flag of ['--no-config', '--print-plan']) {
    const plan = manage([...args, flag]);
    assert.equal(plan.status, 0, plan.stderr);
    assert.doesNotMatch(plan.log, /incus list|POST|curl/);
  }
});

test('no automatic retry after tag write failure; no recording an unverified tag change', t => {
  const { manage } = fixture(t);
  const result = manage(['verify', 'demo-worker'], { machine: { ...device, tags: ['tag:worker'] }, fail: 'POST' });
  assert.notEqual(result.status, 0);
  assert.equal(result.log.match(/POST .*\/tags/g)?.length, 1);
  assert.doesNotMatch(result.log, /config set/);
});

test('update repairs stopped workers by saved ID without starting them and reports failed HTTPS', t => {
  const { manage } = fixture(t);
  const args = ['update', '--host', 'hub'];
  const instance = { ...row, status: 'Stopped', config: { ...config, 'user.toolbelt.tailscale': 'original:nDemo123' } };
  const result = manage(args, { instance, machine: { ...device, tags: ['tag:worker'] } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.log, /POST .*\/tags/);
  assert.doesNotMatch(result.log, /incus (start|exec)|curl/);
  const https = manage(args, { fail: 'https' });
  assert.notEqual(https.status, 0);
  assert.match(https.stderr, /demo-worker/);
});

test('after a deferred rebuild, check tailscale tags, T3 and HTTPS serve before clearing the marker', t => {
  const script = readFileSync(join(worker, 'nix/nixos.nix'), 'utf8');
  assert.match(script, /nixos-rebuild switch[\s\S]*worker-boot-check.sh[\s\S]*rm -f "\$marker"/);
  const home = mkdtempSync(join(tmpdir(), 'boot-check-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  for (const [cmd, body] of Object.entries({
    tailscale: `if [[ $1 == status ]]; then cat "$HOME/status"; else cat "$HOME/serve"; fi`,
    curl: '[[ $* == *127.0.0.1:3773/.well-known/t3/environment* && $FAIL != t3 ]]',
    sleep: 'exit 0',
  })) writeFileSync(join(home, cmd), '#!/bin/bash\n' + body, { mode: 0o755 });
  for (const fail of ['', 't3', 'tags', 'https']) {
    writeFileSync(join(home, 'status'), JSON.stringify({ BackendState: 'Running', Self: { DNSName: device.name + '.', Tags: fail === 'tags' ? ['tag:worker-extra', 'tag:ai-memory-client'] : tags } }));
    writeFileSync(join(home, 'serve'), JSON.stringify({ TCP: { 443: { HTTPS: fail !== 'https' } }, Web: { [`${device.name}:443`]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:3773' } } } } }));
    const result = spawnSync('bash', [join(worker, 'nix/worker-boot-check.sh')], { encoding: 'utf8', env: { HOME: home, PATH: `${home}:${process.env.PATH}`, FAIL: fail } });
    assert.equal(result.status === 0, !fail, result.stderr);
  }
});

test('a replacement during updates is never registered or retagged', t => {
  const { manage } = fixture(t);
  const result = manage(['update', '--host', 'hub'], { fail: 'replaced' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /UUID changed/);
  assert.doesNotMatch(result.log, /POST|config set/);
});

test('missing management credentials stop creation before SSH', t => {
  const { run, secret } = fixture(t);
  rmSync(secret);
  const result = run([join(worker, 'provision-worker.sh'), 'demo', '--no-codesync', '--no-ai-memory', '--no-harness-auth-sync']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /worker-tailscale-management.json/);
  assert.equal(result.log, '');
});
