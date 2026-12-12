#!/usr/bin/env bash
set -euo pipefail

node --input-type=module <<'JS'
// refuse to initialize apps while any diagnostic instance still has an active lifecycle file on this volume.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.env.HOSTIM_LIFECYCLE_ROOT ?? '/data/.hostim-lifecycle-trial';
if (existsSync(root)) {
  for (const directory of readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory())) {
    const files = readdirSync(join(root, directory.name));
    assert.equal(files.filter(name => name.endsWith('.json')).length, 0, 'the previous diagnostic instance must have completed shutdown');
  }
}
JS
