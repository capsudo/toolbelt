// initialize persistent application state, supervise ai-memory and t3, and privately verify Pi without sending an LLM prompt.
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as proxyRequest } from 'node:http';
import { connect } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { applyT3Settings } from './t3-settings.mjs';

// create the initial t3 settings with Pi enabled and automatic thread continuation disabled.
export function defaultSettings() {
  return {
    continueThreadsAfterServerUpdate: false,
    providerInstances: { pi: { driver: 'pi', enabled: true } },
  };
}

// keep the server bearer and data directory out of client credential lookup
export function clientEnvironment(env = process.env) {
  const { AI_MEMORY_DATA_DIR, AI_MEMORY_AUTH_TOKEN, ...client } = env;
  return client;
}

// redirect child output to an owner-only file because startup output can contain pairing links or other application credentials.
export function startService(name, command, logDirectory, env = process.env) {
  const logPath = join(logDirectory, `${name}.log`);
  const descriptor = openSync(logPath, 'a', 0o600);
  const child = spawn(command[0], command.slice(1), { env, stdio: ['ignore', descriptor, descriptor] });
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

async function runPrivate(name, command, logDirectory, env = process.env) {
  const service = startService(name, command, logDirectory, env);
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
  const child = spawn('pi', ['--mode', 'rpc', '--no-session'], { env: clientEnvironment(), stdio: ['pipe', 'pipe', descriptor] });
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

const execute = promisify(execFile);
const activationCommand = ['home-manager', 'switch', '--flake', '/data/home/.config/home-manager#worker', '--option', 'accept-flake-config', 'true'];
const activationMarker = '/nix/var/nix/profiles/.worker-home-manager-activated';

async function readT3Version() {
  try {
    const { stdout } = await execute('t3', ['--version'], { timeout: 15000 });
    return stdout.trim().split('\n')[0];
  }
  catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    } else {
      throw error;
    }
  }
}

