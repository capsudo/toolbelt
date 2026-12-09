// install locked plugin files under the chosen agent directory, preserving unrelated files and backing up replacements.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync, rmSync, cpSync, lstatSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { loadPlugins } from './apply-config.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packaging = resolve(root, 'plugins-source');

export function verifyIntegrity(data, integrity) {
  const [algorithm, expected] = integrity.split('-', 2);

  if (!['sha256', 'sha512'].includes(algorithm) || createHash(algorithm).update(data).digest('base64') !== expected) {
    throw new Error('Archive integrity mismatch');
  }
}

export function dependencyManifest(lock, name, version, extraDependencies = {}) {
  const manifest = lock.packages?.[''];

  if (manifest?.name !== name || manifest?.version !== version) {
    throw new Error(`Dependency lock differs from selected ${name}@${version}`);
  }

  for (const [dependency, selected] of Object.entries(extraDependencies)) {
    if (manifest.dependencies?.[dependency] !== selected) {
      throw new Error(`${name}: dependency lock differs for ${dependency}`);
    }
  }

  const { resolved, integrity, ...dependencyPackage } = manifest;
  return {
    package: dependencyPackage,
    lock: { ...lock, packages: { ...lock.packages, '': dependencyPackage } },
    url: resolved,
    integrity,
  };
}

async function downloadArchive(url, integrity, destination) {
  if (!url?.startsWith('https://')) {
    throw new Error('Archive URLs must use HTTPS');
  }

  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });

  if (!response.ok) {
    throw new Error(`Archive download returned HTTP ${response.status}`);
  }

  const data = Buffer.from(await response.arrayBuffer());
  verifyIntegrity(data, integrity);
  writeFileSync(destination, data, { mode: 0o600, flag: 'wx' });
}

function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

// prepare a separate, locked plugin directory; never replace the active agent's plugins or launch Pi.
export async function preparePlugins(destination, setup) {
  if (Number(process.versions.node.split('.')[0]) < 24) {
    throw new Error('The selected permission reviewer requires Node.js 24 or later');
  }

  if (existsSync(destination)) {
    throw new Error('Choose a new staging directory; the destination must not already exist');
  }

  for (const command of ['npm', 'tar', 'patch']) {
    try {
      execFileSync(command, ['--version'], { stdio: 'ignore' });
    }
    catch {
      throw new Error(`Required runtime command unavailable: ${command}`);
    }
  }

  const specs = loadPlugins(setup);
  pluginNames(specs);
  const workspace = `${destination}.preparing-${randomUUID()}`;
  mkdirSync(workspace, { recursive: true, mode: 0o700 });

  try {
    for (const [name, spec] of Object.entries(specs.packages)) {
      const version = typeof spec === 'string' ? spec : spec.version;
      const lockPath = join(packaging, 'npm-locks', `${name}.json`);
      const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
      const extraDependencies = name === '@mzwing/pi-permission-auto-review'
        ? { '@gotgenes/pi-permission-system': specs.packages['@gotgenes/pi-permission-system'] }
        : {};
      const dependency = dependencyManifest(lock, name, version, extraDependencies);
      const packageDir = join(workspace, 'plugins', name);
      const installDir = join(workspace, 'dependency-install');
      const archive = join(workspace, 'package.tar.gz');
      mkdirSync(packageDir, { recursive: true });
      mkdirSync(installDir);
      await downloadArchive(dependency.url, dependency.integrity, archive);
      run('tar', ['-xzf', archive, '--strip-components=1', '--no-same-owner', '-C', packageDir]);
      rmSync(archive);

      // install only the locked runtime graph in a separate directory, keeping the published Pi manifest intact.
      writeFileSync(join(installDir, 'package.json'), JSON.stringify(dependency.package));
      writeFileSync(join(installDir, 'package-lock.json'), JSON.stringify(dependency.lock));
      run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--legacy-peer-deps', '--no-audit', '--no-fund'], { cwd: installDir });

      if (existsSync(join(installDir, 'node_modules/@earendil-works/pi-coding-agent'))) {
        throw new Error(`${name}: dependency graph unexpectedly includes another Pi SDK`);
      }

      if (existsSync(join(installDir, 'node_modules'))) {
        renameSync(join(installDir, 'node_modules'), join(packageDir, 'node_modules'));
        rmSync(join(packageDir, 'node_modules/.package-lock.json'), { force: true });
      }

      mkdirSync(join(packageDir, 'node_modules'), { recursive: true });
      rmSync(installDir, { recursive: true });

      for (const patch of specs.patches?.[name] ?? []) {
        run('patch', ['--batch', '--forward', '--fuzz=0', '-p1', '-i', resolve(root, '..', patch)], { cwd: packageDir });
      }

      for (const bin of specs.removeBins?.[name] ?? []) {
        rmSync(join(packageDir, 'node_modules/.bin', bin), { force: true });
      }

      console.log(`Prepared ${name}@${version}`);
    }

    const extension = join(workspace, 'plugins/pi-find-skills');
    const archive = join(workspace, 'find-skills.tar.gz');
    mkdirSync(extension, { recursive: true });
    await downloadArchive(specs.findSkills.url, specs.findSkills.hash, archive);
    run('tar', ['-xzf', archive, '--strip-components=1', '--no-same-owner', '-C', extension]);
    rmSync(archive);

    const vertexFix = join(workspace, 'plugins/vertex-ai-tool-schema-fix');
    mkdirSync(vertexFix, { recursive: true });
    cpSync(join(root, 'extensions/vertex-ai-tool-schema-fix.js'), join(vertexFix, 'index.js'));

    writeFileSync(join(workspace, 'toolbelt-plugins.json'), JSON.stringify({ ...specs, setup }, null, 2) + '\n');

    // rename only a completed staging tree; live activation is a separate, reviewed deployment operation.
    renameSync(workspace, destination);
    console.log(`Prepared plugin tree: ${destination}`);
  }
  catch (error) {
    // retain failed downloads/installs for diagnosis without exposing them as a completed plugin tree.
    throw new Error(`${error.message}\nIncomplete staging tree retained: ${workspace}`);
  }
}

