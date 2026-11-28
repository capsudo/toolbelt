// Pi extension for Vertex-locked Neon: normalizes memory_query and memory_explore reasoning enum schemas so Vertex AI accepts them.
const neonId = 'vmc/toolbelt-neon';
const memoryTools = new Set(['memory_explore', 'memory_query']);

function resolveEnum(candidate, root) {
  const ref = candidate?.$ref;

  if (typeof ref !== 'string') {
    return candidate;
  }

  const match = /^#\/(\$defs|definitions)\/([\w-]+)$/.exec(ref);

  if (!match) {
    return undefined;
  }

  const definitions = root[match[1]];
  return definitions && Object.hasOwn(definitions, match[2]) ? definitions[match[2]] : undefined;
}

function stringEnum(candidate) {
  if (candidate?.type === 'string' && Array.isArray(candidate.enum)) {
    return candidate.enum;
  }

  const alternatives = candidate?.oneOf;

  // flatten ai-memory's named string literals without dropping constraints from other oneOf schemas.
  if (!Array.isArray(alternatives) || ![undefined, 'string'].includes(candidate.type) ||
      Object.keys(candidate).some(key => !['oneOf', 'type', 'title', 'description'].includes(key))) {
    return undefined;
  }

  const values = alternatives.map(branch => {
    if (!branch || ![undefined, 'string'].includes(branch.type) ||
        Object.keys(branch).some(key => !['const', 'enum', 'type', 'title', 'description'].includes(key))) {
      return undefined;
    }

    if (Object.hasOwn(branch, 'const') && !Object.hasOwn(branch, 'enum')) {
      return branch.const;
    }

    return Array.isArray(branch.enum) && branch.enum.length === 1 ? branch.enum[0] : undefined;
  });

  return new Set(values).size === values.length ? values : undefined;
}

function normalizeReasoning(property, root) {
  const { anyOf, oneOf, $ref, type, enum: values, default: defaultValue, ...metadata } = property;
  const alternatives = anyOf ?? oneOf;
  let choices;

  if (Array.isArray(alternatives) && alternatives.length === 2 && alternatives.some(branch => branch?.type === 'null')) {
    choices = stringEnum(resolveEnum(alternatives.find(branch => branch?.type !== 'null'), root));
  }
  else if (Array.isArray(type) && type.length === 2 && type.includes('string') && type.includes('null')) {
    choices = Array.isArray(values) ? values.filter(value => value !== null) : undefined;
  }
  else if (!alternatives && typeof $ref === 'string') {
    choices = stringEnum(resolveEnum(property, root));
  }

  if (!choices?.length || choices.some(value => typeof value !== 'string')) {
    return property;
  }

  // declare the enum's string type where Vertex validates the property, not only in its referenced schema.
  // Note: the tool treats null and an omitted reasoning field alike, so omission can still select its default.
  return {
    ...metadata,
    ...(defaultValue == null ? {} : { default: defaultValue }),
    type: 'string',
    enum: choices,
  };
}

function normalizeTool(tool) {
  const schema = tool?.input_schema;
  const reasoning = schema?.properties?.reasoning;

  if (!memoryTools.has(tool?.name) || schema?.type !== 'object' || tool.strict === true ||
      !reasoning || schema.required?.includes('reasoning')) {
    return tool;
  }

  const normalized = normalizeReasoning(reasoning, schema);

  if (normalized === reasoning) {
    return tool;
  }

  return { ...tool, input_schema: { ...schema, properties: { ...schema.properties, reasoning: normalized } } };
}

export default function register(pi) {
  pi.on('before_provider_request', ({ payload }, { model }) => {
    if (model?.provider !== 'vercel-ai-gateway' || model.api !== 'anthropic-messages' || model.id !== neonId ||
        payload?.model !== neonId || !Array.isArray(payload.tools)) {
      return;
    }

    const tools = payload.tools.map(normalizeTool);

    if (tools.some((tool, index) => tool !== payload.tools[index])) {
      return { ...payload, tools };
    }
  });
}
