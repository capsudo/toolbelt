import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, symlinkSync, existsSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadProfile, loadPlugins, mergeConfig, validateProfile, planChanges, applyChanges, parseJsonc } from '../scripts/apply-config.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toolbelt-pi-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeJSON(dir, name, value) {
  writeFileSync(join(dir, name), JSON.stringify(value));
}

const profile = {
  'settings.json': {
    extensions: ['-builtin:mcp'],
    packages: ['npm:pi-mcp-adapter@7.0.1'],
  },
  'trust.json': { '/data/home/code': true },
};

test('worker and workstation setups share settings but retain separate trust', () => {
  const worker = loadProfile('worker');
  const workstation = loadProfile('workstation');
  assert.deepEqual(worker['settings.json'], workstation['settings.json']);
  assert.equal(worker['trust.json']['/data/home/code'], true);
  assert.equal(workstation['trust.json']?.['/data/home/code'], undefined);

  for (const invalid of [undefined, 'server', '../worker', 'local', 'cloud']) {
    assert.throws(() => loadProfile(invalid), /Choose --setup/);
  }
});

test('both setups apply per-model thinking defaults and retain unrelated levels', t => {
  for (const setup of ['workstation', 'worker']) {
    const dir = fixture(t);
    writeJSON(dir, 'settings.json', {
      defaultThinkingLevel: 'medium',
      modelThinkingLevels: { 'openai/gpt-6.2-sol': 'low', 'personal/other': 'minimal' },
    });
    applyChanges(dir, planChanges(dir, loadProfile(setup)));
    const settings = JSON.parse(readFileSync(join(dir, 'settings.json')));
    assert.equal(settings.defaultThinkingLevel, 'medium');
    assert.deepEqual(settings.modelThinkingLevels, {
      'openai/gpt-6.3-astra': 'high',
      'openai/gpt-6.2-sol': 'high',
      'vercel-ai-gateway/deepseek/deepseek-v4.1-flash-1017': 'high',
      'vercel-ai-gateway/vmc/toolbelt-neon': 'low',
      'vercel-ai-gateway/vmc/toolbelt-haiku': 'high',
      'personal/other': 'minimal',
    });
  }
});

test('plugin profiles merge shared definitions with the selected setup', t => {
  const dir = fixture(t);
  const shared = {
    packages: { common: '1.0.0', overridden: '1.0.0' },
    findSkills: { rev: 'shared', url: 'https://example.invalid/archive', hash: 'fixed' },
    patches: { common: ['shared.patch'], overridden: ['before.patch'], extensions: ['shared-only.patch'] },
  };
  const path = join(dir, 'plugins.json');
  writeJSON(dir, 'plugins.json', {
    shared,
    workstation: {},
    worker: {
      packages: { overridden: '2.0.0', worker: '3.0.0' },
      findSkills: { rev: 'worker' },
      patches: { overridden: ['after.patch'], extensions: ['worker-only.patch'] },
    },
  });
  assert.deepEqual(loadPlugins('workstation', path), shared);
  assert.deepEqual(loadPlugins('worker', path), {
    packages: { common: '1.0.0', overridden: '2.0.0', worker: '3.0.0' },
    findSkills: { rev: 'worker', url: 'https://example.invalid/archive', hash: 'fixed' },
    patches: { common: ['shared.patch'], overridden: ['after.patch'], extensions: ['worker-only.patch'] },
  });
  assert.deepEqual(JSON.parse(readFileSync(path)).shared, shared);

  for (const setup of [undefined, 'shared', '../worker']) {
    assert.throws(() => loadPlugins(setup, path), /Choose --setup/);
  }
});

test('combined plugin profiles require object-valued shared and selected sections', t => {
  const dir = fixture(t);
  const path = join(dir, 'plugins.json');

  for (const invalid of [{ workstation: {} }, { shared: {}, worker: {} }, { shared: [], workstation: {} }, { shared: {}, workstation: null }]) {
    writeJSON(dir, 'plugins.json', invalid);
    assert.throws(() => loadPlugins('workstation', path), /expected shared and workstation objects/);
  }
});

