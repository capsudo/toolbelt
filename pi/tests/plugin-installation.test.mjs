import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync, renameSync, symlinkSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { installPlugins, publishPreparedPlugins } from '../scripts/install-plugins.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toolbelt-plugin-install-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function put(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function prepareFixture(dir, names = ['example'], version = '1.0.0') {
  const specs = { packages: Object.fromEntries(names.map(name => [name, version])), findSkills: { rev: version } };
  put(join(dir, 'toolbelt-plugins.json'), JSON.stringify(specs));

  for (const name of [...names, 'pi-find-skills', 'vertex-ai-tool-schema-fix']) {
    put(join(dir, 'plugins', name, 'version'), version);
    mkdirSync(join(dir, 'plugins', name, 'node_modules'), { recursive: true });
  }
}

test('install accepts an existing Pi directory and preserves its settings and unrelated plugins', async t => {
  const dir = fixture(t);
  const settings = '{"deviceId":"personal"}\n';
  put(join(dir, 'settings.json'), settings);
  put(join(dir, 'auth.json'), 'test-only-private-data');
  put(join(dir, 'sessions/history.jsonl'), 'session data');
  put(join(dir, 'extensions/personal.ts'), 'existing extension');
  put(join(dir, 'plugins/personal/index.ts'), 'unrelated plugin');
  const backup = await installPlugins(dir, 'worker', async prepared => prepareFixture(prepared, ['@example/tool', 'example']));
  assert.equal(readFileSync(join(dir, 'settings.json'), 'utf8'), settings);
  assert.equal(readFileSync(join(dir, 'auth.json'), 'utf8'), 'test-only-private-data');
  assert.equal(readFileSync(join(dir, 'sessions/history.jsonl'), 'utf8'), 'session data');
  assert.equal(readFileSync(join(dir, 'extensions/personal.ts'), 'utf8'), 'existing extension');
  assert.equal(readFileSync(join(dir, 'plugins/personal/index.ts'), 'utf8'), 'unrelated plugin');

  for (const name of ['@example/tool', 'example', 'pi-find-skills', 'vertex-ai-tool-schema-fix']) {
    assert.equal(readFileSync(join(dir, 'plugins', name, 'version'), 'utf8'), '1.0.0');
    assert.ok(statSync(join(dir, 'plugins', name, 'node_modules')).isDirectory());
  }

  assert.ok(existsSync(join(dir, 'plugins/.toolbelt-plugins.json')));
  assert.equal(statSync(backup).mode & 0o777, 0o700);
  assert.equal(existsSync(join(dir, '.toolbelt-plugin-install.lock')), false);
  assert.equal(readdirSync(dir).some(name => name.startsWith('.toolbelt-plugins-stage-')), false);
});

test('installer forwards the selected setup to preparation', async t => {
  for (const setup of ['worker', 'workstation']) {
    const dir = fixture(t);
    let selected;
    await installPlugins(dir, setup, async (prepared, actualSetup) => {
      selected = actualSetup;
      prepareFixture(prepared);
    });
    assert.equal(selected, setup);
  }
});

