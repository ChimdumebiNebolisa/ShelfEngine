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

it('keeps missing IDs only for stale drafts and never advances their approval revision', () => {
  const draft = { name: 'Lab', purpose: 'Prep', bookmarkIds: [4, 8], source: 'manual' as const, baseRevision: 5 };
  const review = tab('review', 5, { draft });
  const snapshot = () => encode({tabs: [review], current: review.id}, 'snapshot');
  expect(restore(snapshot(), 6, new Set([4]), []).tabs[0].draft).toEqual(draft);
  expect(restore(snapshot(), 5, new Set([4]), []).tabs[0].kind).toBe('library');
  draft.bookmarkIds = [4, 4];
  expect(restore(snapshot(), 6, new Set([4]), []).tabs[0].kind).toBe('library');
});

it('refreshes oversized and legacy capped local results without replaying public prompts', () => {
  const ids = new Set(Array.from({length: 5001}, (_, i) => i + 1));
  const rows = [...ids].map(id => ({ id, why: 'title' }));
  for (const count of [4999, 5000, 5001]) {
    const search = tab('search', 5, {query: 'lab', rows: rows.slice(0, count), selected: [count]});
    const raw = encode({tabs:[search], current: search.id}, 'local');
    const restored = restore(raw, 5, ids, []).tabs[0];
    expect(restored.selected).toEqual([count]);
    if (count <= 5000) expect(restored.rows).toHaveLength(count);
    else expect(restored.restoreSearch).toBe(true);
    if (count === 5000) {
      const legacy = JSON.parse(raw);
      delete legacy.tabs[0].restoreSearch;
      expect(restore(JSON.stringify(legacy), 5, ids, []).tabs[0].restoreSearch).toBe(true);
    }
  }
  const agent = tab('search', 5, {agent: true, query: 'public request', rows});
  const raw = encode({tabs:[agent], current: agent.id}, 'public');
  expect(raw).not.toContain('public request');
  expect(restore(raw, 5, ids, []).tabs[0].restoreSearch).toBeFalsy();
});

it('refreshes submitted local filters after an import without replaying an agent or a draft', () => {
  const local = tab('search', 5, { rows: [], filter: { domain: 'example.test' } });
  const agent = tab('search', 5, { agent: true, query: 'public request', rows: [] });
  const draft = tab('search', 5, { text: 'not submitted' });
  const raw = encode({ tabs: [local, agent, draft], current: local.id }, 'before-import', 'sample');
  const { tabs } = restore(raw, 6, new Set([1]), [], true);
  expect(tabs[0]).toMatchObject({ restoreSearch: true, rows: [], filter: { domain: 'example.test' } });
  expect(tabs[1].restoreSearch).toBeFalsy();
  expect(tabs[2].restoreSearch).toBeFalsy();
});