test('overrides merge objects, resource lists and fixed npm versions', () => {
  assert.deepEqual(mergeConfig({
    packages: ['npm:pi-mcp-adapter@6.0.0', 'npm:@example/tools@1.0.0', 'npm:personal@1.0.0'],
    extensions: ['/private/local.ts', '+builtin:mcp'],
    codemode: { inlineBudget: 1000 },
  }, {
    packages: [{ source: 'npm:pi-mcp-adapter@7.0.1', skills: [] }, 'npm:@example/tools@2.0.0'],
    extensions: ['-builtin:mcp'],
    codemode: { mode: 'on' },
  }), {
    packages: [{ source: 'npm:pi-mcp-adapter@7.0.1', skills: [] }, 'npm:@example/tools@2.0.0', 'npm:personal@1.0.0'],
    extensions: ['/private/local.ts', '-builtin:mcp'],
    codemode: { inlineBudget: 1000, mode: 'on' },
  });
});

test('ordinary arrays and plain tool selections replace the earlier selection', () => {
  assert.deepEqual(mergeConfig({ defaultTools: ['read', 'bash'] }, { defaultTools: ['write'] }), { defaultTools: ['write'] });
  assert.deepEqual(mergeConfig({ defaultTools: ['read'] }, { defaultTools: [] }), { defaultTools: [] });
  assert.deepEqual(mergeConfig({ other: ['before'] }, { other: ['after'] }), { other: ['after'] });
});

test('codemode is enabled for both setups without removing the saved tool selection', t => {
  const dir = fixture(t);
  writeJSON(dir, 'settings.json', { defaultTools: ['bash', 'tool_search', '-codemode'], extensions: ['-builtin:codemode'], codemode: { inlineBudget: 1500 } });
  const shared = loadProfile('workstation');
  assert.deepEqual(shared['settings.json'].defaultTools, ['+codemode']);
  assert.equal(shared['settings.json'].codemode.mode, 'on');
  applyChanges(dir, planChanges(dir, shared));
  const settings = JSON.parse(readFileSync(join(dir, 'settings.json')));
  assert.deepEqual(settings.defaultTools, ['bash', 'tool_search', '+codemode']);
  assert.ok(settings.extensions.includes('+builtin:codemode'));
  assert.equal(settings.extensions.includes('-builtin:codemode'), false);
  assert.deepEqual(settings.codemode, { inlineBudget: 1500, mode: 'on' });
  assert.equal(applyChanges(dir, planChanges(dir, shared)), null);
});

test('signed tool updates preserve empty selections and remain idempotent', () => {
  const overlay = { defaultTools: ['+codemode'] };

  for (const base of [[], ['codemode'], ['-read', '-codemode'], ['bash', 'codemode', '-codemode']]) {
    const first = mergeConfig({ defaultTools: base }, overlay);
    assert.deepEqual(mergeConfig(first, overlay), first);
  }

  assert.deepEqual(mergeConfig({ defaultTools: [] }, overlay), { defaultTools: ['codemode'] });
  assert.deepEqual(mergeConfig({ defaultTools: ['bash', 'codemode'] }, { defaultTools: ['-codemode', '+codemode'] }), { defaultTools: ['bash', 'codemode'] });
});

test('reject unknown files and invalid trust or resource shapes', () => {
  for (const invalid of [
    { '../auth.json': {} }, { 'auth.json': {} }, { 'settings.json': [] },
    { 'trust.json': { relative: true } }, { 'trust.json': { '/tmp': 'always' } },
    { 'settings.json': { extensions: false } }, { 'settings.json': { packages: [null] } },
  ]) {
    assert.throws(() => validateProfile(invalid));
  }

  assert.throws(() => mergeConfig({}, JSON.parse('{"__proto__":{"polluted":true}}')), /Unsupported/);
  assert.equal({}.polluted, undefined);
});

test('preview does not create directories or modify existing files', t => {
  const dir = fixture(t);
  const missing = join(dir, 'new-agent');
  assert.equal(planChanges(missing, profile).length, 2);
  assert.equal(existsSync(missing), false);
  writeJSON(dir, 'settings.json', { deviceId: 'existing' });
  const before = readFileSync(join(dir, 'settings.json'));
  planChanges(dir, profile);
  assert.deepEqual(readFileSync(join(dir, 'settings.json')), before);
  assert.deepEqual(readdirSync(dir), ['settings.json']);
});

