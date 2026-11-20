import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { once, EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
import { Cortex } from '../skills/project-cortex/scripts/cortex.mjs';
import { codexLauncher, codexVersion } from '../skills/project-cortex/scripts/doctor.mjs';
import { resume } from '../skills/project-cortex/scripts/queries.mjs';

const events = ['sessionStart', 'userPromptSubmit', 'stop', 'interrupt'];
const tomlString = value => JSON.stringify(value);

function startResponsesFixture() {
  const pending = [], signal = new EventEmitter();
  const model = 'cortex-audit-fixture';
  const server = createServer((req, res) => {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: model, object: 'model' }] }));
      return;
    }
    if (req.method !== 'POST' || req.url !== '/v1/responses') {
      res.writeHead(404).end();
      return;
    }
    req.resume();
    req.once('end', () => {
      pending.push(res);
      signal.emit('request');
    });
  });
  return {
    server, model,
    async reply() {
      if (!pending.length) await once(signal, 'request', { signal: AbortSignal.timeout(10000) });
      const res = pending.shift();
      const message = { id: 'msg_fixture', type: 'message', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: 'FIXTURE_OK', annotations: [] }] };
      const response = { id: 'resp_fixture', model, object: 'response', created_at: 0, status: 'completed', output: [message],
        usage: { input_tokens: 4, output_tokens: 2, total_tokens: 6 } };
      const send = (type, fields) => res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...fields }) + '\n\n');
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      send('response.created', { response: { ...response, status: 'in_progress', output: [] } });
      send('response.output_item.done', { output_index: 0, item: message });
      send('response.completed', { response });
      res.end();
    }
  };
}

class AppServer {
  constructor(launch, cwd, settingsDirectory) {
    const [command, ...prefix] = launch;
    this.child = spawn(command, [...prefix, 'app-server', '--listen', 'stdio://'], {
      cwd, env: { ...process.env, CODEX_HOME: settingsDirectory }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
    });
    this.notifications = [];
    this.messages = new EventEmitter();
    this.requests = new Map();
    this.id = 0;
    const terminated = () => {
      for (const finish of this.requests.values()) finish({ error: { message: 'App Server exited' } });
    };
    this.child.once('error', terminated);
    this.child.once('exit', terminated);
    this.child.stdin.on('error', terminated);
    this.lines = createInterface({ input: this.child.stdout });
    this.lines.on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (this.requests.has(message.id)) this.requests.get(message.id)(message);
      if (message.id === undefined && ['hook/completed', 'turn/completed'].includes(message.method)) {
        this.notifications.push(message);
        this.messages.emit('event', message);
      }
    });
  }

  send(message) { this.child.stdin.write(JSON.stringify(message) + '\n'); }

  request(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const finish = message => {
        clearTimeout(timer);
        this.requests.delete(id);
        if (message.error) reject(new Error(method + ': ' + message.error.message));
        else resolve(message.result);
      };
      const timer = setTimeout(() => finish({ error: { message: 'timed out' } }), 12000);
      this.requests.set(id, finish);
      this.send({ id, method, params });
    });
  }

  wait(method, filter) {
    return new Promise((resolve, reject) => {
      const matches = message => message.method === method && filter(message.params);
      const recorded = this.notifications.find(matches);
      if (recorded) { resolve(recorded.params); return; }
      const timer = setTimeout(() => {
        this.messages.off('event', check);
        const summary = this.notifications.map(({ method, params }) => method + '/' + (params.run?.eventName ?? params.turn?.status ?? '?'));
        reject(new Error(method + ' timed out. Observed: ' + summary.join(', ')));
      }, 12000);
      function check(message) {
        if (!matches(message)) return;
        clearTimeout(timer);
        this.off('event', check);
        resolve(message.params);
      }
      this.messages.on('event', check);
    });
  }

  async close() {
    this.child.stdin.end();
    this.lines.close();
    if (this.child.exitCode === null && !this.child.signalCode) {
      const timer = setTimeout(() => this.child.kill(), 1500);
      try { await once(this.child, 'close'); } finally { clearTimeout(timer); }
    }
  }
}