// forward HTTP and WebSocket traffic only to t3; ai-memory stays reachable exclusively over container loopback.
export function createProxy(getSummary) {
  const proxy = createServer((request, response) => {
    const summary = getSummary();
    if (request.url === '/healthz') {
      // keep the hosting health check satisfied while the worker is being set up.
      response.writeHead(summary.ready || summary.setupPending ? 200 : 503, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(summary));
    } else if (!summary.ready) {
      response.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      if (summary.setupPending) {
        response.end(summary.setupFailed ? 'Home Manager activation failed. Check /data/logs/home-manager.log; fix the error and restart to retry.\n' : 'Home Manager is activating the worker configuration.\n');
      } else {
        response.end('Applications are starting.\n');
      }
    } else {
      const upstream = proxyRequest({ hostname: '127.0.0.1', port: 3773, method: request.method, path: request.url, headers: request.headers }, reply => {
        response.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(response);
      });
      upstream.on('error', () => { response.writeHead(502); response.end(); });
      request.pipe(upstream);
    }
  });
  proxy.on('upgrade', (request, socket, head) => {
    if (!getSummary().ready) {
      socket.destroy();
      return;
    }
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
  return proxy;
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
    summary = { ...summary, ready: false, setupPending: false };
    emit('shutdown-started', { signal });
    proxy?.close();
    await Promise.all(services.map(service => stopService(service)));
    writeFileSync(join(trialDirectory, 'last-shutdown.json'), JSON.stringify({ bootId, completed: true, timestamp: new Date().toISOString() }), { mode: 0o600 });
    emit('shutdown-finished', { signal });
    process.exit(exitCode);
  }
  // 1. register shutdown handlers before starting any child processes.
  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.on('SIGINT', () => { void shutdown('SIGINT'); });

  // 2. keep the container reachable while waiting for T3 to become available.
  try {
    let t3Version = existsSync(activationMarker) ? await readT3Version() : null;
    if (stopping) { return; }
    summary.setupPending = t3Version === null;
    proxy = createProxy(() => summary).listen(8080, '0.0.0.0');

    if (t3Version === null) {
      rmSync(activationMarker, { force: true });
      emit('home-manager-activation-started');
      const activation = startService('home-manager', activationCommand, logDirectory);
      services.push(activation);
      const result = await activation.closed.catch(error => ({ code: null, errorCode: error.code }));
      services.pop();
      if (stopping) { return; }
      if (result.code === 0) { t3Version = await readT3Version(); }
      if (stopping) { return; }
      if (t3Version === null) {
        summary.setupFailed = true;
        emit('home-manager-activation-failed', { exitCode: result.code, errorCode: result.errorCode, logPath: activation.logPath });
        return;
      }

      // keep the marker under /nix so a replacement with an empty store activates again.
      writeFileSync(activationMarker, '', { mode: 0o600 });
      emit('home-manager-activation-finished');
    }
    summary.setupPending = false;

    // 3. prepare application state and install the pi memory extension before starting services.
    for (const directory of ['/data/t3/userdata', '/data/pi/extensions', trialDirectory, logDirectory]) {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
    }
    const settingsPath = '/data/t3/userdata/settings.json';
    applyT3Settings(settingsPath, '/data/home/.config/toolbelt/t3-settings.json', defaultSettings());
    await runPrivate('memory-init', ['ai-memory', 'init'], logDirectory);

    // install the official Pi client extension once, retaining an existing installation and its configuration.
    const extensionPath = '/data/pi/extensions/ai-memory-pi.ts';
    if (!existsSync(extensionPath)) {
      await runPrivate('memory-pi-install', ['ai-memory', 'install-hooks', '--agent', 'pi', '--apply', '--capture-mode', 'allowlist'], logDirectory, clientEnvironment());
    }
    assert.ok(existsSync(extensionPath), 'ai-memory must install the generated Pi extension');

    const versions = { t3: t3Version };
    for (const [name, command] of [['pi', 'pi'], ['aiMemory', 'ai-memory'], ['githubCli', 'gh']]) {
      const { stdout } = await execute(command, ['--version'], { timeout: 15000 });
      versions[name] = stdout.trim().split('\n')[0];
    }
    emit('versions', { versions, uid: process.getuid() });

    // 4. start and check ai-memory before starting T3, which launches pi on demand.
    const memory = startService('ai-memory', ['ai-memory', 'serve', '--transport', 'http', '--bind', '127.0.0.1:49374', '--enable-api', '--enable-web'], logDirectory);
    services.push(memory);
    await waitForHttp('http://127.0.0.1:49374/healthz');
    await runPrivate('memory-status', ['ai-memory', 'status'], logDirectory);
    emit('memory-ready', { bind: '127.0.0.1:49374' });

    const t3 = startService('t3', ['t3', 'serve', '--host', '127.0.0.1', '--port', '3773', '--base-dir', '/data/t3', '--no-browser', '--lan'], logDirectory, clientEnvironment());
    services.push(t3);

    // configure memory's private tailnet connection separately; the controller waits for login and retries tailscaled without restarting the application services.
    const tailscale = startService('tailscale-controller', [process.execPath, '/opt/worker/tailscale.mjs'], logDirectory);
    services.push(tailscale);

    for (const service of services) {
      service.closed.then(result => {
        if (!stopping) {
          emit('service-exited', { name: service.name, ...result });
          void shutdown('child-exit', 1);
        }
      }).catch(() => { void shutdown('child-spawn-error', 1); });
    }
    // 5. verify T3 and pi before accepting requests.
    await waitForHttp('http://127.0.0.1:3773/');
    const pi = await inspectPi(logDirectory);
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
    assert.equal(settings.providerInstances.pi.enabled, true, 'T3 must keep the Pi provider enabled');
    assert.ok(existsSync('/data/t3/userdata/statev2.sqlite'), 'T3 must create its persistent database');

    // 6. record this boot and mark T3 ready for proxy traffic.
    const markerPath = join(trialDirectory, 'persistence.json');
    const previous = existsSync(markerPath) ? JSON.parse(readFileSync(markerPath, 'utf8')) : null;
    const persistence = { marker: previous?.marker ?? randomUUID(), bootCount: (previous?.bootCount ?? 0) + 1, bootId };
    writeFileSync(markerPath, JSON.stringify(persistence), { mode: 0o600 });
    summary = { ready: true, bootId, versions, pi, memoryHealthy: true, t3HttpHealthy: true, piEnabledInT3: true, extensionInstalled: true, persistenceBootCount: persistence.bootCount, persistentMarkerPreserved: previous !== null, uid: process.getuid(), credentialsConfigured: false };

    emit('ready', summary);
  }
  catch (error) {
    emit('startup-failed', { error: error.message });
    await shutdown('startup-error', 1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
