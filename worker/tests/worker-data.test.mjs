import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(new URL('..', import.meta.url));
const volume = { name: 'demo-data', type: 'custom', content_type: 'filesystem', config: { 'user.toolbelt.project': 'demo' }, used_by: [] };
const disk = { type: 'disk', path: '/home', source: 'demo-data', pool: 'default' };
const instance = { name: 'demo-worker', profiles: ['worker'], type: 'container', status: 'Stopped', config: {}, expanded_devices: {} };
const managed = { ...instance, config: { 'user.toolbelt.data': 'demo-data' }, expanded_devices: { data: disk } };

// run the actual hub commands against an isolated incus CLI fixture, including launch config on stdin
function provision({ instances = [], volumes = [], template = '1', dataQuota = '', fail = '' } = {}) {
  const result = spawnSync('bash', ['--norc', '-euc', `
    set -o pipefail
    source ./worker-incus.sh
    project_name=demo container_name=demo-worker data_volume=demo-data hub_host=hub
    project_dir=/demo worktrees_dir=/demo.worktrees
    image_alias=worker-template-docker profile_args=(-p worker -p worker-docker)
    cpu_limit='' memory_limit='' root_quota=20GiB data_quota="$DATA_QUOTA"
    exec 3>&2
    incus() {
      echo "$*" >&3
      case "$*" in
        'list demo-worker --format json') echo "$INSTANCES" ;;
        'image list --format json') echo "$IMAGES" ;;
        'query /1.0/storage-pools/default/volumes/custom?recursion=1')
          [[ $FAIL != query ]] || return 1
          echo "$VOLUMES" ;;
        'storage volume create '*) [[ $FAIL != create ]] ;;
        'storage volume set '*) [[ $FAIL != resize ]] ;;
        'launch '*) cat ;;
        'start '*|'config device override '*) ;;
        *) return 2 ;;
      esac
    }
    ssh_hub() { (eval "$1") </dev/null; }
    ssh_hub_stdin() { (eval "$1"); }
    ensure_worker_container
  `], { cwd: worker, encoding: 'utf8', env: { PATH: process.env.PATH, INSTANCES: JSON.stringify(instances),
    IMAGES: JSON.stringify([{ aliases: [{ name: 'worker-template-docker' }], fingerprint: 'image-id', properties: { 'toolbelt.data': template } }]),
    VOLUMES: JSON.stringify(volumes), DATA_QUOTA: dataQuota, FAIL: fail } });
  return result;
}

test('worker creation attaches a required data disk with its own quota', () => {
  const result = provision();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /storage volume create default demo-data .*user.toolbelt.project=demo/);
  assert.match(result.stderr, /size=15GiB[\s\S]*launch image-id demo-worker -p worker -p worker-docker[\s\S]*root size=20GiB/);
  const config = JSON.parse(result.stdout);
  assert.equal(config.config['user.toolbelt.data'], 'demo-data');
  assert.deepEqual(config.devices.data, disk);
});

test('a retained volume is reattached without creation or resizing', () => {
  const result = provision({ volumes: [volume] });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).devices.data, disk);
  assert.doesNotMatch(result.stderr, /storage volume (create|set|delete)/);
});

test('explicit data quota applies to new, retained and attached volumes independently of root', () => {
  const dataQuota = '32GiB';
  const created = provision({ dataQuota });
  assert.equal(created.status, 0, created.stderr);
  assert.match(created.stderr, /storage volume create default demo-data size=32GiB /);
  assert.doesNotMatch(created.stderr, /storage volume set/);

  const attached = { ...volume, used_by: ['/1.0/instances/demo-worker'] };
  for (const options of [{ volumes: [volume] }, { volumes: [attached], instances: [managed] },
    { volumes: [attached], instances: [{ ...managed, status: 'Running' }] }]) {
    const result = provision({ ...options, dataQuota });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /storage volume set default demo-data size=32GiB[\s\S]*root size=20GiB/);
    assert.doesNotMatch(result.stderr, /storage volume create/);
  }
});

