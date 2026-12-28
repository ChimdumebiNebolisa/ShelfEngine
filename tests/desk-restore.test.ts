import { expect, it, vi } from 'vitest';
import { encode, fresh, restore, tab } from '../src/desk';

vi.mock('../src/db', () => ({ isSample: false, inExtension: false }));

it('drops a stale import tab if another window committed before its tab session flushed', () => {
  const desk = fresh(5);
  const pending = tab('import', 5);
  desk.tabs.push(pending);
  desk.current = pending.id;
  const saved = encode(desk, 'before-import');
  expect(restore(saved, 5, new Set(), []).current).toBe(pending.id);
  const current = restore(saved, 6, new Set([1]), []);
  expect(current.current).toBe(desk.tabs[0].id);
  expect(current.tabs.map(t => t.kind)).toEqual(['library']);
});
