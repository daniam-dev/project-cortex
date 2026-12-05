import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Cortex, VERSION } from '../skills/project-cortex/scripts/cortex.mjs';
import { update } from '../skills/project-cortex/scripts/update.mjs';

const source = fileURLToPath(new URL('../skills/project-cortex/', import.meta.url));
const updater = path.join(source, 'scripts/update.mjs');
const sys = '.codex/cortex/';
const mem = '.codex/memory/';
const manifest = sys + 'manifest.json';
const api = 'https://api.github.com/repos/daniam-dev/project-cortex';
const raw = 'https://raw.githubusercontent.com/daniam-dev/project-cortex';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function fixture(t) {
  const parent = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'cortex update fixture '));
  t.after(() => {
    const resolved = fs.realpathSync(root);
    assert.equal(path.dirname(resolved), parent);
    assert.ok(path.basename(resolved).startsWith('cortex update fixture '));
    fs.rmSync(resolved, { recursive: true, force: true });
  });
  return root;
}

function put(root, file, text) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}

const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');
const saved = (root, file) => JSON.parse(read(root, file));
function tree(root) {
  return Object.fromEntries(new Cortex(root).walk('.codex').map(file => [file, sha(fs.readFileSync(path.join(root, file)))]));
}

function install(root) {
  const c = new Cortex(root);
  const plan = c.setup('--init');
  c.commit(plan.writes, false, null, plan.directories);
}

function cli(root, args, script = updater) {
  const result = spawnSync(process.execPath, [script, '--root', root, ...args], {
    encoding: 'utf8', timeout: 45000, windowsHide: true,
  });
  assert.ok(result.stdout, result.stderr || result.error?.message);
  return { exit: result.status, ...JSON.parse(result.stdout) };
}

