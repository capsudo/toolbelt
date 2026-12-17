import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadProfile } from '../scripts/apply-config.mjs';

const applyScript = fileURLToPath(new URL('../scripts/apply-config.mjs', import.meta.url));
const gateway = 'vercel-ai-gateway';
const neon = 'vmc/toolbelt-neon';
const haiku = 'vmc/toolbelt-haiku';
const [gatewayModel] = JSON.parse(readFileSync(new URL('../models-definitions.json', import.meta.url))).providers[gateway].models;

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toolbelt-neon-haiku-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(args, script = applyScript) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
}

test('ordinary worker and workstation provisioning do not opt into Neon–Haiku delegation', () => {
  for (const setup of ['worker', 'workstation']) {
    const profile = loadProfile(setup);
    assert.equal(profile['AGENTS.md'], undefined);
    assert.equal(profile['models.json'], undefined);
    assert.equal(profile['settings.json'].subagents, undefined);
  }
});

test('both setups apply the shared GPT default and preserve existing worker and thinking settings', t => {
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
    assert.deepEqual(models.providers[gateway].models.map(({ id, name }) => [id, name]), [
      [neon, 'Neon 4'], [haiku, 'Haiku 5.5'], [gatewayModel.id, gatewayModel.name],
    ]);
    const settings = JSON.parse(readFileSync(settingsPath));
    assert.equal(settings.defaultProvider, 'openai');
    assert.equal(settings.defaultModel, 'gpt-6.2-sol');
    assert.equal(settings.defaultThinkingLevel, original.defaultThinkingLevel);
    assert.deepEqual(settings.subagents, original.subagents);
    assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), 'existing guidance');
  }
});

test('explicit Pi overrides take precedence over the shared default', () => {
  for (const setup of ['workstation', 'worker']) {
    const profile = loadProfile(setup, { 'settings.json': { defaultProvider: gateway, defaultModel: neon } });
    assert.equal(profile['settings.json'].defaultProvider, gateway);
    assert.equal(profile['settings.json'].defaultModel, neon);
    assert.ok(profile['settings.json'].extensions.includes('./plugins/vertex-ai-tool-schema-fix/index.js'));
  }
});

test('model-only preview and apply preserve unrelated Pi state', t => {
  const dir = fixture(t);
  const args = ['--model-profile', 'neon-haiku', '--pi-dir', dir];
  const originalSettings = {
    defaultProvider: 'personal',
    defaultModel: 'previous',
    defaultThinkingLevel: 'high',
    modelThinkingLevels: { 'personal/previous': 'high' },
    packages: ['/personal/extension'],
    subagents: { agentOverrides: { worker: { tools: ['read'] }, reviewer: { thinking: 'high' } } },
  };
  const originalModels = {
    providers: {
      openrouter: { modelOverrides: { 'example/other': { reasoning: true } } },
      [gateway]: { models: [{ id: 'vmc/existing', reasoning: false }], modelOverrides: { 'vmc/existing': { name: 'Keep me' } } },
    },
  };
  const originalGuidance = '# Personal guidance\r\n\r\nKeep these bytes.';
  writeFileSync(join(dir, 'models.json'), JSON.stringify(originalModels));
  writeFileSync(join(dir, 'settings.json'), JSON.stringify(originalSettings));
  writeFileSync(join(dir, 'AGENTS.md'), originalGuidance);
  writeFileSync(join(dir, 'APPEND_SYSTEM.md'), 'Separate append instructions.');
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
  assert.deepEqual(readdirSync(dir).sort(), ['AGENTS.md', 'APPEND_SYSTEM.md', 'auth.json', 'extensions', 'models.json', 'settings.json']);
  assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), originalGuidance);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'settings.json'))), originalSettings);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'models.json'))), originalModels);

  const applied = run(args);
  assert.equal(applied.status, 0, applied.stderr);
  const settings = JSON.parse(readFileSync(join(dir, 'settings.json')));
  assert.deepEqual(settings, {
    ...originalSettings,
    defaultProvider: gateway,
    defaultModel: neon,
    modelThinkingLevels: { ...originalSettings.modelThinkingLevels, [gateway + '/' + neon]: 'low' },
    subagents: {
      defaultModel: gateway + '/' + haiku,
      agentOverrides: {
        ...originalSettings.subagents.agentOverrides,
        worker: { tools: ['read'], model: gateway + '/' + haiku, thinking: 'medium' },
      },
    },
  });
  const models = JSON.parse(readFileSync(join(dir, 'models.json')));
  assert.deepEqual(models.providers.openrouter, originalModels.providers.openrouter);
  const { models: definitions, ...otherGatewayFields } = models.providers[gateway];
  assert.deepEqual(otherGatewayFields.modelOverrides, originalModels.providers[gateway].modelOverrides);
  assert.deepEqual(definitions[0], originalModels.providers[gateway].models[0]);
  assert.deepEqual(definitions.map(model => model.id), ['vmc/existing', neon, haiku, gatewayModel.id]);

  for (const model of definitions.slice(1, 3)) {
    assert.equal(model.api, 'anthropic-messages');
    assert.equal(model.baseUrl, 'https://ai-gateway.vercel.sh');
    assert.equal(model.reasoning, true);
    assert.deepEqual(model.compat.allowedFallbackModels, []);
  }

  // api and baseUrl are omitted on additional provider models so built-in provider defaults are used
  assert.deepEqual(definitions[3], gatewayModel);

  assert.equal(definitions[2].compat.forceAdaptiveThinking, true);
  assert.equal(definitions[1].compat.forceAdaptiveThinking, true);
  // AGENTS.md is managed separately by ruler; --model-profile leaves it untouched.
  assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), originalGuidance);
  assert.equal(readFileSync(join(dir, 'auth.json'), 'utf8'), 'private test fixture');
  assert.equal(readFileSync(join(dir, 'APPEND_SYSTEM.md'), 'utf8'), 'Separate append instructions.');
  assert.equal(readFileSync(reviewerPath, 'utf8'), reviewer);
  const backup = join(dir, 'backups', readdirSync(join(dir, 'backups'))[0]);
  assert.equal(existsSync(join(backup, 'AGENTS.md')), false);
  assert.deepEqual(JSON.parse(readFileSync(join(backup, 'settings.json'))), originalSettings);
  assert.deepEqual(JSON.parse(readFileSync(join(backup, 'models.json'))), originalModels);

  const repeated = run(args);
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.match(repeated.stdout, /Already configured/);
  assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), originalGuidance);
});

