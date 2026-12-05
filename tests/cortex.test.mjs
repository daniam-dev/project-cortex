import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Cortex, readInput, VERSION } from '../skills/project-cortex/scripts/cortex.mjs';

const script = fileURLToPath(new URL('../skills/project-cortex/scripts/cortex.mjs', import.meta.url));
const M = '.codex/memory/';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-test-'));
  const git = spawnSync('git', ['init', '--quiet', root], { encoding: 'utf8' });
  assert.equal(git.status, 0, git.stderr);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
function put(root, p, text) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), text); }
function read(root, p) { return fs.readFileSync(path.join(root, p), 'utf8'); }
function install(root) { const c = new Cortex(root); const p = c.setup('--init'); return c.commit(p.writes, false, null, p.directories); }
function tree(root) {
  const out = {};
  function visit(dir) { for (const n of fs.readdirSync(dir)) { const p = path.join(dir, n), s = fs.lstatSync(p); out[path.relative(root, p)] = s.isDirectory() ? 'dir' : s.isSymbolicLink() ? fs.readlinkSync(p) : fs.readFileSync(p).toString('base64'); if (s.isDirectory()) visit(p); } }
  visit(root); return out;
}
function run(root, args, input) { return spawnSync(process.execPath, [script, '--root', root, ...args], { encoding: 'utf8', input: input === undefined ? undefined : JSON.stringify(input) }); }
function apply(root, writes, close) { const c = new Cortex(root), p = { base: c.snapshot(), writes, ...(close ? { close } : {}) }; return c.commit(c.plan(p), false, p.base); }
function event(root, name, extra = {}) { return new Cortex(root).event({ hook_event_name: name, session_id: 's1', turn_id: 't1', ...extra }); }

test('empty repository, integration, idempotency and relocated local runtime', t => {
  const root = fixture(t);
  put(root, 'AGENTS.md', '# Instrucciones ajenas\n\nNo publicar.\n');
  put(root, '.codex/config.toml', 'model = "existing"\n');
  const foreign = { hooks: [{ type: 'command', command: 'echo existing' }] };
  put(root, '.codex/hooks.json', JSON.stringify({ description: 'Ajeno', hooks: { Stop: [foreign] } }));
  put(root, '.gitignore', 'dist/\n');
  install(root);
  assert.ok(read(root, 'AGENTS.md').startsWith('# Instrucciones ajenas\n\nNo publicar.\n'));
  assert.ok(read(root, 'AGENTS.md').length < 1300);
  assert.deepEqual(new Cortex(root).walk(M.slice(0, -1)), [M + 'CURRENT.md', M + 'INDEX.md']);
  assert.match(read(root, M + 'INDEX.md'), /## Rutas por tarea[\s\S]+CURRENT\.md\) · Trabajo activo/);
  assert.equal(read(root, '.codex/config.toml'), 'model = "existing"\n');
  assert.deepEqual(JSON.parse(read(root, '.codex/hooks.json')).hooks.Stop[0], foreign);
  const before = tree(root);
  assert.deepEqual(install(root), []);
  assert.deepEqual(tree(root), before);
  assert.deepEqual(new Cortex(root).check().errors, []);
  const copy = fixture(t); fs.cpSync(root, copy, { recursive: true });
  const local = spawnSync(process.execPath, [path.join(copy, '.codex/cortex/cortex.mjs'), '--root', copy, '--check'], { encoding: 'utf8' });
  assert.equal(local.status, 0, local.stderr + local.stdout);
});

test('read-only actions, all dry runs, ambiguous arguments and empty init preview', t => {
  const root = fixture(t), before = tree(root);
  for (const args of [[], ['--status'], ['--init', '--dry-run']]) {
    const r = run(root, args); assert.equal(r.status, 0, r.stderr); assert.deepEqual(tree(root), before);
  }
  assert.equal(run(root, ['--check']).status, 1); assert.deepEqual(tree(root), before);
  install(root); const installed = tree(root);
  for (const args of [[], ['--status'], ['--check'], ['--init', '--dry-run'], ['--repair', '--dry-run'], ['--consolidate', '--dry-run'], ['--upgrade', '--dry-run']]) {
    const r = run(root, args); assert.equal(r.status, 0, r.stderr); assert.deepEqual(tree(root), installed);
  }
  for (const args of [['--init', '--repair'], ['--check', '--dry-run'], ['--plan', '-'], ['--unknown']]) assert.equal(run(root, args).status, 1);
  assert.deepEqual(tree(root), installed);
});

test('mechanical repair restores missing files and one missing marker without inventing content', t => {
  const root = fixture(t); install(root);
  fs.unlinkSync(path.join(root, M + 'INDEX.md'));
  put(root, M + 'CURRENT.md', '\uFEFF# Actual\r\n\r\nEspaña: pendiente de comprobar.\r\n');
  put(root, M + 'topics/timers.md', '# Temporizadores\n');
  put(root, 'AGENTS.md', read(root, 'AGENTS.md').replace('<!-- cortex:protocol:end -->', ''));
  const before = tree(root);
  const dry = run(root, ['--repair', '--dry-run']); assert.equal(dry.status, 0, dry.stderr); assert.deepEqual(tree(root), before);
  const r = run(root, ['--repair']); assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.existsSync(path.join(root, M + 'LEARNINGS.md')), false);
  assert.equal(read(root, M + 'CURRENT.md'), '# Actual\n\nEspaña: pendiente de comprobar.\n');
  assert.ok(read(root, M + 'INDEX.md').includes('topics/timers.md'));
  assert.deepEqual(new Cortex(root).check().errors, []);
});

