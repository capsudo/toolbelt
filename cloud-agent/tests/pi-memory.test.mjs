import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { defaultSettings } from '../runtime.mjs';

const source = readFileSync(new URL('../runtime.mjs', import.meta.url), 'utf8');

test('the official ai-memory Pi extension is installed only when missing', () => {
  assert.match(source, /const extensionPath = '\/data\/pi\/extensions\/ai-memory-pi\.ts'/);
  assert.match(source, /if \(!existsSync\(extensionPath\)\)\s*\{\s*await runPrivate\('memory-pi-install', \['ai-memory', 'install-hooks', '--agent', 'pi', '--apply'\]/);
  assert.ok(source.indexOf("runPrivate('memory-init'") < source.indexOf("runPrivate('memory-pi-install'"));
  assert.match(source, /extensionInstalled: true/);
  assert.doesNotMatch(source, /'--auth-token'/);
});

test('startup inspection sends no prompt', () => {
  assert.match(source, /type: 'get_state'/);
  assert.match(source, /type: 'get_available_models'/);
  assert.doesNotMatch(source, /type: 'prompt'/);
});

test('ai-memory startup enables its API and web interface on container loopback', () => {
  const command = source.match(/startService\('ai-memory', \[([^\]]+)\], logDirectory\)/)?.[1];
  assert.ok(command, 'the ai-memory startup command must be present');
  assert.match(command, /'--bind', '127\.0\.0\.1:49374'/);
  assert.match(command, /'--enable-api'/);
  assert.match(command, /'--enable-web'/);
});

test('new T3 settings select the stable Home Manager launcher for pi only', () => {
  assert.deepEqual(defaultSettings(), {
    continueThreadsAfterServerUpdate: false,
    providerInstances: { pi: { driver: 'pi', enabled: true, config: { binaryPath: '/data/home/.local/bin/t3-pi-ai-memory' } } },
  });
  assert.match(source, /if \(!existsSync\(settingsPath\)\)\s*\{\s*writeFileSync\(settingsPath, JSON\.stringify\(defaultSettings\(\)\)/);
  assert.match(source, /spawn\('pi', \['--mode', 'rpc', '--no-session'\]/);
});
