import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../runtime.mjs', import.meta.url), 'utf8');

test('the official ai-memory Pi extension is installed only when missing', () => {
  assert.match(source, /const extensionPath = '\/data\/pi\/extensions\/ai-memory-pi\.ts'/);
  assert.match(source, /if \(!existsSync\(extensionPath\)\)\s*\{\s*await runPrivate\('memory-pi-install', \['ai-memory', 'install-hooks', '--agent', 'pi', '--apply'\]/);
  assert.ok(source.indexOf("runPrivate('memory-init'") < source.indexOf("runPrivate('memory-pi-install'"));
  assert.match(source, /extensionInstalled: true/);
  assert.doesNotMatch(source, /'--auth-token'/);
});

test('startup inspection sends no prompt and leaves the web UI unchanged', () => {
  assert.match(source, /type: 'get_state'/);
  assert.match(source, /type: 'get_available_models'/);
  assert.doesNotMatch(source, /type: 'prompt'/);
  assert.match(source, /'--enable-api'/);
  assert.doesNotMatch(source, /'--enable-web'/);
});