async function run() {
  const launch = codexLauncher(process.argv[2]);
  const version = codexVersion(process.argv[2]);
  assert.ok(launch && version, 'Codex CLI is required. Pass the executable path after -- when needed.');
  const temporary = fs.realpathSync(os.tmpdir());
  const folder = fs.mkdtempSync(path.join(temporary, 'cortex-codex-evaluation-'));
  const project = path.join(folder, 'project');
  const cwd = path.join(project, 'nested checkout');
  const settingsDirectory = path.join(folder, 'codex-fixture-settings');
  const configFile = path.join(settingsDirectory, 'config.toml');
  const fixture = startResponsesFixture();
  let app;
  try {
    fs.mkdirSync(cwd, { recursive: true });
    fs.mkdirSync(settingsDirectory);
    const git = spawnSync('git', ['init', '--quiet', project], { encoding: 'utf8' });
    assert.equal(git.status, 0, git.stderr);
    const cortex = new Cortex(project), setup = cortex.setup('--init');
    cortex.commit(setup.writes, false, null, setup.directories);
    fixture.server.listen(0, '127.0.0.1');
    await once(fixture.server, 'listening');
    const baseUrl = 'http://127.0.0.1:' + fixture.server.address().port + '/v1';
    fs.writeFileSync(configFile, [
      'model = ' + tomlString(fixture.model), 'model_provider = "audit_fixture"',
      '[model_providers.audit_fixture]', 'name = "Cortex audit fixture"', 'wire_api = "responses"',
      'base_url = ' + tomlString(baseUrl), 'requires_openai_auth = false',
      'request_max_retries = 0', 'stream_max_retries = 0',
      '[projects.' + tomlString(project) + ']', 'trust_level = "trusted"',
      '[features]', 'hooks = true', '[mcp_servers.project_cortex]',
      'command = ' + tomlString(process.execPath),
      'args = ' + JSON.stringify([path.join(project, '.codex/cortex/cortex-mcp.mjs'), '--root', project])
    ].join('\n') + '\n');
    app = new AppServer(launch, cwd, settingsDirectory);
    await app.request('initialize', { clientInfo: { name: 'cortex-audit-evaluation', version: '1' }, capabilities: { experimentalApi: true } });
    app.send({ method: 'initialized' });
    const inventory = async () => (await app.request('hooks/list', { cwds: [cwd] })).data[0];
    const before = await inventory();
    assert.deepEqual(before.errors, []);
    assert.equal(before.hooks.length, 4);
    const edits = {};
    for (const hook of before.hooks) {
      assert.ok(events.includes(hook.eventName) && hook.enabled && hook.source === 'project' && hook.trustStatus === 'untrusted', 'Unexpected hook in review');
      assert.equal(path.relative(path.join(project, '.codex/hooks.json'), hook.sourcePath), '');
      const name = hook.eventName[0].toUpperCase() + hook.eventName.slice(1);
      const definition = cortex.hookDefinition(name).hooks[0];
      assert.equal(hook.command, definition.command);
      assert.equal(hook.timeoutSec, definition.timeout);
      edits[hook.key] = { trusted_hash: hook.currentHash };
    }
    assert.equal(Object.keys(edits).length, events.length);
    const update = await app.request('config/batchWrite', {
      filePath: configFile, edits: [{ keyPath: 'hooks.state', value: edits, mergeStrategy: 'upsert' }], reloadUserConfig: true
    });
    assert.equal(path.relative(configFile, update.filePath), '');
    assert.ok((await inventory()).hooks.every(hook => hook.trustStatus === 'trusted'));
    assert.deepEqual(new Cortex(project).state().observed, {});

    const { thread } = await app.request('thread/start', { cwd, ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only' });
    const registered = await app.request('mcpServerStatus/list', { threadId: thread.id, serverName: 'project_cortex', detail: 'toolsAndAuthOnly' });
    assert.deepEqual(Object.keys(registered.data[0].tools).sort(), ['context', 'resume', 'search', 'show']);
    const query = await app.request('mcpServer/tool/call', {
      threadId: thread.id, server: 'project_cortex', tool: 'search', arguments: { query: 'audit-no-match' }
    });
    assert.equal(JSON.parse(query.content[0].text).total, 0);
    const start = async () => (await app.request('turn/start', {
      threadId: thread.id, input: [{ type: 'text', text: 'Respond only with FIXTURE_OK.', text_elements: [] }]
    })).turn;
    const hook = (name, turn) => app.wait('hook/completed', p => p.threadId === thread.id && p.run.eventName === name && (!turn || p.turnId === turn.id));
    const completed = turn => app.wait('turn/completed', p => p.threadId === thread.id && p.turn.id === turn.id);

    const routine = await start();
    const sessionStart = await hook('sessionStart');
    const prompt = await hook('userPromptSubmit', routine);
    assert.equal(sessionStart.run.status, 'completed');
    assert.equal(prompt.run.status, 'completed');
    new Cortex(project).noNews({ session: thread.id, turn: routine.id }, false);
    await fixture.reply();
    assert.equal((await completed(routine)).turn.status, 'completed');
    const stop = await hook('stop', routine);
    assert.equal(stop.run.status, 'completed');
    assert.ok(!stop.run.entries.some(entry => entry.text.includes('cierre de memoria pendiente')));

    const unclosed = await start();
    await hook('userPromptSubmit', unclosed);
    await fixture.reply();
    assert.equal((await completed(unclosed)).turn.status, 'completed');
    assert.ok((await hook('stop', unclosed)).run.entries.some(entry => entry.text.includes('cierre de memoria pendiente')));

    const cancel = await start();
    await hook('userPromptSubmit', cancel);
    await app.request('turn/interrupt', { threadId: thread.id, turnId: cancel.id });
    const interrupted = await hook('interrupt', cancel);
    assert.equal(interrupted.run.status, 'completed');
    assert.equal((await completed(cancel)).turn.status, 'interrupted');
    const state = new Cortex(project).state();
    const outcome = turn => state.turns[cortex.turnKey(thread.id, turn.id)]?.outcome;
    assert.equal(outcome(routine), 'no-news');
    assert.equal(outcome(unclosed), 'pending');
    assert.equal(outcome(cancel), 'interrupted');
    assert.equal(resume(new Cortex(project)).pending.find(record => record.turn === cancel.id)?.outcome, 'interrupted');
    assert.doesNotMatch(JSON.stringify(state), /Respond only with FIXTURE_OK/);
    assert.deepEqual(new Cortex(project).check().errors, []);
    assert.equal(cortex.walk('.codex/memory/journal').length, 0);
    console.log(JSON.stringify({
      codex: version, layer: 'real Codex App Server hook delivery', model: 'local deterministic responses fixture',
      trust: 'exact reviewed hashes in temporary Codex configuration',
      delivered: events, outcomes: { routine: outcome(routine), unclosed: outcome(unclosed), interrupted: outcome(cancel) },
      mcp: 'discovered and called from the real Codex thread', agentTrial: 'not-run'
    }, null, 2));
  } finally {
    try { if (app) await app.close(); }
    finally {
      fixture.server.closeAllConnections();
      await new Promise(resolve => fixture.server.close(resolve));
      const resolved = fs.realpathSync(folder);
      assert.equal(path.dirname(resolved), temporary);
      assert.ok(path.basename(resolved).startsWith('cortex-codex-evaluation-'));
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  }
}

await run();
