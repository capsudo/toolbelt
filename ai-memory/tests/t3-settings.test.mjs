import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { defaultSettings } from '../runtime.mjs';
import { applyT3Settings } from '../t3-settings.mjs';

const { models, defaultRuntimeModeByProvider } = JSON.parse(readFileSync(new URL('../../t3/settings.json', import.meta.url), 'utf8'));
const piPath = '/fixture/home/.nix-profile/bin/pi';
const managedSettings = { ...models, defaultRuntimeModeByProvider, providerInstances: { pi: { config: { binaryPath: piPath } } } };

function settingsFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'worker-t3-settings-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const settingsPath = join(root, 'settings.json');
  const managedPath = join(root, 't3-settings.json');
  writeFileSync(managedPath, JSON.stringify(managedSettings));
  return { settingsPath, managedPath };
}

test('a fresh worker gets its initial T3 settings and the Home Manager pi binary', t => {
  const { settingsPath, managedPath } = settingsFixture(t);
  applyT3Settings(settingsPath, managedPath, defaultSettings());
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), {
    ...defaultSettings(),
    ...models,
    defaultRuntimeModeByProvider,
    providerInstances: { pi: { driver: 'pi', enabled: true, config: { binaryPath: piPath } } },
  });
  assert.equal(statSync(settingsPath).mode & 0o777, 0o600);
});

test('each startup overrides only the T3 settings managed by Toolbelt', t => {
  const { settingsPath, managedPath } = settingsFixture(t);
  const custom = {
    continueThreadsAfterServerUpdate: true,
    providerInstances: {
      pi: { driver: 'pi', enabled: false, config: { binaryPath: '/custom/pi', extraArgs: ['--verbose'] } },
      other: { driver: 'codex', enabled: true, config: { binaryPath: '/custom/codex' } },
    },
    defaultModelSelection: { instanceId: 'other', model: 'old-default' },
    favorites: [{ provider: 'pi', model: 'old-favorite' }],
    providerModelPreferences: {
      pi: { modelOrder: ['old-order'], hiddenModels: ['hidden'] },
      other: { modelOrder: ['keep-this'] },
    },
  };
  writeFileSync(settingsPath, JSON.stringify(custom));
  const expected = {
    ...custom,
    providerInstances: {
      ...custom.providerInstances,
      pi: { ...custom.providerInstances.pi, config: { ...custom.providerInstances.pi.config, binaryPath: piPath } },
    },
    defaultModelSelection: models.defaultModelSelection,
    defaultRuntimeModeByProvider,
    favorites: models.favorites,
    providerModelPreferences: {
      ...custom.providerModelPreferences,
      pi: { ...custom.providerModelPreferences.pi, modelOrder: models.providerModelPreferences.pi.modelOrder },
    },
  };
  applyT3Settings(settingsPath, managedPath, defaultSettings());
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), expected);

  const favorites = [];
  writeFileSync(managedPath, JSON.stringify({ ...managedSettings, favorites }));
  applyT3Settings(settingsPath, managedPath, defaultSettings());
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), { ...expected, favorites });
});

test('existing settings without a Pi provider get the managed pi path and defaults', t => {
  const { settingsPath, managedPath } = settingsFixture(t);
  writeFileSync(settingsPath, JSON.stringify({ continueThreadsAfterServerUpdate: true }));
  applyT3Settings(settingsPath, managedPath, defaultSettings());
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), {
    continueThreadsAfterServerUpdate: true,
    ...models,
    defaultRuntimeModeByProvider,
    providerInstances: { pi: { driver: 'pi', enabled: true, config: { binaryPath: piPath } } },
  });
});

test('managed provider launchers are added to the saved settings and keep unmanaged provider fields', t => {
  const { settingsPath, managedPath } = settingsFixture(t);
  const antigravityPath = '/fixture/home/.nix-profile/bin/agy';
  const antigravity = { driver: 'antigravity', displayName: 'Antigravity', enabled: true, config: { binaryPath: antigravityPath } };
  writeFileSync(managedPath, JSON.stringify({
    ...managedSettings,
    providerInstances: { ...managedSettings.providerInstances, antigravity },
  }));
  writeFileSync(settingsPath, JSON.stringify({
    providerInstances: { antigravity: { enabled: false, config: { binaryPath: '/custom/agy', extraArgs: ['--verbose'] } } },
  }));
  applyT3Settings(settingsPath, managedPath, defaultSettings());
  const saved = JSON.parse(readFileSync(settingsPath, 'utf8'));
  assert.deepEqual(saved.providerInstances.antigravity, {
    ...antigravity,
    config: { extraArgs: ['--verbose'], binaryPath: antigravityPath },
  });
  assert.equal(saved.providerInstances.pi.config.binaryPath, piPath);
});

test('a managed provider launcher that is not absolute is rejected before the settings are written', t => {
  const { settingsPath, managedPath } = settingsFixture(t);
  writeFileSync(managedPath, JSON.stringify({
    ...managedSettings,
    providerInstances: { antigravity: { config: { binaryPath: 'agy' } } },
  }));
  assert.throws(() => applyT3Settings(settingsPath, managedPath, defaultSettings()), /Toolbelt antigravity launcher path must be absolute/);
  assert.equal(existsSync(settingsPath), false);
});

test('malformed saved T3 settings are not replaced with defaults', t => {
  const { settingsPath, managedPath } = settingsFixture(t);
  const malformed = '{invalid';
  writeFileSync(settingsPath, malformed);
  assert.throws(() => applyT3Settings(settingsPath, managedPath, defaultSettings()), SyntaxError);
  assert.equal(readFileSync(settingsPath, 'utf8'), malformed);
});
