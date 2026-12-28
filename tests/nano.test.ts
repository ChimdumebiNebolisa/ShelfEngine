// @vitest-environment jsdom
// Synthetic lifecycle and rejection tests only. Native measurements use evaluation/nano.mjs.
import { afterEach, expect, it, vi } from 'vitest';
import { nanoOrder, prepareNano } from '../src/nano';
import { parseBookmarksHtml } from '../src/import/parseBookmarksHtml';
import { fixture } from '../evaluation/nano-fixture.mjs';

const links = Array.from({ length: 12 }, (_, i) => ({
  title: 'Article ' + i, domain: 'private.example', url: 'https://private.example/path-marker/' + i,
  folderPath: 'Folder', tags: 'tag', id: 1000 + i, createdAt: 0, addDate: null,
}));
const first = JSON.stringify({ next: 'B', stage: 'Practice' });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete document.documentElement.dataset.nanoDiagnostics;
});

it('round-trips the frozen private fixture in both stores with independent marker fields', () => {
  const values = new Set<string>();
  for (const surface of ['web','extension','control']) {
    const { records, markers, input } = fixture(surface);
    expect(records).toHaveLength(38);
    expect(new Set(records.map((row: { url: string }) => row.url)).size).toBe(38);
    const parsed = parseBookmarksHtml(input);
    expect(parsed).toHaveLength(38);
    for (const [i, { id: _, ...record }] of records.entries()) expect(parsed[i]).toMatchObject(record);
    for (const value of Object.values<string>(markers)) values.add(value);
  }
  expect(values.size).toBe(21);
});

it('refuses repeated or invalid source IDs and oversize plans before requesting a session', async () => {
  const create = vi.fn();
  vi.stubGlobal('LanguageModel', { create });
  for (const books of [[], [links[0], links[0]], [{ ...links[0], id: NaN }], [...links, { ...links[0], id: 5000 }]]) {
    await expect(nanoOrder(books, 'goal', new AbortController().signal, vi.fn())).rejects.toThrow();
  }
  expect(create).not.toHaveBeenCalled();
});

it('times out stalled setup separately from inference and destroys an acquired session', async () => {
  vi.useFakeTimers();
  const wait = () => new Promise<never>(() => {});
  const destroy = vi.fn();
  for (const setup of [true, false]) {
    const create = vi.fn(async () => setup ? wait() : { destroy, prompt: wait });
    vi.stubGlobal('LanguageModel', { create });
    const pending = nanoOrder(links, 'goal', new AbortController().signal, vi.fn());
    const failure = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(setup ? 3_600_000 : 120_000);
    await failure;
    expect(vi.getTimerCount()).toBe(0);
  }
  expect(destroy).toHaveBeenCalledOnce();
});

it('destroys a session that arrived after cancellation without requesting any decisions', async () => {
  const ctrl = new AbortController();
  const destroy = vi.fn();
  const prompt = vi.fn();
  let finish!: () => void;
  vi.stubGlobal('LanguageModel', { create: () => new Promise(resolve => { finish = () => resolve({ destroy, prompt }); }) });
  const attempt = nanoOrder(links, 'goal', ctrl.signal, vi.fn());
  ctrl.abort();
  finish();
  await expect(attempt).rejects.toMatchObject({ name: 'AbortError' });
  expect(destroy).toHaveBeenCalledOnce();
  expect(prompt).not.toHaveBeenCalled();
});

it('prepares a local session without prompting and always releases the session', async () => {
  const destroy = vi.fn();
  const prompt = vi.fn();
  const progress = vi.fn();
  const create = vi.fn(async ({ monitor }) => {
    const target = new EventTarget();
    monitor(target);
    target.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded: .75 }));
    return { destroy, prompt };
  });
  vi.stubGlobal('LanguageModel', { create });
  await prepareNano(new AbortController().signal, progress);
  expect(progress).toHaveBeenCalledWith(.75);
  expect(create).toHaveBeenCalledOnce();
  expect(prompt).not.toHaveBeenCalled();
  expect(destroy).toHaveBeenCalledOnce();
});

it('preserves native quota and denial errors with no hidden retry or residual timer', async () => {
  vi.useFakeTimers();
  for (const name of ['QuotaExceededError','NotAllowedError']) {
    const create = vi.fn(async () => { throw new DOMException('Refused', name); });
    vi.stubGlobal('LanguageModel', { create });
    await expect(nanoOrder(links,'goal',new AbortController().signal,vi.fn())).rejects.toMatchObject({name});
    expect(create).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  }
});

it('cancels twelve sources after one decision without returning any partial list', async () => {
  const ctrl = new AbortController();
  const destroy = vi.fn();
  const prompt = vi.fn(async () => first);
  vi.stubGlobal('LanguageModel', { create: async () => ({ destroy, prompt }) });
  await expect(nanoOrder(links, 'test', ctrl.signal, (_, step) => {
    if (step === 2) ctrl.abort();
  })).rejects.toMatchObject({ name: 'AbortError' });
  expect(prompt).toHaveBeenCalledOnce();
  expect(destroy).toHaveBeenCalledOnce();
});

it('rejects malformed output, strips link paths from prompts and exposes only opted-in validated diagnostics', async () => {
  const decisions: unknown[] = [];
  const listen = (e: Event) => decisions.push((e as CustomEvent).detail);
  document.addEventListener('shelfengine:nano-decision', listen);
  try {
    for (const invalid of ['not-json', first, '{"next":"A","stage":"Practice","url":"x"}']) {
      const prompt = vi.fn(async (_text: string) => invalid).mockResolvedValueOnce(first);
      const destroy = vi.fn();
      vi.stubGlobal('LanguageModel', { create: async () => ({ destroy, prompt }) });
      await expect(nanoOrder(links, 'private goal', new AbortController().signal, vi.fn()))
        .rejects.toMatchObject({ name: 'InvalidResponseError' });
      expect(prompt.mock.calls.flat().join('')).not.toContain('path-marker');
      expect(destroy).toHaveBeenCalledOnce();
      if (!document.documentElement.dataset.nanoDiagnostics) expect(decisions).toHaveLength(0);
      document.documentElement.dataset.nanoDiagnostics = 'true';
    }
    expect(decisions).toEqual(Array(2).fill({ step: 1, next: 'B', stage: 'Practice' }));
  } finally { document.removeEventListener('shelfengine:nano-decision', listen); }
});
