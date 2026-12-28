import { describe, expect, it, vi } from 'vitest';
import { runAgent } from '../src/agent/run';
import { ActionRegistry } from '../public/runtime/actions.js';
import { registerActions } from '../public/site-actions.js';
import completions from '../api/chat/completions.js';

describe('agent controls', () => {
  const scope = { network: 'shelfengine', base: 'https://shelfengine.example' };
  const registry = new ActionRegistry();
  registerActions({ register: (action: object) => registry.register(scope, action) });
  const draft = { name: 'Database links', purpose: 'Study transactions', positions: [1, 2] };
  function prepare(name: string, args: object) {
    return registry.prepare({ kind: 'action', action: scope.base + '/shelfengine#' + name, arguments: args });
  }

  it('offers only scoped actions with no bridge grants and no implicit mutation', () => {
    const actions = registry.catalog(scope);
    expect(actions.map((a: { effect: string }) => a.effect)).toEqual(['read', 'read', 'irreversible']);
    expect(actions.every((a: { availability: string }) => a.availability === 'local-only')).toBe(true);
    expect(() => prepare('delete', {})).toThrow();
    expect(() => prepare('search_library', { query: 'report', private: true })).toThrow();
    expect(() => prepare('search_library', { query: 'x'.repeat(1001) })).toThrow();
    expect(() => prepare('propose_shelf', { ...draft, positions: [0] })).toThrow();
    expect(() => prepare('propose_shelf', { ...draft, positions: [1.5] })).toThrow();
    expect(() => prepare('apply_shelf', { ...draft, positions: Array(13).fill(1) })).toThrow();
    expect(() => prepare('apply_shelf', { ...draft, approved: true })).toThrow();
  });

  it('the reference registry cancels a refused save and cannot write outside a sample session', async () => {
    const plan = prepare('apply_shelf', draft);
    const decline = vi.fn(() => false);
    expect(await registry.execute(plan, decline, 'deny')).toBeNull();
    expect(decline).toHaveBeenCalledWith([expect.objectContaining({ origin: scope.base, arguments: draft })]);
    const [receipt] = await registry.execute(plan, () => true, 'unbound');
    expect(receipt.result.ok).toBe(false);
  });

  it('blocks private, oversized and cancelled requests before loading the runtime', async () => {
    const controller = new AbortController();
    const request = { scope: 'sample' as const, message: 'Find links', history: [],
      signal: controller.signal, search: vi.fn(), propose: vi.fn() };
    // A runtime caller might supply values outside the static union.
    await expect(runAgent({ ...request, scope: 'private' as 'sample' })).rejects.toThrow(/sample/);
    await expect(runAgent({ ...request, message: 'x'.repeat(501) })).rejects.toThrow(/500/);
    controller.abort();
    await expect(runAgent(request)).rejects.toMatchObject({ name: 'AbortError' });
    expect(request.search).not.toHaveBeenCalled();
    expect(request.propose).not.toHaveBeenCalled();
  });

  it('refuses unsupported and cross-origin model calls without starting inference', async () => {
    const headers = { 'content-type': 'application/json', 'content-length': '100' };
    const req = { method: 'POST', headers, body: { model: 'other', messages: [], tools: [] } };
    const res = { setHeader: vi.fn(), end: vi.fn(), statusCode: 200 };
    await completions({ ...req, method: 'GET' }, res);
    expect(res.statusCode).toBe(405);
    await completions(req, res);
    expect(res.statusCode).toBe(400);
    await completions({ ...req, headers: { ...headers, 'sec-fetch-site': 'cross-site' } }, res);
    expect(res.statusCode).toBe(403);
    await completions({ ...req, headers: { ...headers, 'content-length': '24577' } }, res);
    expect(res.statusCode).toBe(400);
  });
});
