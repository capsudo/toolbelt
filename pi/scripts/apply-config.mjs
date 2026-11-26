// render shared Pi configuration and merge it into writable agent files unless --dry-mode is requested.
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, renameSync, unlinkSync, chmodSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const resourceKeys = new Set(['extensions', 'skills', 'prompts', 'themes']);
const fileNames = new Set([
  'settings.json', 'trust.json', 'mcp-adapter.json',
  'extensions/pi-permission-system/config.json',
  'extensions/pi-permission-auto-review/config.json',
]);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function packageIdentity(entry, piDir) {
  const source = typeof entry === 'string' ? entry : entry.source;

  // replace the selected version of an npm package instead of loading both versions.
  if (source.startsWith('npm:')) {
    return source.replace(/@[^@/]+$/, '');
  }

  if (piDir && !source.startsWith('git:') && !source.includes('://')) {
    const path = resolve(piDir, source);
    const previousRoot = `${join(piDir, 'pi-packages')}${sep}`;

    // match earlier managed package paths to their replacements in the common plugin directory.
    if (path.startsWith(previousRoot)) {
      return join(piDir, 'plugins', path.slice(previousRoot.length));
    }

    return path;
  }

  return source;
}

export function mergeConfig(base, override, key = '', piDir = null) {
  if (isObject(base) && isObject(override)) {
    const result = { ...base };

    for (const [name, value] of Object.entries(override)) {
      if (['__proto__', 'constructor', 'prototype'].includes(name)) {
        throw new Error(`Unsupported configuration key: ${name}`);
      }

      result[name] = mergeConfig(base[name], value, name, piDir);
    }

    return result;
  }

  if (Array.isArray(base) && Array.isArray(override)) {
    // apply signed tool changes without dropping the saved selection of tools.
    if (key === 'defaultTools' && override.length > 0 && override.every(tool => /^[+-]/.test(tool))) {
      if (base.length === 0) {
        const enabled = new Set();

        for (const tool of override) {
          if (tool.startsWith('+')) {
            enabled.add(tool.slice(1));
          }
          else {
            enabled.delete(tool.slice(1));
          }
        }

        return [...enabled];
      }

      const modifiers = new Map(override.map(tool => [tool.slice(1), tool]));
      const retained = base.filter(tool => !/^[+-]/.test(tool) || !modifiers.has(tool.slice(1)));
      const additions = [...modifiers.values()].filter(tool => tool.startsWith('-') || !retained.includes(tool.slice(1)));
      return [...new Set([...retained, ...additions])];
    }

    if (key === 'packages') {
      const entries = new Map(base.map(entry => [packageIdentity(entry, piDir), entry]));

      for (const entry of override) {
        entries.set(packageIdentity(entry, piDir), entry);
      }

      return [...entries.values()];
    }

    if (resourceKeys.has(key)) {
      // keep existing local resources; apply the new built-in enable/disable choice last.
      const replacedBuiltins = new Set(override.map(entry => entry.replace(/^[+-]/, '')).filter(entry => entry.startsWith('builtin:')));
      const extensionPath = piDir && key === 'extensions' ? resolve(piDir, 'plugins/pi-find-skills') : null;
      const replacesExtension = extensionPath && override.some(entry => resolve(piDir, entry.replace(/^[+-]/, '')) === extensionPath);
      const retained = base.filter(entry => {
        if (override.includes(entry) || replacedBuiltins.has(entry.replace(/^[+-]/, ''))) {
          return false;
        }

        if (replacesExtension) {
          const path = resolve(piDir, entry.replace(/^[+-]/, ''));

          if (path === extensionPath || path === resolve(piDir, 'extensions/pi-find-skills')) {
            return false;
          }
        }

        return true;
      });
      return [...new Set([...retained, ...override])];
    }
  }

  // ordinary arrays replace the earlier selection, matching Pi's settings semantics.
  return override;
}

