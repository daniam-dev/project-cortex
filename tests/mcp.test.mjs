import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Cortex } from '../skills/project-cortex/scripts/cortex.mjs';

test('MCP uses the bounded read APIs for one checkout and rejects writes, escapes and invalid frames', t => {
  const temporary = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temporary, 'cortex-mcp-test-'));
  t.after(() => {
    const resolved = fs.realpathSync(root);
    assert.equal(path.dirname(resolved), temporary);
    assert.ok(path.basename(resolved).startsWith('cortex-mcp-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  const cortex = new Cortex(root), setup = cortex.setup('--init');
  cortex.commit(setup.writes, false, null, setup.directories);
  const writer = new Cortex(root), base = writer.snapshot();
  writer.commit(writer.plan({ base, writes: {
    '.codex/memory/LEARNINGS.md': '# Polling\n\n## A-jitter: Polling jitter é\n- Origin: local test\n- Status: open\n- Conditions: Duplicate scheduling\n- Outcome: Failed\n'
  } }), false, base);
  fs.writeFileSync(path.join(root, '.codex/memory/journal/ignored.md'), '# Private\nPrivate rollback marker\n');
  const files = [...cortex.walk('.codex'), '.gitignore', 'AGENTS.md'];
  const snapshot = Object.fromEntries(files.map(file => [file, fs.readFileSync(path.join(root, file)).toString('base64')]));
  const request = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
  const call = (id, name, args) => request(id, 'tools/call', { name, arguments: args });
  const init = request(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  const messages = [
    request(0, 'tools/list'), init, request(11, 'tools/list'),
    { jsonrpc: '2.0', method: 'notifications/initialized' }, request(2, 'tools/list'),
    call(3, 'context'), call(4, 'search', { query: 'Jitter é', limit: 1, kind: 'attempt' }),
    call(5, 'show', { reference: 'A-jitter', limit: 20 }), call(6, 'resume'),
    call(7, 'no-news', {}), call(8, 'context', { root: '..' }), call(9, 'show', { reference: '../config.md' }),
    call(10, 'search', { query: 'Private rollback marker' }),
    call(12, 'show', { reference: 'journal/ignored.md' })
  ];
  const input = Buffer.concat([Buffer.from(messages.map(message => JSON.stringify(message) + '\n').join('')),
    Buffer.of(0x22, 0xff, 0x22, 10), Buffer.alloc(70_000, 0x20), Buffer.from('\n' + JSON.stringify(request(13, 'ping')) + '\n')]);
  const script = path.join(root, '.codex/cortex/cortex-mcp.mjs');
  const run = spawnSync(process.execPath, [script, '--root', root], { input, encoding: 'utf8', timeout: 15000 });
  assert.equal(run.status, 0, run.stderr);
  const replies = run.stdout.trimEnd().split('\n').map(line => JSON.parse(line));
  const messagesById = new Map(replies.map(message => [message.id, message]));
  const get = id => messagesById.get(id).result;
  const read = id => JSON.parse(get(id).content[0].text);
  assert.equal(messagesById.get(0).error.code, -32000);
  assert.equal(messagesById.get(11).error.code, -32000);
  assert.equal(get(1).protocolVersion, '2025-11-25');
  assert.deepEqual(get(2).tools.map(tool => tool.name), ['context', 'search', 'show', 'resume']);
  assert.ok(get(2).tools.every(tool => tool.annotations.readOnlyHint));
  assert.match(read(3).index.text, /LEARNINGS/);
  assert.equal(read(4).results[0].record.id, 'A-JITTER');
  assert.equal(read(5).text.length, 20);
  assert.equal(read(6).status, 'unknown');
  assert.equal(messagesById.get(7).error.code, -32602);
  assert.equal(messagesById.get(8).error.code, -32602);
  assert.equal(get(9).isError, true);
  assert.deepEqual(read(10).results, []);
  assert.equal(read(12).found, false);
  assert.equal(replies.filter(reply => reply.error?.code === -32700).length, 2);
  assert.deepEqual(get(13), {});
  assert.deepEqual([...cortex.walk('.codex'), '.gitignore', 'AGENTS.md'], files);
  for (const file of files) assert.equal(fs.readFileSync(path.join(root, file)).toString('base64'), snapshot[file]);
});
