import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyChanges, loadModelDefinitions, loadProfile, planChanges, validateProfile } from '../scripts/apply-config.mjs';

const applyScript = fileURLToPath(new URL('../scripts/apply-config.mjs', import.meta.url));
const repoDefinitions = JSON.parse(readFileSync(new URL('../models-definitions.json', import.meta.url)));
const [firstProvider] = Object.keys(repoDefinitions.providers);
const expectedModels = repoDefinitions.providers[firstProvider].models;

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toolbelt-model-definitions-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(args, script = applyScript) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
}

test('ordinary worker and workstation profiles omit models.json unless requested', () => {
  for (const setup of ['worker', 'workstation']) {
    const profile = loadProfile(setup);
    assert.equal(profile['AGENTS.md'], undefined);
    assert.equal(profile['models.json'], undefined);
    assert.equal(profile['settings.json'].subagents, undefined);
  }
});

test('both setups merge models-definitions.json without changing defaults or existing worker settings', t => {
  for (const setup of ['workstation', 'worker']) {
    const dir = fixture(t);
    const settingsPath = join(dir, 'settings.json');
    const original = {
      defaultProvider: 'personal',
      defaultModel: 'previous',
      defaultThinkingLevel: 'high',
      subagents: { defaultModel: 'personal/worker' },
    };
    writeFileSync(settingsPath, JSON.stringify(original));
    writeFileSync(join(dir, 'AGENTS.md'), 'existing guidance');

    const applied = run(['--setup', setup, '--model-definitions', '--pi-dir', dir]);
    assert.equal(applied.status, 0, applied.stderr);

    const models = JSON.parse(readFileSync(join(dir, 'models.json')));
    assert.deepEqual(models.providers[firstProvider].models, expectedModels);

    const settings = JSON.parse(readFileSync(settingsPath));
    assert.equal(settings.defaultProvider, 'openai');
    assert.equal(settings.defaultModel, 'gpt-6.3-astra');
    assert.equal(settings.defaultThinkingLevel, original.defaultThinkingLevel);
    assert.deepEqual(settings.subagents, original.subagents);
    assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), 'existing guidance');
  }
});

test('explicit overrides can change defaults and merge extra models without replacing managed ones', () => {
  const definitions = loadModelDefinitions();
  const extraModel = { id: 'deepseek-chat', name: 'DeepSeek Chat', reasoning: false, input: ['text'] };
  const profile = loadProfile('worker', {
    'settings.json': { defaultProvider: 'deepseek', defaultModel: 'deepseek-chat' },
    'models.json': { providers: { deepseek: { models: [extraModel] } } },
  }, definitions);

  assert.equal(profile['settings.json'].defaultProvider, 'deepseek');
  assert.equal(profile['settings.json'].defaultModel, 'deepseek-chat');
  assert.deepEqual(profile['models.json'].providers[firstProvider].models, expectedModels);
  assert.deepEqual(profile['models.json'].providers.deepseek.models, [extraModel]);
});

test('standalone --model-definitions preview and apply preserve unrelated state and are idempotent', t => {
  const dir = fixture(t);
  const args = ['--model-definitions', '--pi-dir', dir];
  const originalSettings = {
    defaultProvider: 'personal',
    defaultModel: 'previous',
  };
  const originalModels = {
    providers: {
      openrouter: { modelOverrides: { 'example/other': { reasoning: true } } },
      [firstProvider]: {
        models: [{ id: 'vmc/existing', reasoning: false }],
        modelOverrides: { 'vmc/existing': { name: 'Keep me' } },
      },
    },
  };
  const originalGuidance = '# Personal guidance\r\n\r\nKeep these bytes.';
  writeFileSync(join(dir, 'models.json'), JSON.stringify(originalModels));
  writeFileSync(join(dir, 'settings.json'), JSON.stringify(originalSettings));
  writeFileSync(join(dir, 'AGENTS.md'), originalGuidance);
  writeFileSync(join(dir, 'auth.json'), 'private test fixture');
  const reviewerDir = join(dir, 'extensions/pi-permission-auto-review');
  mkdirSync(reviewerDir, { recursive: true });
  const reviewerPath = join(reviewerDir, 'config.json');
  const reviewer = '{ "provider": "openai", "model": "custom-reviewer" }\n';
  writeFileSync(reviewerPath, reviewer);

  const preview = run([...args, '--dry-mode']);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /Preview only/);
  assert.doesNotMatch(preview.stdout, /permission-auto-review|private test fixture|Personal guidance/);
  assert.deepEqual(readdirSync(dir).sort(), ['AGENTS.md', 'auth.json', 'extensions', 'models.json', 'settings.json']);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'models.json'))), originalModels);

  const applied = run(args);
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'settings.json'))), originalSettings);
  assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), originalGuidance);
  assert.equal(readFileSync(join(dir, 'auth.json'), 'utf8'), 'private test fixture');
  assert.equal(readFileSync(reviewerPath, 'utf8'), reviewer);

  const models = JSON.parse(readFileSync(join(dir, 'models.json')));
  assert.deepEqual(models.providers.openrouter, originalModels.providers.openrouter);
  assert.deepEqual(models.providers[firstProvider].modelOverrides, originalModels.providers[firstProvider].modelOverrides);
  assert.deepEqual(models.providers[firstProvider].models, [
    originalModels.providers[firstProvider].models[0],
    ...expectedModels,
  ]);

  const backup = join(dir, 'backups', readdirSync(join(dir, 'backups'))[0]);
  assert.equal(existsSync(join(backup, 'settings.json')), false);
  assert.deepEqual(JSON.parse(readFileSync(join(backup, 'models.json'))), originalModels);

  const repeated = run(args);
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.match(repeated.stdout, /Already configured/);
});

