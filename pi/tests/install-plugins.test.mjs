import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { dependencyManifest, verifyIntegrity, exportRuntime, preparePlugins } from '../scripts/install-plugins.mjs';
import { parseJsonc } from '../scripts/apply-config.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toolbelt-provision-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('archives must match a supported fixed integrity hash', () => {
  const archive = Buffer.from('test archive');

  for (const algorithm of ['sha256', 'sha512']) {
    const integrity = `${algorithm}-${createHash(algorithm).update(archive).digest('base64')}`;
    assert.doesNotThrow(() => verifyIntegrity(archive, integrity));
    assert.throws(() => verifyIntegrity(Buffer.from('changed'), integrity), /mismatch/);
  }

  assert.throws(() => verifyIntegrity(archive, 'md5-anything'), /mismatch/);
});

test('dependency install manifest strips archive metadata but keeps exact dependencies', () => {
  const root = { name: 'plugin', version: '1.0.0', dependencies: { runtime: '2.0.0' }, resolved: 'https://example.invalid/plugin.tgz', integrity: 'sha512-value' };
  const lock = { lockfileVersion: 3, packages: { '': root, 'node_modules/runtime': { version: '2.0.0', integrity: 'sha512-other' } } };
  const result = dependencyManifest(lock, 'plugin', '1.0.0');
  assert.equal(result.url, root.resolved);
  assert.equal(result.integrity, root.integrity);
  assert.equal(result.package.resolved, undefined);
  assert.equal(result.package.integrity, undefined);
  assert.deepEqual(result.package.dependencies, root.dependencies);
  assert.equal(result.lock.packages['node_modules/runtime'], lock.packages['node_modules/runtime']);
  assert.equal(lock.packages[''].integrity, 'sha512-value');
  assert.throws(() => dependencyManifest(lock, 'plugin', '2.0.0'), /differs/);
});

