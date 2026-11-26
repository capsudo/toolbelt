import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseJsonc } from '../scripts/apply-config.mjs';

test('JSONC comments and trailing commas leave quoted strings unchanged', () => {
  const expected = {
    url: 'https://example.invalid/a//b?value=/*text*/',
    escaped: 'a quote " and a backslash \\ with // and /* */',
    comma: 'literal ,} and ,] inside a string',
  };
  const source = JSON.stringify(expected, null, 2)
    .replace('{', '{\n// a line comment\n/* a block comment */')
    .replace(/\n}$/, ',\n}')
    .replaceAll('\n', '\r\n');
  assert.deepEqual(parseJsonc(source), expected);
  assert.deepEqual(parseJsonc('[1, // first\n2, /* last */]'), [1, 2]);
});

test('JSONC rejects missing values and unterminated comments or strings', () => {
  for (const source of ['[,]', '{,}', '[1,,]', '{"name":,}', '{"name": 1 /* unfinished', '{"name": "unfinished}', 'true false']) {
    assert.throws(() => parseJsonc(source), SyntaxError, source);
  }
});

test('commented profile produces ordinary JSON in an explicit agent directory', t => {
  const dir = mkdtempSync(join(tmpdir(), 'toolbelt-jsonc-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const profile = join(dir, 'profile.jsonc');
  const piDir = join(dir, 'chosen-pi-directory');
  writeFileSync(profile, '{\n// local profile\n"settings.json": { "codemode": { "mode": "on", }, },\n}');
  const script = fileURLToPath(new URL('../scripts/apply-config.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, '--profile', profile, '--pi-dir', piDir], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(piDir, 'settings.json'), 'utf8')), { codemode: { mode: 'on' } });
});
