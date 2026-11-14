// detect concurrent old/new instances by observing another instance update its own file after this process starts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';

const trialId = process.env.HOSTIM_LIFECYCLE_TRIAL_ID;
assert.match(trialId ?? '', /^[a-z0-9-]+$/);
const phase = process.env.HOSTIM_LIFECYCLE_PHASE ?? 'a';
const bootId = randomUUID();
const directory = resolve(process.env.HOSTIM_LIFECYCLE_ROOT ?? '/data/.hostim-lifecycle-trial', trialId);
mkdirSync(directory, { recursive: true, mode: 0o700 });
const ownFile = join(directory, `${bootId}.json`);
const shutdownDelay = Number(process.env.HOSTIM_LIFECYCLE_SHUTDOWN_MS ?? 8000);
const startedAt = new Date().toISOString();
let sequence = 0;
let shuttingDown = false;
const previousSequences = new Map();
const observedPeers = new Set();

function record(event, details = {}) {
  console.log(JSON.stringify({ suite: 'hostim-lifecycle-v1', trialId, phase, bootId, event, timestamp: new Date().toISOString(), ...details }));
}

function updateOwnFile() {
  sequence += 1;
  writeFileSync(`${ownFile}.tmp`, JSON.stringify({ bootId, phase, sequence, shuttingDown, startedAt }), { mode: 0o600 });
  renameSync(`${ownFile}.tmp`, ownFile);
}

function inspectPeers() {
  for (const name of readdirSync(directory)) {
    if (!name.endsWith('.json') || name === `${bootId}.json`) {
      continue;
    }
    let peer;
    try {
      peer = JSON.parse(readFileSync(join(directory, name), 'utf8'));
    }
    catch (error) {
      if (error.code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    const previous = previousSequences.get(peer.bootId);
    if (previous !== undefined && peer.sequence > previous && !observedPeers.has(peer.bootId)) {
      observedPeers.add(peer.bootId);
      record('overlap-observed', { peerBootId: peer.bootId, peerPhase: peer.phase, peerShuttingDown: peer.shuttingDown, peerSequenceBefore: previous, peerSequenceAfter: peer.sequence });
    }
    previousSequences.set(peer.bootId, peer.sequence);
  }
}

record('started', { shutdownDelayMilliseconds: shutdownDelay });
updateOwnFile();
inspectPeers();
const updates = setInterval(updateOwnFile, 100);
const observations = setInterval(inspectPeers, 200);
const server = createServer((request, response) => {
  response.writeHead(request.url === '/healthz' ? 200 : 404, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ suite: 'hostim-lifecycle-v1', trialId, phase, bootId, shuttingDown }));
});
setTimeout(() => {
  server.listen(Number(process.env.HOSTIM_LIFECYCLE_PORT ?? 8080), '0.0.0.0', () => { record('ready'); });
}, 1000);
setTimeout(() => { record('observation-window-complete', { peerCount: observedPeers.size }); }, 12000);

function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  const began = Date.now();
  record('shutdown-started', { signal });
  updateOwnFile();
  setTimeout(() => {
    clearInterval(updates);
    clearInterval(observations);
    unlinkSync(ownFile);
    record('shutdown-finished', { signal, shutdownMilliseconds: Date.now() - began });
    process.exit(0);
  }, shutdownDelay);
}

process.on('SIGTERM', () => { shutdown('SIGTERM'); });
process.on('SIGINT', () => { shutdown('SIGINT'); });
