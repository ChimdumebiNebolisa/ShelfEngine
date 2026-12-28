import { expect, it, vi } from 'vitest';

it('preserves navigation targets in the Chrome queue and never sends deltas to sample tabs', async () => {
  const created = vi.fn();
  const removed = vi.fn();
  const sendMessage = vi.fn();
  const store: Record<string, unknown> = {};
  vi.stubGlobal('chrome', {
    bookmarks: {
      onCreated: { addListener: created }, onRemoved: { addListener: removed },
      onMoved: { addListener: vi.fn() }, onChanged: { addListener: vi.fn() },
    },
    storage: { local: {
      get: async (key: string) => ({ [key]: store[key] }),
      set: async (values: object) => Object.assign(store, values),
    } },
    runtime: { onMessage: { addListener: vi.fn() } },
    tabs: {
      query: async () => [
        { id: 1, url: 'https://shelf-engine.vercel.app/' },
        { id: 2, url: 'https://shelf-engine.vercel.app/?library=private' },
      ],
      sendMessage,
    },
  });
  try {
    await import('../extension/background');
    const url = 'https://example.org:4567/watch?v=7#intro';
    const node = { url, title: 'Intro' };
    await created.mock.calls[0][0]('one', node);
    await created.mock.calls[0][0]('two', { url: 'javascript:void(0)' });
    await removed.mock.calls[0][0]('one', { node });
    expect(store.shelfengine_delta_queue).toEqual([
      { upsert: { url, title: 'Intro', domain: 'example.org', folderPath: '', addDate: null } },
      { remove: { url } },
    ]);
    expect(sendMessage.mock.calls.map(([tab]) => tab)).toEqual([2, 2]);
  } finally {
    vi.unstubAllGlobals();
  }
});