export function parseJsonc(source) {
  // keep quoted strings intact while replacing comments with whitespace, then remove trailing commas outside strings.
  const withoutComments = source.replace(/"(?:\\[\s\S]|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g, token =>
    token.startsWith('"') ? token : token.replace(/[^\r\n]/g, ' '));
  const withoutTrailingCommas = withoutComments.replace(/"(?:\\[\s\S]|[^"\\])*"|,\s*(?=[}\]])/g, (token, offset) => {
    if (!token.startsWith(',')) {
      return token;
    }

    // do not turn a missing value such as [,] or {,} into valid JSON.
    const previous = withoutComments.slice(0, offset).trimEnd().at(-1);

    if (!previous || '[{:,'.includes(previous)) {
      return token;
    }

    return token.slice(1);
  });
  return JSON.parse(withoutTrailingCommas);
}

function readObject(path) {
  let value;

  try {
    const source = readFileSync(path, 'utf8');
    value = path.endsWith('.jsonc') ? parseJsonc(source) : JSON.parse(source);
  }
  catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`${path}: invalid JSON; file unchanged`);
    }

    throw error;
  }

  if (!isObject(value)) {
    throw new Error(`${path}: expected a JSON object`);
  }

  return value;
}

export function validateProfile(profile) {
  if (!isObject(profile)) {
    throw new Error('Expected a configuration object');
  }

  for (const [name, data] of Object.entries(profile)) {
    if (!fileNames.has(name) || !isObject(data)) {
      throw new Error(`Unsupported configuration file: ${name}`);
    }
  }

  for (const [path, decision] of Object.entries(profile['trust.json'] ?? {})) {
    if (!isAbsolute(path) || typeof decision !== 'boolean') {
      throw new Error('Trust entries require absolute paths and boolean decisions');
    }
  }

  // validate resource shapes before producing a plan or touching the agent directory.
  const settings = profile['settings.json'] ?? {};

  for (const key of resourceKeys) {
    if (settings[key] !== undefined && (!Array.isArray(settings[key]) || settings[key].some(entry => typeof entry !== 'string'))) {
      throw new Error(`${key}: expected an array of strings`);
    }
  }

  if (settings.packages !== undefined) {
    if (!Array.isArray(settings.packages)) {
      throw new Error('packages: expected an array');
    }

    for (const entry of settings.packages) {
      if (typeof entry !== 'string' && (!isObject(entry) || typeof entry.source !== 'string')) {
        throw new Error('packages: expected source strings or objects with a source');
      }
    }
  }

  return profile;
}

function mergePluginSpecs(base, override) {
  if (!isObject(base) || !isObject(override)) {
    return override;
  }

  const result = { ...base };

  for (const [name, value] of Object.entries(override)) {
    if (['__proto__', 'constructor', 'prototype'].includes(name)) {
      throw new Error(`Unsupported configuration key: ${name}`);
    }

    result[name] = mergePluginSpecs(base[name], value);
  }

  return result;
}

export function loadPlugins(setup, path = join(root, 'plugins.json')) {
  if (!['cloud', 'local'].includes(setup)) {
    throw new Error('Choose --setup cloud or --setup local');
  }

  const profiles = readObject(path);

  if (!isObject(profiles.shared) || !isObject(profiles[setup])) {
    throw new Error(`${path}: expected shared and ${setup} objects`);
  }

  return mergePluginSpecs(profiles.shared, profiles[setup]);
}

export function loadProfile(setup, overrides = {}) {
  const specs = loadPlugins(setup);
  const profiles = readObject(join(root, 'config.jsonc'));
  const shared = validateProfile(profiles.shared);
  shared['settings.json'].packages = Object.keys(specs.packages).sort().map(name => `./plugins/${name}`);

  if (specs.findSkills) {
    // load this standalone extension explicitly from the common plugin directory.
    shared['settings.json'] = mergeConfig(shared['settings.json'], {
      extensions: ['./plugins/pi-find-skills'],
    });
  }

  const overlay = validateProfile(profiles[setup]);
  return validateProfile(mergeConfig(mergeConfig(shared, overlay), validateProfile(overrides)));
}