test('a standalone exported model profile updates models and settings without touching AGENTS.md', t => {
  const dir = fixture(t);
  const exported = join(dir, 'profile.json');
  const rendered = run(['--model-profile', 'neon-haiku', '--output', exported]);
  assert.equal(rendered.status, 0, rendered.stderr);
  const isolated = join(dir, 'apply-config.mjs');
  writeFileSync(isolated, readFileSync(applyScript));
  writeFileSync(join(dir, 'AGENTS.md'), 'Managed by ruler.\n');
  const result = run(['--profile', exported, '--pi-dir', dir], isolated);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), 'Managed by ruler.\n');
  assert.equal(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).defaultModel, neon);
});

test('symlinked config files block writes during model profile apply', t => {
  const dir = fixture(t);
  symlinkSync(join(dir, 'other-owner.json'), join(dir, 'settings.json'));
  const result = run(['--model-profile', 'neon-haiku', '--pi-dir', dir]);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /symlink/);
  assert.equal(existsSync(join(dir, 'models.json')), false);
});

test('model profile selection is explicit and cannot be combined with base provisioning', t => {
  const dir = fixture(t);

  for (const selection of [['--model-profile', '../other'], ['--model-profile', 'neon-haiku', '--setup', 'worker']]) {
    const result = run([...selection, '--pi-dir', dir]);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /model-profile/);
    assert.deepEqual(readdirSync(dir), []);
  }
});

