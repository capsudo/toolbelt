import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

const extensionFile = process.env.PI_AI_MEMORY_EXTENSION;
const skip = !extensionFile && 'set PI_AI_MEMORY_EXTENSION to the generated extension';

function setEnv(t, key, value) {
  const previous = process.env[key];
  t.after(() => {
    if (previous === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = previous;
    }
  });
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

for (const source of ['missing', 'blank', 'file', 'xdg', 'override', 'environment']) {
  test('pi credential lookup: ' + source, { skip }, async t => {
    const home = mkdtempSync(join(tmpdir(), 'toolbelt-token-'));
    t.after(() => rmSync(home, { force: true, recursive: true }));
    const xdg = source === 'xdg' ? join(home, 'custom') : undefined;
    const override = source === 'override' ? join(home, 'data') : undefined;
    setEnv(t, 'HOME', home);
    setEnv(t, 'XDG_DATA_HOME', xdg);
    setEnv(t, 'AI_MEMORY_DATA_DIR', override);
    setEnv(t, 'AI_MEMORY_AUTH_TOKEN', source === 'environment' ? 'env-token' : undefined);
    const dir = override ?? join(xdg ?? join(home, '.local/share'), 'ai-memory');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'client-token'), 'not-a-fallback', { mode: 0o600 });
    if (source !== 'missing') {
      writeFileSync(join(dir, 'auth-token'), source === 'blank' ? '  \n' : 'file-token\n', { mode: 0o600 });
    }
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      requests.push({ url: String(url), headers: new Headers(options.headers) });
      return new Response(null, { status: 503 });
    });
    const { default: activate } = await import(pathToFileURL(extensionFile).href);
    const hooks = new Map();
    const tools = [];
    activate({ on: (event, handler) => hooks.set(event, handler), registerTool: tool => tools.push(tool) });

    if (source === 'missing' || source === 'blank') {
      assert.deepEqual([...hooks.keys()], ['session_start']);
      const statuses = new Map();
      await hooks.get('session_start')({}, { ui: { setStatus: (key, text) => statuses.set(key, text) } });
      assert.deepEqual(statuses, new Map([['ai-memory', 'ai-memory off']]));
      assert.deepEqual(tools, []);
      assert.deepEqual(requests, []);
    } else {
      assert.ok(hooks.has('session_start'));
      assert.equal(requests.length, 1);
      const serverUrl = process.env.PI_AI_MEMORY_TEST_SERVER_URL.replace(/\/+$/, '');
      const expectedUrl = new URL(serverUrl.endsWith('/mcp') ? serverUrl : `${serverUrl}/mcp`);
      const requestUrl = new URL(requests[0].url);
      assert.equal(requestUrl.origin + requestUrl.pathname, expectedUrl.origin + expectedUrl.pathname);
      assert.equal(requests[0].headers.get('authorization'), source === 'environment' ? 'Bearer env-token' : 'Bearer file-token');
    }
  });
}

test('unmarked sessions keep memory tools and clear the capture warning after marker creation', { skip }, async t => {
  const home = mkdtempSync(join(tmpdir(), 'toolbelt-unmarked-'));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  setEnv(t, 'HOME', home);
  setEnv(t, 'AI_MEMORY_CAPTURE_OWNER', undefined);
  setEnv(t, 'AI_MEMORY_AUTH_TOKEN', 'fixture-runtime-token');
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url);
    requests.push(path);
    if (path.pathname.endsWith('/mcp')) {
      const tools = JSON.parse(options.body).method === 'tools/list' ? [{ name: 'memory_query' }] : [];
      return Response.json({ result: { tools } });
    } else {
      return new Response(null, { status: 503 });
    }
  });

  const { default: activate } = await import(pathToFileURL(extensionFile).href);
  const hooks = [];
  const tools = [];
  activate({ on: (event, handler) => hooks.push({ event, handler }), registerTool: tool => tools.push(tool.name) });
  const statuses = new Map();
  const ctx = {
    cwd: join(home, '.t3', 'scratch', 'thread'),
    ui: { setStatus: (key, text) => statuses.set(key, text) },
    sessionManager: { getSessionId: () => 'fixture' },
  };
  mkdirSync(ctx.cwd, { recursive: true });
  const emit = async event => {
    for (const hook of hooks) {
      if (hook.event === event) {
        await hook.handler({ prompt: 'fixture' }, ctx);
      }
    }
  };

  await emit('session_start');
  assert.equal(statuses.get('ai-memory'), 'ai-memory capture off');
  await emit('before_agent_start');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(tools, ['memory_query']);
  assert.ok(requests.every(url => url.pathname.endsWith('/mcp')));

  const project = join(home, 'project');
  ctx.cwd = join(project, 'src');
  mkdirSync(ctx.cwd, { recursive: true });
  ctx.sessionManager.getSessionId = () => 'project';
  await emit('session_start');
  assert.equal(statuses.get('ai-memory'), 'ai-memory capture off');
  writeFileSync(join(project, '.ai-memory.toml'), 'workspace = "default"\nproject = "fixture"\n');
  await emit('before_agent_start');
  assert.equal(statuses.get('ai-memory'), undefined);
  assert.ok(requests.some(url => url.pathname.endsWith('/handoff') && url.searchParams.get('project') === 'fixture'));

  await emit('session_start');
  assert.equal(statuses.get('ai-memory'), undefined);
});