test('manual managed changes and altered hooks are preserved with conflict', t => {
  for (const p of ['AGENTS.md', '.codex/cortex/cortex.mjs', '.codex/hooks.json']) {
    const root = fixture(t); install(root);
    if (p.endsWith('.json')) { const v = JSON.parse(read(root, p)); v.hooks.Stop[0].hooks[0].timeout = 8; put(root, p, JSON.stringify(v)); }
    else if (p === 'AGENTS.md') put(root, p, read(root, p).replace('<!-- cortex:protocol:start -->', '<!-- cortex:protocol:start -->\nManual edit.'));
    else put(root, p, read(root, p).replace('const SCHEMA', '// Manual edit\nconst SCHEMA'));
    const before = tree(root); assert.equal(run(root, ['--repair']).status, 1); assert.deepEqual(tree(root), before);
  }
});

test('semantic plan transport preserves unique details, provenance, replacements and archive links', t => {
  const root = fixture(t); install(root);
  const first = '# Decisiones\n\n## D1\nSe amplió de 30 a 60 segundos para reducir llamadas, aceptando mayor latencia. Usuario: sesión s1, turno t1. Aplicado y verificado con prueba de temporizador.\n';
  event(root, 'UserPromptSubmit', { prompt: '¿Compensa pasar a un minuto?' });
  assert.equal(fs.existsSync(path.join(root, M + 'DECISIONS.md')), false); // Event transport never interprets prompts.
  apply(root, { [M + 'DECISIONS.md']: first, [M + 'CURRENT.md']: '# Actual\n\nIntervalo 60 segundos; motivo y validación: [D1](DECISIONS.md#d1).\n' }, { session: 's1', turn: 't1', outcome: 'consolidated' });
  const out = event(root, 'SessionStart'); assert.ok(!JSON.stringify(out).includes('Se amplió'));
  assert.ok(read(root, M + 'CURRENT.md').includes('60 segundos'));
  const replacement = first + '\n## D2\nD1 sustituida por D2: 45 segundos por nueva prioridad de latencia; validación todavía pendiente. Véase [D1](#d1).\n';
  apply(root, { [M + 'DECISIONS.md']: replacement });
  apply(root, { [M + 'topics/archive/timer.md']: replacement, [M + 'DECISIONS.md']: '# Decisiones\n\nHistórico íntegro: [temporizador](topics/archive/timer.md).\n' });
  assert.equal(read(root, M + 'topics/archive/timer.md'), replacement);
  const backups = new Cortex(root).transactions();
  assert.ok(backups.some(x => Object.values(x.data.entries).some(e => e.before && Buffer.from(e.before, 'base64').toString().includes(first))));
  assert.deepEqual(new Cortex(root).check().errors, []);
});

test('no-news, duplicate delivery, interruption, stop advisory and isolated simultaneous sessions', t => {
  const root = fixture(t); install(root);
  event(root, 'UserPromptSubmit', { prompt: 'password=do-not-persist-this-secret' });
  const before = tree(root); event(root, 'UserPromptSubmit', { prompt: 'different' }); assert.deepEqual(tree(root), before);
  event(root, 'UserPromptSubmit', { session_id: 's2', turn_id: 't2' });
  event(root, 'Interrupt');
  assert.ok(event(root, 'Stop').systemMessage); assert.equal(event(root, 'Stop').decision, undefined);
  apply(root, {}, { session: 's1', turn: 't1', outcome: 'no-news' });
  event(root, 'Interrupt'); // Does not reopen a closed turn.
  const c = new Cortex(root); assert.equal(c.state().turns[c.turnKey('s1', 't1')].outcome, 'no-news');
  assert.equal(c.state().turns[c.turnKey('s2', 't2')].outcome, 'pending');
  assert.ok(!JSON.stringify(tree(root)).includes(Buffer.from('password=do-not-persist-this-secret').toString('base64')));
  assert.equal(c.walk(M + 'journal').length, 0);
  assert.deepEqual(event(root, 'Stop'), {});
});

test('stale semantic snapshot, lock contention and concurrent writers never overwrite', t => {
  const root = fixture(t); install(root);
  const c = new Cortex(root), p = { base: c.snapshot(), writes: { [M + 'CURRENT.md']: '# Stale\n' } };
  apply(root, { [M + 'CURRENT.md']: '# Newer\n' });
  assert.throws(() => c.commit(c.plan(p), false, p.base), /Conflicto/);
  assert.equal(read(root, M + 'CURRENT.md'), '# Newer\n');
  const release = new Cortex(root).acquire();
  try { assert.throws(() => apply(root, { [M + 'CURRENT.md']: '# Other\n' }), /lock/); } finally { release(); }
  const first = new Cortex(root); first.read(M + 'CURRENT.md');
  apply(root, { [M + 'CURRENT.md']: '# Most recent\n' });
  assert.throws(() => first.commit({ [M + 'CURRENT.md']: '# Lost update\n' }), /concurrente/);
  assert.equal(read(root, M + 'CURRENT.md'), '# Most recent\n');
});

test('known migration preserves custom settings and memory; future/unknown rejected without writes', t => {
  const root = fixture(t); install(root);
  put(root, M + 'PREFERENCES.md', '# Preferencias\n\nUsar español.\n');
  const manifest = JSON.parse(read(root, '.codex/cortex/manifest.json'));
  put(root, '.codex/cortex/manifest.json', JSON.stringify({ ...manifest, version: '0.9.0', schema: 0 }));
  put(root, '.codex/cortex/settings.json', '{"contextChars":9000}\n');
  const before = tree(root); assert.equal(run(root, ['--upgrade', '--dry-run']).status, 0); assert.deepEqual(tree(root), before);
  const r = run(root, ['--upgrade']); assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(read(root, '.codex/cortex/manifest.json')).schema, 1);
  assert.equal(read(root, '.codex/cortex/settings.json'), '{"contextChars":9000}\n');
  assert.equal(read(root, M + 'PREFERENCES.md'), '# Preferencias\n\nUsar español.\n');
  const upgraded = tree(root); assert.equal(run(root, ['--upgrade']).status, 0); assert.deepEqual(tree(root), upgraded);
  for (const version of ['9.0.0', '0.8.1']) {
    put(root, '.codex/cortex/manifest.json', JSON.stringify({ ...manifest, version })); const a = tree(root);
    for (const action of ['--init', '--repair', '--upgrade', '--consolidate']) assert.equal(run(root, [action]).status, 1);
    assert.deepEqual(tree(root), a);
  }
});

