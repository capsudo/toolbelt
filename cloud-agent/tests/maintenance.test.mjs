import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

let maintenance;
try { maintenance = await import('../scripts/request-maintenance.mjs'); }
catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') { throw error; } }

test('maintenance signals only the verified owner in this kernel and never clears ownership', async () => {
  assert.equal(typeof maintenance?.requestMaintenance, 'function', 'a non-interactive verified maintenance request is required');
  const root = await mkdtemp(join(tmpdir(), 'cloud-agent-maintenance-'));
  try {
    const directory = join(root, 'owner');
    const procDirectory = join(root, 'proc');
    await mkdir(directory);
    await mkdir(join(procDirectory, '44'), { recursive: true });
    await mkdir(join(procDirectory, 'sys/kernel/random'), { recursive: true });
    await writeFile(join(procDirectory, 'sys/kernel/random/boot_id'), 'this-kernel\n');
    const record = { id: 'owner-id', version: 1, pid: 44, kernelId: 'this-kernel' };
    await writeFile(join(directory, 'owner.json'), JSON.stringify(record));
    await writeFile(join(procDirectory, '44/stat'), '44 (node) S 1 1 1 0 0 0\n');
    await writeFile(join(procDirectory, '44/cmdline'), ['node', '/opt/cloud-agent/state-owner.mjs', directory, '--', '/opt/cloud-agent/start-services.sh', ''].join('\0'));
    const delivered = [];
    const settings = { directory, procDirectory, sendSignal: (pid, signal) => { delivered.push({ pid, signal }); } };
    maintenance.requestMaintenance(settings);
    assert.deepEqual(delivered, [{ pid: 44, signal: 'SIGUSR2' }]);
    assert.deepEqual(JSON.parse(await readFile(join(directory, 'owner.json'), 'utf8')), record);
    await writeFile(join(procDirectory, 'sys/kernel/random/boot_id'), 'another-kernel\n');
    assert.throws(() => maintenance.requestMaintenance(settings));
    assert.equal(delivered.length, 1);
    await writeFile(join(procDirectory, 'sys/kernel/random/boot_id'), 'this-kernel\n');
    await writeFile(join(procDirectory, '44/cmdline'), ['node', '/some/unrelated-process.mjs', directory, ''].join('\0'));
    assert.throws(() => maintenance.requestMaintenance(settings));
    assert.equal(delivered.length, 1);
  }
  finally { await rm(root, { recursive: true, force: true }); }
});
