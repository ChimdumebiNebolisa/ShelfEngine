import { expect, it } from 'vitest';
import { decisionsMatch, score, summary, tasks } from '../evaluation/nano-score.mjs';

it('keeps the frozen source IDs distinct and stress comparisons independent', () => {
  const ids = tasks.flatMap((task: { import: string[] }) => task.import);
  expect(ids).toHaveLength(37);
  expect(new Set(ids)).toHaveLength(37);
  for (const task of tasks) expect(score(task, task.import).valid).toBe(true);
  const stress = tasks.at(-1);
  const reversed = stress.sources.map(([id]: string[]) => id).reverse();
  expect(score(stress, reversed)).toMatchObject({ valid: true, pairs: 0, exact: false });
  expect(score(stress, reversed.reverse())).toMatchObject({ pairs: 66, exact: true });
});

it('scores labels against their sources and counts failed runs in attempted denominators', () => {
  const task = tasks[1];
  const ids = task.sources.map(([id]: string[]) => id);
  const rules = score(task, ids, ['Overview','Practice','Verification']);
  const nano = score(task, [ids[1],ids[0],ids[2]], ['Practice','Overview','Reference']);
  expect(nano).toMatchObject({ valid: true, matched: 2, pairs: 2, exact: false, first: false });
  expect(score(task, [ids[0],ids[1],ids[1]]).valid).toBe(false);
  expect(score(task, ids, ['Unknown','Practice','Reference']).valid).toBe(false);
  expect(score(task, ids, []).valid).toBe(false);
  expect(summary([{set:task.set,size:3,nano},{set:task.set,size:3,nano:null}])[0]).toMatchObject({
    attempts:2,valid:1,correctStages:2,validStages:3,attemptedStages:6,correctPairs:2,validPairs:3,attemptedPairs:6,
  });
  const decisions = ['B','A','C'].map((next,i) => ({step:i+1,next,stage:nano.labels[i]}));
  expect(decisionsMatch(rules,nano,decisions)).toBe(true);
  expect(decisionsMatch(rules,nano,decisions.reverse())).toBe(false);
  expect(decisionsMatch(rules,nano,[])).toBe(false);
});
