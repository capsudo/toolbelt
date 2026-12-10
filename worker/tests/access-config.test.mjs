import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('the policy example permits only tagged clients to reach the tagged server on the memory port', () => {
  const policy = JSON.parse(readFileSync(new URL('../config/tailscale-policy.example.json', import.meta.url), 'utf8'));
  assert.deepEqual(policy.grants, [{ src: ['tag:ai-memory-client'], dst: ['tag:ai-memory-server'], ip: ['tcp:49374'] }]);
  assert.deepEqual(policy.tagOwners['tag:ai-memory-client'], ['autogroup:admin']);
  assert.deepEqual(policy.tagOwners['tag:ai-memory-server'], ['autogroup:admin']);
});

test('the host example retains loopback names and adds the short and fully qualified server names', () => {
  const source = readFileSync(new URL('../config/ai-memory-hostname.example.toml', import.meta.url), 'utf8');
  const hosts = JSON.parse(source.match(/^allowed_hosts = (.+)$/m)[1]);
  assert.deepEqual(hosts, ['localhost', '127.0.0.1', '::1', 'worker01', 'worker01.example-tailnet.ts.net']);
  assert.equal(hosts.includes('*'), false);
});
