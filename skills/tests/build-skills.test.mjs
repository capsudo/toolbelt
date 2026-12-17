import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const buildSkills = fileURLToPath(new URL('../../ruler/build-skills.sh', import.meta.url));

test('packages read-only skills without leaving a temporary project or losing executable bits', t => {
  const root = mkdtempSync(join(tmpdir(), 'toolbelt-build-skills-'));
  const skill = join(root, 'fixture-skill');
  const scripts = join(skill, 'scripts');
  const scratch = join(root, 'scratch');
  const output = join(root, 'output');
  const ruler = join(root, 'ruler.mjs');
  t.after(() => {
    spawnSync('chmod', ['-R', 'u+w', root]);
    rmSync(root, { recursive: true, force: true });
  });

  mkdirSync(scripts, { recursive: true });
  mkdirSync(scratch);
  writeFileSync(join(skill, 'SKILL.md'), '# Fixture skill\n', { mode: 0o444 });
  writeFileSync(join(scripts, 'helper.sh'), '#!/bin/sh\n', { mode: 0o555 });
  chmodSync(scripts, 0o555);
  chmodSync(skill, 0o555);
  writeFileSync(ruler, `
    import { cpSync } from 'node:fs';
    import { join } from 'node:path';
    const root = process.argv[process.argv.indexOf('--project-root') + 1];
    cpSync(join(root, '.ruler/skills'), join(root, '.pi/skills'), { recursive: true });
  `);

  const result = spawnSync('bash', [buildSkills, ruler, output, skill], {
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: scratch },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(scratch), []);
  assert.equal(readFileSync(join(output, 'fixture-skill/SKILL.md'), 'utf8'), '# Fixture skill\n');
  assert.notEqual(statSync(join(output, 'fixture-skill/scripts/helper.sh')).mode & 0o100, 0);
  assert.equal(statSync(skill).mode & 0o777, 0o555);
});

test('packages flat read-only <name>.md skill files as <name>/SKILL.md', t => {
  const root = mkdtempSync(join(tmpdir(), 'toolbelt-build-flat-skills-'));
  const skillFile = join(root, 'flat-skill.md');
  const scratch = join(root, 'scratch');
  const output = join(root, 'output');
  const ruler = join(root, 'ruler.mjs');
  t.after(() => {
    spawnSync('chmod', ['-R', 'u+w', root]);
    rmSync(root, { recursive: true, force: true });
  });

  mkdirSync(scratch);
  writeFileSync(skillFile, '# Flat skill\n', { mode: 0o444 });
  chmodSync(skillFile, 0o444);
  writeFileSync(ruler, `
    import { cpSync } from 'node:fs';
    import { join } from 'node:path';
    const root = process.argv[process.argv.indexOf('--project-root') + 1];
    cpSync(join(root, '.ruler/skills'), join(root, '.pi/skills'), { recursive: true });
  `);

  const result = spawnSync('bash', [buildSkills, ruler, output, skillFile], {
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: scratch },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(scratch), []);
  assert.equal(readFileSync(join(output, 'flat-skill/SKILL.md'), 'utf8'), '# Flat skill\n');
});