test('apply preserves personal settings, local extensions, trust denials, and auth files', t => {
  const dir = fixture(t);
  const before = { deviceId: 'existing', defaultModel: 'personal', extensions: ['/local/memory.ts'], packages: ['npm:personal@1.0.0'] };
  writeJSON(dir, 'settings.json', before);
  writeJSON(dir, 'trust.json', { '/elsewhere': true, '/data/home/code/restricted': false });
  writeJSON(dir, 'auth.json', { secret: 'test-only' });
  const auth = readFileSync(join(dir, 'auth.json'));
  const backup = applyChanges(dir, planChanges(dir, profile));
  const settings = JSON.parse(readFileSync(join(dir, 'settings.json')));
  assert.equal(settings.deviceId, 'existing');
  assert.equal(settings.defaultModel, 'personal');
  assert.deepEqual(settings.extensions, ['/local/memory.ts', '-builtin:mcp']);
  assert.ok(settings.packages.includes('npm:personal@1.0.0'));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'trust.json'))), {
    '/elsewhere': true, '/data/home/code/restricted': false, '/data/home/code': true,
  });
  assert.deepEqual(readFileSync(join(dir, 'auth.json')), auth);
  assert.deepEqual(JSON.parse(readFileSync(join(backup, 'settings.json'))), before);
  assert.equal(statSync(join(backup, 'settings.json')).mode & 0o777, 0o600);
  assert.equal(statSync(join(dir, 'settings.json')).mode & 0o777, 0o600);
  assert.equal(applyChanges(dir, planChanges(dir, profile)), null);
});

test('invalid existing files prevent all changes', t => {
  const dir = fixture(t);
  writeFileSync(join(dir, 'trust.json'), 'not-json');
  assert.throws(() => planChanges(dir, profile));
  assert.equal(existsSync(join(dir, 'settings.json')), false);
});

test('refuse live or dangling symlink destinations', t => {
  const dir = fixture(t);
  symlinkSync(join(dir, 'missing-target'), join(dir, 'settings.json'));
  assert.throws(() => planChanges(dir, profile), /symlink/);
});

test('abort when a file changes after planning', t => {
  const dir = fixture(t);
  const plan = planChanges(dir, profile);
  writeJSON(dir, 'settings.json', { newEdit: true });
  assert.throws(() => applyChanges(dir, plan), /changed after planning/);
  assert.equal(existsSync(join(dir, 'trust.json')), false);
});

test('adapter merge retains existing server definitions without adding a server', t => {
  const dir = fixture(t);
  writeJSON(dir, 'mcp-adapter.json', { mcpServers: { personal: { url: 'https://example.invalid/mcp' } } });
  const plan = planChanges(dir, { 'mcp-adapter.json': { settings: { semanticSearch: false } } });
  assert.equal(plan[0].after.mcpServers.personal.url, 'https://example.invalid/mcp');
});

