import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const scriptsDirectory = fileURLToPath(new URL('../../skills/create-worker/scripts/', import.meta.url));

function writeExecutable(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, { mode: 0o755 });
  chmodSync(filePath, 0o755);
}

function startMockRpcWebSocketServer(onRequest) {
  const received = { authHeader: null, messages: [] };
  const sockets = new Set();
  const server = createServer();

  const encodeTextFrame = text => {
    const payload = Buffer.from(text, 'utf8');
    if (payload.length < 126) {
      return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
    }
    const header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
    return Buffer.concat([header, payload]);
  };

  server.on('upgrade', (req, socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    received.authHeader = req.headers.authorization || null;
    const key = req.headers['sec-websocket-key'];
    const accept = createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );

    let buffer = Buffer.alloc(0);
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 2) {
        const opcode = buffer[0] & 0x0f;
        const masked = (buffer[1] & 0x80) !== 0;
        let payloadLen = buffer[1] & 0x7f;
        let offset = 2;
        if (payloadLen === 126) {
          if (buffer.length < 4) return;
          payloadLen = buffer.readUInt16BE(2);
          offset = 4;
        }
        const maskOffset = offset;
        if (masked) offset += 4;
        if (buffer.length < offset + payloadLen) return;
        const payload = Buffer.from(buffer.subarray(offset, offset + payloadLen));
        if (masked) {
          const mask = buffer.subarray(maskOffset, maskOffset + 4);
          for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
        }
        buffer = buffer.subarray(offset + payloadLen);

        if (opcode === 0x8) {
          socket.end(Buffer.from([0x88, 0x00]));
          return;
        }
        if (opcode === 0x1) {
          const text = payload.toString('utf8');
          received.messages.push(JSON.parse(text));
          const reply = onRequest(JSON.parse(text));
          if (reply !== null && reply !== undefined) {
            socket.write(encodeTextFrame(JSON.stringify(reply)));
          }
        }
      }
    });
  });

  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `ws://127.0.0.1:${port}/ws?orchestrationProtocol=2`,
        received,
        close: () => new Promise(done => {
          for (const socket of sockets) socket.destroy();
          server.closeAllConnections?.();
          server.close(done);
        }),
      });
    });
  });
}

function runNodeScriptAsync(script, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-'], {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', status => resolve({ status, stdout, stderr }));
    child.stdin.end(script);
  });
}

test('refresh-antigravity-provider.mjs issues a scoped token, calls server.refreshProviders, and always revokes the session', async t => {
  const refreshScript = readFileSync(join(scriptsDirectory, 'refresh-antigravity-provider.mjs'), 'utf8');

  const runScript = async (replyFactory, extraEnv = {}) => {
    const temp = mkdtempSync(join(tmpdir(), 'toolbelt-refresh-test-'));
    t.after(() => rmSync(temp, { recursive: true, force: true }));
    const t3Log = join(temp, 't3-calls.jsonl');
    const fakeT3 = join(temp, 't3');
    writeExecutable(fakeT3, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(t3Log)}, JSON.stringify(args) + '\\n');
if (args[0] === 'auth' && args[1] === 'session' && args[2] === 'issue') {
  process.stdout.write(JSON.stringify({ sessionId: 'sess-test-123', token: 'bearer-secret-xyz' }) + '\\n');
}
`);

    const wsServer = await startMockRpcWebSocketServer(replyFactory);
    t.after(() => wsServer.close());

    const result = await runNodeScriptAsync(refreshScript, {
      ...process.env,
      T3_BIN: fakeT3,
      T3_BASE_DIR: join(temp, '.t3'),
      T3_WS_URL: wsServer.url,
      ...extraEnv,
    });

    const t3Calls = readFileSync(t3Log, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line));

    return { result, t3Calls, received: wsServer.received, baseDir: join(temp, '.t3') };
  };

  // Success path: sends exact RPC payload and revokes temporary session.
  const ok = await runScript(() => ({ _tag: 'Exit', requestId: '1', exit: { _tag: 'Success', value: { providers: [] } } }));
  assert.equal(ok.result.status, 0, ok.result.stderr);
  assert.equal(ok.received.authHeader, 'Bearer bearer-secret-xyz');
  assert.deepEqual(ok.received.messages, [{
    _tag: 'Request',
    id: '1',
    tag: 'server.refreshProviders',
    payload: { instanceId: 'antigravity', refreshModels: true },
    headers: [],
  }]);
  assert.deepEqual(ok.t3Calls, [
    ['auth', 'session', 'issue', '--base-dir', ok.baseDir, '--scope', 'orchestration:read', '--ttl', '2m', '--json'],
    ['auth', 'session', 'revoke', '--base-dir', ok.baseDir, 'sess-test-123'],
  ]);
  assert.equal(ok.result.stdout.includes('bearer-secret-xyz'), false);
  assert.equal(ok.result.stderr.includes('bearer-secret-xyz'), false);

  // Failure exit path: exits non-zero and STILL revokes the temporary session.
  const fail = await runScript(() => ({ _tag: 'Exit', requestId: '1', exit: { _tag: 'Failure', cause: {} } }));
  assert.notEqual(fail.result.status, 0);
  assert.deepEqual(fail.t3Calls[1], ['auth', 'session', 'revoke', '--base-dir', fail.baseDir, 'sess-test-123']);

  // Timeout path: exits non-zero and STILL revokes the temporary session.
  const timeout = await runScript(() => null, { T3_REFRESH_TIMEOUT_MS: '150' });
  assert.notEqual(timeout.result.status, 0);
  assert.match(timeout.result.stderr, /timed out/);
  assert.deepEqual(timeout.t3Calls[1], ['auth', 'session', 'revoke', '--base-dir', timeout.baseDir, 'sess-test-123']);
});
