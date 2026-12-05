// initialize persistent application state, supervise ai-memory and t3, and privately verify Pi without sending an LLM prompt.
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request as proxyRequest } from 'node:http';
import { connect } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

// create the initial t3 settings with Pi enabled and automatic thread continuation disabled.
export function defaultSettings() {
  return {
    continueThreadsAfterServerUpdate: false,
    providerInstances: { pi: { driver: 'pi', enabled: true, config: { binaryPath: '/data/home/.local/bin/t3-pi-ai-memory' } } },
  };
}

// redirect child output to an owner-only file because startup output can contain pairing links or other application credentials.
export function startService(name, command, logDirectory) {
  const logPath = join(logDirectory, `${name}.log`);
  const descriptor = openSync(logPath, 'a', 0o600);
  const child = spawn(command[0], command.slice(1), { stdio: ['ignore', descriptor, descriptor] });
  closeSync(descriptor);
  const closed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => { resolve({ code, signal }); });
  });
  return { name, child, closed, logPath };
}

// request child shutdown with SIGTERM and force SIGKILL only after the shutdown deadline.
export async function stopService(service, timeoutMilliseconds = 10000) {
  if (service.child.exitCode !== null || service.child.signalCode !== null) {
    return service.closed;
  }
  service.child.kill('SIGTERM');
  const timer = setTimeout(() => { service.child.kill('SIGKILL'); }, timeoutMilliseconds);
  try {
    return await service.closed;
  }
  finally {
    clearTimeout(timer);
  }
}

async function runPrivate(name, command, logDirectory) {
  const service = startService(name, command, logDirectory);
  const timer = setTimeout(() => { service.child.kill('SIGKILL'); }, 60000);
  try {
    const result = await service.closed;
    assert.equal(result.code, 0, `${name} did not complete; diagnostic output is retained privately`);
  }
  finally {
    clearTimeout(timer);
  }
}

async function waitForHttp(url) {
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      await response.body?.cancel();
      if (response.status === 200) {
        return;
      }
    }
    catch {
      // wait for the next attempt while the app initializes its database and HTTP listener.
    }
    await delay(500);
  }
  throw new Error(`readiness deadline exceeded for ${url}`);
}

// send inspection commands only; no prompt is sent, so this check cannot perform a model inference.
async function inspectPi(logDirectory) {
  const descriptor = openSync(join(logDirectory, 'pi-rpc.log'), 'a', 0o600);
  const child = spawn('pi', ['--mode', 'rpc', '--no-session'], { stdio: ['pipe', 'pipe', descriptor] });
  closeSync(descriptor);
  let buffer = '';
  const replies = new Map();
  const closed = new Promise(resolve => { child.once('exit', (code, signal) => { resolve({ code, signal }); }); });
  child.stdout.on('data', chunk => {
    buffer += chunk.toString('utf8');
    let boundary;
    while ((boundary = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, boundary).replace(/\r$/, '');
      buffer = buffer.slice(boundary + 1);
      try {
        const record = JSON.parse(line);
        if (record.type === 'response') { replies.set(record.id, record); }
      }
      catch {
        // protocol validation below requires the correlated successful replies, not unstructured extension output.
      }
    }
  });
  child.stdin.write(`${JSON.stringify({ id: 'trial-state', type: 'get_state' })}\n`);
  child.stdin.write(`${JSON.stringify({ id: 'trial-models', type: 'get_available_models' })}\n`);
  const deadline = Date.now() + 30000;
  try {
    while ((!replies.has('trial-state') || !replies.has('trial-models')) && Date.now() < deadline) {
      assert.equal(child.exitCode, null, 'Pi exited before responding to inspection commands');
      await delay(100);
    }
    assert.equal(replies.get('trial-state')?.success, true, 'Pi get_state must succeed');
    assert.equal(replies.get('trial-models')?.success, true, 'Pi model discovery must succeed');
    const diagnostics = readFileSync(join(logDirectory, 'pi-rpc.log'), 'utf8');
    assert.equal(/(?:failed to load extension|error loading extension|extension load error)/i.test(diagnostics), false, 'Pi must load the installed ai-memory extension');
    const data = replies.get('trial-models').data;
    return { rpcStateSucceeded: true, modelDiscoverySucceeded: true, discoveredModels: Array.isArray(data?.models) ? data.models.length : null, extensionLoadErrorDetected: false, inferenceRequestsSent: 0 };
  }
  finally {
    child.stdin.end();
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, 5000);
    await closed;
    clearTimeout(timer);
  }
}

