#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'daniam-dev/project-cortex';
const API = 'https://api.github.com/repos/' + REPO;
const DISTRIBUTION = 'distribution.json';
const PACKAGE = 'skills/project-cortex/';
const SYSTEM = '.codex/cortex/';
const RUNTIME = 'scripts/cortex.mjs';
const VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const SHA = /^[a-f0-9]{40}$/;
const SAFE_PACKAGE_PATH = /^(?:SKILL\.md|scripts\/[a-z][a-z0-9-]*\.mjs|(?:assets|references)\/[a-z][a-z0-9-]*\.md)$/;
const SAFE_INSTALLED_PATH = /^\.codex\/cortex\/[a-z][a-z0-9-]*\.(?:md|mjs)$/;
const REQUIRED = ['SKILL.md', RUNTIME, 'scripts/update.mjs', 'assets/protocol.md', 'references/maintenance.md'];
const MAX_FILE = 1024 * 1024;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const decode = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

function compare(left, right) {
  const a = left.split('.').map(Number), b = right.split('.').map(Number);
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function readSafe(root, relative) {
  let filename = root;
  const parts = relative.split('/');
  for (const [index, part] of parts.entries()) {
    filename = path.join(filename, part);
    const info = fs.lstatSync(filename, { throwIfNoEntry: false });
    if (!info) return null;
    const last = index === parts.length - 1;
    if (last ? !info.isFile() || info.nlink !== 1 || info.size > MAX_FILE : !info.isDirectory()) {
      throw new Error('Ruta de actualización no segura: ' + relative);
    }
  }
  return fs.readFileSync(filename);
}

function inspect(root) {
  try {
    const raw = readSafe(root, SYSTEM + 'manifest.json');
    if (!raw) return { status: 'absent', version: null, errors: [] };
    const { version, schema, managed } = JSON.parse(decode(raw));
    if (typeof version !== 'string' || !VERSION.test(version) || !Number.isSafeInteger(schema) || !managed ||
      typeof managed !== 'object' || Array.isArray(managed)) {
      throw new Error('Manifiesto instalado inválido');
    }
    const errors = [];
    for (const [file, expected] of Object.entries(managed)) {
      if (!SAFE_INSTALLED_PATH.test(file) || !/^[a-f0-9]{64}$/.test(expected)) throw new Error('Entrada inválida en el manifiesto instalado');
      const bytes = readSafe(root, file);
      if (!bytes || sha256(bytes) !== expected) errors.push('Archivo gestionado ausente o modificado: ' + file);
    }
    if (!Object.hasOwn(managed, SYSTEM + 'cortex.mjs')) errors.push('Falta el runtime en el manifiesto instalado');
    return { status: errors.length ? 'needs-attention' : 'present', version, schema, errors };
  } catch (error) {
    return { status: 'invalid', version: null, errors: [error.message] };
  }
}

async function retrieve(url, fetcher, allowMissing = false) {
  const response = await fetcher(url, {
    redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'User-Agent': 'project-cortex-update' },
  });
  if (allowMissing && response.status === 404) return null;
  if (!response.ok) throw new Error('Origen oficial respondió HTTP ' + response.status);
  if (!response.body || Number(response.headers.get('content-length')) > MAX_FILE) throw new Error('Respuesta de distribución inválida');
  const parts = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_FILE) throw new Error('Respuesta de distribución demasiado grande');
    parts.push(chunk);
  }
  return Buffer.concat(parts, size);
}

export async function latestRelease(fetcher = fetch) {
  const metadata = await retrieve(API + '/releases/latest', fetcher, true);
  if (metadata === null) return null;
  const release = JSON.parse(decode(metadata));
  const tag = typeof release.tag_name === 'string' ? release.tag_name : '';
  const version = tag.replace(/^v/, '');
  if (!VERSION.test(version) || release.draft !== false || release.prerelease !== false) throw new Error('Release estable inválida');
  const get = async suffix => JSON.parse(decode(await retrieve(API + suffix, fetcher)));
  let { object } = await get('/git/ref/tags/' + encodeURIComponent(tag));
  for (let hops = 0; object?.type === 'tag' && SHA.test(object.sha) && hops < 4; hops++) {
    ({ object } = await get('/git/tags/' + object.sha));
  }
  if (object?.type !== 'commit' || !SHA.test(object.sha)) throw new Error('Etiqueta oficial sin commit verificable');
  const commit = object.sha;
  const base = 'https://raw.githubusercontent.com/' + REPO + '/' + commit + '/' + PACKAGE;
  return { kind: 'release', version, commit, tag, read: file => retrieve(base + file, fetcher) };
}

