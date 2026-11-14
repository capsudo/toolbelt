import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../check-volume.sh', import.meta.url));

test('the provider preflight blocks an active diagnostic instance without touching real application data', () => {
  const directory = mkdtempSync(join(tmpdir(), 'cloud-agent-preflight-'));
  try {
    mkdirSync(join(directory, 'previous'));
    const marker = join(directory, 'previous', 'active.json');
    writeFileSync(marker, '{}');
    const options = { encoding: 'utf8', env: { ...process.env, BASH_ENV: '/dev/null', HOSTIM_LIFECYCLE_ROOT: directory } };
    const active = spawnSync('bash', ['--noprofile', '--norc', script], options);
    assert.notEqual(active.status, 0);
    assert.match(active.stderr, /previous diagnostic instance/);
    rmSync(marker);
    const stopped = spawnSync('bash', ['--noprofile', '--norc', script], options);
    assert.equal(stopped.status, 0, stopped.stderr);
  }
  finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the generic entrypoint runs an explicitly selected provider preflight before preparing application state', () => {
  const source = readFileSync(new URL('../../start-services.sh', import.meta.url), 'utf8');
  const preflight = source.indexOf('"$CLOUD_AGENT_PREFLIGHT"');
  assert.ok(preflight >= 0);
  assert.ok(preflight < source.indexOf('chown 1000:1000 /data'));
  assert.equal(source.includes('/data/.hostim-lifecycle-trial'), false);
});
