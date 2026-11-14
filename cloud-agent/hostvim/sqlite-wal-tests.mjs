// test SQLite WAL, cross-process coordination, crash recovery and restart persistence using disposable volume data only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { closeSync, constants, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

const suite = 'hostim-sqlite-wal-v1';
const role = process.env.HOSTIM_SQLITE_ROLE;
const children = new Set();

function openDatabase(path, busyTimeout = 15000) {
  const database = new DatabaseSync(path);
  database.exec(`PRAGMA busy_timeout=${busyTimeout}; PRAGMA synchronous=FULL;`);
  return database;
}

// execute real SQLite operations in independent OS processes; IPC reports when a lock or commit has actually been reached.
async function runWorker() {
  const database = openDatabase(process.env.HOSTIM_SQLITE_DB, role === 'try-lock' ? 0 : 15000);

  if (role === 'lock-holder') {
    database.exec('BEGIN IMMEDIATE; UPDATE counter SET value=value+1;');
    process.send({ event: 'locked' });
    process.on('message', message => {
      if (message === 'release') {
        database.exec('COMMIT;');
        database.close();
        process.send({ event: 'done' }, () => process.disconnect());
      }
    });
  }
  else if (role === 'try-lock') {
    let blocked = false;
    let errcode;
    try {
      database.exec('BEGIN IMMEDIATE; ROLLBACK;');
    }
    catch (error) {
      errcode = error.errcode;
      blocked = errcode === 5; // SQLite's SQLITE_BUSY result means another process still owns the write lock.
    }
    database.close();
    process.send({ event: 'done', blocked, errcode }, () => process.disconnect());
  }
  else if (role === 'waiting-writer') {
    process.send({ event: 'attempting' });
    const start = Date.now();
    database.exec('BEGIN IMMEDIATE; UPDATE counter SET value=value+1; COMMIT;');
    database.close();
    process.send({ event: 'done', waitedMilliseconds: Date.now() - start }, () => process.disconnect());
  }
  else if (role === 'increment') {
    database.exec('BEGIN IMMEDIATE; UPDATE counter SET value=value+1; COMMIT;');
    database.close();
    process.send({ event: 'done' }, () => process.disconnect());
  }
  else if (role === 'stress-writer') {
    const insert = database.prepare('INSERT INTO ledger(writer, sequence, payload) VALUES (?, ?, ?)');
    const payload = 'x'.repeat(1024);
    for (let sequence = 0; sequence < 200; sequence += 1) {
      database.exec('BEGIN IMMEDIATE;');
      insert.run(process.env.HOSTIM_SQLITE_WRITER, sequence, payload);
      database.exec('UPDATE counter SET value=value+1; COMMIT;');
    }
    database.close();
    process.send({ event: 'done', transactions: 200 }, () => process.disconnect());
  }
  else if (role === 'crash-uncommitted' || role === 'crash-committed') {
    database.exec("PRAGMA wal_autocheckpoint=0; PRAGMA cache_size=4; PRAGMA cache_spill=ON; BEGIN IMMEDIATE; INSERT INTO records VALUES (42, 'crash-test');");
    if (role === 'crash-committed') {
      database.exec('COMMIT;');
    }
    else {
      // spill uncommitted pages into WAL so SIGKILL tests recovery from actual on-disk transaction data, not only a discarded memory buffer.
      const insert = database.prepare('INSERT INTO records VALUES (?, ?)');
      for (let index = 0; index < 100; index += 1) {
        insert.run(43 + index, 'uncommitted'.repeat(512));
      }
    }
    process.send({ event: role === 'crash-committed' ? 'committed' : 'uncommitted' });
    process.on('message', () => {}); // keep the connection open until the parent kills this process with SIGKILL.
  }
  else {
    throw new Error(`Unknown test worker role: ${role}`);
  }
}

