import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { installCodespace } from '../scripts/install-codespace.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'toolbelt-codespace-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const piDir = join(root, 'pi');
  const projectsDir = join(root, 'code');
  const bundledExtension = join(root, 'codespace-bridge.ts');
  const projectPi = join(projectsDir, 'demo', '.pi');
  const oldSkill = join(piDir, 'skills', 'cloud-project');
  const oldExtension = join(oldSkill, 'scripts', 'codespace.ts');
  mkdirSync(projectPi, { recursive: true });
  mkdirSync(join(oldSkill, 'scripts'), { recursive: true });
  writeFileSync(join(oldSkill, 'SKILL.md'), '---\nname: cloud-project\n---\n');
  writeFileSync(oldExtension, 'original extension');
  writeFileSync(bundledExtension, 'new extension');
  return { piDir, projectsDir, bundledExtension, projectPi, oldSkill, oldExtension };
}

test('install the shared extension without changing project settings or the old skill', t => {
  const f = fixture(t);
  const settings = join(f.projectPi, 'settings.json');
  const mapping = join(f.projectPi, 'cloud-project.json');
  const customGh = join(f.oldSkill, 'scripts', 'wrapper.mjs');
  const originalSettings = JSON.stringify({ extensions: ['other.js', f.oldExtension] });
  const originalMapping = JSON.stringify({ gh: customGh, codespace: 'demo-abc' });
  writeFileSync(customGh, 'private wrapper');
  writeFileSync(settings, originalSettings);
  writeFileSync(mapping, originalMapping);

  installCodespace(f);
  installCodespace(f);

  assert.equal(readFileSync(settings, 'utf8'), originalSettings);
  assert.equal(readFileSync(mapping, 'utf8'), originalMapping);
  assert.equal(readFileSync(f.oldExtension, 'utf8'), 'original extension');
  assert.equal(readFileSync(customGh, 'utf8'), 'private wrapper');
  assert.equal(readlinkSync(join(f.piDir, 'extensions', 'codespace-bridge.ts')), f.bundledExtension);
});

test('refuse to overwrite an unmanaged extension', t => {
  const f = fixture(t);
  mkdirSync(join(f.piDir, 'extensions'));
  const extension = join(f.piDir, 'extensions', 'codespace-bridge.ts');
  writeFileSync(extension, 'unrelated');

  assert.throws(() => installCodespace(f), /unmanaged extension/);
  assert.equal(readFileSync(extension, 'utf8'), 'unrelated');
  assert.equal(existsSync(f.oldExtension), true);
});
