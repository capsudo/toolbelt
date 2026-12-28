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
