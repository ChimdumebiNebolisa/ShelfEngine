import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const bytes = readFileSync(join(import.meta.dirname, 'nano-tasks.json'));
export const sha256 = createHash('sha256').update(bytes.toString().replaceAll('\r\n', '\n')).digest('hex');
if (sha256 !== 'f9c82b3b1dc8d59cdb7992bfc27c3752d02272c251fe187b8506404cfef3bbd5') throw Error('Reading fixture changed.');
export const { tasks } = JSON.parse(bytes);
const stages = ['Overview', 'Concepts', 'Practice', 'Verification', 'Reference'];

export function score(task, ids, labels) {
  const position = task.sources.map(([id]) => ids.indexOf(id));
  const valid = ids.length === position.length && position.every(i => i >= 0) &&
    (!labels || (labels.length === ids.length && labels.every(label => stages.includes(label))));
  if (!valid) return { valid: false };
  let pairs = 0;
  for (let i = 0; i < position.length; i++) {
    for (let j = i + 1; j < position.length; j++) pairs += Number(position[i] < position[j]);
  }
  const matched = labels && task.sources.filter((row, i) => labels[position[i]] === row[2]).length;
  return { valid, ids, labels, pairs, matched, first: position[0] === 0, exact: position.every((p,i) => p === i) };
}

export function decisionsMatch(before, after, decisions) {
  if (!before.valid || !after.valid || !after.labels || decisions.length !== after.ids.length) return false;
  return decisions.every(({ step, next, stage }, i) => step === i + 1 &&
    next === String.fromCharCode(65 + before.ids.indexOf(after.ids[i])) && stage === after.labels[i]);
}

export function summary(attempts) {
  const rows = [];
  for (const set of ['historical','held-out','stress','repeat']) {
    const group = attempts.filter(a => a.set === set);
    for (const method of ['text','retrieval','rules','nano']) {
      const runs = group.filter(a => Object.hasOwn(a, method));
      if (!runs.length) continue;
      const complete = runs.filter(a => a[method]?.valid);
      const total = (list, metric) => list.reduce((n, row) => n + Number(metric(row)), 0);
      const pairCount = a => a.size * (a.size - 1) / 2;
      const elapsed = complete.map(a => a.nanoMs).filter(Number.isFinite).sort((a,b) => a - b);
      rows.push({
        set, method, attempts: runs.length, valid: complete.length,
        exact: total(complete, a => a[method].exact), first: total(complete, a => a[method].first),
        correctPairs: total(complete, a => a[method].pairs),
        validPairs: total(complete, pairCount), attemptedPairs: total(runs, pairCount),
        ...(['nano','rules'].includes(method) ? {
          correctStages: total(complete, a => a[method].matched),
          validStages: total(complete, a => a.size), attemptedStages: total(runs, a => a.size),
        } : {}),
        ...(method === 'nano' && elapsed.length ? {
          medianMs: (elapsed[Math.floor((elapsed.length-1)/2)] + elapsed[Math.floor(elapsed.length/2)]) / 2,
        } : {}),
      });
    }
  }
  return rows;
}