test('a quota override cannot create a missing attached volume or resize foreign or shared storage', () => {
  const used_by = ['/1.0/instances/demo-worker'];
  for (const options of [{ instances: [instance] }, { instances: [managed] },
    { instances: [managed], volumes: [{ ...volume, used_by, config: {} }] },
    { instances: [managed], volumes: [{ ...volume, used_by: [...used_by, '/1.0/instances/other'] }] },
    { volumes: [{ ...volume, used_by }] }]) {
    const result = provision({ ...options, dataQuota: '32GiB' });
    assert.notEqual(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /storage volume (set|create)|launch |start /);
  }
  const failed = provision({ volumes: [volume], dataQuota: '32GiB', fail: 'resize' });
  assert.notEqual(failed.status, 0, failed.stderr);
  assert.doesNotMatch(failed.stderr, /launch /);
});

test('reject unmarked templates, failed inventory, creation errors and foreign or busy data', () => {
  for (const options of [{ template: '' }, { fail: 'query' }, { fail: 'create' },
    { volumes: [{ ...volume, config: {} }] }, { volumes: [{ ...volume, used_by: ['/1.0/instances/other'] }] },
    { volumes: [{ ...volume, content_type: 'block' }] }]) {
    const result = provision(options);
    assert.notEqual(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /launch |storage volume delete/);
  }
});

test('reruns check the data disk and start only the requested worker', () => {
  for (const row of [managed, instance]) {
    const result = provision({ instances: [{ ...instance, name: 'demo-worker-2' }, row] });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /start demo-worker/);
    assert.doesNotMatch(result.stderr, /storage volume|launch |device add/);
    if (row === instance) assert.match(result.stderr, /root disk/);
  }
  for (const data of [undefined, { ...disk, source: 'other' }, { ...disk, dependent: 'true' }]) {
    const result = provision({ instances: [{ ...managed, expanded_devices: { data } }] });
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stderr, /start demo-worker/);
  }
});

test('worker boot requires a /home mount for project bind mounts before user services and codesync', () => {
  const nix = readFileSync(new URL('../nix/nixos.nix', import.meta.url), 'utf8');
  assert.match(nix, /ConditionPathIsMountPoint = "\/home"/);
  assert.match(nix, /user@1000.service/);
  assert.match(nix, /worker-codesync.service/);
  assert.match(readFileSync(new URL('../build-template.sh', import.meta.url), 'utf8'), /toolbelt.data=1/);
});

test('real bind mounts retain uncommitted files and worktrees across two isolated boots', t => {
  const namespace = ['-Ur', '-m', '--propagation', 'private'];
  if (spawnSync('unshare', [...namespace, 'true']).status !== 0) {
    t.skip('requires Linux user and mount namespaces');
    return;
  }
  const root = mkdtempSync(join(tmpdir(), 'worker-volume-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'home'));
  writeFileSync(join(root, 'hostname'), 'demo-worker\n');

  // use the only UID/GID mapped in this namespace and keep all paths in the disposable directory
  const script = readFileSync(new URL('../nix/worker-data.sh', import.meta.url), 'utf8')
    .replace('/proc/sys/kernel/hostname', 'hostname')
    .replaceAll('/home/', './home/')
    .replaceAll('/$project', './$project')
    .replace('-o worker -g users', '-o 0 -g 0');
  const boot = command => spawnSync('unshare', [...namespace, 'bash', '--norc', '-ec', `${script}\n${command}`], {
    cwd: root, encoding: 'utf8',
  });
  const first = boot('echo modified > demo/file; echo branch > demo.worktrees/file');
  assert.equal(first.status, 0, first.stderr);
  const second = boot('cat demo/file demo.worktrees/file');
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout, 'modified\nbranch\n');
  writeFileSync(join(root, 'demo/local'), 'local file');
  const conflict = boot('true');
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stderr, /refusing to cover/);
});
