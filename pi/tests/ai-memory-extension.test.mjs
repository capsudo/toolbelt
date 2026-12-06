import assert from 'node:assert/strict';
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

for (const disabled of [true, false]) {
  test(disabled ? 'missing-token session skips ai-memory hooks and MCP' : 'normal session uses the configured URL and runtime token', { skip }, async t => {
    setEnv(t, 'TOOLBELT_AI_MEMORY_DISABLED', disabled ? '1' : undefined);
    setEnv(t, 'AI_MEMORY_AUTH_TOKEN', 'fixture-runtime-token');
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      requests.push({ url: String(url), headers: new Headers(options.headers) });
      return new Response(null, { status: 503 });
    });
    const { default: activate } = await import(pathToFileURL(extensionFile).href);
    const hooks = [];
    activate({ on: event => hooks.push(event), registerTool() {} });

    if (disabled) {
      assert.deepEqual(hooks, []);
      assert.deepEqual(requests, []);
    } else {
      assert.ok(hooks.includes('session_start'));
      assert.equal(requests.length, 1);
      const serverUrl = process.env.PI_AI_MEMORY_TEST_SERVER_URL.replace(/\/+$/, '');
      const expectedUrl = new URL(serverUrl.endsWith('/mcp') ? serverUrl : `${serverUrl}/mcp`);
      const requestUrl = new URL(requests[0].url);
      assert.equal(requestUrl.origin + requestUrl.pathname, expectedUrl.origin + expectedUrl.pathname);
      assert.equal(requests[0].headers.get('authorization'), 'Bearer fixture-runtime-token');
    }
  });
}