test('path traversal, junctions, hardlinks, secrets, broken references and invalid encoding', t => {
  const root = fixture(t), outside = fixture(t); install(root);
  for (const bad of ['../escape.md', M + '../escape.md', M + 'x:stream.md', M + 'a\\b.md', M + 'x /a.md']) {
    assert.throws(() => apply(root, { [bad]: '# no\n' }), /Ruta|fuera/);
  }
  for (const text of ['api_key=1234567890abcdef', '-----BEGIN PRIVATE KEY-----', 'ghp_123456789012345678901234']) assert.throws(() => apply(root, { [M + 'LEARNINGS.md']: '# Datos\n' + text + '\n' }), /secreto/);
  assert.throws(() => apply(root, { [M + 'CURRENT.md']: '# Actual\n\n[Missing](missing.md)\n' }), /Enlace/);
  fs.rmdirSync(path.join(root, '.codex/memory/topics'));
  fs.symlinkSync(outside, path.join(root, '.codex/memory/topics'), 'junction');
  assert.throws(() => new Cortex(root).snapshot(), /Enlace/);
  fs.unlinkSync(path.join(root, '.codex/memory/topics'));
  put(outside, 'outside.md', 'outside'); fs.linkSync(path.join(outside, 'outside.md'), path.join(root, M + 'linked.md'));
  assert.throws(() => new Cortex(root).snapshot(), /Enlace/);
  fs.unlinkSync(path.join(root, M + 'linked.md'));
  put(root, M + 'LEARNINGS.md', Buffer.from([0xff, 0xfe, 0x00])); const before = tree(root);
  assert.equal(run(root, ['--repair']).status, 1); assert.deepEqual(tree(root), before);
});

test('failure after first write is diagnosed and rolled back; later edits block recovery', t => {
  const root = fixture(t); install(root);
  const a = M + 'CURRENT.md', b = M + 'LEARNINGS.md';
  const c = new Cortex(root, { failAfter: 1 });
  assert.throws(() => c.commit({ [a]: '# Partial\n', [b]: '# Partial\n' }), /Fallo parcial/);
  assert.ok(new Cortex(root).check().errors.some(x => x.includes('incompleta')));
  const before = tree(root); new Cortex(root).recover(true); assert.deepEqual(tree(root), before);
  new Cortex(root).recover(false);
  assert.equal(read(root, a), '# CURRENT\n');
  assert.equal(fs.existsSync(path.join(root, b)), false);
  const c2 = new Cortex(root, { failAfter: 1 }); assert.throws(() => c2.commit({ [a]: '# Partial\n', [b]: '# Partial\n' }));
  put(root, a, '# Human later\n'); const later = tree(root);
  assert.throws(() => new Cortex(root).recover(false), /conflicto/); assert.deepEqual(tree(root), later);
});

test('consolidation preview and no-op preserve every byte', t => {
  const root = fixture(t); install(root);
  const c = new Cortex(root), plan = { base: c.snapshot(), writes: { [M + 'CURRENT.md']: '# Plan propuesto\n' } };
  const before = tree(root), preview = run(root, ['--consolidate', '--plan', '-', '--dry-run'], plan);
  assert.equal(preview.status, 0, preview.stderr); assert.ok(preview.stdout.includes('Plan propuesto')); assert.deepEqual(tree(root), before);
  assert.equal(run(root, ['--consolidate', '--plan', '-'], { base: c.snapshot(), writes: {} }).status, 0); assert.deepEqual(tree(root), before);
});

test('failure during initial installation remains recoverable via CLI', t => {
  const root = fixture(t), c = new Cortex(root, { failAfter: 1 }), p = c.setup('--init');
  assert.throws(() => c.commit(p.writes), /Fallo parcial/);
  assert.equal(fs.existsSync(path.join(root, '.codex/cortex/manifest.json')), false);
  const result = run(root, ['--repair']); assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(new Cortex(root).check().errors, []);
  const ignored = spawnSync('git', ['check-ignore', '.codex/cortex/local/backups/example', '.codex/memory/journal/example.md'], { cwd: root, encoding: 'utf8' });
  assert.equal(ignored.status, 0); assert.equal(ignored.stdout.trim().split(/\r?\n/).length, 2);
});

