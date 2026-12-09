import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { anchor, readMapping } from '../worker-project/scripts/project.mjs';

test('a neutral mapping path does not require pi settings', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-mapping-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const mapping = join(temp, 'controller', 'codespaces', 'demo.json');

  anchor('owner/demo', 'demo', mapping, 'demo-abc');
  const current = readMapping(mapping);
  assert.equal(current.codespace, 'demo-abc');
  assert.equal(current.remoteCwd, '/workspaces/demo');
  writeFileSync(mapping, JSON.stringify({ ...current, gh: '/existing/wrapper' }));

  anchor('owner/demo', 'demo', mapping);
  assert.equal(readMapping(mapping).gh, '/existing/wrapper');
  assert.equal(readMapping(mapping).codespace, 'demo-abc');
  assert.throws(() => anchor('another/demo', 'demo', mapping), /differs/);
});

test('reject invalid mappings before connecting', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-mapping-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const mapping = join(temp, 'demo.json');
  assert.throws(() => anchor('owner/demo', '..', mapping), /project/);
  assert.throws(() => anchor('owner/demo', 'demo', mapping, '--flag'), /Codespace/);
  anchor('owner/demo', 'demo', mapping, 'demo-abc');
  const current = JSON.parse(readFileSync(mapping, 'utf8'));
  writeFileSync(mapping, JSON.stringify({ ...current, remoteCwd: '/etc' }));
  assert.throws(() => readMapping(mapping), /workspace/);
});

test('the CLI works through a Home Manager skill symlink', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-skill-link-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const mapping = join(temp, 'mapping.json');
  const installed = join(temp, 'worker-project');
  symlinkSync(fileURLToPath(new URL('../worker-project', import.meta.url)), installed);
  assert.match(readFileSync(join(installed, 'SKILL.md'), 'utf8'), /^name: worker-project$/m);

  execFileSync(process.execPath, [join(installed, 'scripts', 'project.mjs'), 'anchor', 'owner/demo', 'demo', mapping]);
  assert.equal(readMapping(mapping).project, 'demo');
});
