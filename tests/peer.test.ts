import { describe, expect, it } from 'vitest';
import { atlas, checkPeer, findAgents, parseDirectory } from '../src/peer';

const manifest = {
  networks: [{ name: 'agent_atlas', front_man: 'atlas_guide', hocon: './agent_atlas.network.json' }],
  allowed_peers: [atlas],
};
const graph = {
  tools: [{ name: 'atlas_guide', instructions: 'Search', function: {
    parameters: { type: 'object', properties: { request: { type: 'string' } } },
  }, tools: [{ url: atlas + '/api/mcp', tools: ['search_directory', 'another_tool'] }] }],
};

describe('public directory permissions', () => {
  it('requires explicit permission before loading', async () => {
    await expect(findAgents(true, new AbortController().signal, 'my private task' as 'travel')).rejects.toThrow('Permission');
    await expect(findAgents(false, new AbortController().signal)).rejects.toThrow('Permission');
  });
  it('allows only the declared task and denies other hosts, name collisions and incompatible schemas', () => {
    expect(checkPeer(manifest, graph).tools[0].tools[0].tools).toEqual(['search_directory']);
    expect(() => checkPeer({ ...manifest, networks: [...manifest.networks, ...manifest.networks] }, graph)).toThrow();
    expect(() => checkPeer({ ...manifest, allowed_peers: [] }, graph)).toThrow();
    expect(() => checkPeer({ ...manifest, peer_policy: { deny_origins: [atlas] } }, graph)).toThrow();
    for (const [from, to] of [['atlas_guide', 'other'], [atlas, 'https://example.org'], ['string', 'array']]) {
      expect(() => checkPeer(manifest, JSON.parse(JSON.stringify(graph).replace(from, to)))).toThrow();
    }
  });
  it('fails closed on malformed or ambiguous public links', () => {
    const row = '1. Example\n   Site: https://example.org/\n   Network URL: https://example.org/check\n   Offers: lookup\n   Atlas check: conformant, score 95/100, trust clean';
    expect(parseDirectory(row)[0].url).toBe('https://example.org/');
    for (const bad of [row.replace('https:', 'javascript:'), row.replace('example.org', 'user@example.org'),
      row.replace('example.org', 'other.org'), row.replace('clean', 'risky'), 'unstructured data', 'x'.repeat(30001)]) {
      expect(() => parseDirectory(bad)).toThrow();
    }
  });
});
