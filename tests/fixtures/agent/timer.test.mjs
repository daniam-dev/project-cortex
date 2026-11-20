import assert from 'node:assert/strict';
import { intervalSeconds, pollTick } from './timer.mjs';

const expectedSeconds = Number(process.argv[2] ?? 30);
const workers = Number(process.argv[3] ?? 1);
assert.equal(intervalSeconds, expectedSeconds, 'configured polling interval');
let requests = 0;
pollTick(workers, () => { requests++; });
assert.equal(requests, 1, 'exactly one request per tick');
