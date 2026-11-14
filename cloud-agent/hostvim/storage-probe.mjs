// inspect persistent-volume storage before starting applications that depend on SQLite locking.
import { readFileSync, realpathSync, statfsSync } from 'node:fs';
import { createServer } from 'node:http';

export function classifyFilesystem(type) {
  const magic = Number(BigInt(type) & 0xffffffffn);
  const filesystems = new Map([
    [0xef53, { name: 'ext2/ext3/ext4', supported: true }],
    [0x58465342, { name: 'xfs', supported: true }],
    [0x9123683e, { name: 'btrfs', supported: true }],
    [0x6969, { name: 'nfs', supported: false }],
    [0xff534d42, { name: 'cifs', supported: false }],
    [0xfe534d42, { name: 'smb2', supported: false }],
    [0x01021994, { name: 'tmpfs', supported: false }],
    [0x794c7630, { name: 'overlayfs', supported: false }],
  ]);

  return filesystems.get(magic) ?? { name: `unknown-0x${magic.toString(16)}`, supported: false };
}

if (process.env.HOSTIM_STORAGE_PROBE === '1') {
  const directory = realpathSync(process.env.HOSTIM_DATA_DIR ?? '/data');
  const filesystem = statfsSync(directory);
  const classification = classifyFilesystem(filesystem.type);
  const mount = readFileSync('/proc/self/mountinfo', 'utf8')
    .split('\n')
    .filter(line => line.split(' ')[4] === directory)
    .map(line => {
      const [attributes, backing] = line.split(' - ');
      const fields = attributes.split(' ');
      const [type, source] = backing.split(' ');
      return { directory: fields[4], options: fields[5], type, source };
    });
  const report = {
    check: 'persistent-filesystem',
    directory,
    filesystem: classification,
    mountedAtDataDirectory: mount.length === 1,
    mount,
    sizeBytes: filesystem.blocks * filesystem.bsize,
    freeBytes: filesystem.bavail * filesystem.bsize,
    nodeVersion: process.version,
    timestamp: new Date().toISOString(),
  };

  // keep this diagnostic container available without starting apps or writing database state.
  console.log(JSON.stringify(report));
  createServer((request, response) => {
    response.writeHead(request.url === '/healthz' ? 200 : 404, { 'Content-Type': 'application/json' });
    response.end(request.url === '/healthz' ? JSON.stringify(report) : '{}');
  }).listen(8080, '0.0.0.0');
}
