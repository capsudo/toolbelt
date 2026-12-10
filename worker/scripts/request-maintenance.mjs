// request in-place maintenance from the verified ownership supervisor in this container, without deleting ownership or changing the provider configuration.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

export function requestMaintenance({ directory = '/data/cloud-agent.owner', procDirectory = '/proc', sendSignal = process.kill } = {}) {
  const record = JSON.parse(readFileSync(join(directory, 'owner.json'), 'utf8'));
  assert.ok(Number.isSafeInteger(record.pid) && record.pid > 1, 'a recorded ownership supervisor PID is required');
  assert.equal(record.kernelId, readFileSync(join(procDirectory, 'sys/kernel/random/boot_id'), 'utf8').trim(), 'run the request in the container that owns the volume, not a replacement container');
  const args = readFileSync(join(procDirectory, String(record.pid), 'cmdline'), 'utf8').split('\0');
  assert.equal(basename(args[0]), 'node', 'the recorded process must be Node');
  assert.equal(basename(args[1]), 'state-owner.mjs', 'the recorded process must be the ownership supervisor');
  assert.equal(args[2], directory, 'the supervisor must protect this ownership directory');
  const stat = readFileSync(join(procDirectory, String(record.pid), 'stat'), 'utf8');
  assert.equal(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1], '1', 'the ownership supervisor must be the direct child of tini');
  sendSignal(record.pid, 'SIGUSR2');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    requestMaintenance({ directory: process.argv[2] ?? '/data/cloud-agent.owner' });
    console.log(JSON.stringify({ maintenanceRequested: true, ready: false, next: 'wait for stateOwnershipMaintenance health with ownershipPresent false before changing provider settings' }));
  }
  catch {
    console.error('maintenance request refused; ownership was not changed');
    process.exitCode = 1;
  }
}
