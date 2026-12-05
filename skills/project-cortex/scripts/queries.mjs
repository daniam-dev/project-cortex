import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const MEMORY = '.codex/memory/';
const CURRENT = MEMORY + 'CURRENT.md';
const RECORD_ID = /^[DA]-[a-z0-9][a-z0-9-]{0,63}$/i;
const COMMIT = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
const CHECKSUM = /^[a-f0-9]{64}$/i;
const HISTORY_QUERY = /^(?:archive|history|historico|historial):\s*/;
const HISTORICAL_DECISIONS = new Set(['expired', 'superseded', 'withdrawn']);
const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const bounded = (text, limit) => text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');
const ref = (file, line) => file + ':L' + line;
const journalFile = file => file.toLowerCase().startsWith(MEMORY + 'journal/');
const archiveFile = file => file.toLowerCase().startsWith(MEMORY + 'topics/archive/');

export function markdownRows(markdown) {
  const lines = markdown.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  if (lines.at(-1) === '') lines.pop();
  let fence;
  return lines.map(line => {
    const boundary = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (boundary) {
      const [, marker, rest] = boundary;
      if (!fence) {
        if (marker[0] === '`' && rest.includes('`')) return { line, prose: true };
        fence = marker;
      } else if (marker[0] === fence[0] && marker.length >= fence.length && !rest.trim()) fence = null;
      return { line, prose: false };
    }
    return { line, prose: !fence };
  });
}

function sections(file, markdown) {
  const result = [];
  const parents = [];
  let section = { file, line: 1, title: path.posix.basename(file), parents: [], lines: [] };
  for (const [offset, row] of markdownRows(markdown).entries()) {
    const heading = row.prose && row.line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/);
    if (heading) {
      if (section.lines.length) result.push(section);
      const level = heading[1].length;
      while (parents.length && parents.at(-1).level >= level) parents.pop();
      section = { file, line: offset + 1, title: heading[2].replace(/[ \t]+#+$/, ''), parents: parents.map(p => p.title), lines: [{ ...row, prose: false }] };
      parents.push({ level, title: section.title });
    } else section.lines.push(row);
  }
  if (section.lines.length || !result.length) result.push(section);
  return result;
}

function fields(section) {
  const result = new Map();
  for (const row of section.lines) {
    const match = row.prose && row.line.match(/^[-*] ([a-z][a-z ]*):[ \t]*(.*)$/i);
    if (!match) continue;
    const key = match[1].toLowerCase();
    if (!result.has(key)) result.set(key, []);
    result.get(key).push(match[2].trim());
  }
  return result;
}

function publicFiles(cortex, writes = {}) {
  return [...new Set([...cortex.walk(MEMORY.slice(0, -1)), ...Object.keys(writes)])]
    .filter(file => file.startsWith(MEMORY) && file.endsWith('.md') && !journalFile(file)).sort();
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value))) return false;
  return new Date(value).toISOString().slice(0, 10) === value;
}

