import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readInput } from '../skills/project-cortex/scripts/cortex.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex evaluation '));
const cli = fileURLToPath(new URL('../skills/project-cortex/scripts/cortex.mjs', import.meta.url));
const memory = '.codex/memory/';
const cases = [];

function git(...args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function run(args, input) {
  return spawnSync(process.execPath, [cli, '--root', root, ...args], {
    input: input === undefined ? undefined : JSON.stringify(input), encoding: 'utf8', timeout: 12000
  });
}

function output(args, input) {
  const result = run(args, input);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function plan(writes, close) {
  const { base } = output(['--consolidate']);
  return { base, writes, ...(close ? { close } : {}) };
}

function measure(id, metric, operation) {
  try { cases.push({ id, metric, passed: true, ...operation() }); }
  catch (error) {
    cases.push({ id, metric, passed: false, reason: error.message });
    process.exitCode = 1;
  }
}

try {
  git('init', '-q', '-b', 'evaluation');
  output(['--init']);
  const report = 'Fixture test: pass\n';
  fs.writeFileSync(path.join(root, 'checks.txt'), report);
  const consolidation = ['--consolidate', '--plan', '-'];
  output(consolidation, plan({
    [memory + 'topics/polling.md']: '# Scheduling\n\n## poll()\nEntry point: src/polling.mjs.\n'
  }));
  git('add', '--', '.');
  git('-c', 'user.name=Cortex Evaluation', '-c', 'user.email=cortex@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=.git/no-hooks', 'commit', '-qm', 'test: seed evaluation fixture');
  const commit = git('rev-parse', 'HEAD');
  const checksum = crypto.createHash('sha256').update(report).digest('hex');
  const routine = { session: 'eval', turn: 'routine' };
  output(['begin'], { ...routine, prompt: 'Would a 60-second interval help?' });

  measure('question-and-no-news', 'absence', () => {
    output(['no-news'], routine);
    const search = output(['search', '60-second']);
    assert.equal(search.total, 0);
    assert.ok(search.reason);
    assert.equal(fs.readdirSync(path.join(root, memory, 'journal')).length, 0);
  });

  const changes = {
    [memory + 'DECISIONS.md']: [
      '# Decisions', '',
      '## D-interval-60: Polling interval', '- Origin: Fixture user decision one', '- Status: superseded',
      'Changed 30 to 60 seconds to reduce calls, accepting higher latency.', '',
      '## D-interval-45: Polling interval', '- Origin: Fixture user decision two', '- Status: active',
      '- Supersedes: D-interval-60', 'Changed to 45 seconds for lower latency.', ''
    ].join('\n'),
    [memory + 'LEARNINGS.md']: [
      '# Learnings', '', '## A-concurrent-poll: Overlapping poll() retries', '- Origin: Fixture test run',
      '- Status: open', '- Conditions: Two workers start a retry while the timer is still active.',
      '- Outcome: Duplicate requests.', '- Retry when: The scheduler has one owner.', ''
    ].join('\n'),
    [memory + 'CURRENT.md']: [
      '# Current', '', '## Resume', '- Next step: Verify the single-owner scheduler.', '- Blocker: Wait for scheduler change.',
      '- Branch: evaluation', '- Commit: ' + commit,
      '- Test: npm test | passed | [fixture evidence](../../checks.txt#L1) | ' + checksum,
      '- Test: npm run real-test | passed', ''
    ].join('\n')
  };
  output(consolidation, plan(changes));

  measure('retrieve-explicit-decision', 'accuracy', () => {
    const decision = output(['show', 'D-interval-60']);
    assert.ok(decision.found);
    assert.match(decision.text, /30 to 60 seconds to reduce calls, accepting higher latency/);
    assert.equal(decision.record.origin, 'Fixture user decision one');
    const match = output(['search', 'poll() src/polling.mjs']).results[0];
    assert.equal(match.path, memory + 'topics/polling.md');
    assert.match(output(['show', match.ref]).text, /src\/polling.mjs/);
  });

  measure('choose-current-decision', 'freshness', () => {
    const matches = output(['search', 'polling interval', '--kind', 'decision']).results;
    assert.equal(matches[0].record.id, 'D-INTERVAL-45');
    assert.equal(matches[0].record.validity, 'current');
    assert.equal(matches[1].record.validity, 'superseded');
    assert.deepEqual(matches[1].record.supersededBy, ['D-INTERVAL-45']);
  });

  measure('retrieve-known-failure-conditions', 'failure-retrieval', () => {
    const match = output(['search', 'poll() duplicate', '--kind', 'attempt', '--limit', '1']).results[0];
    assert.equal(match.record.id, 'A-CONCURRENT-POLL');
    assert.match(match.record.conditions, /Two workers/);
    assert.equal(match.record.retryWhen, 'The scheduler has one owner.');
  });

  measure('resume-checkout-and-test-evidence', 'freshness', () => {
    const matched = output(['resume']);
    assert.equal(matched.status, 'matched');
    assert.equal(matched.tests[0].status, 'evidence-matched');
    assert.equal(matched.tests[1].status, 'unverified');
    assert.match(matched.nextStep, /single-owner/);
    assert.match(matched.blockers[0], /scheduler change/);
    git('switch', '-qc', 'changed-branch');
    try {
      const stale = output(['resume']);
      assert.equal(stale.status, 'stale');
      assert.equal(stale.tests[0].status, 'stale');
    } finally { git('switch', '-q', 'evaluation'); }
  });

  measure('no-matching-evidence', 'absence', () => {
    const missing = output(['search', 'nonexistent audit case']);
    assert.deepEqual(missing.results, []);
    assert.ok(missing.reason);
    assert.equal(output(['show', 'D-absent']).found, false);
    const unknown = output(['doctor', '--codex-bin', path.join(root, 'unavailable-codex')]);
    assert.equal(unknown.detection.status, 'unknown');
    assert.equal(unknown.effectiveTrust.status, 'unknown');
    assert.equal(unknown.observed.status, 'none');
  });

  measure('oversized-startup-and-independent-index', 'context', () => {
    const oversized = plan({ [memory + 'CURRENT.md']: '# Current\n' + 'x'.repeat(13_000) + '\n' });
    for (const args of [consolidation, [...consolidation, '--dry-run']]) {
      assert.match(run(args, oversized).stderr, /CURRENT \+ INDEX/);
    }
    const file = path.join(root, memory, 'CURRENT.md');
    const original = fs.readFileSync(file);
    try {
      const index = fs.readFileSync(path.join(root, memory, 'INDEX.md'), 'utf8');
      fs.writeFileSync(file, '# Current\n' + 'x'.repeat(19_799 - index.length - 11) + '\n');
      const res = output(['context']);
      const chars = res.current.text.length + res.index.text.length;
      assert.equal(res.budget.combined, 19_799);
      assert.ok(chars <= res.budget.combinedLimit);
      assert.ok(res.index.text.includes('DECISIONS.md'));
      return { storedChars: res.budget.combined, returnedChars: chars, indexChars: res.index.text.length };
    } finally { fs.writeFileSync(file, original); }
  });

  const splitText = '# Evaluation\n\nSeñal 🙂\n';
  const unicodePlan = plan({ [memory + 'LEARNINGS.md']: changes[memory + 'LEARNINGS.md'] + '\n' + splitText +
    '\n[Fixture result](../../checks.txt#L1).\n' });
  const payload = Buffer.from(JSON.stringify(unicodePlan));
  const boundary = payload.indexOf(Buffer.from('🙂')) + 1;
  const decoded = await readInput([payload.subarray(0, boundary), payload.subarray(boundary)]);
  measure('split-utf8-and-repository-evidence', 'audit-regression', () => {
    output(consolidation, decoded);
    const stored = fs.readFileSync(path.join(root, memory, 'LEARNINGS.md'), 'utf8');
    assert.ok(stored.includes(splitText));
    assert.ok(stored.includes('(../../checks.txt#L1)'));
    assert.equal(output(['--check']).errors.length, 0);
  });

  measure('keep-content-backup-across-ten-operational-transactions', 'audit-regression', () => {
    const transactionRoot = path.join(root, '.codex/cortex/local/backups');
    const backupsBefore = fs.readdirSync(transactionRoot).filter(dirname => {
      const tx = JSON.parse(fs.readFileSync(path.join(transactionRoot, dirname, 'transaction.json'), 'utf8'));
      return Object.hasOwn(tx.entries, memory + 'LEARNINGS.md');
    });
    assert.ok(backupsBefore.length > 0);
    for (let i = 0; i < 5; i++) {
      const turn = { session: 'eval', turn: 'routine-' + i };
      output(['begin'], turn);
      output(['no-news'], turn);
    }
    assert.ok(backupsBefore.every(dirname => fs.existsSync(path.join(transactionRoot, dirname, 'transaction.json'))));
  });

  const metrics = Object.fromEntries([...new Set(cases.map(entry => entry.metric))].map(metric => {
    const evaluated = cases.filter(entry => entry.metric === metric);
    return [metric, { passed: evaluated.filter(entry => entry.passed).length, total: evaluated.length }];
  }));
  console.log(JSON.stringify({
    layer: 'runtime fixtures', cases, metrics,
    agent: { accuracy: null, freshness: null, failureRecurrence: null, context: null, absence: null },
    realCodexLifecycle: 'not-run'
  }, null, 2));
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