test('custom virtual model IDs stay aligned between exported models, settings and worker', t => {
  const dir = fixture(t);
  const output = join(dir, 'profile.json');
  const result = run([
    '--model-profile', 'neon-haiku', '--neon-model-id', 'vmc/dev-neon', '--haiku-model-id', 'vmc/dev-haiku', '--output', output,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const profile = JSON.parse(readFileSync(output));
  const settings = profile['settings.json'];
  assert.equal(settings.defaultModel, 'vmc/dev-neon');
  assert.deepEqual(settings.modelThinkingLevels, { [gateway + '/vmc/dev-neon']: 'low' });
  assert.equal(settings.subagents.defaultModel, gateway + '/vmc/dev-haiku');
  assert.equal(settings.subagents.agentOverrides.worker.model, gateway + '/vmc/dev-haiku');
  assert.deepEqual(profile['models.json'].providers[gateway].models.filter(model => model.id.startsWith('vmc/')).map(model => model.id), ['vmc/dev-neon', 'vmc/dev-haiku']);
  assert.doesNotMatch(JSON.stringify(profile), /apiKey|openrouter/);
});

test('unlocked, ambiguous, or misplaced model ID overrides are refused', t => {
  const dir = fixture(t);

  for (const args of [
    ['--model-profile', 'neon-haiku', '--neon-model-id', 'google/gemini-4-neon'],
    ['--model-profile', 'neon-haiku', '--neon-model-id', haiku],
    ['--model-profile', 'neon-haiku', '--haiku-model-id', 'vmc/../other'],
    ['--setup', 'worker', '--haiku-model-id', haiku],
  ]) {
    const result = run([...args, '--pi-dir', dir]);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /virtual model|model-profile/);
    assert.deepEqual(readdirSync(dir), []);
  }
});

test('existing virtual models are upgraded in place only if the previous label is the sole difference', t => {
  const dir = fixture(t);
  const exported = join(dir, 'profile.json');
  const modelsPath = join(dir, 'models.json');
  const args = ['--setup', 'worker', '--model-definitions', '--haiku-model-id', 'vmc/custom-haiku'];
  const rendered = run([...args, '--output', exported]);
  assert.equal(rendered.status, 0, rendered.stderr);
  const [neonModel, haikuModel] = JSON.parse(readFileSync(exported))['models.json'].providers[gateway].models;
  const oldNeon = { ...neonModel, name: 'Gemini 4 Neon (Toolbelt virtual model)' };
  const oldHaiku = { ...haikuModel, name: 'Claude Haiku 5.5 (Toolbelt virtual model)' };
  const unrelated = { id: 'vmc/existing', name: 'Keep me' };
  const original = { providers: { [gateway]: { models: [oldHaiku, unrelated, oldNeon] } } };
  writeFileSync(modelsPath, JSON.stringify(original));

  const applied = run([...args, '--pi-dir', dir]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(JSON.parse(readFileSync(modelsPath)).providers[gateway].models, [
    { ...haikuModel, name: 'Haiku 5.5' }, unrelated, { ...neonModel, name: 'Neon 4' }, gatewayModel,
  ]);
  const [backup] = readdirSync(join(dir, 'backups'));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'backups', backup, 'models.json'))), original);
  const repeated = run([...args, '--pi-dir', dir]);
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.match(repeated.stdout, /Already configured/);

  for (const conflicting of [{ ...oldNeon, name: 'My Neon' }, { ...oldNeon, reasoning: false }]) {
    const saved = JSON.stringify({ providers: { [gateway]: { models: [oldHaiku, conflicting] } } });
    writeFileSync(modelsPath, saved);
    const refused = run([...args, '--pi-dir', dir]);
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /conflicting Vercel virtual model vmc\/toolbelt-neon/);
    assert.equal(readFileSync(modelsPath, 'utf8'), saved);
  }
});

test('gateway model definitions are appended, refreshed in place and never change the default', t => {
  const dir = fixture(t);
  const args = ['--setup', 'worker', '--model-definitions', '--pi-dir', dir];
  const applied = run(args);
  assert.equal(applied.status, 0, applied.stderr);
  const modelsPath = join(dir, 'models.json');
  const stored = JSON.parse(readFileSync(modelsPath));
  assert.deepEqual(stored.providers[gateway].models.at(-1), gatewayModel);
  assert.equal(JSON.parse(readFileSync(join(dir, 'settings.json'))).defaultModel, 'gpt-6.2-sol');

  // an outdated definition for the same non-virtual model id is updated in place instead of rejected
  stored.providers[gateway].models = stored.providers[gateway].models.map(model =>
    model.id === gatewayModel.id ? { ...model, cost: { input: 9, output: 9 } } : model);
  writeFileSync(modelsPath, JSON.stringify(stored));
  const refreshed = run(args);
  assert.equal(refreshed.status, 0, refreshed.stderr);
  assert.deepEqual(JSON.parse(readFileSync(modelsPath)).providers[gateway].models.at(-1), gatewayModel);
});

test('conflicting virtual model definitions, alias overrides and non-Gateway URLs block provisioning', t => {
  for (const config of [
    { models: [{ id: neon, reasoning: false }] },
    { modelOverrides: { [haiku]: { reasoning: false } } },
    { baseUrl: 'https://example.invalid' },
  ]) {
    const dir = fixture(t);
    const original = JSON.stringify({ providers: { [gateway]: config } });
    writeFileSync(join(dir, 'models.json'), original);
    const result = run(['--model-profile', 'neon-haiku', '--pi-dir', dir]);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /virtual model|Gateway/);
    assert.equal(readFileSync(join(dir, 'models.json'), 'utf8'), original);
    assert.deepEqual(readdirSync(dir), ['models.json']);
  }
});