test('exported --model-definitions profile applies without a source tree', t => {
  const dir = fixture(t);
  const exported = join(dir, 'profile.json');
  const rendered = run(['--model-definitions', '--output', exported]);
  assert.equal(rendered.status, 0, rendered.stderr);

  const isolated = join(dir, 'apply-config.mjs');
  writeFileSync(isolated, readFileSync(applyScript));
  writeFileSync(join(dir, 'AGENTS.md'), 'Managed by ruler.\n');

  const result = run(['--profile', exported, '--pi-dir', dir], isolated);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), 'Managed by ruler.\n');
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'models.json'))), repoDefinitions);
});

test('symlinked models.json blocks writes during model definitions apply', t => {
  const dir = fixture(t);
  symlinkSync(join(dir, 'other-owner.json'), join(dir, 'models.json'));
  const result = run(['--model-definitions', '--pi-dir', dir]);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /symlink/);
});

test('arbitrary providers and custom endpoints merge without script changes', t => {
  const dir = fixture(t);
  const customProfile = {
    'models.json': {
      providers: {
        deepseek: {
          models: [{ id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', reasoning: true }],
        },
        'custom-proxy': {
          baseUrl: 'https://proxy.example.invalid/v1',
          api: 'openai-completions',
          models: [{ id: 'local-model', name: 'Local Model' }],
        },
      },
    },
  };
  writeFileSync(join(dir, 'models.json'), JSON.stringify({
    providers: {
      deepseek: { models: [{ id: 'deepseek-reasoner', name: 'Keep Existing' }] },
      anthropic: { models: [{ id: 'custom-claude' }] },
    },
  }));

  applyChanges(dir, planChanges(dir, customProfile));

  const stored = JSON.parse(readFileSync(join(dir, 'models.json')));
  assert.deepEqual(stored.providers.anthropic.models, [{ id: 'custom-claude' }]);
  assert.deepEqual(stored.providers.deepseek.models, [
    { id: 'deepseek-reasoner', name: 'Keep Existing' },
    { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', reasoning: true },
  ]);
  assert.deepEqual(stored.providers['custom-proxy'], customProfile['models.json'].providers['custom-proxy']);
});

test('existing models with matching ids are updated in place while unrelated models stay untouched', t => {
  const dir = fixture(t);
  const modelsPath = join(dir, 'models.json');
  const unrelated = { id: 'custom/keep', name: 'Keep me' };
  const outdatedFirst = { ...expectedModels[0], name: 'Old Label' };
  const outdatedLast = { ...expectedModels.at(-1), cost: { input: 9, output: 9 } };
  const original = {
    providers: {
      [firstProvider]: { models: [outdatedLast, unrelated, outdatedFirst] },
    },
  };
  writeFileSync(modelsPath, JSON.stringify(original));

  const applied = run(['--model-definitions', '--pi-dir', dir]);
  assert.equal(applied.status, 0, applied.stderr);

  const stored = JSON.parse(readFileSync(modelsPath)).providers[firstProvider].models;
  assert.deepEqual(stored[0], expectedModels.at(-1));
  assert.deepEqual(stored[1], unrelated);
  assert.deepEqual(stored[2], expectedModels[0]);
  assert.equal(stored.length, expectedModels.length + 1);

  const [backup] = readdirSync(join(dir, 'backups'));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'backups', backup, 'models.json'))), original);
});

test('conflicting modelOverrides or duplicate existing model ids block provisioning', t => {
  const firstId = expectedModels[0].id;

  for (const providerConfig of [
    { modelOverrides: { [firstId]: { reasoning: false } } },
    { models: [{ id: firstId }, { id: firstId }] },
  ]) {
    const dir = fixture(t);
    const original = JSON.stringify({ providers: { [firstProvider]: providerConfig } });
    writeFileSync(join(dir, 'models.json'), original);

    const result = run(['--model-definitions', '--pi-dir', dir]);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /conflicting model/);
    assert.equal(readFileSync(join(dir, 'models.json'), 'utf8'), original);
    assert.deepEqual(readdirSync(dir), ['models.json']);
  }
});

test('malformed models.json profiles are rejected during validation', () => {
  for (const invalid of [
    { providers: {} },
    { providers: { deepseek: { models: [{ id: 'a' }] } }, extra: true },
    { providers: { ' ': { models: [{ id: 'a' }] } } },
    { providers: { deepseek: { models: 'not-an-array' } } },
    { providers: { deepseek: { models: [{ id: ' untrimmed' }] } } },
    { providers: { deepseek: { models: [{ id: 'dup' }, { id: 'dup' }] } } },
  ]) {
    assert.throws(() => validateProfile({ 'models.json': invalid }), /models\.json/);
  }
});

test('retired model-profile flags and conflicting flag combinations are refused without writing', t => {
  const dir = fixture(t);
  const exported = join(dir, 'profile.json');
  writeFileSync(exported, '{}');

  for (const args of [
    ['--model-profile', 'neon-haiku'],
    ['--setup', 'worker', '--model-definitions', '--neon-model-id', 'vmc/dev-neon'],
    ['--setup', 'worker', '--model-definitions', '--haiku-model-id', 'vmc/dev-haiku'],
    ['--profile', exported, '--model-definitions'],
  ]) {
    const result = run([...args, '--pi-dir', dir]);
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(readdirSync(dir), ['profile.json']);
  }
});
