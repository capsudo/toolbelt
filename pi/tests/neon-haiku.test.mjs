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
const startMarker = '<!-- toolbelt:neon-haiku:start -->';
const endMarker = '<!-- toolbelt:neon-haiku:end -->';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toolbelt-neon-haiku-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(args, script = applyScript) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
}

test('ordinary cloud and local provisioning do not opt in', () => {
  for (const setup of ['cloud', 'local']) {
    const profile = loadProfile(setup);
    assert.equal(profile['AGENTS.md'], undefined);
    assert.equal(profile['models.json'], undefined);
    assert.equal(profile['settings.json'].defaultProvider, undefined);
    assert.equal(profile['settings.json'].subagents, undefined);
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
  assert.deepEqual(definitions.slice(1).map(model => model.id), [neon, haiku]);

  for (const model of definitions.slice(1)) {
    assert.equal(model.api, 'anthropic-messages');
    assert.equal(model.baseUrl, 'https://ai-gateway.vercel.sh');
    assert.equal(model.reasoning, true);
    assert.deepEqual(model.compat.allowedFallbackModels, []);
  }

  assert.equal(definitions[2].compat.forceAdaptiveThinking, true);
  assert.equal(definitions[1].compat.forceAdaptiveThinking, true);
  const guidance = readFileSync(join(dir, 'AGENTS.md'), 'utf8');
  assert.ok(guidance.startsWith(originalGuidance));
  assert.ok(guidance.includes(startMarker));
  assert.ok(guidance.includes(endMarker));
  assert.match(guidance, /comments.*docstrings/i);
  assert.equal(readFileSync(join(dir, 'auth.json'), 'utf8'), 'private test fixture');
  assert.equal(readFileSync(join(dir, 'APPEND_SYSTEM.md'), 'utf8'), 'Separate append instructions.');
  assert.equal(readFileSync(reviewerPath, 'utf8'), reviewer);
  const backup = join(dir, 'backups', readdirSync(join(dir, 'backups'))[0]);
  assert.equal(readFileSync(join(backup, 'AGENTS.md'), 'utf8'), originalGuidance);
  assert.deepEqual(JSON.parse(readFileSync(join(backup, 'settings.json'))), originalSettings);
  assert.deepEqual(JSON.parse(readFileSync(join(backup, 'models.json'))), originalModels);

  const repeated = run(args);
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.match(repeated.stdout, /Already configured/);
  assert.equal(readFileSync(join(dir, 'AGENTS.md'), 'utf8'), guidance);
});

test('a standalone exported model profile updates only the managed guidance block', t => {
  const dir = fixture(t);
  const exported = join(dir, 'profile.json');
  const rendered = run(['--model-profile', 'neon-haiku', '--output', exported]);
  assert.equal(rendered.status, 0, rendered.stderr);
  const isolated = join(dir, 'apply-config.mjs');
  writeFileSync(isolated, readFileSync(applyScript));
  writeFileSync(join(dir, 'AGENTS.md'), `Keep before.\n\n${startMarker}\nOld guidance.\n${endMarker}\n\nKeep after.\n`);
  const result = run(['--profile', exported, '--pi-dir', dir], isolated);
  assert.equal(result.status, 0, result.stderr);
  const guidance = readFileSync(join(dir, 'AGENTS.md'), 'utf8');
  assert.ok(guidance.startsWith(`Keep before.\n\n${startMarker}\n`));
  assert.ok(guidance.endsWith(`${endMarker}\n\nKeep after.\n`));
  assert.doesNotMatch(guidance, /Old guidance/);
});

test('ambiguous markers, symlinks and alternate global context files block writes', t => {
  for (const [name, guidance, message] of [
    ['AGENTS.md', `${startMarker}\n`, /markers/],
    ['AGENTS.md', `${startMarker}\n${startMarker}\n${endMarker}\n`, /markers/],
    ['AGENTS.override.md', 'Existing override.', /AGENTS.override.md/],
    ['CLAUDE.md', 'Existing alternate.', /CLAUDE.md/],
    ['AGENTS.md', null, /symlink/],
  ]) {
    const dir = fixture(t);

    if (guidance === null) {
      symlinkSync(join(dir, 'other-owner.md'), join(dir, name));
    }
    else {
      writeFileSync(join(dir, name), guidance);
    }

    const result = run(['--model-profile', 'neon-haiku', '--pi-dir', dir]);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, message);
    assert.equal(existsSync(join(dir, 'settings.json')), false);
  }
});

test('model profile selection is explicit and cannot be combined with base provisioning', t => {
  const dir = fixture(t);

  for (const selection of [['--model-profile', '../other'], ['--model-profile', 'neon-haiku', '--setup', 'cloud']]) {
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
  assert.deepEqual(profile['models.json'].providers[gateway].models.map(model => model.id), ['vmc/dev-neon', 'vmc/dev-haiku']);
  assert.doesNotMatch(JSON.stringify(profile), /apiKey|openrouter/);
});

test('unlocked, ambiguous, or misplaced model ID overrides are refused', t => {
  const dir = fixture(t);

  for (const args of [
    ['--model-profile', 'neon-haiku', '--neon-model-id', 'google/gemini-4-neon'],
    ['--model-profile', 'neon-haiku', '--neon-model-id', haiku],
    ['--model-profile', 'neon-haiku', '--haiku-model-id', 'vmc/../other'],
    ['--setup', 'cloud', '--haiku-model-id', haiku],
  ]) {
    const result = run([...args, '--pi-dir', dir]);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /virtual model|model-profile/);
    assert.deepEqual(readdirSync(dir), []);
  }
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