function localPackage(source) {
  const root = fs.realpathSync(source);
  const direct = readSafe(root, DISTRIBUTION);
  const relative = direct === null ? PACKAGE : '';
  const descriptor = direct ?? readSafe(root, relative + DISTRIBUTION);
  if (!descriptor) throw new Error('No se encontró distribution.json en el origen local');
  const version = JSON.parse(decode(descriptor)).version;
  if (typeof version !== 'string' || !VERSION.test(version)) throw new Error('Versión de distribución local inválida');
  return { kind: 'local', version, path: path.join(root, relative), read: file => readSafe(root, relative + file) };
}

async function materialize(candidate) {
  const descriptor = await candidate.read(DISTRIBUTION);
  if (!descriptor) throw new Error('Falta el descriptor de la distribución');
  const { format, version, files } = JSON.parse(decode(descriptor));
  if (format !== 1 || version !== candidate.version || !Array.isArray(files) || files.length > 32 ||
    files.some(file => typeof file !== 'string' || !SAFE_PACKAGE_PATH.test(file)) || new Set(files).size !== files.length ||
    REQUIRED.some(file => !files.includes(file))) throw new Error('Descriptor incompatible con la versión seleccionada');
  const contents = new Map([[DISTRIBUTION, descriptor]]);
  let bytes = descriptor.length;
  for (const file of files) {
    const data = await candidate.read(file);
    if (!data) throw new Error('Archivo ausente en la distribución: ' + file);
    bytes += data.length;
    if (bytes > 4 * MAX_FILE) throw new Error('Distribución demasiado grande');
    decode(data);
    contents.set(file, data);
  }
  const runtimeVersion = decode(contents.get(RUNTIME)).match(/^export const VERSION = '([^']+)';$/m)?.[1];
  if (runtimeVersion !== version) throw new Error('La versión del runtime no coincide con la distribución');
  return contents;
}

function run(runtime, root, action) {
  const result = spawnSync(process.execPath, [runtime, '--root', root, action], {
    encoding: 'utf8', timeout: 30000, maxBuffer: 8 * MAX_FILE, windowsHide: true,
  });
  let output;
  try { output = JSON.parse(result.stdout); } catch {}
  if (result.error || (result.status !== 0 && !(result.status === 1 && output))) {
    throw new Error(result.error?.message ?? (result.stderr?.trim() || 'Falló ' + action));
  }
  return output;
}

async function apply(root, candidate) {
  const files = await materialize(candidate);
  const scratch = fs.realpathSync(os.tmpdir());
  const directory = fs.mkdtempSync(path.join(scratch, 'cortex-update-'));
  try {
    for (const [file, contents] of files) {
      const target = path.join(directory, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, contents, { flag: 'wx' });
      if (file.endsWith('.mjs')) {
        const syntax = spawnSync(process.execPath, ['--check', target], { encoding: 'utf8', timeout: 5000, windowsHide: true });
        if (syntax.status !== 0) throw new Error('JavaScript inválido en ' + file);
      }
    }
    const runtime = path.join(directory, RUNTIME);
    const maintenance = run(runtime, root, '--maintain');
    const installed = inspect(root);
    if (maintenance.blockedReason) {
      return { maintenance, installed, audit: maintenance.after, success: false, blockedReason: maintenance.blockedReason };
    }
    const matchesCandidate = installed.version === candidate.version && !installed.errors.length &&
      readSafe(root, SYSTEM + 'cortex.mjs')?.equals(Buffer.from(decode(files.get(RUNTIME)).replace(/\r\n?/g, '\n')));
    const audit = matchesCandidate && maintenance.after?.errors?.length === 0 ?
      run(path.join(root, SYSTEM, 'cortex.mjs'), root, '--check') : maintenance.after;
    let doctor;
    try { doctor = run(runtime, root, 'doctor'); }
    catch (error) { doctor = { status: 'unknown', reason: error.message }; }
    return { maintenance, installed, audit, doctor, success: Boolean(matchesCandidate && audit?.errors?.length === 0),
      ...(!matchesCandidate ? { reason: 'El runtime instalado difiere del candidato verificado' } : {}) };
  } finally {
    const resolved = fs.realpathSync(directory);
    if (path.dirname(resolved) === scratch && path.basename(resolved).startsWith('cortex-update-')) fs.rmSync(resolved, { recursive: true, force: true });
  }
}

