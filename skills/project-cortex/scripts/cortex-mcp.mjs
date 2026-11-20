#!/usr/bin/env node
import { Cortex, VERSION } from './cortex.mjs';
import { resume, search, show } from './queries.mjs';

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = maxLength => ({ type: 'string', minLength: 1, maxLength });
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const tools = new Map([
  ['context', {
    description: 'Read bounded CURRENT and INDEX excerpts for this checkout.',
    run: cortex => cortex.context()
  }],
  ['search', {
    description: 'Search local Markdown sections, decisions and failed attempts. Returns excerpts and line references.',
    properties: { query: string(200), limit: integer(1, 20), kind: { enum: ['decision', 'attempt'] } },
    required: ['query'],
    run: (cortex, args) => search(cortex, args.query, { limit: args.limit, kind: args.kind })
  }],
  ['show', {
    description: 'Read a bounded Markdown section by ID or file reference.',
    properties: { reference: string(1000), limit: integer(2, 12000) },
    required: ['reference'],
    run: (cortex, args) => show(cortex, args.reference, args.limit)
  }],
  ['resume', {
    description: 'Read the recorded next step, blockers and test evidence, checked against the current Git checkout.',
    run: cortex => resume(cortex)
  }]
]);

function validArguments(args, { properties = {}, required = [] }) {
  if (!record(args) || !required.every(key => Object.hasOwn(args, key))) return false;
  return Object.entries(args).every(([key, value]) => {
    if (!Object.hasOwn(properties, key)) return false;
    const spec = properties[key];
    if (spec.enum) return spec.enum.includes(value);
    if (spec.type === 'string') return typeof value === 'string' && Boolean(value.trim()) && value.length <= spec.maxLength;
    return Number.isInteger(value) && value >= spec.minimum && value <= spec.maximum;
  });
}

function session(root) {
  let phase = 'new';
  return message => {
    const id = Number.isSafeInteger(message?.id) || typeof message?.id === 'string' ? message.id : null;
    const response = item => ({ jsonrpc: '2.0', id, ...item });
    const error = (code, message) => response({ error: { code, message } });
    if (!record(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return error(-32600, 'Invalid request');
    if (!Object.hasOwn(message, 'id')) {
      if (message.method === 'notifications/initialized' && phase === 'initialized') phase = 'ready';
      return;
    }
    if (id === null) return error(-32600, 'Invalid request ID');
    if (message.method === 'ping') return response({ result: {} });
    const params = message.params;
    if (message.method === 'initialize') {
      if (phase !== 'new' || !record(params?.clientInfo) || !record(params.capabilities) || typeof params.protocolVersion !== 'string') {
        return error(-32602, 'Invalid initialization');
      }
      phase = 'initialized';
      return response({ result: {
        protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
        serverInfo: { name: 'project-cortex', version: VERSION },
        capabilities: { tools: {} }
      } });
    }
    if (phase !== 'ready') return error(-32000, 'Initialize the session first');
    if (message.method === 'tools/list') return response({ result: {
      tools: [...tools].map(([name, { description, properties = {}, required = [] }]) => ({
        name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false },
        annotations: { readOnlyHint: true, openWorldHint: false }
      }))
    } });
    if (message.method !== 'tools/call') return error(-32601, 'Method not found');
    const tool = tools.get(params?.name);
    const args = params?.arguments === undefined ? {} : params.arguments;
    if (!tool) return error(-32602, 'Unknown tool');
    if (!validArguments(args, tool)) return error(-32602, 'Invalid tool arguments');
    const content = text => [{ type: 'text', text }];
    try { return response({ result: { content: content(JSON.stringify(tool.run(new Cortex(root), args))) } }); }
    catch (cause) { return response({ result: { isError: true, content: content(cause.message) } }); }
  };
}

async function* frames(input) {
  const limit = 64 * 1024;
  let pieces = [], size = 0;
  for await (const chunk of input) {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start), end = newline < 0 ? chunk.length : newline;
      size += end - start;
      if (size <= limit) pieces.push(chunk.subarray(start, end));
      if (newline >= 0) {
        yield size <= limit ? Buffer.concat(pieces, size) : null;
        pieces = [];
        size = 0;
      }
      start = end + 1;
    }
  }
}

try {
  const [flag, project, ...rest] = process.argv.slice(2);
  if (flag !== '--root' || !project || rest.length) throw new Error('Usage: node cortex-mcp.mjs --root <project>');
  const root = new Cortex(project).root;
  const respond = session(root), decoder = new TextDecoder('utf-8', { fatal: true });
  for await (const frame of frames(process.stdin)) {
    let reply;
    try {
      if (!frame) throw new Error('Message exceeds limit');
      reply = respond(JSON.parse(decoder.decode(frame)));
    } catch {
      reply = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid UTF-8 JSON message or message exceeds limit' } };
    }
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
  }
} catch (cause) {
  process.stderr.write('Project Cortex MCP: ' + cause.message + '\n');
  process.exitCode = 1;
}
