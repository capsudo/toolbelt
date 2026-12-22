// merge managed toolbelt T3 model and provider settings into saved T3 settings before server startup.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

function readJson(path) {
  const text = readFileSync(path, 'utf8');
  try {
    return JSON.parse(text);
  } catch (error) {
    // avoid printing saved settings fragments in startup logs because credentials may be present.
    if (error instanceof SyntaxError) {
      throw new SyntaxError(`Invalid JSON in ${path}`);
    } else {
      throw error;
    }
  }
}

function requireObject(value, label) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
  return value;
}

// return default T3 settings with pi enabled and automatic thread continuation disabled.
export function defaultSettings() {
  return {
    continueThreadsAfterServerUpdate: false,
    providerInstances: { pi: { driver: 'pi', enabled: true } },
  };
}

// override managed model settings and provider launchers while keeping unmanaged saved fields.
export function applyT3Settings(settingsPath, managedPath, initialSettings = defaultSettings()) {
  const managed = readJson(managedPath);
  const { defaultModelSelection, favorites } = requireObject(managed, managedPath);
  const modelOrder = managed.providerModelPreferences?.pi?.modelOrder;
  const managedProviders = requireObject(managed.providerInstances ?? {}, 'Toolbelt providers');

  requireObject(defaultModelSelection, 'Toolbelt default model selection');
  assert.ok(Array.isArray(favorites), 'Toolbelt favorites must be an array');
  assert.ok(Array.isArray(modelOrder), 'Toolbelt Pi model order must be an array');

  for (const [name, provider] of Object.entries(managedProviders)) {
    const binaryPath = requireObject(provider, `Toolbelt ${name} provider`).config?.binaryPath;
    assert.ok(typeof binaryPath === 'string' && binaryPath.startsWith('/'), `Toolbelt ${name} launcher path must be absolute`);
  }

  let savedSettings;
  try {
    savedSettings = requireObject(readJson(settingsPath), settingsPath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }

  const settings = savedSettings ?? initialSettings;
  const preferences = requireObject(settings.providerModelPreferences ?? {}, 'Saved T3 model preferences');
  const piPreferences = requireObject(preferences.pi ?? {}, 'Saved T3 Pi model preferences');
  const providers = requireObject(settings.providerInstances ?? {}, 'Saved T3 providers');
  const updatedProviders = { ...providers };

  for (const [name, managedProvider] of Object.entries(managedProviders)) {
    const provider = requireObject(providers[name] ?? initialSettings.providerInstances?.[name] ?? {}, `Saved T3 ${name} provider`);
    const providerConfig = requireObject(provider.config ?? {}, `Saved T3 ${name} provider config`);
    updatedProviders[name] = { ...provider, ...managedProvider, config: { ...providerConfig, ...managedProvider.config } };
  }

  const updated = {
    ...settings,
    defaultModelSelection,
    ...(managed.defaultRuntimeModeByProvider !== undefined && {
      defaultRuntimeModeByProvider: {
        ...requireObject(settings.defaultRuntimeModeByProvider ?? {}, 'Saved T3 permission defaults'),
        ...requireObject(managed.defaultRuntimeModeByProvider, 'Toolbelt permission defaults'),
      },
    }),
    favorites,
    providerModelPreferences: { ...preferences, pi: { ...piPreferences, modelOrder } },
    providerInstances: updatedProviders,
  };

  if (!isDeepStrictEqual(savedSettings, updated)) {
    mkdirSync(dirname(settingsPath), { recursive: true, mode: 0o700 });
    const directory = mkdtempSync(`${settingsPath}.`);
    try {
      const temporaryPath = join(directory, 'settings.json');
      writeFileSync(temporaryPath, `${JSON.stringify(updated, null, 2)}\n`, { mode: 0o600 });
      renameSync(temporaryPath, settingsPath);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const settingsPath = process.argv[2];
  const managedPath = process.argv[3];
  if (!settingsPath || !managedPath) {
    console.error('usage: apply-t3-settings.mjs <settings-path> <managed-path>');
    process.exit(1);
  } else {
    applyT3Settings(settingsPath, managedPath);
  }
}
