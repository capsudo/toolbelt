import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const client = fileURLToPath(new URL('../client/harness-client.py', import.meta.url));
const binary = process.env.TOOLBELT_TEST_AI_MEMORY;
const skip = !binary && 'set TOOLBELT_TEST_AI_MEMORY to the ai-memory executable';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'memory client '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const data = join(home, 'data');
  const cwd = join(home, 'project', 'src');
  mkdirSync(data);
  mkdirSync(cwd, { recursive: true });
  const env = { HOME: home, AI_MEMORY_DATA_DIR: data, PATH: process.env.PATH };
  const payload = { cwd, session_id: 'fixture', conversationId: 'fixture', workspacePaths: [cwd] };
  function run(agent, event, input = JSON.stringify(payload), cli = binary) {
    const result = spawnSync('python3', ['-I', client, cli, 'http://127.0.0.1:1', agent, event], {
      env, input, cwd, encoding: 'utf8', timeout: 5000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /fixture-secret/);
    return result.stdout.trim();
  }
  function mark() {
    writeFileSync(join(home, 'marker'), 'workspace = "default"\nproject = "test"\n');
    symlinkSync(join(home, 'marker'), join(home, 'project', '.ai-memory.toml'));
  }
  return { data, env, run, mark, token: join(data, 'auth-token') };
}

for (const agent of ['codex', 'antigravity-cli']) {
  test(agent + ': missing or blank token disables hooks and memory tools', t => {
    const { run, token, mark } = fixture(t);
    mark();
    for (const value of [null, ' \n']) {
      if (value) { writeFileSync(token, value); }
      const hook = JSON.parse(run(agent, 'session-start', '{}', '/nonexistent'));
      if (agent === 'codex') {
        assert.equal(hook.systemMessage, 'ai-memory off');
      } else {
        assert.deepEqual(hook, {});
        assert.equal(run(agent, 'status', '{}', '/nonexistent'), 'ai-memory off');
      }
      const request = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      assert.deepEqual(JSON.parse(run(agent, 'mcp', request, '/nonexistent')).result.tools, []);
    }
  });

  test(agent + ': no marker disables capture but still starts the authenticated MCP bridge', { skip }, t => {
    const { data, run, token } = fixture(t);
    writeFileSync(token, 'fixture-secret\n', { mode: 0o600 });
    const output = JSON.parse(run(agent, 'session-start'));
    if (agent === 'codex') {
      assert.equal(output.systemMessage, 'ai-memory capture off');
    } else {
      assert.equal(run(agent, 'status'), 'ai-memory capture off');
    }
    assert.ok(!readdirSync(data).includes('hook-spool'));
    const stub = join(data, 'stub');
    writeFileSync(stub, '#!/bin/sh\ntest "$AI_MEMORY_AUTH_TOKEN" = fixture-secret || exit 1\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
    assert.deepEqual(run(agent, 'mcp', '', stub).split('\n'), ['mcp-bridge', '--no-session-id', '--server-url', 'http://127.0.0.1:1']);
  });

  test(agent + ': a linked ancestor marker enables native capture', { skip }, t => {
    const { data, run, token, mark } = fixture(t);
    writeFileSync(token, 'fixture-secret\n', { mode: 0o600 });
    mark();
    if (agent === 'antigravity-cli') {
      assert.equal(run(agent, 'status'), '');
    }
    const result = JSON.parse(run(agent, 'session-start'));
    assert.equal(result.systemMessage, undefined);
    const spool = join(data, 'hook-spool');
    const file = readdirSync(spool).find(name => name.endsWith('.json'));
    const entry = JSON.parse(readFileSync(join(spool, file), 'utf8'));
    assert.equal(entry.auth_mode, 'static');
    assert.equal(new URL(entry.url).searchParams.get('project'), 'test');
  });
}

test('environment override authenticates native hooks without changing the saved token', { skip }, t => {
  const { data, run, env, token, mark } = fixture(t);
  mark();
  writeFileSync(token, 'other');
  env.AI_MEMORY_AUTH_TOKEN = ' fixture-secret ';
  run('codex', 'user-prompt-submit');
  const files = readdirSync(data, { recursive: true });
  const queued = files.find(name => name.includes('hook-spool/') && name.endsWith('.json'));
  assert.equal(JSON.parse(readFileSync(join(data, queued))).token, 'fixture-secret');
  assert.equal(readFileSync(token, 'utf8'), 'other');
  assert.deepEqual(files.filter(name => name.endsWith('auth-token')), ['auth-token']);
});

test('blank environment falls back to XDG auth-token; status follows the supplied cwd', { skip }, t => {
  const { data, env, run, mark } = fixture(t);
  delete env.AI_MEMORY_DATA_DIR;
  env.XDG_DATA_HOME = data;
  env.AI_MEMORY_AUTH_TOKEN = ' ';
  mkdirSync(join(data, 'ai-memory'));
  writeFileSync(join(data, 'ai-memory/auth-token'), 'fixture-secret');
  const status = cwd => run('antigravity-cli', 'status', JSON.stringify({ cwd }));
  assert.equal(status(env.HOME), 'ai-memory capture off');
  mark();
  assert.equal(status(join(env.HOME, 'project')), '');
  assert.equal(status(env.HOME), 'ai-memory capture off');
});

test('missing hook fields or malformed JSON cannot enable capture', { skip }, t => {
  const { data, run, token } = fixture(t);
  writeFileSync(token, 'fixture-secret');
  for (const payload of ['{}', '{']) {
    assert.equal(JSON.parse(run('codex', 'user-prompt-submit', payload)).systemMessage, 'ai-memory capture off');
    assert.equal(run('antigravity-cli', 'status', payload), 'ai-memory capture off');
  }
  assert.ok(!readdirSync(data).includes('hook-spool'));
});

test('disabled MCP accepts initialization and ignores notifications', t => {
  const { run } = fixture(t);
  const input = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
  ].map(request => JSON.stringify({ jsonrpc: '2.0', ...request })).join('\n');
  const results = run('codex', 'mcp', input, '/nonexistent').split('\n').map(line => JSON.parse(line));
  assert.deepEqual(results.map(result => result.id), [1, 2]);
  assert.equal(results[0].result.protocolVersion, '2025-06-18');
  assert.deepEqual(results[1].result.tools, []);
});

test('environment-only hooks recover after interruption without overwriting an unrelated file', { skip }, t => {
  const { data, run, env, mark } = fixture(t);
  mark();
  env.AI_MEMORY_AUTH_TOKEN = 'fixture-secret';
  const directory = join(data, 'toolbelt-env');
  mkdirSync(directory);
  const link = join(directory, 'auth-token');
  symlinkSync('/proc/self/fd/42', link);
  run('codex', 'user-prompt-submit');
  assert.ok(!readdirSync(directory).includes('auth-token'));
  writeFileSync(link, 'unrelated');
  assert.deepEqual(JSON.parse(run('codex', 'user-prompt-submit')), {});
  assert.equal(readFileSync(link, 'utf8'), 'unrelated');
});