// retain IPC messages so a fast child cannot send its result before the caller begins waiting for it.
function startWorker(workerRole, path, extraEnvironment = {}) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `import(${JSON.stringify(import.meta.url)})`], {
    env: { ...process.env, ...extraEnvironment, HOSTIM_SQLITE_ROLE: workerRole, HOSTIM_SQLITE_DB: path, NODE_NO_WARNINGS: '1' },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  children.add(child);
  const messages = new Map();
  const events = new EventEmitter();
  let stderr = '';
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
  child.on('message', message => {
    messages.set(message.event, message);
    events.emit('message');
  });
  child.on('error', error => { stderr = error.message; });
  const exited = new Promise(resolveExit => {
    child.on('exit', (code, signal) => {
      children.delete(child);
      resolveExit({ code, signal });
      events.emit('message');
    });
  });

  return {
    child,
    exited,
    async wait(event) {
      const deadline = Date.now() + 30000;
      while (!messages.has(event)) {
        if (child.exitCode !== null || child.signalCode !== null) {
          throw new Error(`${workerRole} exited before ${event}: ${stderr}`);
        }
        const remaining = deadline - Date.now();
        assert.ok(remaining > 0, `timed out waiting for ${workerRole}: ${event}`);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), remaining);
        try {
          await once(events, 'message', { signal: controller.signal });
        }
        finally {
          clearTimeout(timer);
        }
      }
      return messages.get(event);
    },
  };
}

function initialize(path, schema) {
  const database = openDatabase(path);
  assert.equal(database.prepare('PRAGMA journal_mode=WAL').get().journal_mode, 'wal');
  database.exec(schema);
  database.close();
}

