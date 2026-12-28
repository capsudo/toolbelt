import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

// isolate unrelated provisioning tests from the device API without disabling other python helpers
export function stubDeviceVerification(binDir) {
  const python = execFileSync('which', ['python3'], { encoding: 'utf8' }).trim();
  writeFileSync(join(binDir, 'python3'), `#!/usr/bin/env bash
if [[ $2 == */worker-devices.py && ( $3 == verify || $3 == check-config ) ]]; then exit 0; fi
exec "${python}" "$@"
`, { mode: 0o755 });
}

// use the exact name from the SSH command so each provisioning fixture can select a different project
export const workerInventory = `if (remoteCmd.startsWith("incus list '") && remoteCmd.endsWith('--format json')) {
  const name = remoteCmd.split("'")[1];
  const worker = { name, type: 'container', profiles: ['worker'], status: 'Running', config: {}, expanded_devices: {} };
  process.stdout.write(JSON.stringify(process.env.MOCK_CONTAINER_EXISTS === 'no' ? [] : [worker]));
} else if (remoteCmd === 'incus image list --format json') {
  process.stdout.write(JSON.stringify([{ aliases: [{ name: 'worker-template' }], fingerprint: 'abc123', properties: { 'toolbelt.data': '1' } }]));
} else if (remoteCmd.includes('volumes/custom?recursion=1')) {
  process.stdout.write('[]');
}`;