function statIfPresent(path) {
  try {
    return lstatSync(path);
  }
  catch (error) {
    if (error.code === 'ENOENT') {
      return undefined;
    }

    throw error;
  }
}

function assertDirectory(path) {
  const stat = statIfPresent(path);

  if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) {
    throw new Error(`${path}: refusing to use a symlink or non-directory`);
  }
}

function pluginNames(specs) {
  const names = [...Object.keys(specs.packages), 'pi-find-skills', 'vertex-ai-tool-schema-fix'];

  if (new Set(names).size !== names.length || names.some(name => !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i.test(name))) {
    throw new Error('Plugin names must be distinct npm-style names without parent-directory segments');
  }

  return names;
}

function inspectTarget(piDir, names) {
  if (!isAbsolute(piDir)) {
    throw new Error('Provide an absolute --pi-dir for the Pi directory');
  }

  assertDirectory(piDir);
  assertDirectory(join(piDir, 'plugins'));
  assertDirectory(join(piDir, 'backups'));

  for (const name of [...names, '.toolbelt-plugins.json']) {
    const path = join(piDir, 'plugins', name);
    assertDirectory(dirname(path));
    const stat = statIfPresent(path);

    if (stat && (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()))) {
      throw new Error(`${path}: refusing to replace a symlink or non-file`);
    }
  }
}