function catalog(cortex, writes = {}) {
  const docs = publicFiles(cortex, writes).flatMap(file => sections(file, writes[file] ?? cortex.read(file)));
  const byId = new Map(), issues = [], invalid = new Set();
  const issue = (section, message) => {
    invalid.add(section);
    issues.push(ref(section.file, section.line) + ' ' + message);
  };
  for (const section of docs) {
    const [label, ...words] = section.title.split(':');
    const title = words.join(':').trim();
    if (!RECORD_ID.test(label) || !title) continue;
    const id = label.toUpperCase(), kind = id.startsWith('D-') ? 'decision' : 'attempt';
    const values = fields(section);
    function get(key, required = false) {
      const entries = values.get(key) ?? [];
      if (entries.length > 1 || ((required || entries.length) && !entries[0])) issue(section, 'Campo inválido: ' + key);
      return entries[0] || null;
    }
    const origin = get('origin', true), status = get('status', true);
    const record = { id, kind, title, origin, status };
    if (kind === 'decision') {
      record.effectiveFrom = get('effective from');
      record.validUntil = get('valid until');
      record.supersedes = (get('supersedes') ?? '').split(/[,\s]+/).filter(Boolean).map(value => value.toUpperCase());
      record.supersededBy = [];
      if (!['active', 'superseded', 'withdrawn'].includes(status)) issue(section, 'Status debe ser active, superseded o withdrawn');
      if ([record.effectiveFrom, record.validUntil].some(value => value && !validDate(value)) ||
        (record.effectiveFrom && record.validUntil && record.effectiveFrom > record.validUntil)) issue(section, 'Fechas de vigencia inválidas');
      if (new Set(record.supersedes).size !== record.supersedes.length) issue(section, 'Supersedes contiene IDs duplicados');
    } else {
      record.conditions = get('conditions', true);
      record.retryWhen = get('retry when');
      record.outcome = get('outcome', true);
      if (!['open', 'resolved'].includes(status)) issue(section, 'Status debe ser open o resolved');
    }
    section.record = record;
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id).push(section);
  }
  const decisions = docs.filter(section => section.record?.kind === 'decision');
  for (const entries of byId.values()) if (entries.length > 1) {
    for (const section of entries) issue(section, 'ID duplicado: ' + section.record.id);
  }
  for (const section of decisions) {
    for (const target of section.record.supersedes) {
      const prior = byId.get(target);
      if (target === section.record.id || prior?.length !== 1 || prior[0].record.kind !== 'decision') {
        issue(section, 'Decisión sustituida inválida: ' + target);
        continue;
      }
      prior[0].record.supersededBy.push(section.record.id);
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  for (const section of decisions) {
    const record = section.record;
    const replaced = record.supersededBy.some(id => {
      const replacement = byId.get(id)[0].record;
      return replacement.status !== 'withdrawn' && (!replacement.effectiveFrom || replacement.effectiveFrom <= today);
    });
    if (record.status === 'superseded' && !record.supersededBy.length) issue(section, 'Falta una decisión que sustituya este ID');
    record.validity = record.status === 'withdrawn' ? 'withdrawn' : replaced ? 'superseded' :
      record.status === 'superseded' ? 'unknown' : record.effectiveFrom > today ? 'scheduled' :
      record.validUntil && record.validUntil < today ? 'expired' : 'current';
  }
  // Kahn's algorithm marks cycles without recursively traversing long histories.
  const incoming = new Map(decisions.map(section => [section.record.id, section.record.supersededBy.length]));
  const remaining = decisions.filter(section => incoming.get(section.record.id) === 0);
  for (const section of remaining) {
    for (const id of section.record.supersedes) {
      if (!incoming.has(id)) continue;
      incoming.set(id, incoming.get(id) - 1);
      if (incoming.get(id) === 0) remaining.push(byId.get(id)[0]);
    }
  }
  if (!issues.length && remaining.length !== decisions.length) {
    for (const section of decisions) if (incoming.get(section.record.id) > 0) issue(section, 'Ciclo de sustitución entre decisiones');
  }
  for (const section of invalid) if (section.record.kind === 'decision') section.record.validity = 'unknown';
  return { docs, byId, issues };
}

export function recordIssues(cortex, writes) {
  const { byId, issues } = catalog(cortex, writes);
  if (writes) {
    for (const file of Object.keys(writes).filter(file => file.startsWith(MEMORY) && file.endsWith('.md') && !journalFile(file))) {
      for (const section of sections(file, cortex.read(file) ?? '')) {
        const id = section.title.split(':')[0];
        if (section.title.includes(':') && RECORD_ID.test(id) && !byId.has(id.toUpperCase())) issues.push(ref(file, section.line) + ' El plan elimina un ID existente: ' + id);
      }
    }
  }
  return issues;
}

function summary(section) {
  const { file, line, title, record } = section;
  const item = { path: file, line, ref: ref(file, line), title: bounded(record?.title ?? title, 240),
    archived: archiveFile(file) };
  if (record) {
    item.record = Object.fromEntries(Object.entries(record).map(([key, value]) => [
      key, typeof value === 'string' ? bounded(value, 240) : Array.isArray(value) ? value.slice(0, 12) : value,
    ]));
  }
  return item;
}

export function search(cortex, query, { limit = 6, kind } = {}) {
  cortex.manifest();
  if (query.length > 200 || !query.trim()) throw new Error('search requiere una consulta de 1 a 200 caracteres');
  const folded = fold(query.trim());
  const historyOnly = HISTORY_QUERY.test(folded);
  const needle = folded.replace(HISTORY_QUERY, '');
  const terms = [...new Set(needle.split(/\s+/).filter(Boolean))];
  if (!terms.length) throw new Error('search requiere texto consultable');
  const { docs, issues } = catalog(cortex);
  const candidates = [];
  for (const section of docs) {
    if (kind && section.record?.kind !== kind) continue;
    const historical = archiveFile(section.file) || HISTORICAL_DECISIONS.has(section.record?.validity);
    if (historyOnly && !historical) continue;
    const title = fold([...section.parents, section.title].join(' '));
    const file = fold(section.file);
    const body = section.lines.map(row => fold(row.line));
    let score = 0;
    for (const term of terms) {
      const match = (title.includes(term) ? 6 : 0) + (file.includes(term) ? 3 : 0) + (body.some(line => line.includes(term)) ? 1 : 0);
      if (!match) { score = 0; break; }
      score += match;
    }
    if (!score) continue;
    const exact = [section.record?.id.toLowerCase(), file, file.slice(MEMORY.length)].includes(needle);
    const relevance = line => terms.filter(term => line.includes(term)).length;
    const best = body.reduce((pick, line, i) => relevance(line) > relevance(body[pick] ?? '') ? i : pick, 0);
    candidates.push({ section, score, best, exact, historical });
  }
  candidates.sort((a, b) => Number(b.exact) - Number(a.exact) || Number(a.historical) - Number(b.historical) || b.score - a.score ||
    Number(b.section.record?.validity === 'current') - Number(a.section.record?.validity === 'current') ||
    a.section.file.localeCompare(b.section.file, 'en') || a.section.line - b.section.line);
  return { query, total: candidates.length, truncated: candidates.length > limit, results: candidates.slice(0, limit).map(({ section, best }) => {
    const text = section.lines[best]?.line.trim() ?? '';
    return { ...summary(section), match: ref(section.file, section.line + best), excerpt: bounded(text, 240) };
  }), ...(issues.length ? { recordIssues: issues.slice(0, 10) } : {}),
  ...(!candidates.length ? { reason: 'No hay evidencia textual para la consulta en las secciones consultadas.' } : {}) };
}

export function show(cortex, target, limit = 4000) {
  cortex.manifest();
  if (target.length > 1000) throw new Error('Referencia demasiado larga');
  if (RECORD_ID.test(target)) {
    const { byId, issues } = catalog(cortex);
    const found = byId.get(target.toUpperCase()) ?? [];
    if (found.length !== 1) return { found: false, reason: found.length ? 'ID ambiguo' : 'No existe evidencia para ese ID' };
    const section = found[0];
    return { ...render(section, 0, limit), ...(issues.length ? { recordIssues: issues.slice(0, 10) } : {}) };
  }
  const match = target.match(/^([^:]+\.md)(?::L([1-9]\d*)(?:\+(\d+))?)?$/);
  if (!match) throw new Error('show requiere un ID o una ruta Markdown con :L opcional');
  const file = match[1].startsWith(MEMORY) ? match[1] : MEMORY + match[1];
  const safePath = cortex.safe(file);
  const canonical = fs.existsSync(safePath) ? path.relative(cortex.root, fs.realpathSync(safePath)).split(path.sep).join('/') : file;
  if (journalFile(file) || journalFile(canonical)) return { found: false, reason: 'El diario privado queda fuera de la consulta' };
  const text = cortex.read(file);
  if (text === null) return { found: false, reason: 'No existe evidencia para esa ruta' };
  const line = Number(match[2] ?? 1), column = Number(match[3] ?? 0);
  const parsed = catalog(cortex).docs.filter(part => part.file === file);
  const section = parsed.find(s => line >= s.line && line < s.line + s.lines.length) ?? (!text && line === 1 ? parsed[0] : null);
  const sourceLine = section?.lines[line - section.line]?.line ?? '';
  if (!section || !Number.isSafeInteger(column) || column > sourceLine.length || /^[\uDC00-\uDFFF]/.test(sourceLine.slice(column))) {
    return { found: false, reason: 'La referencia queda fuera del documento o divide un carácter' };
  }
  const result = render(section, line - section.line, limit, column);
  const following = parsed[parsed.indexOf(section) + 1];
  if (!result.next && following) result.next = ref(file, following.line);
  return result;
}

function render(section, offset, limit, column = 0) {
  const raw = section.lines.slice(offset).map(row => row.line).join('\n');
  const text = bounded(raw.slice(column), limit);
  const truncated = text.length < raw.length - column;
  const parts = (raw.slice(0, column) + text).split('\n');
  const next = ref(section.file, section.line + offset + parts.length - 1) + (parts.at(-1).length ? '+' + parts.at(-1).length : '');
  return { found: true, ...summary(section), startLine: section.line + offset, text, truncated, ...(truncated ? { next } : {}) };
}

function indexOnlyManifestChange(cortex, committed) {
  try {
    const previous = JSON.parse(committed), current = cortex.manifest();
    const index = cortex.read(MEMORY + 'INDEX.md');
    const blocks = index?.match(/<!-- cortex:index:start -->[\s\S]*?<!-- cortex:index:end -->/g);
    if (blocks?.length !== 1 || !CHECKSUM.test(previous.blocks?.index)) return false;
    const digest = crypto.createHash('sha256').update(blocks[0]).digest('hex');
    const withoutIndex = m => ({ ...m, blocks: { ...m.blocks, index: null } });
    return digest === current.blocks?.index && digest !== previous.blocks.index &&
      isDeepStrictEqual(withoutIndex(previous), withoutIndex(current));
  } catch { return false; }
}

function checkout(cortex) {
  const { root } = cortex;
  const git = (...args) => spawnSync('git', ['--no-optional-locks', '-C', root, '-c', 'core.fsmonitor=false', ...args], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  const top = git('rev-parse', '--show-toplevel');
  if (top.status !== 0 || path.relative(root, top.stdout.trim()) !== '') {
    return { branch: null, commit: null, dirty: null, reason: 'No se pudo verificar Git en la raíz indicada' };
  }
  const commit = git('rev-parse', '--verify', 'HEAD');
  const branch = git('symbolic-ref', '--short', '--quiet', 'HEAD');
  const status = git('status', '--porcelain=v1', '--untracked-files=normal', '--', '.', ':(exclude,top).codex/memory/**');
  let dirty = status.status === 0 ? Boolean(status.stdout) : null;
  // Consolidation updates the index hash in a managed file outside the memory directory.
  const manifest = '.codex/cortex/manifest.json';
  if (dirty && [' M ' + manifest, 'M  ' + manifest].includes(status.stdout.trimEnd())) {
    const previous = git('show', 'HEAD:' + manifest);
    if (previous.status === 0 && indexOnlyManifestChange(cortex, previous.stdout)) dirty = false;
  }
  return { branch: branch.status === 0 ? branch.stdout.trim() : null, detached: branch.status === 1,
    commit: commit.status === 0 ? commit.stdout.trim() : null, dirty };
}

function testEvidence(cortex, entry, checkoutStatus) {
  const [name, outcome, evidence, checksum, ...rest] = entry.split(' | ');
  const result = { command: bounded(name, 240), reported: ['passed', 'failed', 'not-run'].includes(outcome) ? outcome : null };
  if (!name || !result.reported || rest.length) return { ...result, status: 'unknown', reason: 'Formato de prueba inválido' };
  if (outcome === 'not-run') return { ...result, status: 'not-run' };
  if (!evidence || !checksum || !CHECKSUM.test(checksum)) return { ...result, status: 'unverified', reason: 'Falta un enlace de evidencia con SHA-256' };
  const link = evidence.match(/^\[[^\]]+\]\((?:<([^<>]+)>|([^\s)]+))\)$/);
  if (!link) return { ...result, status: 'unverified', reason: 'Enlace de evidencia inválido' };
  try {
    const target = cortex.evidence(CURRENT, link[1] ?? link[2]);
    const filename = cortex.safe(target.path);
    if (fs.statSync(filename).size > 2_000_000) return { ...result, status: 'unverified', reason: 'El archivo de evidencia supera 2 MB' };
    const bytes = fs.readFileSync(filename);
    const digest = crypto.createHash('sha256').update(bytes).digest('hex');
    const evidenceRef = bounded(target.path + (target.fragment ? '#' + target.fragment : ''), 400);
    const lines = target.fragment?.match(/^L([1-9]\d*)(?:-L?([1-9]\d*))?$/i);
    if (lines) {
      const lastLine = Number(lines[2] ?? lines[1]);
      const content = bytes.toString('utf8');
      const lineCount = content.split(/\r\n?|\n/).length - Number(!content || /[\r\n]$/.test(content));
      if (Number(lines[1]) > lastLine || lastLine > lineCount) return { ...result, evidence: evidenceRef, status: 'unverified', reason: 'La referencia de línea queda fuera del archivo' };
    }
    if (digest !== checksum.toLowerCase()) return { ...result, evidence: evidenceRef, status: 'stale', reason: 'Cambió el archivo de evidencia' };
    if (checkoutStatus === 'unknown') return { ...result, evidence: evidenceRef, status: 'unverified', reason: 'Faltan datos para confirmar el checkout del registro' };
    if (checkoutStatus !== 'matched') return { ...result, evidence: evidenceRef, status: 'stale', reason: 'La rama, el commit o el árbol de trabajo difieren del registro' };
    return { ...result, evidence: evidenceRef, status: 'evidence-matched' };
  } catch { return { ...result, status: 'unverified', reason: 'Falta un archivo de evidencia local accesible' }; }
}