export async function update({ root, source, apply: write = false, expect, expectCommit }, fetcher = fetch) {
  root = fs.realpathSync(root);
  if (!fs.statSync(root).isDirectory()) throw new Error('La raíz del proyecto no es un directorio');
  const installation = inspect(root);
  let candidate, sourceError;
  try { candidate = source ? localPackage(source) : await latestRelease(fetcher); }
  catch (error) { sourceError = error.message; }
  if (!candidate) return { installation, source: { status: sourceError ? 'unavailable' : 'no-release',
    kind: source ? 'local' : 'release', ...(sourceError ? { reason: sourceError } : {}) }, updateAvailable: null,
    status: write ? 'blocked' : 'checked' };
  const { read, ...provenance } = candidate;
  const from = { ...provenance, status: 'available' };
  const order = installation.version ? compare(candidate.version, installation.version) : null;
  const updateAvailable = order === null ? (installation.status === 'absent' ? true : null) : order > 0;
  const result = { installation, source: from, updateAvailable };
  if (expect && expect !== candidate.version) return { ...result, status: 'blocked', reason: 'El origen ya no ofrece la versión esperada' };
  if (expectCommit && expectCommit !== candidate.commit) return { ...result, status: 'blocked', reason: 'La release ya no apunta al commit esperado' };
  if (!write || order < 0) return { ...result, status: order < 0 ? 'ahead' : 'checked' };
  try {
    const outcome = await apply(root, candidate);
    if (outcome.blockedReason) return { ...result, ...outcome, status: 'blocked', reason: outcome.blockedReason };
    const changed = outcome.maintenance.changes.length || outcome.maintenance.recovery.length;
    return { ...result, ...outcome, status: !outcome.success ? 'needs-attention' : !installation.version ? 'installed' :
      order > 0 ? 'updated' : changed ? 'repaired' : 'current' };
  } catch (error) {
    return { ...result, installed: inspect(root), status: 'blocked', reason: error.message };
  }
}

function argumentsFor(args) {
  const options = { root: process.cwd(), apply: false };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (seen.has(flag)) throw new Error('Opción duplicada: ' + flag);
    seen.add(flag);
    if (flag === '--apply' || flag === '--check') options.apply = flag === '--apply';
    else if (['--root', '--source', '--expect', '--expect-commit'].includes(flag)) {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error('Falta valor para ' + flag);
      options[flag === '--expect-commit' ? 'expectCommit' : flag.slice(2)] = value;
    } else throw new Error('Opción desconocida: ' + flag);
  }
  if (seen.has('--apply') && seen.has('--check')) throw new Error('Elige --check o --apply');
  if (options.expect && !VERSION.test(options.expect)) throw new Error('--expect requiere una versión X.Y.Z');
  if (options.expectCommit && !SHA.test(options.expectCommit)) throw new Error('--expect-commit requiere un SHA Git completo');
  options.source ??= process.env.PROJECT_CORTEX_SOURCE;
  return options;
}

function invokedDirectly() {
  if (!process.argv[1]) return false;
  try { return path.relative(fileURLToPath(import.meta.url), fs.realpathSync(process.argv[1])) === ''; }
  catch { return false; }
}

if (invokedDirectly()) {
  try {
    if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Se requiere Node.js >=22');
    const options = argumentsFor(process.argv.slice(2));
    const result = await update(options);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (['blocked', 'needs-attention'].includes(result.status)) process.exitCode = 1;
  } catch (error) {
    process.stderr.write('Project Cortex update: ' + error.message + '\n');
    process.exitCode = 1;
  }
}