export function publishPreparedPlugins(preparedDir, piDir, move = renameSync) {
  assertDirectory(preparedDir);
  assertDirectory(join(preparedDir, 'plugins'));
  const receipt = join(preparedDir, 'toolbelt-plugins.json');
  const receiptStat = lstatSync(receipt);

  if (!receiptStat.isFile() || receiptStat.isSymbolicLink()) {
    throw new Error(`${receipt}: invalid staged receipt; symlinks are not accepted`);
  }

  const specs = JSON.parse(readFileSync(receipt, 'utf8'));
  const names = pluginNames(specs);
  inspectTarget(piDir, names);
  const entries = names.map(name => ({ source: join(preparedDir, 'plugins', name), name }));
  entries.push({ source: join(preparedDir, 'toolbelt-plugins.json'), name: '.toolbelt-plugins.json' });

  // validate the complete staged tree before moving any installed plugin.
  for (const entry of entries) {
    assertDirectory(dirname(entry.source));
    const stat = lstatSync(entry.source);
    const expected = entry.name === '.toolbelt-plugins.json' ? stat.isFile() : stat.isDirectory();

    if (stat.isSymbolicLink() || !expected) {
      throw new Error(`${entry.source}: invalid staged plugin entry`);
    }
  }

  const backupDir = join(piDir, 'backups', `toolbelt-plugins-${randomUUID()}`);
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const operations = [];

  try {
    for (const entry of entries) {
      inspectTarget(piDir, names);
      const target = join(piDir, 'plugins', entry.name);
      const backup = join(backupDir, 'plugins', entry.name);
      mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
      const operation = { ...entry, target, backup, saved: false, installed: false };
      operations.push(operation);

      if (statIfPresent(target)) {
        mkdirSync(dirname(backup), { recursive: true, mode: 0o700 });
        move(target, backup);
        operation.saved = true;
      }

      move(entry.source, target);
      operation.installed = true;
    }
  }
  catch (error) {
    // restore replaced entries after a failed publish; retain all remaining prepared files for diagnosis.
    const failures = [];

    for (const operation of operations.reverse()) {
      try {
        if (operation.installed) {
          renameSync(operation.target, operation.source);
        }

        if (operation.saved) {
          renameSync(operation.backup, operation.target);
        }
      }
      catch (restoreError) {
        failures.push(restoreError.message);
      }
    }

    throw new Error(`${error.message}\nPlugin backups: ${backupDir}${failures.length ? `\nRestore errors: ${failures.join('; ')}` : ''}`);
  }

  return backupDir;
}

export async function installPlugins(piDir, setup, prepare = preparePlugins) {
  const specs = loadPlugins(setup);
  inspectTarget(piDir, pluginNames(specs));
  mkdirSync(piDir, { recursive: true, mode: 0o700 });
  const lock = join(piDir, '.toolbelt-plugin-install.lock');

  try {
    mkdirSync(lock, { mode: 0o700 });
  }
  catch (error) {
    if (error.code === 'EEXIST') {
      throw new Error(`${lock}: another installation or an interrupted installation holds this lock`);
    }

    throw error;
  }

  const preparedDir = join(piDir, `.toolbelt-plugins-stage-${randomUUID()}`);

  try {
    await prepare(preparedDir, setup);
    const backupDir = publishPreparedPlugins(preparedDir, piDir);
    rmSync(preparedDir, { recursive: true });
    console.log(`Installed plugins in ${join(piDir, 'plugins')}; backups: ${backupDir}`);
    return backupDir;
  }
  catch (error) {
    throw new Error(`${error.message}\nPrepared files, if completed: ${preparedDir}`);
  }
  finally {
    rmSync(lock, { recursive: true });
  }
}

export function exportRuntime(destination) {
  if (existsSync(destination)) {
    throw new Error('Export destination must not already exist');
  }

  mkdirSync(join(destination, 'pi/scripts'), { recursive: true, mode: 0o700 });

  for (const name of [
    'scripts/apply-config.mjs', 'scripts/install-plugins.mjs', 'scripts/check-plugins.mjs',
    'plugins.json', 'config.jsonc', 'models-definitions.json', 'extensions',
  ]) {
    cpSync(join(root, name), join(destination, 'pi', name), { recursive: true });
  }

  // retain relative paths so the exported runtime needs no repository or Nix installation.
  for (const name of ['npm-locks', 'patches']) {
    cpSync(join(packaging, name), join(destination, 'pi/plugins-source', name), { recursive: true });
  }
}

async function main(args) {
  const { values } = parseArgs({ args, options: {
    setup: { type: 'string' },
    'pi-dir': { type: 'string' },
    export: { type: 'string' },
  } });

  if (Boolean(values['pi-dir']) === Boolean(values.export)) {
    throw new Error('Use --setup worker|workstation --pi-dir ABSOLUTE_PI_DIRECTORY or --export NEW_RUNTIME_DIR');
  }

  if (values.export) {
    if (values.setup) {
      throw new Error('--export cannot be combined with --setup; it includes both setups');
    }

    exportRuntime(resolve(values.export));
    console.log(`Exported configuration runtime: ${resolve(values.export)}`);
  }
  else {
    await installPlugins(values['pi-dir'], values.setup);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
