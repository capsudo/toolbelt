import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

function readJson(path) {
  const text = readFileSync(path, 'utf8');
  try {
    return JSON.parse(text);
  } catch (error) {
    // do not include JSON excerpts in startup logs because saved settings can contain credentials.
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

// override the Toolbelt model settings and provider launchers before T3 starts.
export function applyT3Settings(settingsPath, managedPath, initialSettings) {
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
    if (error.code !== 'ENOENT') { throw error; }
  }
  const settings = savedSettings ?? initialSettings;
  const preferences = requireObject(settings.providerModelPreferences ?? {}, 'Saved T3 model preferences');
  const piPreferences = requireObject(preferences.pi ?? {}, 'Saved T3 Pi model preferences');
  const providers = requireObject(settings.providerInstances ?? {}, 'Saved T3 providers');
  // merge every managed launcher so adding a provider does not need another runtime change
  const updatedProviders = { ...providers };
  for (const [name, managedProvider] of Object.entries(managedProviders)) {
    const provider = requireObject(providers[name] ?? initialSettings.providerInstances?.[name] ?? {}, `Saved T3 ${name} provider`);
    const providerConfig = requireObject(provider.config ?? {}, `Saved T3 ${name} provider config`);
    // keep saved provider fields such as enabled state and only replace the managed config keys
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
    // write beside the old file so an interrupted write cannot leave partial settings JSON.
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