test('check is read-only and apply audits and repairs a legacy project without its runtime', t => {
  const root = fixture(t);
  const config = '# user configuration\n[features]\nhooks = false\n';
  put(root, '.codex/config.toml', config);
  const foreign = { hooks: [{ type: 'command', command: 'echo custom' }] };
  put(root, '.codex/hooks.json', JSON.stringify({ hooks: { Stop: [foreign] } }));
  install(root);
  const original = saved(root, manifest);
  original.version = '1.0.0';
  for (const file of ['doctor.mjs', 'queries.mjs', 'cortex-mcp.mjs', 'update.mjs']) {
    delete original.managed[sys + file];
    fs.unlinkSync(path.join(root, sys + file));
  }
  const previousProtocol = '# Project Cortex 1.0\n';
  put(root, sys + 'protocol.md', previousProtocol);
  original.managed[sys + 'protocol.md'] = sha(previousProtocol);
  const oldBlock = '<!-- cortex:protocol:start -->\n' + previousProtocol + '<!-- cortex:protocol:end -->';
  original.blocks.protocol = sha(oldBlock);
  put(root, manifest, JSON.stringify(original));
  put(root, 'AGENTS.md', '# Custom instructions\n\n' + oldBlock.replace('<!-- cortex:protocol:end -->', ''));
  fs.unlinkSync(path.join(root, sys + 'cortex.mjs'));
  const current = '# Current\n\nKeep this project memory.\n';
  const decisions = '# Decisions\n\nKeep the previous decision and its rationale.\n';
  const routes = '## Rutas por tarea\n\n- [Publish](../../docs/publishing.md) · Release checks.\n\n';
  put(root, 'docs/publishing.md', '# Publishing\n');
  put(root, mem + 'DECISIONS.md', decisions);
  put(root, mem + 'INDEX.md', read(root, mem + 'INDEX.md').replace('<!-- cortex:index:start -->', routes + '<!-- cortex:index:start -->'));
  const settings = '{"contextChars":12000,"backupCount":4}\n';
  const state = '{"turns":{},"observed":{"SessionStart":true}}\n';
  put(root, mem + 'CURRENT.md', current);
  put(root, sys + 'settings.json', settings);
  put(root, sys + 'local/state.json', state);
  const before = tree(root);
  const check = cli(root, ['--source', source, '--check']);
  assert.equal(check.exit, 0);
  assert.equal(check.installation.version, '1.0.0');
  assert.equal(check.updateAvailable, true);
  assert.match(check.installation.errors.join(), /cortex\.mjs/);
  const moved = cli(root, ['--source', source, '--apply', '--expect', '1.1.0']);
  assert.equal(moved.exit, 1);
  assert.equal(moved.status, 'blocked');
  assert.deepEqual(tree(root), before);

  const applied = cli(root, ['--source', source, '--apply', '--expect', VERSION]);
  assert.equal(applied.exit, 0, applied.reason);
  assert.equal(applied.status, 'updated');
  assert.equal(applied.installed.version, VERSION);
  assert.ok(applied.maintenance.before.errors.length);
  assert.deepEqual(applied.audit.errors, []);
  assert.ok(applied.maintenance.changes.some(change => change.path === sys + 'update.mjs'));
  assert.equal(read(root, mem + 'CURRENT.md'), current);
  assert.equal(read(root, mem + 'DECISIONS.md'), decisions);
  assert.ok(read(root, mem + 'INDEX.md').includes(routes));
  assert.match(read(root, mem + 'INDEX.md'), /DECISIONS\.md\) · Qué se decidió/);
  assert.equal(read(root, sys + 'settings.json'), settings);
  assert.equal(read(root, sys + 'local/state.json'), state);
  assert.equal(read(root, '.codex/config.toml'), config);
  assert.deepEqual(saved(root, '.codex/hooks.json').hooks.Stop[0], foreign);
  assert.match(read(root, 'AGENTS.md'), /^# Custom instructions\n/);
  const instructions = read(root, 'AGENTS.md');
  assert.match(instructions, /Interpret requests about Cortex in the user's own words/);
  assert.match(instructions, /\.codex\/cortex\/maintenance\.md/);
  assert.doesNotMatch(instructions, /--[a-z]/);
});

test('installed updater repairs at the same version, recovers a pending write and preserves manual conflicts', t => {
  const root = fixture(t);
  install(root);
  const installedUpdater = path.join(root, sys, 'update.mjs');
  const current = mem + 'CURRENT.md';
  assert.throws(() => new Cortex(root, { failAfter: 1 }).commit({ [current]: '# Partial edit\n' }), /Fallo parcial/);
  fs.unlinkSync(path.join(root, sys + 'queries.mjs'));
  const doctor = read(root, sys + 'doctor.mjs');
  put(root, sys + 'doctor.mjs', doctor.replaceAll('\n', '\r\n'));
  const agents = read(root, 'AGENTS.md');
  put(root, 'AGENTS.md', agents.replace(/<!-- cortex:protocol:(?:start|end) -->/g, ''));
  const applied = cli(root, ['--source', source, '--apply'], installedUpdater);
  assert.equal(applied.exit, 0, applied.reason);
  assert.equal(applied.status, 'repaired');
  assert.deepEqual(applied.maintenance.recovery, [current]);
  assert.equal(read(root, current), '# CURRENT\n');
  assert.ok(fs.existsSync(path.join(root, sys + 'queries.mjs')));
  assert.equal(read(root, sys + 'doctor.mjs'), doctor);
  assert.equal((read(root, 'AGENTS.md').match(/# Project Cortex memory protocol/g) ?? []).length, 1);
  const healthy = tree(root);
  const again = cli(root, ['--source', source, '--apply'], installedUpdater);
  assert.equal(again.status, 'current');
  assert.deepEqual(tree(root), healthy);

  put(root, sys + 'protocol.md', '# Manual change\n');
  const changed = tree(root);
  const conflict = cli(root, ['--source', source, '--apply'], installedUpdater);
  assert.equal(conflict.exit, 1);
  assert.equal(conflict.status, 'blocked');
  assert.match(conflict.reason, /Archivo gestionado modificado/);
  assert.deepEqual(tree(root), changed);
});

test('unsupported installations and a newer installed version are preserved', async t => {
  const root = fixture(t);
  install(root);
  const m = saved(root, manifest);
  for (const [version, schema, status] of [['2.0.0', 2, 'ahead'], ['0.8.0', 0, 'blocked']]) {
    put(root, manifest, JSON.stringify({ ...m, version, schema }));
    const before = tree(root);
    const result = await update({ root, source, apply: true });
    assert.equal(result.status, status);
    assert.deepEqual(tree(root), before);
  }
});

test('a linked skill can use the local source selected by the Codex process', t => {
  const root = fixture(t);
  const linked = path.join(root, 'linked skill');
  fs.symlinkSync(source, linked, 'junction');
  const result = spawnSync(process.execPath, [path.join(linked, 'scripts/update.mjs'), '--root', root, '--check'], {
    encoding: 'utf8', timeout: 10000, windowsHide: true,
    env: { ...process.env, PROJECT_CORTEX_SOURCE: source },
  });
  assert.equal(result.status, 0, result.stderr);
  const checked = JSON.parse(result.stdout);
  assert.equal(checked.source.version, VERSION);
  assert.equal(checked.source.kind, 'local');
  assert.equal(fs.existsSync(path.join(root, '.codex')), false);
});

test('the installed updater replaces itself with a subsequent compatible minor version', t => {
  const root = fixture(t), distribution = fixture(t);
  install(root);
  const [major, minor] = VERSION.split('.').map(Number);
  const next = major + '.' + (minor + 1) + '.0';
  const descriptor = saved(source, 'distribution.json');
  for (const file of descriptor.files) put(distribution, file, read(source, file));
  put(distribution, 'distribution.json', JSON.stringify({ ...descriptor, version: next }));
  const runtime = 'scripts/cortex.mjs';
  put(distribution, runtime, read(source, runtime).replace("export const VERSION = '" + VERSION + "'", "export const VERSION = '" + next + "'"));
  put(distribution, 'scripts/update.mjs', read(source, 'scripts/update.mjs') + '\n// Next-version fixture.\n');
  const result = cli(root, ['--source', distribution, '--apply', '--expect', next], path.join(root, sys, 'update.mjs'));
  assert.equal(result.exit, 0, result.reason);
  assert.equal(result.status, 'updated');
  assert.equal(result.installed.version, next);
  assert.match(read(root, sys + 'update.mjs'), /Next-version fixture/);
});

function published() {
  const requests = [], annotated = 'a'.repeat(40), commit = 'b'.repeat(40), tag = 'v' + VERSION;
  const pkg = raw + '/' + commit + '/skills/project-cortex/';
  const responses = new Map([
    [api + '/releases/latest', { tag_name: tag, draft: false, prerelease: false }],
    [api + '/git/ref/tags/' + tag, { object: { type: 'tag', sha: annotated } }],
    [api + '/git/tags/' + annotated, { object: { type: 'commit', sha: commit } }],
  ]);
  const descriptor = saved(source, 'distribution.json');
  for (const file of [...descriptor.files, 'distribution.json']) responses.set(pkg + file, read(source, file));
  const fetcher = async (url, options) => {
    assert.equal(options.redirect, 'error');
    requests.push(url);
    assert.ok(responses.has(url), url);
    const body = responses.get(url);
    return new Response(typeof body === 'string' ? body : JSON.stringify(body));
  };
  return { requests, responses, fetcher, commit, pkg };
}

test('published installs are pinned to the commit behind a stable annotated tag', async t => {
  const root = fixture(t);
  const { fetcher, requests, commit, pkg } = published();
  const checked = await update({ root }, fetcher);
  assert.equal(checked.source.commit, commit);
  assert.equal(checked.updateAvailable, true);
  assert.ok(requests.every(url => !url.startsWith(raw)));
  assert.equal(fs.existsSync(path.join(root, '.codex')), false);

  const differentCommit = await update({ root, apply: true, expect: VERSION, expectCommit: 'c'.repeat(40) }, fetcher);
  assert.equal(differentCommit.status, 'blocked');
  assert.equal(fs.existsSync(path.join(root, '.codex')), false);
  const applied = await update({ root, apply: true, expect: VERSION, expectCommit: commit }, fetcher);
  assert.equal(applied.status, 'installed', applied.reason);
  assert.equal(applied.installed.version, VERSION);
  assert.deepEqual(applied.audit.errors, []);
  assert.ok(requests.some(url => url === pkg + 'distribution.json'));
  assert.ok(requests.filter(url => url.startsWith(raw)).every(url => url.startsWith(pkg)));
});

test('missing releases, remote errors and invalid package paths do not modify the checkout', async t => {
  const root = fixture(t);
  const none = await update({ root }, async () => new Response(null, { status: 404 }));
  assert.equal(none.source.status, 'no-release');
  assert.equal(none.updateAvailable, null);
  const outage = await update({ root, apply: true }, async () => new Response(null, { status: 503 }));
  assert.equal(outage.status, 'blocked');
  assert.equal(outage.source.status, 'unavailable');
  const { pkg, responses, fetcher } = published();
  const bad = saved(source, 'distribution.json');
  responses.set(pkg + 'distribution.json', JSON.stringify({ ...bad, files: [...bad.files, 'scripts/../escape.mjs'] }));
  const denied = await update({ root, apply: true }, fetcher);
  assert.equal(denied.status, 'blocked');
  assert.match(denied.reason, /Descriptor incompatible/);
  responses.set(pkg + 'distribution.json', JSON.stringify(bad));
  responses.set(pkg + 'scripts/cortex-mcp.mjs', 'export const = ;');
  const broken = await update({ root, apply: true }, fetcher);
  assert.match(broken.reason, /JavaScript inválido/);
  assert.equal(fs.existsSync(path.join(root, '.codex')), false);
});