test('installer rejects missing or invalid setups before creating the Pi directory', async t => {
  const dir = fixture(t);
  const piDir = join(dir, 'missing-pi');

  for (const setup of [undefined, 'server', '../worker']) {
    let prepared = false;
    await assert.rejects(installPlugins(piDir, setup, async () => { prepared = true; }), /Choose --setup/);
    assert.equal(prepared, false);
    assert.equal(existsSync(piDir), false);
  }

  const script = fileURLToPath(new URL('../scripts/install-plugins.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, '--pi-dir', piDir], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Choose --setup/);
  assert.equal(existsSync(piDir), false);
});

test('a repeated install backs up old plugin files and leaves unselected entries alone', async t => {
  const dir = fixture(t);
  await installPlugins(dir, 'worker', async prepared => prepareFixture(prepared));
  put(join(dir, 'plugins/unselected/custom.ts'), 'keep');
  const backup = await installPlugins(dir, 'worker', async prepared => prepareFixture(prepared, ['example'], '2.0.0'));
  assert.equal(readFileSync(join(dir, 'plugins/example/version'), 'utf8'), '2.0.0');
  assert.equal(readFileSync(join(backup, 'plugins/example/version'), 'utf8'), '1.0.0');
  assert.equal(readFileSync(join(backup, 'plugins/pi-find-skills/version'), 'utf8'), '1.0.0');
  assert.equal(JSON.parse(readFileSync(join(backup, 'plugins/.toolbelt-plugins.json'), 'utf8')).packages.example, '1.0.0');
  assert.equal(readFileSync(join(dir, 'plugins/unselected/custom.ts'), 'utf8'), 'keep');
});

test('a failed preparation leaves installed plugins unchanged and releases its own lock', async t => {
  const dir = fixture(t);
  put(join(dir, 'plugins/example/version'), 'old');
  await assert.rejects(installPlugins(dir, 'worker', async prepared => {
    prepareFixture(prepared);
    throw new Error('preparation failed');
  }), /preparation failed/);
  assert.equal(readFileSync(join(dir, 'plugins/example/version'), 'utf8'), 'old');
  assert.equal(existsSync(join(dir, '.toolbelt-plugin-install.lock')), false);
  assert.ok(readdirSync(dir).some(name => name.startsWith('.toolbelt-plugins-stage-')));
});

test('incomplete staged plugins are rejected before any installed entry is moved', t => {
  const root = fixture(t);
  const agent = join(root, 'agent');
  const prepared = join(root, 'prepared');
  put(join(agent, 'plugins/example/version'), 'old');
  prepareFixture(prepared);
  rmSync(join(prepared, 'plugins/pi-find-skills'), { recursive: true });
  assert.throws(() => publishPreparedPlugins(prepared, agent), /ENOENT/);
  assert.equal(readFileSync(join(agent, 'plugins/example/version'), 'utf8'), 'old');
  assert.equal(existsSync(join(agent, 'backups')), false);
});

test('publish failures restore replaced plugins and retain the new files for diagnosis', t => {
  const root = fixture(t);
  const agent = join(root, 'agent');
  const prepared = join(root, 'prepared');

  for (const name of ['alpha', 'beta', 'pi-find-skills', 'vertex-ai-tool-schema-fix']) {
    put(join(agent, 'plugins', name, 'version'), 'old');
  }

  put(join(agent, 'plugins/.toolbelt-plugins.json'), 'old receipt');
  prepareFixture(prepared, ['alpha', 'beta'], 'new');
  assert.throws(() => publishPreparedPlugins(prepared, agent, (source, target) => {
    if (source === join(prepared, 'plugins/beta')) {
      throw new Error('forced publish failure');
    }

    renameSync(source, target);
  }), /forced publish failure/);

  for (const name of ['alpha', 'beta', 'pi-find-skills', 'vertex-ai-tool-schema-fix']) {
    assert.equal(readFileSync(join(agent, 'plugins', name, 'version'), 'utf8'), 'old');
    assert.equal(readFileSync(join(prepared, 'plugins', name, 'version'), 'utf8'), 'new');
  }

  assert.equal(readFileSync(join(agent, 'plugins/.toolbelt-plugins.json'), 'utf8'), 'old receipt');
});

test('symlinked plugin roots, selected entries and backup roots stop before preparation', async t => {
  for (const relative of ['', 'plugins', 'plugins/pi-mcp-adapter', 'backups']) {
    const root = fixture(t);
    const agent = join(root, 'agent');
    const outside = join(root, 'outside');
    mkdirSync(outside);
    put(join(outside, 'witness'), 'untouched');
    const link = join(agent, relative);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(outside, link);
    let prepared = false;
    await assert.rejects(installPlugins(agent, 'worker', async () => { prepared = true; }), /symlink/);
    assert.equal(prepared, false);
    assert.equal(readFileSync(join(outside, 'witness'), 'utf8'), 'untouched');
    assert.equal(existsSync(join(agent, '.toolbelt-plugin-install.lock')), false);
  }
});

test('a symlinked destination scope cannot redirect scoped plugin installation', t => {
  const root = fixture(t);
  const prepared = join(root, 'prepared');
  const agent = join(root, 'agent');
  const outside = join(root, 'outside');
  prepareFixture(prepared, ['@example/tool']);
  mkdirSync(outside);
  mkdirSync(join(agent, 'plugins'), { recursive: true });
  symlinkSync(outside, join(agent, 'plugins/@example'));
  assert.throws(() => publishPreparedPlugins(prepared, agent), /symlink/);
  assert.deepEqual(readdirSync(outside), []);
  assert.equal(existsSync(join(agent, 'backups')), false);
});

test('a staged scope symlink cannot move plugin files out of another directory', t => {
  const root = fixture(t);
  const prepared = join(root, 'prepared');
  const outside = join(root, 'outside');
  put(join(prepared, 'toolbelt-plugins.json'), JSON.stringify({ packages: { '@example/tool': '1' } }));
  mkdirSync(join(prepared, 'plugins'));
  put(join(outside, 'tool/version'), 'untouched');
  symlinkSync(outside, join(prepared, 'plugins/@example'));
  assert.throws(() => publishPreparedPlugins(prepared, root), /symlink/);
  assert.equal(readFileSync(join(outside, 'tool/version'), 'utf8'), 'untouched');
  assert.equal(existsSync(join(root, 'agent')), false);
});

test('an existing installation lock is preserved rather than bypassed', async t => {
  const dir = fixture(t);
  const lock = join(dir, '.toolbelt-plugin-install.lock');
  mkdirSync(lock, { recursive: true });
  let prepared = false;
  await assert.rejects(installPlugins(dir, 'worker', async () => { prepared = true; }), /holds this lock/);
  assert.equal(prepared, false);
  assert.ok(existsSync(lock));
});

test('unsafe or conflicting staged plugin names cannot escape the plugin directory', t => {
  const root = fixture(t);
  const prepared = join(root, 'prepared');

  for (const name of ['../escape', '/absolute', '@scope/../../escape', 'pi-find-skills', 'vertex-ai-tool-schema-fix']) {
    put(join(prepared, 'toolbelt-plugins.json'), JSON.stringify({ packages: { [name]: '1' } }));
    assert.throws(() => publishPreparedPlugins(prepared, root), /Plugin names/);
    assert.equal(existsSync(join(root, 'agent')), false);
    assert.equal(existsSync(join(root, 'escape')), false);
  }
});

test('installer requires --pi-dir with an absolute path and rejects the old destination flag', async t => {
  await assert.rejects(installPlugins('relative', 'worker'), /absolute --pi-dir/);
  const script = fileURLToPath(new URL('../scripts/install-plugins.mjs', import.meta.url));

  for (const args of [[], ['--dir', '/unused'], ['--destination', '/unused'], ['--agent-dir', '/unused'], ['--pi-dir', 'relative']]) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
  }
});