async function main() {
  const bootId = randomUUID();
  const logDirectory = '/data/logs';
  const trialDirectory = '/data/trial';
  const services = [];
  let stopping = false;
  let proxy;
  let summary = { ready: false, bootId };
  const emit = (event, details = {}) => { console.log(JSON.stringify({ suite: 'hostim-full-stack-v1', event, bootId, timestamp: new Date().toISOString(), ...details })); };

  async function shutdown(signal, exitCode = 0) {
    if (stopping) { return; }
    stopping = true;
    summary = { ...summary, ready: false };
    emit('shutdown-started', { signal });
    proxy?.close();
    await Promise.all(services.map(service => stopService(service)));
    writeFileSync(join(trialDirectory, 'last-shutdown.json'), JSON.stringify({ bootId, completed: true, timestamp: new Date().toISOString() }), { mode: 0o600 });
    emit('shutdown-finished', { signal });
    process.exit(exitCode);
  }
  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.on('SIGINT', () => { void shutdown('SIGINT'); });

  try {
    for (const directory of ['/data/t3/userdata', '/data/pi/extensions', trialDirectory, logDirectory]) {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
    }
    const settingsPath = '/data/t3/userdata/settings.json';
    if (!existsSync(settingsPath)) {
      writeFileSync(settingsPath, JSON.stringify(defaultSettings()), { mode: 0o600 });
    }
    await runPrivate('memory-init', ['ai-memory', 'init'], logDirectory);

    // install the official Pi client extension once, retaining an existing installation and its configuration.
    const extensionPath = '/data/pi/extensions/ai-memory-pi.ts';
    if (!existsSync(extensionPath)) {
      await runPrivate('memory-pi-install', ['ai-memory', 'install-hooks', '--agent', 'pi', '--apply'], logDirectory);
    }
    assert.ok(existsSync(extensionPath), 'ai-memory must install the generated Pi extension');

    const execute = promisify(execFile);
    const versions = {};
    for (const [name, command] of [['t3', 't3'], ['pi', 'pi'], ['aiMemory', 'ai-memory'], ['githubCli', 'gh']]) {
      const { stdout } = await execute(command, ['--version'], { timeout: 15000 });
      versions[name] = stdout.trim().split('\n')[0];
    }
    emit('versions', { versions, uid: process.getuid() });

    const memory = startService('ai-memory', ['ai-memory', 'serve', '--transport', 'http', '--bind', '127.0.0.1:49374', '--enable-api', '--enable-web'], logDirectory);
    services.push(memory);
    await waitForHttp('http://127.0.0.1:49374/healthz');
    await runPrivate('memory-status', ['ai-memory', 'status'], logDirectory);
    emit('memory-ready', { bind: '127.0.0.1:49374' });

    const t3 = startService('t3', ['t3', 'serve', '--host', '127.0.0.1', '--port', '3773', '--base-dir', '/data/t3', '--no-browser', '--lan'], logDirectory);
    services.push(t3);

    // configure memory's private tailnet connection separately; the controller waits for login and retries tailscaled without restarting the application services.
    const tailscale = startService('tailscale-controller', [process.execPath, '/opt/cloud-agent/tailscale.mjs'], logDirectory);
    services.push(tailscale);

    for (const service of services) {
      service.closed.then(result => {
        if (!stopping) {
          emit('service-exited', { name: service.name, ...result });
          void shutdown('child-exit', 1);
        }
      }).catch(() => { void shutdown('child-spawn-error', 1); });
    }
    await waitForHttp('http://127.0.0.1:3773/');
    const pi = await inspectPi(logDirectory);
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
    assert.equal(settings.providerInstances.pi.enabled, true, 'T3 must keep the Pi provider enabled');
    assert.ok(existsSync('/data/t3/userdata/statev2.sqlite'), 'T3 must create its persistent database');

    const markerPath = join(trialDirectory, 'persistence.json');
    const previous = existsSync(markerPath) ? JSON.parse(readFileSync(markerPath, 'utf8')) : null;
    const persistence = { marker: previous?.marker ?? randomUUID(), bootCount: (previous?.bootCount ?? 0) + 1, bootId };
    writeFileSync(markerPath, JSON.stringify(persistence), { mode: 0o600 });
    summary = { ready: true, bootId, versions, pi, memoryHealthy: true, t3HttpHealthy: true, piEnabledInT3: true, extensionInstalled: true, persistenceBootCount: persistence.bootCount, persistentMarkerPreserved: previous !== null, uid: process.getuid(), credentialsConfigured: false };

    // forward HTTP and WebSocket traffic only to t3; ai-memory stays reachable exclusively over container loopback.
    proxy = createServer((request, response) => {
      if (request.url === '/healthz') {
        response.writeHead(summary.ready ? 200 : 503, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(summary));
      }
      else {
        const upstream = proxyRequest({ hostname: '127.0.0.1', port: 3773, method: request.method, path: request.url, headers: request.headers }, reply => {
          response.writeHead(reply.statusCode ?? 502, reply.headers);
          reply.pipe(response);
        });
        upstream.on('error', () => { response.writeHead(502); response.end(); });
        request.pipe(upstream);
      }
    });
    proxy.on('upgrade', (request, socket, head) => {
      const upstream = connect(3773, '127.0.0.1', () => {
        const headers = request.rawHeaders.reduce((lines, value, index, values) => index % 2 === 0 ? [...lines, `${value}: ${values[index + 1]}`] : lines, []);
        upstream.write(`${request.method} ${request.url} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
        if (head.length) { upstream.write(head); }
        socket.pipe(upstream).pipe(socket);
      });
      upstream.on('error', () => { socket.destroy(); });
      socket.on('error', () => { upstream.destroy(); });
      socket.on('close', () => { upstream.destroy(); });
    });
    proxy.listen(8080, '0.0.0.0', () => { emit('ready', summary); });
  }
  catch (error) {
    emit('startup-failed', { error: error.message });
    await shutdown('startup-error', 1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