test('export includes scripts, locks and patches without installing anything', t => {
  const dir = fixture(t);
  const exported = join(dir, 'runtime');
  exportRuntime(exported);
  const profile = parseJsonc(readFileSync(join(exported, 'pi/config.jsonc'), 'utf8'));
  assert.equal(profile.shared['settings.json'].extensions[0], '-builtin:mcp');
  assert.ok(existsSync(join(exported, 'pi/plugins.json')));
  assert.ok(existsSync(join(exported, 'pi/plugins-source/npm-locks/pi-mcp-adapter.json')));
  assert.ok(existsSync(join(exported, 'pi/plugins-source/patches')));
  assert.ok(existsSync(join(exported, 'pi/scripts/install-plugins.mjs')));
  assert.ok(existsSync(join(exported, 'pi/scripts/check-plugins.mjs')));
  assert.equal(existsSync(join(exported, 'plugins')), false);
  assert.equal(existsSync(join(exported, 'nix')), false);
  assert.equal(existsSync(join(exported, 'pi/apply-config.mjs')), false);
  assert.equal(existsSync(join(exported, 'pi/plugins')), false);
  assert.equal(existsSync(join(exported, 'pi/config')), false);
  const profiles = JSON.parse(readFileSync(join(exported, 'pi/plugins.json')));
  const specs = profiles.shared;

  for (const [name, version] of Object.entries(specs.packages)) {
    const lock = JSON.parse(readFileSync(join(exported, 'pi/plugins-source/npm-locks', `${name}.json`)));
    assert.doesNotThrow(() => dependencyManifest(lock, name, version));
  }

  for (const patches of Object.values(specs.patches)) {
    for (const patch of patches) {
      assert.ok(patch.startsWith('pi/plugins-source/patches/'));
      assert.ok(existsSync(resolve(exported, patch)), patch);
    }
  }

  const missingPiDir = join(dir, 'missing-pi');
  mkdirSync(join(missingPiDir, 'plugins'), { recursive: true });
  for (const setup of ['worker', 'cloud']) {
    writeFileSync(join(missingPiDir, 'plugins/.toolbelt-plugins.json'), JSON.stringify({ setup }));
    const check = spawnSync(process.execPath, [join(exported, 'pi/scripts/check-plugins.mjs'), missingPiDir], { encoding: 'utf8' });
    assert.equal(check.status, 1);
    // an empty target fails on its first package, not on locating the verifier's shared manifest.
    assert.ok(check.stderr.includes(join(missingPiDir, 'plugins', Object.keys(specs.packages)[0], 'package.json')), check.stderr);
    assert.equal(existsSync(join(missingPiDir, 'settings.json')), false);
  }

  for (const setup of ['worker', 'workstation']) {
    assert.ok(profile[setup]);
    assert.deepEqual(profiles[setup], {});
    const piDir = join(dir, `preview-${setup}`);
    const result = spawnSync(process.execPath, [join(exported, 'pi/scripts/apply-config.mjs'), '--setup', setup, '--pi-dir', piDir, '--dry-mode'], { cwd: exported, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(piDir), false);
  }

  profiles.worker = { packages: { 'worker-only-fixture': '1.0.0' } };
  writeFileSync(join(exported, 'pi/plugins.json'), JSON.stringify(profiles));
  profile.worker['settings.json'] = { fixtureSetup: 'worker' };
  writeFileSync(join(exported, 'pi/config.jsonc'), JSON.stringify(profile));

  for (const setup of ['worker', 'workstation']) {
    const output = join(dir, `${setup}-profile.json`);
    const result = spawnSync(process.execPath, [join(exported, 'pi/scripts/apply-config.mjs'), '--setup', setup, '--output', output], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const settings = JSON.parse(readFileSync(output))['settings.json'];
    assert.equal(settings.packages.includes('./plugins/worker-only-fixture'), setup === 'worker');
    assert.equal(settings.fixtureSetup, setup === 'worker' ? 'worker' : undefined);
    assert.equal(settings.codemode.mode, 'on');
  }

  assert.throws(() => exportRuntime(exported), /must not already exist/);
});

test('exported runtime generates standalone registration from the selected plugin definitions', t => {
  const dir = fixture(t);
  const exported = join(dir, 'runtime');
  exportRuntime(exported);
  const path = join(exported, 'pi/plugins.json');
  const profiles = JSON.parse(readFileSync(path));
  profiles.worker.findSkills = profiles.shared.findSkills;
  delete profiles.shared.findSkills;
  writeFileSync(path, JSON.stringify(profiles));

  for (const setup of ['worker', 'workstation']) {
    const output = join(dir, `${setup}.json`);
    const result = spawnSync(process.execPath, [join(exported, 'pi/scripts/apply-config.mjs'), '--setup', setup, '--output', output], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const settings = JSON.parse(readFileSync(output))['settings.json'];
    assert.equal(settings.extensions.includes('./plugins/pi-find-skills'), setup === 'worker');
    assert.equal(settings.packages.length, Object.keys(profiles.shared.packages).length);
    assert.ok(settings.extensions.includes('-builtin:mcp'));
    assert.ok(settings.extensions.includes('+builtin:codemode'));
  }
});

test('staging refuses an occupied destination without starting installation', async t => {
  const dir = fixture(t);
  await assert.rejects(preparePlugins(dir, 'worker'), /must not already exist/);
});


test('reviewer dependency must match the separately selected permission-system version', () => {
  const lock = { packages: { '': {
    name: 'reviewer', version: '1.0.0', dependencies: { permission: '42.0.0' },
    resolved: 'https://example.invalid/archive.tgz', integrity: 'sha512-value',
  } } };
  assert.doesNotThrow(() => dependencyManifest(lock, 'reviewer', '1.0.0', { permission: '42.0.0' }));
  assert.throws(() => dependencyManifest(lock, 'reviewer', '1.0.0', { permission: '43.0.0' }), /differs/);
});

test('exported runtime can preview the model-only profile without the project folder', t => {
  const dir = fixture(t);
  const exported = join(dir, 'runtime');
  exportRuntime(exported);
  const piDir = join(dir, 'preview-model-profile');
  const result = spawnSync(process.execPath, [
    join(exported, 'pi/scripts/apply-config.mjs'), '--model-profile', 'neon-haiku', '--pi-dir', piDir, '--dry-mode',
  ], { cwd: exported, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /models\.json: providers/);
  assert.match(result.stdout, /settings\.json: .*subagents/);
  assert.doesNotMatch(result.stdout, /AGENTS\.md/);
  assert.doesNotMatch(result.stdout, /permission-auto-review/);
  assert.equal(existsSync(piDir), false);
});
