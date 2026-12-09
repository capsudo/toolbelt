import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const [extension] = process.argv.slice(2);
const { registerCodespaceTools } = await import(pathToFileURL(extension).href);

test('registered tools require a trusted project and use the selected Codespace', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-codespace-tools-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const projects = join(temp, 'code');
  const anchor = join(projects, 'demo');
  const mapping = join(anchor, '.pi', 'worker-project.json');
  const legacyMapping = join(anchor, '.pi', 'cloud-project.json');
  const gh = join(temp, 'gh');
  mkdirSync(dirname(mapping), { recursive: true });
  writeFileSync(gh, '#!/bin/sh\n[ "$3" = "-c" ] && [ "$4" = "demo-abc" ] || exit 255\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
  const events = new Map();
  const tools = new Map();
  const pi = {
    on: (name, action) => events.set(name, action),
    registerTool: tool => tools.set(tool.name, tool),
  };
  registerCodespaceTools(pi, temp, projects);
  assert.equal(tools.size, 0);
  registerCodespaceTools(pi, anchor, projects);
  assert.deepEqual([...tools.keys()].sort(), ['bash', 'edit', 'read', 'write']);
  const start = isTrusted => events.get('session_start')({}, {
    isProjectTrusted: () => isTrusted,
    ui: { setStatus() {} },
  });
  const operation = async () => {
    const chunks = [];
    const result = await events.get('user_bash')().operations.exec('git status', anchor, {
      onData: chunk => chunks.push(chunk), signal: undefined, timeout: 1,
    });
    return { exitCode: result.exitCode, output: Buffer.concat(chunks).toString() };
  };

  start(false);
  await assert.rejects(operation, /Project trust/);
  start(true);
  await assert.rejects(operation, /missing or invalid/i);

  const data = JSON.stringify({
    project: 'demo', repository: 'owner/demo', codespace: 'demo-abc', remoteCwd: '/workspaces/demo', gh,
  });
  writeFileSync(legacyMapping, data);
  start(true);
  assert.equal((await operation()).exitCode, 0);

  writeFileSync(mapping, '{}');
  start(true);
  await assert.rejects(operation, /missing or invalid/i);

  writeFileSync(mapping, data);
  writeFileSync(legacyMapping, '{}');
  start(true);
  const success = await operation();
  assert.equal(success.exitCode, 0);
  assert.match(success.output, /codespace\nssh\n-c\ndemo-abc/);
  assert.match(success.output, /\/workspaces\/demo/);
  assert.match(success.output, /git status/);

  writeFileSync(gh, '#!/bin/sh\nexit 255\n', { mode: 0o700 });
  assert.equal((await operation()).exitCode, 255);
});
