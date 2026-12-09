// inspect a prepared plugin tree and load only its native keyring binding, without starting Pi or accessing credentials.
import assert from 'node:assert/strict';
import { readFileSync, lstatSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { loadPlugins } from './apply-config.mjs';

const root = resolve(process.argv[2] ?? '');
assert.ok(process.argv[2], 'Usage: node pi/scripts/check-plugins.mjs PI_DIRECTORY');
const installed = JSON.parse(readFileSync(join(root, 'plugins/.toolbelt-plugins.json')));
// existing worker receipts may still use the old setup name.
const specs = loadPlugins(installed.setup === 'cloud' ? 'worker' : installed.setup);

for (const [name, version] of Object.entries(specs.packages)) {
  const dir = join(root, 'plugins', name);
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json')));
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, version);
  assert.ok(manifest.pi);
  assert.equal(existsSync(join(dir, 'node_modules/@earendil-works/pi-coding-agent')), false);
  assert.equal(lstatSync(join(dir, 'node_modules')).isSymbolicLink(), false);
  assert.equal(existsSync(join(dir, 'node_modules/.package-lock.json')), false);
  console.log(`${name}@${version}: manifest and SDK isolation verified`);
}

const permission = join(root, 'plugins/@gotgenes/pi-permission-system');
assert.ok(readFileSync(join(permission, 'src/handlers/gates/tool-call-gate-pipeline.ts'), 'utf8').includes('const actionGate = orderedGates.find'));
assert.equal(readFileSync(join(permission, 'src/authority/authorizer-selection.ts'), 'utf8').includes('authorize: encloseInDelegationEnvelope'), false);
const review = join(root, 'plugins/@mzwing/pi-permission-auto-review');
assert.equal(JSON.parse(readFileSync(join(review, 'node_modules/@gotgenes/pi-permission-system/package.json'))).version, specs.packages['@gotgenes/pi-permission-system']);
assert.ok(readFileSync(join(review, 'dist/index.js'), 'utf8').includes('register(generation, service);'));
assert.ok(readFileSync(join(root, 'plugins/pi-superpowers/skills/writing-skills/render-graphs.js'), 'utf8').includes("path.join(process.cwd(), 'diagrams', skillName)"));
assert.ok(existsSync(join(root, 'plugins/pi-find-skills/index.ts')));
assert.equal(existsSync(join(root, 'plugins/pi-find-skills/package.json')), false);
assert.ok(lstatSync(join(root, 'plugins/vertex-ai-tool-schema-fix/index.js')).isFile());
const adapterRequire = createRequire(join(root, 'plugins/pi-mcp-adapter/package.json'));
assert.ok(adapterRequire('@napi-rs/keyring'));
console.log('Source fixes verified. Native keyring binding loaded without credential-store operations.');
