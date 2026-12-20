import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { clientEnvironment, defaultSettings } from '../runtime.mjs';

const source = readFileSync(new URL('../runtime.mjs', import.meta.url), 'utf8');

test('install the pi extension with marker-based capture only when missing', () => {
  assert.match(source, /const extensionPath = '\/data\/pi\/extensions\/ai-memory-pi\.ts'/);
  assert.match(source, /if \(!existsSync\(extensionPath\)\)\s*\{\s*await runPrivate\('memory-pi-install', \['ai-memory', 'install-hooks', '--agent', 'pi', '--apply', '--capture-mode', 'allowlist'\]/);
  assert.ok(source.indexOf("runPrivate('memory-init'") < source.indexOf("runPrivate('memory-pi-install'"));
  assert.match(source, /extensionInstalled: true/);
  assert.doesNotMatch(source, /'--auth-token'/);
});

test('startup inspection sends no prompt', () => {
  assert.match(source, /type: 'get_state'/);
  assert.match(source, /type: 'get_available_models'/);
  assert.doesNotMatch(source, /type: 'prompt'/);
});

const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
const env = dockerfile.replace(/\\\n\s*/g, ' ').split('\n').filter(line => line.startsWith('ENV ')).join(' ');

test('ai-memory sets global LLM reasoning effort without a default provider', () => {
  assert.match(env, /\bAI_MEMORY_LLM_REASONING_EFFORT=high(?:\s|$)/);
  assert.doesNotMatch(env, /\bAI_MEMORY_LLM_PROVIDER=/);
});

test('ai-memory queues session summaries at session end with a dedicated consolidation model', () => {
  assert.match(env, /\bAI_MEMORY_CONSOLIDATE_ON_SESSION_END=true(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_LLM__CONSOLIDATION__PROVIDER=openai-oauth(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_LLM__CONSOLIDATION__MODEL=gpt-6\.3-astra(?:\s|$)/);
});

test('ai-memory schedules project reviews and requires approval before applying proposals', () => {
  assert.match(env, /\bAI_MEMORY_AUTO_IMPROVE__REQUIRE_APPROVAL=true(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_AUTO_IMPROVE__SCHEDULER__ENABLED=true(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_LLM__AUTO_IMPROVE__PROVIDER=openai-oauth(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_LLM__AUTO_IMPROVE__MODEL=gpt-6\.3-astra(?:\s|$)/);
  assert.doesNotMatch(env, /\bAI_MEMORY_LLM_PROVIDER=/);
});

test('ai-memory configures per-user preference learning with Astra via ChatGPT OAuth', () => {
  assert.match(env, /\bAI_MEMORY_PROFILE__ENABLED=true(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_PROFILE__SHARE=user(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_PROFILE__MIN_PROJECTS=2(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_PROFILE__INJECT_ON_SESSION_START=true(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_PROFILE__LLM=true(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_LLM__PROFILE__PROVIDER=openai-oauth(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_LLM__PROFILE__MODEL=gpt-6\.3-astra(?:\s|$)/);
});

test('ai-memory image sets retention periods', () => {
  assert.match(env, /\bAI_MEMORY_DECAY__OBSERVATION_RETENTION_DAYS=60(?:\s|$)/);
  assert.match(env, /\bAI_MEMORY_DECAY__LEDGER_RETENTION_MONTHS=3(?:\s|$)/);
});

test('ai-memory startup enables its API and web interface on container loopback', () => {
  const command = source.match(/startService\('ai-memory', \[([^\]]+)\], logDirectory\)/)?.[1];
  assert.ok(command, 'the ai-memory startup command must be present');
  assert.match(command, /'--bind', '127\.0\.0\.1:49374'/);
  assert.match(command, /'--enable-api'/);
  assert.match(command, /'--enable-web'/);
});

test('initial T3 settings enable only Pi and disable automatic thread continuation', () => {
  assert.deepEqual(defaultSettings(), {
    continueThreadsAfterServerUpdate: false,
    providerInstances: { pi: { driver: 'pi', enabled: true } },
  });
  assert.match(source, /spawn\('pi', \['--mode', 'rpc', '--no-session'\]/);
});

test('clients in the combined container do not inherit server credentials or its data directory', () => {
  const env = { HOME: '/data/home', AI_MEMORY_AUTH_TOKEN: 'server-only', AI_MEMORY_DATA_DIR: '/data/ai-memory' };
  assert.deepEqual(clientEnvironment(env), { HOME: '/data/home' });
  assert.equal(env.AI_MEMORY_DATA_DIR, '/data/ai-memory');
  assert.equal(env.AI_MEMORY_AUTH_TOKEN, 'server-only');
});