test('all four installed commands run from a nested path with spaces (simulated payloads)', t => {
  const root = fixture(t); install(root);
  const cwd = path.join(root, 'nested with spaces'); fs.mkdirSync(cwd);
  const { hooks } = JSON.parse(read(root, '.codex/hooks.json'));
  const outputs = {};
  for (const event of ['SessionStart', 'UserPromptSubmit', 'Interrupt', 'Stop']) {
    const [{ command }] = hooks[event][0].hooks;
    const payload = JSON.stringify({ hook_event_name: event, session_id: 's1', turn_id: 't1', cwd,
      prompt: 'do-not-store-this-prompt', transcript_path: 'do-not-store-this-transcript' });
    const r = process.platform === 'win32'
      ? spawnSync('powershell.exe', ['-NoProfile', '-Command', command], { cwd, input: payload, encoding: 'utf8' })
      : spawnSync('/bin/sh', ['-c', command], { cwd, input: payload, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    outputs[event] = JSON.parse(r.stdout);
  }
  assert.equal(outputs.SessionStart.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.equal(outputs.UserPromptSubmit.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  for (const event of ['SessionStart', 'UserPromptSubmit']) {
    const instructions = outputs[event].hookSpecificOutput.additionalContext;
    assert.match(instructions, /\.codex\/cortex\/maintenance\.md/);
    assert.doesNotMatch(instructions, /--[a-z]|\bnode\s/);
  }
  assert.ok(outputs.Stop.systemMessage);
  const c = new Cortex(root);
  assert.deepEqual(Object.keys(c.state().hookObserved), ['SessionStart', 'UserPromptSubmit', 'Interrupt', 'Stop']);
  assert.equal(c.state().turns[c.turnKey('s1', 't1')].outcome, 'interrupted');
  assert.doesNotMatch(JSON.stringify(c.state()), /do-not-store-this/);
});

test('two real processes submitting the same snapshot preserve exactly one result', async t => {
  const root = fixture(t); install(root);
  const base = new Cortex(root).snapshot();
  function writer(text) {
    return new Promise(resolve => {
      const proc = spawn(process.execPath, [script, '--root', root, '--consolidate', '--plan', '-']);
      let stderr = ''; proc.stderr.on('data', b => stderr += b); proc.stdout.resume();
      proc.on('close', code => resolve({ code, stderr }));
      proc.stdin.end(JSON.stringify({ base, writes: { [M + 'CURRENT.md']: text } }));
    });
  }
  const results = await Promise.all([writer('# Writer A\n'), writer('# Writer B\n')]);
  assert.equal(results.filter(x => x.code === 0).length, 1, JSON.stringify(results));
  assert.ok(['# Writer A\n', '# Writer B\n'].includes(read(root, M + 'CURRENT.md')));
  assert.deepEqual(new Cortex(root).check().errors, []);
});

test('manual index edits conflict; budget and duplicate warnings are read only', t => {
  const root = fixture(t); install(root);
  put(root, M + 'INDEX.md', read(root, M + 'INDEX.md').replace('<!-- cortex:index:end -->', 'Manual unique content\n<!-- cortex:index:end -->'));
  const before = tree(root); assert.equal(run(root, ['--repair']).status, 1); assert.deepEqual(tree(root), before);
  const text = '# Large\n\n' + 'Contenido reutilizable y único. '.repeat(20) + '\n';
  put(root, M + 'CURRENT.md', text); put(root, M + 'LEARNINGS.md', text);
  put(root, '.codex/cortex/settings.json', '{"documentBytes":100}\n');
  const c = new Cortex(root), after = tree(root), result = c.check();
  assert.ok(result.warnings.some(x => x.includes('Duplicado exacto')));
  assert.ok(result.warnings.some(x => x.includes('Presupuesto'))); assert.deepEqual(tree(root), after);
});

test('stale local lock is recoverable; unverifiable owner is preserved', t => {
  const root = fixture(t); install(root);
  const dead = spawnSync(process.execPath, ['-e', ''], { encoding: 'utf8' });
  assert.equal(dead.status, 0);
  put(root, '.codex/cortex/local/write.lock', JSON.stringify({ pid: dead.pid, host: os.hostname(), time: Date.now() - 60000 }));
  apply(root, { [M + 'CURRENT.md']: '# Recovered lock\n' });
  assert.equal(fs.existsSync(path.join(root, '.codex/cortex/local/write.lock')), false);
  put(root, '.codex/cortex/local/write.lock', JSON.stringify({ pid: dead.pid, host: 'another-host', time: Date.now() - 60000 }));
  const before = tree(root);
  assert.throws(() => apply(root, { [M + 'CURRENT.md']: '# Unsafe reclaim\n' }), /lock/);
  assert.deepEqual(tree(root), before);
});

test('backup retention is bounded, future status remains read-only and repair never initializes implicitly', t => {
  const root = fixture(t);
  assert.equal(run(root, ['--repair']).status, 1); assert.equal(fs.existsSync(path.join(root, '.codex')), false);
  install(root);
  put(root, '.codex/cortex/settings.json', '{"backupCount":2}\n');
  for (let i = 0; i < 4; i++) apply(root, { [M + 'CURRENT.md']: `# Change ${i}\n` });
  assert.equal(new Cortex(root).transactions().length, 2);
  assert.equal(fs.readdirSync(path.join(root, '.codex/cortex/local/backups')).length, 2);
  const manifest = JSON.parse(read(root, '.codex/cortex/manifest.json'));
  put(root, '.codex/cortex/manifest.json', JSON.stringify({ ...manifest, version: '2.0.0', schema: 2 }));
  const before = tree(root), status = run(root, ['--status']);
  assert.equal(status.status, 0, status.stderr);
  assert.equal(JSON.parse(status.stdout).installed, '2.0.0'); assert.deepEqual(tree(root), before);
});

test('startup context is bounded on preview and apply, with index space in an oversized 1.0 installation', t => {
  const root = fixture(t);
  install(root);
  apply(root, { [M + 'DECISIONS.md']: '# Decisions\n\nKeep the existing decision.\n' });
  const current = M + 'CURRENT.md', index = M + 'INDEX.md';
  const command = ['--consolidate', '--plan', '-'];
  const submit = (writes, dry = false) => run(root, [...command, ...(dry ? ['--dry-run'] : [])], { base: new Cortex(root).snapshot(), writes });
  const before = tree(root);
  for (const dry of [true, false]) {
    const result = submit({ [current]: '# Current\n' + 'x'.repeat(13_000) + '\n' }, dry);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /CURRENT \+ INDEX/);
    const paddedIndex = read(root, index) + '\n' + 'y'.repeat(3500) + '\n';
    assert.match(submit({ [index]: paddedIndex }, dry).stderr, /INDEX/);
    assert.deepEqual(tree(root), before);
  }
  const legacyIndex = read(root, index) + '\n' + 'i'.repeat(4000) + '\n';
  const legacyCurrent = '# Current\n' + 'x'.repeat(19_799 - legacyIndex.length - 11) + '\n';
  put(root, index, legacyIndex);
  put(root, current, legacyCurrent);
  const c = new Cortex(root);
  assert.equal(c.contextBudget().combined, 19_799);
  const readout = JSON.parse(run(root, ['context']).stdout);
  assert.ok(readout.index.text.includes('DECISIONS.md'));
  assert.ok(readout.index.text.length <= 3000);
  assert.ok(readout.current.text.length + readout.index.text.length <= 12_000);
  assert.ok(readout.current.truncated && readout.index.truncated);
  assert.equal(submit({ [M + 'LEARNINGS.md']: '# Learning\n' }).status, 0);
  assert.ok(read(root, index).endsWith('i'.repeat(4000) + '\n'));
  assert.equal(submit({ [current]: read(root, current) + 'larger\n' }, true).status, 1);
  assert.equal(submit({ [current]: '# Smaller\n' + 'x'.repeat(12_000) + '\n' }).status, 0);
  assert.equal(submit({ [current]: '# Smaller\n', [index]: read(root, index).replace(/i{4000}\n$/, '') }).status, 0);
  assert.ok(new Cortex(root).contextBudget().combined < 12_000);
});

test('the generated index keeps core links when many topics compete for its budget', t => {
  const root = fixture(t);
  install(root);
  put(root, '.codex/cortex/settings.json', '{"indexChars":360}\n');
  const topics = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [M + 'topics/topic-' + i + '.md', '# Topic ' + i + '\n']));
  apply(root, topics);
  const index = read(root, M + 'INDEX.md');
  assert.ok(index.length <= 360);
  assert.match(index, /CURRENT\.md/);
  assert.match(index, /search/);
  assert.equal(JSON.parse(run(root, ['show', 'topics/topic-29.md']).stdout).found, true);
});

test('no-news skips corrupt memory, keeps backups across routine turns, and recovers a partial state write', t => {
  const root = fixture(t);
  install(root);
  put(root, '.codex/cortex/settings.json', '{"backupCount":1,"transactionCount":2}\n');
  apply(root, { [M + 'CURRENT.md']: '# Retain this memory backup\n' });
  const backup = new Cortex(root).transactions().find(tx => M + 'CURRENT.md' in tx.data.entries).p;
  put(root, M + 'LEARNINGS.md', Buffer.from([0xff]));
  for (let n = 0; n < 5; n++) {
    const ids = { session: 's', turn: 'routine-' + n };
    assert.equal(run(root, ['begin'], { ...ids, prompt: 'routine prompt' }).status, 0);
    const before = tree(root);
    const preview = run(root, ['no-news', '--dry-run'], ids);
    assert.equal(preview.status, 0, preview.stderr);
    assert.deepEqual(tree(root), before);
    assert.equal(run(root, ['no-news'], ids).status, 0);
    assert.deepEqual(JSON.parse(run(root, ['no-news'], ids).stdout).changes, []);
  }
  const c = new Cortex(root);
  assert.equal(c.transactions().length, 3);
  assert.ok(fs.existsSync(path.join(root, backup)));
  assert.equal(c.state().manualBeginObserved, true);
  assert.deepEqual(c.state().observed, {});
  assert.equal(c.walk(M + 'journal').length, 0);
  const ids = { session: 's', turn: 'partial' };
  assert.equal(run(root, ['begin'], ids).status, 0);
  assert.throws(() => new Cortex(root, { failAfter: 1 }).noNews(ids, false), /Fallo parcial/);
  const pending = new Cortex(root).transactions().filter(tx => tx.data.status === 'pending');
  assert.equal(pending.length, 1);
  assert.ok(fs.existsSync(path.join(root, backup)));
  new Cortex(root).recover(false);
  assert.equal(c.state().turns[c.turnKey(ids.session, ids.turn)].outcome, 'pending');
  assert.equal(run(root, ['no-news'], ids).status, 0);
});

test('UTF-8 stdin uses a fatal streaming decoder and preserves split accents and surrogate pairs', async t => {
  const root = fixture(t);
  install(root);
  const document = '# España\n\n¿Sí? 🙂 漢字\n';
  const plan = { base: new Cortex(root).snapshot(), writes: { [M + 'CURRENT.md']: document } };
  const payload = Buffer.from(JSON.stringify(plan));
  const individualBytes = [...payload].map(byte => Buffer.from([byte]));
  assert.deepEqual(await readInput(individualBytes), plan);
  await assert.rejects(readInput([Buffer.from([0xf0, 0x9f])]), /UTF-8/i);
  await assert.rejects(readInput([Buffer.alloc(4_000_001)]), /Entrada demasiado grande/);
  const result = spawnSync(process.execPath, [script, '--root', root, '--consolidate', '--plan', '-'], { input: payload, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(read(root, M + 'CURRENT.md'), document);
  const before = tree(root);
  const malformed = Buffer.concat([Buffer.from('{"session":"'), Buffer.from([0xff]), Buffer.from('","turn":"1"}')]);
  const invalid = spawnSync(process.execPath, [script, '--root', root, 'begin'], { input: malformed, encoding: 'utf8' });
  assert.equal(invalid.status, 1);
  assert.throws(() => apply(root, { [M + 'CURRENT.md']: '# Broken \uD800 surrogate\n' }), /UTF-8/);
  assert.deepEqual(tree(root), before);
});

test('relative repository evidence validates files without following outside links or writing evidence', t => {
  const root = fixture(t), outside = fixture(t);
  install(root);
  put(root, 'docs/a report.md', '# Evidence\n');
  put(outside, 'external.md', '# Outside\n');
  fs.symlinkSync(outside, path.join(root, 'shortcut'), 'junction');
  fs.linkSync(path.join(outside, 'external.md'), path.join(root, 'hardlink.md'));
  const file = M + 'LEARNINGS.md';
  const valid = '# Evidence\n\n[Report](../../docs/a%20report.md#L1) and [original][report].\n\n[report]: <../../docs/a report.md>\n\n~~~md\n[An example](missing-example.md)\n~~~\n';
  apply(root, { [file]: valid });
  assert.equal(read(root, file), valid);
  assert.equal(read(root, 'docs/a report.md'), '# Evidence\n');
  assert.deepEqual(new Cortex(root).check().errors, []);
  apply(root, { [M + 'topics/Timer (Windows) [notes].md']: '# Timer notes\n' });
  assert.match(read(root, M + 'INDEX.md'), /Timer%20%28Windows%29%20%5Bnotes%5D\.md/);
  const before = tree(root);
  for (const link of ['../../../outside.md', '%2e%2e/%2e%2e/%2e%2e/outside.md', 'C:/source.md', '//server/file', '../../.git/config',
    '../../shortcut/external.md', '../../shortcut/../docs/a%20report.md', '../../hardlink.md', '../../docs', '../../missing.md', '../../.codex/cortex/local/state.json']) {
    assert.throws(() => apply(root, { [file]: '# Evidence\n[Bad](' + link + ')\n' }), /Enlace local inválido/, link);
    assert.deepEqual(tree(root), before);
  }
});

test('upgrade from the 1.0 layout preserves hooks, legacy context and transactions, with a reversible partial upgrade', t => {
  const root = fixture(t);
  install(root);
  const manifestPath = '.codex/cortex/manifest.json', hooksPath = '.codex/hooks.json';
  const m = JSON.parse(read(root, manifestPath));
  m.version = '1.0.0';
  for (const module of ['doctor.mjs', 'queries.mjs', 'cortex-mcp.mjs', 'update.mjs']) {
    const file = '.codex/cortex/' + module;
    fs.unlinkSync(path.join(root, file));
    delete m.managed[file];
  }
  const oldRuntime = '.codex/cortex/cortex.mjs';
  put(root, oldRuntime, '// 1.0 standalone runtime fixture\n');
  m.managed[oldRuntime] = crypto.createHash('sha256').update(read(root, oldRuntime)).digest('hex');
  put(root, manifestPath, JSON.stringify(m));
  const hooks = read(root, hooksPath);
  const oldSettings = '{"contextChars":12000,"backupCount":3}\n';
  put(root, '.codex/cortex/settings.json', oldSettings);
  const oldCurrent = '# Legacy current\n' + 'x'.repeat(19_799) + '\n';
  put(root, M + 'CURRENT.md', oldCurrent);
  const before = tree(root);
  assert.equal(run(root, ['--upgrade', '--dry-run']).status, 0);
  assert.deepEqual(tree(root), before);
  const c = new Cortex(root, { failAfter: 3 }), plan = c.setup('--upgrade');
  assert.throws(() => c.commit(plan.writes, false, null, plan.directories), /Fallo parcial/);
  const rollback = run(root, ['--repair']);
  assert.equal(rollback.status, 0, rollback.stderr);
  assert.ok(JSON.parse(rollback.stdout).recovered.length > 0);
  assert.equal(read(root, oldRuntime), '// 1.0 standalone runtime fixture\n');
  assert.equal(JSON.parse(read(root, manifestPath)).version, '1.0.0');
  const upgrade = run(root, ['--upgrade']);
  assert.equal(upgrade.status, 0, upgrade.stderr);
  assert.equal(read(root, hooksPath), hooks);
  assert.equal(read(root, '.codex/cortex/settings.json'), oldSettings);
  assert.equal(read(root, M + 'CURRENT.md'), oldCurrent);
  assert.equal(JSON.parse(read(root, manifestPath)).version, VERSION);
  const local = spawnSync(process.execPath, [path.join(root, oldRuntime), '--root', root, 'context'], { encoding: 'utf8' });
  assert.equal(local.status, 0, local.stderr);
  assert.ok(JSON.parse(local.stdout).current.truncated);
});

test('doctor reports installation, Codex discovery, effective trust and observations independently', t => {
  const root = fixture(t), fake = fixture(t);
  const executable = process.platform === 'win32' ? path.join(fake, 'codex.cmd') : path.join(fake, 'codex');
  const app = process.platform === 'win32' ? 'node_modules/@openai/codex/bin/codex.js' : 'codex';
  if (process.platform === 'win32') put(fake, 'codex.cmd', '@exit /b 1\n');
  put(fake, app, (process.platform === 'win32' ? '' : '#!/usr/bin/env node\n') + `
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
if (process.argv.includes('--version')) { console.log('codex-cli test-fixture'); process.exit(0); }
let ready = false;
readline.createInterface({ input: process.stdin }).on('line', line => {
  const request = JSON.parse(line);
  const send = value => console.log(JSON.stringify({ id: request.id, ...value }));
  if (request.method === 'initialize' && request.params.capabilities.experimentalApi) send({ result: {} });
  if (request.method === 'initialized') ready = true;
  if (request.method === 'config/read' && ready) return send({ result: { config: { features: { hooks: process.env.CORTEX_FIXTURE_MODE !== 'disabled' } } } });
  if (request.method !== 'hooks/list' || !ready) return;
  if (process.env.CORTEX_FIXTURE_MODE === 'unsupported') return send({ error: { code: -32601 } });
  const [cwd] = request.params.cwds;
  const sourcePath = path.join(cwd, '.codex', 'hooks.json');
  const hooks = fs.existsSync(sourcePath) ? Object.entries(JSON.parse(fs.readFileSync(sourcePath, 'utf8')).hooks).map(([event, [group]], index) => ({
    eventName: event[0].toLowerCase() + event.slice(1), source: 'project', sourcePath, handlerType: 'command',
    command: group.hooks[0].command, timeoutSec: group.hooks[0].timeout, enabled: index !== 2,
    trustStatus: ['untrusted', 'trusted', 'trusted', 'modified'][index]
  })) : [];
  if (process.env.CORTEX_FIXTURE_MODE === 'wrong-source') for (const hook of hooks) hook.source = 'user';
  if (process.env.CORTEX_FIXTURE_MODE === 'disabled') return send({ result: { data: [{ cwd, hooks: [], errors: [], warnings: [] }] } });
  if (process.env.CORTEX_FIXTURE_MODE === 'errors') return send({ result: { data: [{ cwd, hooks, errors: [{}], warnings: [] }] } });
  send({ result: { data: [{ cwd, hooks, errors: [], warnings: [] }] } });
});

`);
  if (process.platform !== 'win32') fs.chmodSync(executable, 0o755);
  function doctor(mode) {
    const result = spawnSync(process.execPath, [script, '--root', root, 'doctor'], {
      encoding: 'utf8', timeout: 12000,
      env: { ...process.env, PATH: fake + path.delimiter + process.env.PATH, CORTEX_FIXTURE_MODE: mode },
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  assert.equal(doctor('valid').installation.status, 'absent');
  install(root);
  run(root, ['begin'], { session: 's', turn: 'manual' });
  event(root, 'SessionStart');
  const before = tree(root);
  const supported = doctor('valid');
  assert.equal(supported.installation.status, 'present');
  assert.equal(supported.detection.status, 'detected');
  assert.equal(supported.detection.version, 'codex-cli test-fixture');
  assert.equal(supported.effectiveTrust.status, 'mixed');
  assert.deepEqual(supported.detection.handlers.map(handler => handler.effective), ['blocked', 'allowed', 'blocked', 'blocked']);
  assert.equal(supported.observed.manualBegin, true);
  assert.deepEqual(supported.observed.hookInput, ['SessionStart']);
  assert.equal(doctor('wrong-source').detection.status, 'not-detected');
  const disabled = doctor('disabled');
  assert.equal(disabled.detection.status, 'not-detected');
  assert.equal(disabled.detection.featureEnabled, false);
  assert.equal(disabled.effectiveTrust.status, 'blocked');
  assert.ok(disabled.detection.handlers.every(handler => handler.effective === 'blocked'));
  const incomplete = doctor('errors');
  assert.equal(incomplete.detection.status, 'incomplete');
  assert.equal(incomplete.effectiveTrust.status, 'unknown');
  const unsupported = doctor('unsupported');
  assert.equal(unsupported.detection.status, 'unknown');
  assert.ok(unsupported.detection.reason.includes('no admite hooks/list'));
  assert.equal(unsupported.effectiveTrust.status, 'unknown');
  assert.deepEqual(tree(root), before);
});

test('search and show retrieve bounded Markdown sections, record history and failed attempts', t => {
  const root = fixture(t);
  install(root);
  const old = '# Archived\n\n## D-interval-60: Intervalo de actualización\n- Origin: user, turn t1\n- Status: superseded\n\n60 seconds to reduce calls; accepted more latency.\n';
  const latest = '# Decisions\n\n## D-interval-45: Intervalo de actualización\n- Origin: user, turn t2\n- Status: active\n- Supersedes: D-interval-60\n\n45 seconds due to a latency requirement. See the [old rationale](topics/archive/interval.md).\n\n## D-expired: Revisión de temporizador\n- Origin: expired approval\n- Status: active\n- Valid until: 2000-01-01\n';
  const failure = '# Diagnostics\n\n## A-runtime: Timer.refresh() on Windows\n- Origin: integration test, run 14\n- Status: open\n- Conditions: Node 22; Windows; worker stopped under load\n- Outcome: the request timed out\n- Retry when: use Node 24 or keep the worker running\n\n```md\n## D-example: Not a record\n```\n';
  apply(root, { [M + 'DECISIONS.md']: latest, [M + 'topics/archive/interval.md']: old, [M + 'LEARNINGS.md']: failure,
    [M + 'journal/s.md']: '# Private journal\n\nprivate-text-marker\n', [M + 'topics/path-only.md']: '# Other heading\n\n' + '🙂'.repeat(1500) + '\n' });
  const before = tree(root);
  const jsonRun = args => { const result = run(root, args); assert.equal(result.status, 0, result.stderr); return JSON.parse(result.stdout); };
  const results = jsonRun(['search', 'intervalo actualizacion', '--kind', 'decision', '--limit', '1']);
  assert.equal(results.total, 2);
  assert.equal(results.results[0].record.id, 'D-INTERVAL-45');
  assert.equal(results.results[0].record.validity, 'current');
  assert.equal(jsonRun(['show', 'd-interval-60']).record.validity, 'superseded');
  assert.deepEqual(jsonRun(['show', 'D-interval-60']).record.supersededBy, ['D-INTERVAL-45']);
  assert.equal(jsonRun(['show', 'D-expired']).record.validity, 'expired');
  assert.equal(jsonRun(['show', 'D-example']).found, false);
  const attempt = jsonRun(['search', 'Timer.refresh() Windows', '--kind', 'attempt']).results[0];
  assert.match(attempt.record.conditions, /Node 22/);
  assert.match(attempt.record.retryWhen, /Node 24/);
  assert.match(jsonRun(['show', attempt.ref]).text, /request timed out/);
  const pathResult = jsonRun(['search', 'topics/path-only.md']).results[0];
  assert.equal(pathResult.path, M + 'topics/path-only.md');
  assert.equal(jsonRun(['search', 'private-text-marker']).results.length, 0);
  const page = jsonRun(['show', pathResult.ref, '--limit', '120']);
  assert.ok(page.truncated && page.text.length <= 120);
  const continued = jsonRun(['show', page.next, '--limit', '2']);
  assert.equal(continued.text, '🙂');
  assert.equal(run(root, ['show', '../../README.md']).status, 1);
  assert.deepEqual(tree(root), before);
  assert.throws(() => apply(root, { [M + 'DECISIONS.md']: '# Removed\n' }), /elimina un ID|Status/);
  assert.throws(() => apply(root, { [M + 'LEARNINGS.md']: failure + '\n' + failure }), /ID duplicado/);
  const cycle = latest.replace('Status: active', 'Status: superseded');
  assert.throws(() => apply(root, { [M + 'DECISIONS.md']: cycle, [M + 'topics/archive/interval.md']: old + '\n- Supersedes: D-interval-45\n' }), /Ciclo/);
});

test('resume verifies recorded checkout and evidence bytes and identifies absent or stale claims', t => {
  const root = fixture(t);
  install(root);
  const git = (...args) => {
    const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('branch', '-M', 'review');
  const proof = 'timer test: pass\n';
  put(root, 'docs/proof.txt', proof);
  git('add', '.');
  git('-c', 'user.name=Cortex', '-c', 'user.email=cortex@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=.git/no-hooks', 'commit', '-m', 'test: seed fixture');
  const head = git('rev-parse', 'HEAD');
  const readResume = () => { const result = run(root, ['resume']); assert.equal(result.status, 0, result.stderr); return JSON.parse(result.stdout); };
  assert.equal(readResume().status, 'unknown');
  const digest = crypto.createHash('sha256').update(proof).digest('hex');
  apply(root, { [M + 'CURRENT.md']: '# Current\n\n## Resume\n- Next step: compare timer load\n- Blocker: needs a worker trace\n- Branch: review\n- Commit: ' + head +
    '\n- Test: npm test | passed | [timer test](../../docs/proof.txt#L1) | ' + digest +
    '\n- Test: npm run validate | not-run\n- Test: npm run integration | passed\n' });
  const matched = readResume();
  assert.equal(matched.status, 'matched');
  assert.equal(matched.nextStep, 'compare timer load');
  assert.deepEqual(matched.blockers, ['needs a worker trace']);
  assert.deepEqual(matched.tests.map(test => test.status), ['evidence-matched', 'not-run', 'unverified']);
  apply(root, { [M + 'PREFERENCES.md']: '# Preferences\n\nUse the existing timer fixture.\n' });
  assert.equal(readResume().tests[0].status, 'evidence-matched');
  const manifestPath = '.codex/cortex/manifest.json';
  const manifest = read(root, manifestPath);
  const changedManifest = JSON.parse(manifest);
  changedManifest.blocks.protocol = '0'.repeat(64);
  put(root, manifestPath, JSON.stringify(changedManifest));
  assert.equal(readResume().tests[0].status, 'stale');
  put(root, manifestPath, manifest);
  git('switch', '-c', 'other');
  assert.equal(readResume().tests[0].status, 'stale');
  git('switch', 'review');
  put(root, 'docs/proof.txt', 'changed proof\n');
  assert.match(readResume().tests[0].reason, /Cambió/);
  put(root, 'docs/proof.txt', proof);
  git('-c', 'user.name=Cortex', '-c', 'user.email=cortex@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=.git/no-hooks',
    'commit', '--allow-empty', '-m', 'test: advance fixture checkout');
  const advanced = readResume();
  assert.equal(advanced.checkout.branch, 'review');
  assert.notEqual(advanced.checkout.commit, head);
  assert.equal(advanced.tests[0].status, 'stale');
  fs.unlinkSync(path.join(root, 'docs/proof.txt'));
  assert.equal(readResume().tests[0].status, 'unverified');
  const before = tree(root);
  assert.equal(readResume().status, 'stale');
  assert.deepEqual(tree(root), before);
});

test('search prefers live notes and still finds explicit history and archived references', t => {
  const root = fixture(t);
  install(root);
  const live = M + 'topics/provider.md';
  const archived = M + 'topics/archive/oddspapi previous.md';
  apply(root, {
    [live]: '# Integración del proveedor\n\nOddsPapi está pendiente de validación con la cuenta real.\nConsulta [D-prev](<archive/oddspapi previous.md>) para el trabajo anterior.\n',
    [archived]: '# Plan de OddsPapi\n\n## D-prev: Cobertura de OddsPapi\n- Origin: test fixture\n- Status: withdrawn\n\nEl plan anterior se retiró.\n',
    [M + 'DECISIONS.md']: '# Decisions\n\n## D-expired: Garantía de OddsPapi\n- Origin: test fixture\n- Status: active\n- Valid until: 2000-01-01\n',
  });
  const search = (query, ...args) => {
    const result = run(root, ['search', query, ...args]);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const ordinary = search('OddsPapi', '--limit', '1');
  assert.equal(ordinary.results[0].path, live);
  assert.ok(ordinary.truncated);
  const history = search('histórico: OddsPapi');
  assert.equal(history.total, ordinary.total - 1);
  assert.ok(history.results.some(result => result.archived));
  assert.ok(history.results.some(result => result.record?.validity === 'expired'));
  assert.equal(search('D-prev', '--limit', '1').results[0].path, archived);
  assert.equal(search('topics/archive/oddspapi previous.md', '--limit', '1').results[0].path, archived);
});