export function resume(cortex) {
  cortex.manifest();
  const actual = checkout(cortex);
  const pending = Object.values(cortex.state().turns).filter(turn => ['pending', 'interrupted'].includes(turn.outcome));
  const current = cortex.read(CURRENT);
  const notes = current ? sections(CURRENT, current).filter(section => fold(section.title) === 'resume') : [];
  const result = { checkout: actual, pendingCount: pending.length, pending: pending.slice(-10).map(({ session, turn, outcome }) => ({ session, turn, outcome })),
    nextStep: null, blockers: [], recorded: null, tests: [] };
  if (notes.length !== 1) return { ...result, status: 'unknown', source: CURRENT,
    reason: notes.length ? 'Hay varias secciones Resume' : 'Falta una sección Resume en CURRENT.md' };
  const section = notes[0], values = fields(section);
  const value = key => values.get(key)?.length === 1 ? values.get(key)[0] || null : null;
  const next = value('next step'), branch = value('branch'), savedCommit = value('commit');
  const commit = COMMIT.test(savedCommit ?? '') ? savedCommit.toLowerCase() : null;
  const actualBranch = actual.branch ?? (actual.detached ? 'detached' : null);
  const matches = Boolean(branch && commit && actualBranch === branch && actual.commit === commit && actual.dirty === false);
  const status = !next || !branch || !commit || !actualBranch || !actual.commit || actual.dirty === null ? 'unknown' : matches ? 'matched' : 'stale';
  const tests = values.get('test') ?? [];
  const blockers = values.get('blocker') ?? [];
  return { ...result, status, source: ref(CURRENT, section.line), nextStep: next && bounded(next, 600),
    blockers: blockers.slice(0, 10).map(blocker => bounded(blocker, 300)), blockerCount: blockers.length,
    recorded: { branch: branch && bounded(branch, 255), commit }, testCount: tests.length,
    tests: tests.slice(0, 10).map(entry => testEvidence(cortex, entry, status)),
    ...(!tests.length ? { testEvidence: 'Falta evidencia de pruebas en CURRENT.md' } : {}),
    ...(status === 'unknown' ? { reason: 'Falta un siguiente paso único, rama, commit completo o evidencia de Git' } : {}) };
}