function assertIntegrity(database) {
  assert.equal(database.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
}

// fsync both the new file and its containing directory after an atomic rename; success tests the API, not physical power-loss durability.
function writeSyncedFile(path, contents, directory) {
  const temporary = `${path}.tmp`;
  const file = openSync(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC, 0o600);
  try {
    writeFileSync(file, contents);
    fsyncSync(file);
  }
  finally {
    closeSync(file);
  }
  renameSync(temporary, path);
  const parent = openSync(directory, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    fsyncSync(parent);
  }
  finally {
    closeSync(parent);
  }
}

async function runTests() {
  const trialId = process.env.HOSTIM_SQLITE_TRIAL_ID;
  assert.match(trialId ?? '', /^[a-z0-9-]+$/, 'a dedicated disposable trial ID is required');
  const directory = resolve(process.env.HOSTIM_SQLITE_TEST_ROOT ?? '/data/.hostim-sqlite-trial', trialId);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const bootId = randomUUID();
  const manifestPath = join(directory, 'manifest.json');
  const persistentPath = join(directory, 'persistent.db');
  const results = [];
  let persistentDatabase;

  async function check(name, operation) {
    const started = Date.now();
    const details = await operation();
    const result = { suite, trialId, bootId, test: name, passed: true, milliseconds: Date.now() - started, ...details };
    results.push(result);
    console.log(JSON.stringify(result));
  }

  let manifest;
  let phase;
  if (existsSync(manifestPath)) {
    phase = 'restart';
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    await check('new-process-after-restart', () => {
      assert.equal(manifest.suite, suite);
      assert.notEqual(manifest.bootId, bootId);
      return { previousBootId: manifest.bootId, bootCount: manifest.bootCount + 1 };
    });
    await check('persisted-database-after-restart', () => {
      const walBytesBeforeOpen = existsSync(`${persistentPath}-wal`) ? statSync(`${persistentPath}-wal`).size : 0;
      persistentDatabase = openDatabase(persistentPath);
      assert.equal(persistentDatabase.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
      assert.equal(persistentDatabase.prepare('SELECT marker FROM durable WHERE id=1').get().marker, manifest.marker);
      assertIntegrity(persistentDatabase);
      return { walBytesBeforeOpen, markerMatched: true, integrity: 'ok' };
    });
    await check('fsynced-file-after-restart', () => {
      const actual = createHash('sha256').update(readFileSync(join(directory, 'synced-marker.bin'))).digest('hex');
      assert.equal(actual, manifest.fileSha256);
      return { sha256Matched: true };
    });
    manifest.bootCount += 1;
    manifest.bootId = bootId;
    writeSyncedFile(manifestPath, JSON.stringify(manifest), directory);
  }
  else {
    phase = 'baseline';
    const lockingPath = join(directory, 'locking.db');
    initialize(lockingPath, 'CREATE TABLE counter(value INTEGER NOT NULL); INSERT INTO counter VALUES (0);');
    const reader = openDatabase(lockingPath);

    await check('wal-and-full-synchronous-mode', () => {
      assert.equal(reader.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
      assert.equal(reader.prepare('PRAGMA synchronous').get().synchronous, 2);
      return { journalMode: 'wal', synchronous: 'FULL', sqliteVersion: reader.prepare('SELECT sqlite_version() AS version').get().version };
    });

    await check('cross-process-locks-and-reader-during-write', async () => {
      const holder = startWorker('lock-holder', lockingPath);
      await holder.wait('locked');
      const challenger = startWorker('try-lock', lockingPath);
      const refusal = await challenger.wait('done');
      assert.equal(refusal.blocked, true, 'a second process must not acquire an existing write lock');
      assert.equal((await challenger.exited).code, 0);
      assert.equal(reader.prepare('SELECT value FROM counter').get().value, 0, 'a reader must see committed data while another process has an uncommitted write');

      const waiting = startWorker('waiting-writer', lockingPath);
      await waiting.wait('attempting');
      await delay(300);
      assert.equal(waiting.child.exitCode, null, 'the second writer must wait while the first writer retains its lock');
      holder.child.send('release');
      await holder.wait('done');
      const completion = await waiting.wait('done');
      assert.equal((await holder.exited).code, 0);
      assert.equal((await waiting.exited).code, 0);
      assert.ok(completion.waitedMilliseconds >= 250, 'the contending writer must actually wait for the lock');
      assert.equal(reader.prepare('SELECT value FROM counter').get().value, 2);
      return { immediateContention: 'SQLITE_BUSY', readerSawCommittedValue: true, writerWaitMilliseconds: completion.waitedMilliseconds };
    });

    await check('wal-shared-memory-and-snapshot-isolation', async () => {
      reader.exec('PRAGMA mmap_size=10485760; BEGIN;');
      assert.equal(reader.prepare('SELECT value FROM counter').get().value, 2);
      const writer = startWorker('increment', lockingPath);
      await writer.wait('done');
      assert.equal((await writer.exited).code, 0);
      assert.equal(reader.prepare('SELECT value FROM counter').get().value, 2, 'the open read transaction must retain its original snapshot');
      reader.exec('COMMIT;');
      assert.equal(reader.prepare('SELECT value FROM counter').get().value, 3, 'a new read must observe the other process commit');
      assert.ok(statSync(`${lockingPath}-shm`).size >= 32768);
      const mmapBytes = reader.prepare('PRAGMA mmap_size').get().mmap_size;
      assert.ok(mmapBytes > 0);
      assertIntegrity(reader);
      return { shmBytes: statSync(`${lockingPath}-shm`).size, mmapBytes, snapshotIsolation: true, integrity: 'ok' };
    });
    reader.close();

    await check('four-concurrent-writers-800-full-sync-transactions', async () => {
      const stressPath = join(directory, 'stress.db');
      initialize(stressPath, 'CREATE TABLE counter(value INTEGER NOT NULL); INSERT INTO counter VALUES (0); CREATE TABLE ledger(writer TEXT, sequence INTEGER, payload TEXT, PRIMARY KEY(writer, sequence));');
      const workers = Array.from({ length: 4 }, (_, index) => startWorker('stress-writer', stressPath, { HOSTIM_SQLITE_WRITER: String(index) }));
      const completions = await Promise.all(workers.map(worker => worker.wait('done')));
      const exits = await Promise.all(workers.map(worker => worker.exited));
      assert.ok(exits.every(exit => exit.code === 0));
      assert.equal(completions.reduce((sum, completion) => sum + completion.transactions, 0), 800);
      const database = openDatabase(stressPath);
      try {
        assert.equal(database.prepare('SELECT value FROM counter').get().value, 800);
        assert.equal(database.prepare('SELECT count(*) AS count FROM ledger').get().count, 800);
        assert.equal(database.prepare('SELECT sum(length(payload)) AS bytes FROM ledger').get().bytes, 819200);
        assertIntegrity(database);
      }
      finally {
        database.close();
      }
      return { writers: 4, committedTransactions: 800, payloadBytes: 819200, integrity: 'ok' };
    });

    for (const committed of [false, true]) {
      await check(committed ? 'sigkill-preserves-committed-wal' : 'sigkill-discards-uncommitted-transaction', async () => {
        const path = join(directory, committed ? 'committed-crash.db' : 'uncommitted-crash.db');
        initialize(path, 'CREATE TABLE records(id INTEGER PRIMARY KEY, payload TEXT);');
        const worker = startWorker(committed ? 'crash-committed' : 'crash-uncommitted', path);
        await worker.wait(committed ? 'committed' : 'uncommitted');
        const walBytesBeforeKill = statSync(`${path}-wal`).size;
        assert.ok(walBytesBeforeKill > 32, 'transaction pages must reach WAL before the writer is killed');
        worker.child.kill('SIGKILL');
        assert.equal((await worker.exited).signal, 'SIGKILL');
        const database = openDatabase(path);
        try {
          assert.equal(database.prepare('SELECT count(*) AS count FROM records').get().count, committed ? 1 : 0);
          if (committed) {
            assert.equal(database.prepare('SELECT payload FROM records WHERE id=42').get().payload, 'crash-test');
          }
          assertIntegrity(database);
        }
        finally {
          database.close();
        }
        return { signal: 'SIGKILL', walBytesBeforeKill, expectedRowsAfterRecovery: committed ? 1 : 0, integrity: 'ok' };
      });
    }

    let fileSha256;
    await check('file-and-directory-fsync', () => {
      const bytes = Buffer.from('hostim-disposable-fsync-test\n'.repeat(1024));
      const path = join(directory, 'synced-marker.bin');
      fileSha256 = createHash('sha256').update(bytes).digest('hex');
      writeSyncedFile(path, bytes, directory);
      assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), fileSha256);
      return { fileFsyncReturned: true, directoryFsyncReturned: true, readbackMatched: true };
    });

    await check('stage-uncheckpointed-wal-for-container-restart', () => {
      persistentDatabase = openDatabase(persistentPath);
      assert.equal(persistentDatabase.prepare('PRAGMA journal_mode=WAL').get().journal_mode, 'wal');
      persistentDatabase.exec('PRAGMA wal_autocheckpoint=0; CREATE TABLE durable(id INTEGER PRIMARY KEY, marker TEXT);');
      const marker = randomUUID();
      persistentDatabase.exec('BEGIN IMMEDIATE;');
      persistentDatabase.prepare('INSERT INTO durable VALUES (1, ?)').run(marker);
      persistentDatabase.exec('COMMIT;');
      assert.ok(statSync(`${persistentPath}-wal`).size > 32);
      manifest = { suite, trialId, bootId, initialBootId: bootId, bootCount: 1, marker, fileSha256 };
      writeSyncedFile(manifestPath, JSON.stringify(manifest), directory);
      return { walBytes: statSync(`${persistentPath}-wal`).size, connectionKeptOpen: true, nextAction: 'restart-container' };
    });
  }

  const summary = { suite, trialId, bootId, phase, passed: true, testsPassed: results.length, bootCount: manifest.bootCount, directory, nodeVersion: process.version, rssBytes: process.memoryUsage().rss, timestamp: new Date().toISOString() };
  console.log(JSON.stringify(summary));
  return { summary, persistentDatabase };
}

if (role) {
  await runWorker();
}
else {
  let outcome;
  try {
    outcome = await runTests();
  }
  catch (error) {
    for (const child of children) {
      child.kill('SIGKILL');
    }
    const summary = { suite, trialId: process.env.HOSTIM_SQLITE_TRIAL_ID, passed: false, error: error.message, stack: error.stack?.split('\n').slice(0, 4), timestamp: new Date().toISOString() };
    console.error(JSON.stringify(summary));
    outcome = { summary };
  }

  if (process.env.HOSTIM_SQLITE_TEST_ONCE === '1') {
    outcome.persistentDatabase?.close();
    process.exit(outcome.summary.passed ? 0 : 1);
  }
  else {
    // retain the live WAL connection until container termination; do not manually checkpoint it before the restart test.
    const retainedDatabase = outcome.persistentDatabase;
    const server = createServer((request, response) => {
      response.writeHead(request.url === '/healthz' ? (outcome.summary.passed ? 200 : 503) : 404, { 'Content-Type': 'application/json' });
      response.end(request.url === '/healthz' ? JSON.stringify(outcome.summary) : '{}');
    }).listen(8080, '0.0.0.0');
    server.on('close', () => { void retainedDatabase; });
    process.on('SIGTERM', () => { process.exit(0); });
    process.on('SIGINT', () => { process.exit(0); });
  }
}
