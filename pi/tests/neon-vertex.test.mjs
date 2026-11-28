import { test } from 'node:test';
import assert from 'node:assert/strict';

import register from '../extensions/vertex-ai-tool-schema-fix.js';

const model = { provider: 'vercel-ai-gateway', id: 'vmc/toolbelt-neon', api: 'anthropic-messages' };
const description = 'Reasoning effort for the memory digest';
const tiers = ['minimal', 'low', 'medium', 'high', 'max'];
const definition = { type: 'string', enum: tiers };

function tool(name, reasoning, required = []) {
  return {
    name,
    input_schema: {
      type: 'object',
      properties: { reasoning, query: { type: 'string' } },
      required,
      $defs: { ReasoningTier: definition },
    },
  };
}

function run(payload, selected = model) {
  let beforeRequest;
  register({ on(event, handler) {
    assert.equal(event, 'before_provider_request');
    beforeRequest = handler;
  } });
  return beforeRequest?.({ payload }, { model: selected }) ?? payload;
}

const optionalRef = {
  description,
  default: null,
  anyOf: [{ $ref: '#/$defs/ReasoningTier' }, { type: 'null' }],
};

const optionalInline = {
  description,
  type: ['string', 'null'],
  enum: [...tiers, null],
};

test('Neon sends an explicit optional string enum for both memory tools', () => {
  const payload = {
    model: model.id,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'low' },
    tools: [
      tool('memory_explore', optionalRef),
      tool('memory_query', optionalInline, ['query']),
      tool('unrelated', optionalRef),
    ],
  };
  const original = structuredClone(payload);
  const result = run(payload);

  assert.deepEqual(result.tools[0].input_schema.properties.reasoning, { description, ...definition });
  assert.deepEqual(result.tools[1].input_schema.properties.reasoning, { description, ...definition });
  assert.deepEqual(result.tools[1].input_schema.required, ['query']);
  assert.strictEqual(result.tools[2], payload.tools[2]);
  assert.strictEqual(result.thinking, payload.thinking);
  assert.strictEqual(result.output_config, payload.output_config);
  assert.equal(result.model, model.id);
  assert.deepEqual(payload, original);
  assert.strictEqual(run(result), result);
});

test('Neon resolves a direct local enum reference', () => {
  const payload = {
    model: model.id,
    tools: [tool('memory_explore', { $ref: '#/$defs/ReasoningTier', description })],
  };
  assert.deepEqual(run(payload).tools[0].input_schema.properties.reasoning, { description, ...definition });
});

test('other models and non-Messages requests keep their original declarations', () => {
  const payload = { model: model.id, tools: [tool('memory_explore', optionalRef)] };
  for (const selected of [
    { ...model, id: 'vmc/toolbelt-haiku' },
    { ...model, provider: 'anthropic' },
    { ...model, api: 'openai-completions' },
  ]) {
    assert.strictEqual(run(payload, selected), payload);
  }
  const differentRequest = { ...payload, model: 'vmc/toolbelt-haiku' };
  assert.strictEqual(run(differentRequest), differentRequest);
});

test('Neon leaves required fields and unknown schema shapes unchanged', () => {
  const payload = {
    model: model.id,
    tools: [
      tool('memory_explore', optionalRef, ['reasoning']),
      tool('memory_query', { anyOf: [definition, { type: 'integer' }] }),
      tool('memory_query', { $ref: '#/$defs/Missing' }),
    ],
  };
  assert.strictEqual(run(payload), payload);
});

test('Neon flattens the live ai-memory nullable oneOf string literals', () => {
  const reasoning = {
    description,
    default: null,
    anyOf: [{ oneOf: tiers.map(value => ({ type: 'string', const: value, description: value })) }, { type: 'null' }],
  };
  const payload = {
    model: model.id,
    tools: [tool('memory_explore', reasoning), tool('memory_query', reasoning)],
  };
  const result = run(payload);

  for (const { input_schema } of result.tools) {
    assert.deepEqual(input_schema.properties.reasoning, { description, ...definition });
  }
});
