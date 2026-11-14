import assert from 'node:assert/strict';
import { test } from 'node:test';

let classifyFilesystem;
try {
  ({ classifyFilesystem } = await import('../storage-probe.mjs'));
}
catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') {
    throw error;
  }
}

test('accepts known local filesystems used by block-backed persistent volumes', () => {
  assert.equal(typeof classifyFilesystem, 'function', 'the filesystem safety check must exist');

  for (const type of [0xef53, 0x58465342, 0x9123683e]) {
    assert.equal(classifyFilesystem(type).supported, true);
  }
});

test('rejects network filesystems, temporary storage and container-layer storage', () => {
  assert.equal(typeof classifyFilesystem, 'function', 'the filesystem safety check must exist');

  for (const type of [0x6969, 0xff534d42, 0xfe534d42, 0x01021994, 0x794c7630]) {
    assert.equal(classifyFilesystem(type).supported, false);
  }
});

test('requires investigation for an unknown filesystem rather than assuming support', () => {
  assert.equal(typeof classifyFilesystem, 'function', 'the filesystem safety check must exist');
  assert.equal(classifyFilesystem(0x12345678).supported, false);
});
