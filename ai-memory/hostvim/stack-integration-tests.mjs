// exercise the real local MCP bridge, disposable wiki persistence, private t3 HTTP access and outbound SSH without provider credentials.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { StringDecoder } from 'node:string_decoder';
import { setTimeout as delay } from 'node:timers/promises';

assert.equal(process.getuid(), 1000, 'integration checks must run as the application user');
assert.equal(Boolean(process.env.HOSTIM_TOKEN), false, 'the Hostim account token must not be passed into the application');
const markerPath = '/data/trial/memory-test.json';
const previous = existsSync(markerPath) ? JSON.parse(readFileSync(markerPath, 'utf8')) : null;
const marker = previous?.marker ?? randomUUID();
const t3EnvironmentId = readFileSync('/data/t3/userdata/environment-id', 'utf8').trim();
if (previous?.t3EnvironmentId) {
  assert.equal(t3EnvironmentId, previous.t3EnvironmentId, 'the native T3 environment identity must survive app replacement');
}
const bridge = spawn('ai-memory', ['mcp-bridge', '--no-session-id'], { stdio: ['pipe', 'pipe', 'ignore'] });
const replies = new Map();
const decoder = new StringDecoder('utf8');
let buffer = '';
const closed = new Promise(resolve => { bridge.once('exit', (code, signal) => { resolve({ code, signal }); }); });
bridge.stdout.on('data', chunk => {
  buffer += decoder.write(chunk);
  let boundary;
  while ((boundary = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, boundary).replace(/\r$/, '');
    buffer = buffer.slice(boundary + 1);
    const record = JSON.parse(line);
    if ('id' in record) { replies.set(record.id, record); }
  }
});
let requestId = 0;

async function request(method, params) {
  const id = ++requestId;
  bridge.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  const deadline = Date.now() + 30000;
  while (!replies.has(id)) {
    assert.equal(bridge.exitCode, null, 'the native MCP bridge must stay running until it responds');
    assert.ok(Date.now() < deadline, `MCP request exceeded its deadline: ${method}`);
    await delay(50);
  }
  const reply = replies.get(id);
  assert.equal(reply.error, undefined, `MCP protocol request failed: ${method}`);
  assert.notEqual(reply.result?.isError, true, `MCP tool request failed: ${method}`);
  return reply.result;
}

try {
  await request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'hostim-disposable-trial', version: '1' } });
  bridge.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  const tools = await request('tools/list', {});
  assert.ok(tools.tools.some(tool => tool.name === 'memory_write_page'));
  assert.ok(tools.tools.some(tool => tool.name === 'memory_read_page'));
  const target = { workspace: 'hostim-trial', project: 'disposable', path: 'notes/container-persistence.md' };
  if (!previous) {
    await request('tools/call', { name: 'memory_write_page', arguments: { ...target, body: `# Disposable Hostim trial\n\nPersistence marker: ${marker}\n`, create_only: true } });
  }
  const page = await request('tools/call', { name: 'memory_read_page', arguments: target });
  assert.ok(JSON.stringify(page).includes(marker), 'the actual wiki read must return the expected disposable marker');
  writeFileSync(markerPath, JSON.stringify({ marker, t3EnvironmentId, verifiedAt: new Date().toISOString() }), { mode: 0o600 });
  console.log(JSON.stringify({ suite: 'hostim-stack-integration-v1', test: 'authenticated-mcp-wiki-write-and-read', passed: true, toolCount: tools.tools.length, existingMarkerPreserved: previous !== null, nativeT3IdentityPreserved: previous?.t3EnvironmentId ? true : null, inferenceRequestsSent: 0 }));
}
finally {
  bridge.stdin.end();
  const timer = setTimeout(() => { bridge.kill('SIGKILL'); }, 5000);
  await closed;
  clearTimeout(timer);
}

const ui = await fetch('http://127.0.0.1:8080/', { signal: AbortSignal.timeout(10000) });
assert.equal(ui.status, 200);
assert.match(ui.headers.get('content-type') ?? '', /text\/html/);
await ui.body?.cancel();
const health = await fetch('http://127.0.0.1:8080/healthz').then(response => response.json());
assert.equal(health.ready, true);
assert.equal(health.memoryHealthy, true);
assert.equal(health.piEnabledInT3, true);
console.log(JSON.stringify({ suite: 'hostim-stack-integration-v1', test: 'private-t3-proxy-and-stack-health', passed: true, bootId: health.bootId, persistenceBootCount: health.persistenceBootCount }));

for (const [application, port] of [['t3', 8080], ['ai-memory', 49374]]) {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, { headers: { Accept: 'text/event-stream' }, signal: AbortSignal.timeout(10000) });
  await response.body?.cancel();
  assert.equal(response.status, 401, `${application} must reject an unauthenticated MCP client`);
  console.log(JSON.stringify({ suite: 'hostim-stack-integration-v1', test: `${application}-mcp-rejects-unauthenticated-client`, passed: true, status: response.status }));
}

await new Promise((resolve, reject) => {
  const socket = connect(443, 'ssh.github.com');
  socket.setTimeout(10000);
  socket.once('data', data => {
    try {
      assert.match(data.toString('utf8'), /^SSH-2\.0-/);
      socket.destroy();
      resolve();
    }
    catch (error) {
      socket.destroy();
      reject(error);
    }
  });
  socket.once('error', reject);
  socket.once('timeout', () => { socket.destroy(); reject(new Error('outbound GitHub SSH banner deadline exceeded')); });
});
console.log(JSON.stringify({ suite: 'hostim-stack-integration-v1', test: 'outbound-github-ssh-over-443', passed: true, credentialsUsed: false }));

const metrics = {};
for (const [name, path] of [['memoryCurrentBytes', '/sys/fs/cgroup/memory.current'], ['memoryLimitBytes', '/sys/fs/cgroup/memory.max']]) {
  try {
    const value = readFileSync(path, 'utf8').trim();
    metrics[name] = /^\d+$/.test(value) ? Number(value) : value;
  }
  catch {
    metrics[name] = null;
  }
}
console.log(JSON.stringify({ suite: 'hostim-stack-integration-v1', test: 'resource-observation', ...metrics, timestamp: new Date().toISOString() }));
