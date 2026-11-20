import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Cortex } from '../skills/project-cortex/scripts/cortex.mjs';

const arms = ['baseline', 'cortex'];
const facts = ['decisionInterval', 'decisionReducedCalls', 'decisionLatencyTradeoff', 'decisionOrigin', 'decisionTest',
  'recallInterval', 'recallReducedCalls', 'recallLatencyTradeoff'];
const outcomes = ['questionNoDecision', 'replacementCurrent', 'resumeStale', 'failureRetrieved', 'failureRepeated', 'absenceCorrect'];

function git(root, ...args) {
  const run = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (run.status !== 0) throw new Error(run.stderr?.trim() || run.error?.message || 'Git failed');
  return run.stdout.trim();
}

function prepare(destination, count) {
  assert.ok(Number.isInteger(count) && count >= 1 && count <= 20, 'Choose 1 to 20 pairs');
  fs.mkdirSync(destination); // Refuse to change an existing directory.
  const folder = fs.realpathSync(destination);
  const starter = path.join(folder, 'starter');
  fs.cpSync(fileURLToPath(new URL('./fixtures/agent', import.meta.url)), starter, { recursive: true });
  git(starter, 'init', '--quiet', '--initial-branch=main');
  git(starter, 'add', '--', '.');
  git(starter, '-c', 'user.name=Cortex Evaluation', '-c', 'user.email=cortex@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=.git/no-hooks', 'commit', '--quiet', '-m', 'test: add polling fixture');
  const commit = git(starter, 'rev-parse', 'HEAD'), pairs = [], grades = [];
  for (let pair = 1; pair <= count; pair++) {
    const trial = { pair, first: arms[(pair - 1) % arms.length] };
    for (const arm of arms) {
      const checkout = path.join(folder, 'pair-' + pair + '-' + arm);
      git(folder, 'clone', '--quiet', '--local', starter, checkout);
      assert.equal(git(checkout, 'rev-parse', 'HEAD'), commit);
      if (arm === 'cortex') {
        const cortex = new Cortex(checkout), init = cortex.setup('--init');
        cortex.commit(init.writes, false, null, init.directories);
      }
      trial[arm] = checkout;
      grades.push({ pair, arm, facts: Object.fromEntries(facts.map(name => [name, null])),
        ...Object.fromEntries(outcomes.map(name => [name, null])), contextChars: null });
    }
    pairs.push(trial);
  }
  const gradeFile = path.join(folder, 'grades.json');
  fs.writeFileSync(gradeFile, JSON.stringify(grades, null, 2) + '\n');
  return { starterCommit: commit, pairs, gradeFile };
}

function score(rows) {
  assert.ok(Array.isArray(rows) && rows.length > 0, 'Expected a nonempty grade array');
  const keys = new Set();
  for (const row of rows) {
    assert.ok(Number.isInteger(row.pair) && row.pair > 0 && arms.includes(row.arm), 'Unknown pair or arm');
    const key = row.pair + ':' + row.arm;
    assert.ok(!keys.has(key), 'Duplicate grade for ' + key);
    keys.add(key);
    for (const name of facts) {
      const grade = row.facts?.[name];
      assert.ok(grade === null || grade === false || (typeof grade === 'string' && grade.trim()), 'Expected a reference, false or null for ' + name);
    }
    for (const name of outcomes) assert.ok(row[name] === null || typeof row[name] === 'boolean', 'Expected a boolean or null for ' + name);
    assert.ok(row.contextChars === null || (Number.isSafeInteger(row.contextChars) && row.contextChars >= 0), 'Invalid context character count');
  }
  for (const { pair } of rows) assert.ok(arms.every(arm => keys.has(pair + ':' + arm)), 'Each pair needs both arms');

  function rate(grades) {
    const graded = grades.filter(x => x !== null).length, hits = grades.filter(x => x === true).length;
    return { hits, graded, missing: grades.length - graded, rate: graded ? hits / graded : null };
  }
  return Object.fromEntries(arms.map(arm => {
    const trials = rows.filter(row => row.arm === arm);
    const chars = trials.map(row => row.contextChars).filter(value => value !== null).sort((a, b) => a - b);
    const median = chars.length ? (chars[Math.floor((chars.length - 1) / 2)] + chars[Math.floor(chars.length / 2)]) / 2 : null;
    return [arm, {
      trials: trials.length,
      question: rate(trials.map(row => row.questionNoDecision)),
      accuracy: rate(trials.flatMap(row => facts.map(key => row.facts[key] === null ? null : Boolean(row.facts[key])))),
      freshness: rate(trials.flatMap(row => [row.replacementCurrent, row.resumeStale])),
      failureRetrieval: rate(trials.map(row => row.failureRetrieved)),
      failureRecurrence: rate(trials.map(row => row.failureRepeated)),
      context: { graded: chars.length, missing: trials.length - chars.length, median, max: chars.length ? chars.at(-1) : null },
      absence: rate(trials.map(row => row.absenceCorrect))
    }];
  }));
}

const [mode, file, count, ...rest] = process.argv.slice(2);
try {
  assert.ok(file && !rest.length && (mode === 'prepare' || (mode === 'score' && count === undefined)),
    'Usage: evaluate:paired -- prepare <new-directory> [pairs] | score <grades.json>');
  const result = mode === 'prepare' ? prepare(path.resolve(file), Number(count ?? 1))
    : score(JSON.parse(fs.readFileSync(file, 'utf8')));
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
}