test('exported profiles can be consumed without a source tree', t => {
  const dir = fixture(t);
  const script = fileURLToPath(new URL('../scripts/apply-config.mjs', import.meta.url));
  const exported = join(dir, 'profile.json');
  let result = spawnSync(process.execPath, [script, '--setup', 'worker', '--output', exported], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(readFileSync(exported, 'utf8').endsWith('\n'));
  const isolatedScript = join(dir, 'apply-config.mjs');
  writeFileSync(isolatedScript, readFileSync(script));
  const piDir = join(dir, 'chosen-pi');
  result = spawnSync(process.execPath, [isolatedScript, '--profile', exported, '--pi-dir', piDir, '--dry-mode'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(piDir), false);
  result = spawnSync(process.execPath, [isolatedScript, '--profile', exported, '--pi-dir', piDir], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotThrow(() => JSON.parse(readFileSync(join(piDir, 'settings.json'))));
});


test('CLI applies by default, backs up originals and is idempotent', t => {
  const dir = fixture(t);
  const script = fileURLToPath(new URL('../scripts/apply-config.mjs', import.meta.url));
  writeJSON(dir, 'settings.json', { deviceId: 'personal' });
  const before = readFileSync(join(dir, 'settings.json'));
  const args = [script, '--setup', 'workstation', '--pi-dir', dir];
  let result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Applied; backups:/);
  const settings = JSON.parse(readFileSync(join(dir, 'settings.json')));
  assert.equal(settings.deviceId, 'personal');
  assert.equal(settings.codemode.mode, 'on');
  const backups = readdirSync(join(dir, 'backups'));
  assert.equal(backups.length, 1);
  assert.deepEqual(readFileSync(join(dir, 'backups', backups[0], 'settings.json')), before);
  result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Already configured/);
  assert.deepEqual(readdirSync(join(dir, 'backups')), backups);
});

test('CLI uses --pi-dir directly without appending an agent subfolder', t => {
  const dir = fixture(t);
  const piDir = join(dir, 'chosen-pi');
  mkdirSync(piDir);
  mkdirSync(join(piDir, 'agent'));
  const before = '{"deviceId":"existing-pi-settings"}\n';
  const unrelated = '{"deviceId":"unrelated-subfolder"}\n';
  writeFileSync(join(piDir, 'settings.json'), before);
  writeFileSync(join(piDir, 'agent/settings.json'), unrelated);
  const script = fileURLToPath(new URL('../scripts/apply-config.mjs', import.meta.url));
  const args = [script, '--setup', 'workstation', '--pi-dir', piDir];
  let result = spawnSync(process.execPath, [...args, '--dry-mode'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(piDir, 'settings.json'), 'utf8'), before);
  assert.equal(existsSync(join(piDir, 'backups')), false);
  result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const settings = JSON.parse(readFileSync(join(piDir, 'settings.json')));
  assert.equal(settings.codemode.mode, 'on');
  assert.equal(settings.deviceId, 'existing-pi-settings');
  assert.equal(readFileSync(join(piDir, 'agent/settings.json'), 'utf8'), unrelated);
  assert.ok(existsSync(join(piDir, 'backups')));
});

test('CLI --dry-mode previews existing files without writes, backups or private values', t => {
  const dir = fixture(t);
  const script = fileURLToPath(new URL('../scripts/apply-config.mjs', import.meta.url));
  writeJSON(dir, 'settings.json', { deviceId: 'test-only-private-value' });
  const before = readFileSync(join(dir, 'settings.json'));
  const result = spawnSync(process.execPath, [script, '--setup', 'workstation', '--pi-dir', dir, '--dry-mode'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Preview only; no files changed/);
  assert.equal(result.stdout.includes('test-only-private-value'), false);
  assert.deepEqual(readFileSync(join(dir, 'settings.json')), before);
  assert.deepEqual(readdirSync(dir), ['settings.json']);
});

test('CLI rejects conflicting export options and the retired --apply flag without writing', t => {
  const dir = fixture(t);
  const script = fileURLToPath(new URL('../scripts/apply-config.mjs', import.meta.url));
  const output = join(dir, 'profile.json');

  for (const args of [
    ['--output', output, '--dry-mode'],
    ['--output', output, '--pi-dir', join(dir, 'agent')],
    ['--pi-dir', join(dir, 'agent'), '--apply'],
    ['--dir', dir],
    ['--agent-dir', dir],
    ['--config', 'local'],
  ]) {
    const result = spawnSync(process.execPath, [script, '--setup', 'workstation', ...args], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.deepEqual(readdirSync(dir), []);
  }
});

test('CLI requires a valid setup or a standalone profile, not both', t => {
  const dir = fixture(t);
  const script = fileURLToPath(new URL('../scripts/apply-config.mjs', import.meta.url));

  for (const args of [[], ['--setup', 'server'], ['--setup', '../worker'], ['--setup', 'cloud']]) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Choose --setup/);
  }

  const result = spawnSync(process.execPath, [script, '--setup', 'workstation', '--profile', join(dir, 'missing.json')], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not both/);
  assert.deepEqual(readdirSync(dir), []);
});

test('all selected plugins use the common plugins directory', t => {
  const dir = fixture(t);
  const profile = loadProfile('worker');
  assert.ok(profile['settings.json'].packages.every(source => source.startsWith('./plugins/')));
  assert.ok(profile['settings.json'].extensions.includes('./plugins/pi-find-skills'));
  writeJSON(dir, 'settings.json', {
    packages: [join(dir, 'pi-packages/pi-mcp-adapter'), '/personal/package'],
    extensions: [join(dir, 'extensions/pi-find-skills'), '/personal/extension.ts'],
  });
  applyChanges(dir, planChanges(dir, profile));
  const settings = JSON.parse(readFileSync(join(dir, 'settings.json')));
  assert.equal(settings.packages.includes(join(dir, 'pi-packages/pi-mcp-adapter')), false);
  assert.ok(settings.packages.includes('./plugins/pi-mcp-adapter'));
  assert.ok(settings.packages.includes('/personal/package'));
  assert.equal(settings.extensions.includes(join(dir, 'extensions/pi-find-skills')), false);
  assert.ok(settings.extensions.includes('./plugins/pi-find-skills'));
  assert.ok(settings.extensions.includes('/personal/extension.ts'));
  assert.equal(applyChanges(dir, planChanges(dir, profile)), null);
});

test('standalone registration is generated for both setups, not stored in config.jsonc', () => {
  const config = parseJsonc(readFileSync(new URL('../config.jsonc', import.meta.url), 'utf8'));

  for (const section of Object.values(config)) {
    assert.equal(section['settings.json']?.extensions?.includes('./plugins/pi-find-skills') ?? false, false);
  }

  for (const setup of ['worker', 'workstation']) {
    const settings = loadProfile(setup)['settings.json'];
    assert.equal(settings.extensions.filter(path => path === './plugins/pi-find-skills').length, 1);
    assert.equal(settings.packages.includes('./plugins/pi-find-skills'), false);
    assert.ok(settings.extensions.includes('-builtin:mcp'));
    assert.ok(settings.extensions.includes('+builtin:codemode'));
  }
});

test('relative managed package paths match existing absolute paths', t => {
  const dir = fixture(t);
  writeJSON(dir, 'settings.json', { packages: [join(dir, 'pi-packages/pi-mcp-adapter')] });
  const plan = planChanges(dir, { 'settings.json': { packages: ['./plugins/pi-mcp-adapter'] } });
  assert.deepEqual(plan[0].after.packages, ['./plugins/pi-mcp-adapter']);
});

test('neither setup installs or configures permission review', () => {
  for (const setup of ['worker', 'workstation']) {
    const profile = loadProfile(setup);
    assert.doesNotMatch(JSON.stringify(loadPlugins(setup)), /pi-permission-(system|auto-review)/);
    assert.doesNotMatch(JSON.stringify(profile), /pi-permission-(system|auto-review)/);
    assert.equal(profile['settings.json'].defaultProjectTrust, 'ask');
  }
});

test('applying either setup unregisters old permission plugins without deleting local files', t => {
  for (const setup of ['worker', 'workstation']) {
    const dir = fixture(t);
    const profile = loadProfile(setup);
    const personal = { source: 'npm:personal@1.2.3', skills: [] };
    const before = {
      packages: [
        './plugins/@gotgenes/pi-permission-system',
        { source: './plugins/@mzwing/pi-permission-auto-review' },
        join(dir, 'pi-packages/@gotgenes/pi-permission-system'),
        join(dir, 'plugins/@mzwing/pi-permission-auto-review'),
        'npm:@gotgenes/pi-permission-system@42.0.0',
        { source: 'npm:@mzwing/pi-permission-auto-review' },
        personal,
      ],
    };
    writeJSON(dir, 'settings.json', before);
    const reviewer = join(dir, 'extensions/pi-permission-auto-review');
    mkdirSync(reviewer, { recursive: true });
    writeJSON(reviewer, 'config.json', { model: 'personal' });

    const backup = applyChanges(dir, planChanges(dir, profile));
    const settings = JSON.parse(readFileSync(join(dir, 'settings.json')));
    assert.deepEqual(settings.packages, [personal, ...profile['settings.json'].packages]);
    assert.deepEqual(JSON.parse(readFileSync(join(backup, 'settings.json'))), before);
    assert.deepEqual(JSON.parse(readFileSync(join(reviewer, 'config.json'))), { model: 'personal' });
    assert.equal(applyChanges(dir, planChanges(dir, profile)), null);
  }
});

test('permission configs have separate private backups and preserve unrelated fields', t => {
  const dir = fixture(t);
  const before = {
    'extensions/pi-permission-system/config.json': { local: true, authorizerChain: ['auto-review'] },
    'extensions/pi-permission-auto-review/config.json': { model: 'personal' },
  };
  applyChanges(dir, planChanges(dir, before));
  const changes = {
    'extensions/pi-permission-system/config.json': { permission: { '*': 'ask' } },
    'extensions/pi-permission-auto-review/config.json': { preset: 'codex' },
  };
  const backup = applyChanges(dir, planChanges(dir, changes));

  for (const name of Object.keys(before)) {
    assert.deepEqual(JSON.parse(readFileSync(join(backup, name))), before[name]);
    assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600);
  }

  assert.equal(JSON.parse(readFileSync(join(dir, Object.keys(before)[0]))).local, true);
});

test('refuse symlinked plugin configuration parents', t => {
  const dir = fixture(t);
  const target = fixture(t);
  symlinkSync(target, join(dir, 'extensions'));
  assert.throws(() => planChanges(dir, { 'extensions/pi-permission-system/config.json': {} }), /symlink/);
  assert.deepEqual(readdirSync(target), []);
  assert.throws(() => planChanges('relative', {}), /absolute/);
});