export function planChanges(piDir, profile) {
  if (!isAbsolute(piDir)) {
    throw new Error('piDir must be an absolute path');
  }

  validateProfile(profile);

  return Object.entries(profile).map(([name, overlay]) => {
    const path = join(piDir, name);

    for (let parent = dirname(path); parent !== resolve(piDir); parent = dirname(parent)) {
      try {
        if (lstatSync(parent).isSymbolicLink()) {
          throw new Error(`${parent}: refusing to write through a symlinked parent`);
        }
      }
      catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }
    }

    const present = existsSync(path) || (() => {
      try { return Boolean(lstatSync(path)); }
      catch (error) {
        if (error.code === 'ENOENT') { return false; }
        throw error;
      }
    })();

    // replacing a symlink would detach its declarative owner; require manual migration instead.
    if (present && (!lstatSync(path).isFile() || lstatSync(path).isSymbolicLink())) {
      throw new Error(`${path}: refusing to replace a symlink or non-file`);
    }

    const before = present ? readObject(path) : {};
    const after = mergeConfig(before, overlay, '', piDir);
    const keys = Object.keys(after).filter(key => !isDeepStrictEqual(before[key], after[key]));
    return { name, path, before, after, present, keys, changed: keys.length > 0 };
  });
}

export function applyChanges(piDir, changes) {
  const changed = changes.filter(change => change.changed);

  if (changed.length === 0) {
    return null;
  }

  // abort if another process edited any planned file before applying the configuration.
  for (const change of changes) {
    const current = planChanges(piDir, { [change.name]: {} })[0];

    if (current.present !== change.present || !isDeepStrictEqual(current.before, change.before)) {
      throw new Error(`${change.path}: changed after planning; rerun the preview`);
    }
  }

  const backupDir = join(piDir, 'backups', `toolbelt-${randomUUID()}`);
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });

  // copy every original before replacing any file; backups can include private existing settings.
  for (const change of changed) {
    if (change.present) {
      const backup = join(backupDir, change.name);
      mkdirSync(dirname(backup), { recursive: true, mode: 0o700 });
      copyFileSync(change.path, backup);
      chmodSync(backup, 0o600);
    }
  }

  for (const change of changed) {
    mkdirSync(dirname(change.path), { recursive: true, mode: 0o700 });
    const temporary = `${change.path}.toolbelt-${randomUUID()}`;

    try {
      writeFileSync(temporary, `${JSON.stringify(change.after, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
      renameSync(temporary, change.path);
    }
    finally {
      if (existsSync(temporary)) {
        unlinkSync(temporary);
      }
    }
  }

  return backupDir;
}

export function main(args) {
  const { values } = parseArgs({ args, options: {
    setup: { type: 'string' },
    profile: { type: 'string' },
    'pi-dir': { type: 'string' },
    overrides: { type: 'string' },
    output: { type: 'string' },
    'dry-mode': { type: 'boolean', default: false },
  } });
  const overrides = values.overrides ? readObject(resolve(values.overrides)) : {};
  if (values.profile && values.setup) {
    throw new Error('Choose --profile FILE or --setup cloud|local, not both');
  }

  const profile = values.profile
    ? validateProfile(mergeConfig(validateProfile(readObject(resolve(values.profile))), validateProfile(overrides)))
    : loadProfile(values.setup, overrides);

  if (values.output) {
    if (values['pi-dir'] || values['dry-mode']) {
      throw new Error('--output cannot be combined with --pi-dir or --dry-mode');
    }

    writeFileSync(resolve(values.output), `${JSON.stringify(profile, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    console.log(`Rendered profile: ${resolve(values.output)}`);
    return;
  }

  if (!values['pi-dir'] || !isAbsolute(values['pi-dir'])) {
    throw new Error('Provide an absolute --pi-dir for preview/apply, or --output FILE to export a profile');
  }

  const changes = planChanges(values['pi-dir'], profile);

  // report changed keys, not existing values that may contain private provider or MCP details.
  for (const change of changes) {
    console.log(`${change.path}: ${change.changed ? change.keys.join(', ') : 'unchanged'}`);
  }

  if (!values['dry-mode']) {
    const backup = applyChanges(values['pi-dir'], changes);
    console.log(backup ? `Applied; backups: ${backup}` : 'Already configured');
  }
  else {
    console.log('Preview only; no files changed. Omit --dry-mode to apply configuration.');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
