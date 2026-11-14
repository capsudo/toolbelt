import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

test('T3 Connect setup signs in and links the existing server without starting or restarting another server', () => {
  const directory = mkdtempSync(join(tmpdir(), 'cloud-agent-connect-'));
  const events = join(directory, 'commands.jsonl');
  try {
    writeFileSync(join(directory, 'id'), '#!/usr/bin/env bash\nprintf "1000\\n"\n', { mode: 0o755 });
    writeFileSync(join(directory, 't3'), `#!/usr/bin/env node\nrequire('node:fs').appendFileSync(${JSON.stringify(events)}, JSON.stringify(process.argv.slice(2)) + '\\n');\n`, { mode: 0o755 });
    const script = fileURLToPath(new URL('../scripts/setup-t3-connect.sh', import.meta.url));
    const result = spawnSync('bash', ['--noprofile', '--norc', script], { encoding: 'utf8', env: { ...process.env, BASH_ENV: '/dev/null', PATH: `${directory}:${process.env.PATH}`, T3CODE_HOME: '/fixture/t3 state' } });
    assert.equal(result.status, 0, result.stderr);
    const commands = readFileSync(events, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(commands, [
      ['connect', 'login', '--headless', '--base-dir', '/fixture/t3 state'],
      ['connect', 'link', '--headless', '--base-dir', '/fixture/t3 state'],
      ['connect', 'status', '--json', '--base-dir', '/fixture/t3 state'],
    ]);
  }
  finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
