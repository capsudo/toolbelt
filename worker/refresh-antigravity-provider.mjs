// Trigger a headless Antigravity provider and model refresh in T3 using a short-lived bearer session.
import { execFileSync } from 'node:child_process';

const t3Bin = process.env.T3_BIN || '/etc/profiles/per-user/worker/bin/t3';
const baseDir = process.env.T3_BASE_DIR || '/home/worker/.t3';
const wsUrl = process.env.T3_WS_URL || 'ws://127.0.0.1:3773/ws?orchestrationProtocol=2';
const timeoutMs = Number(process.env.T3_REFRESH_TIMEOUT_MS || 60_000);

const rawSession = execFileSync(
  t3Bin,
  [
    'auth', 'session', 'issue',
    '--base-dir', baseDir,
    '--scope', 'orchestration:read',
    '--ttl', '2m',
    '--json',
  ],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
);

const session = JSON.parse(rawSession);
const sessionId = session.sessionId;
const token = session.token;
if (!sessionId || !token) {
  throw new Error('t3 auth session issue did not return sessionId and token');
}

let exitCode = 0;
try {
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    let settled = false;
    const onSignal = (signal) => finish(new Error(`interrupted by ${signal}`));
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
      try { ws.close(); } catch {}
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(
      () => finish(new Error(`timed out after ${timeoutMs}ms waiting for server.refreshProviders`)),
      timeoutMs,
    );
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({
        _tag: 'Request',
        id: '1',
        tag: 'server.refreshProviders',
        payload: { instanceId: 'antigravity', refreshModels: true },
        headers: [],
      }));
    });

    ws.addEventListener('message', (event) => {
      const raw = typeof event.data === 'string' ? event.data : String(event.data);
      for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let parsed;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          continue;
        }
        const messages = Array.isArray(parsed) ? parsed : [parsed];
        for (const msg of messages) {
          if (!msg || typeof msg !== 'object') continue;
          if (msg._tag === 'Ping') {
            try { ws.send(JSON.stringify({ _tag: 'Pong' })); } catch {}
            continue;
          }
          if (msg._tag !== 'Exit' || String(msg.requestId ?? msg.id ?? '') !== '1') continue;
          if (msg.exit && msg.exit._tag === 'Success') {
            finish(null);
            return;
          }
          finish(new Error('server.refreshProviders returned failure exit'));
          return;
        }
      }
    });

    ws.addEventListener('error', () => {
      finish(new Error('WebSocket error during server.refreshProviders'));
    });

    ws.addEventListener('close', (event) => {
      if (!settled) {
        finish(new Error(`WebSocket closed before refresh response (code ${event.code})`));
      }
    });
  });
} catch (err) {
  console.error(`warning: ${err instanceof Error ? err.message : String(err)}`);
  exitCode = 1;
} finally {
  try {
    execFileSync(
      t3Bin,
      ['auth', 'session', 'revoke', '--base-dir', baseDir, sessionId],
      { stdio: 'ignore' },
    );
  } catch (revokeErr) {
    console.error(`warning: failed to revoke temporary T3 session ${sessionId}: ${revokeErr instanceof Error ? revokeErr.message : String(revokeErr)}`);
  }
}

process.exit(exitCode);
