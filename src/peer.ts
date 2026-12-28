import { loadEngine } from './agent/run';
import { checkRevision, db as defaultDb, type ShelfDb } from './db';

export const atlas = 'https://agent-atlas-phi.vercel.app';
const endpoint = atlas + '/api/mcp';
export const topics = ['conformance', 'research', 'travel'] as const;
export type Topic = typeof topics[number];
export interface Reference { title: string; url: string; network: string; offering: string; warnings: boolean }

function reject(): never { throw new Error('Agent Atlas did not return a supported public network or result.'); }

export function parseDirectory(raw: string): Reference[] {
  if (!raw || raw.length > 30000) reject();
  const items: Reference[] = [];
  for (const block of raw.trim().split(/\r?\n\s*\r?\n/)) {
    const match = /^\d+\. ([^\n]{1,180})\r?\n +Site: (https:\/\/\S+)\s+Network URL: (https:\/\/\S+)\s+Offers: /.exec(block);
    if (!match || !/^ +Atlas check: conformant(?:-with-warnings)?, score \d+\/100, trust clean\s*$/m.test(block)) continue;
    const [, title, site, network] = match;
    const offering = /^ +Offers: (.{1,500})$/m.exec(block)?.[1]?.trim();
    if (!offering) continue;
    try {
      const url = new URL(site);
      if ([url, new URL(network)].some(u => u.origin !== url.origin || u.protocol !== 'https:' ||
        u.username || u.password || u.search || u.hash || u.port || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname))) continue;
      if (!items.some(i => i.url === url.href)) items.push({ title: title.trim(), url: url.href,
        network, offering, warnings: block.includes('Atlas check: conformant-with-warnings') });
    } catch { continue; }
  }
  if (!items.length) reject();
  return items.slice(0, 5);
}

async function read(path: string, signal: AbortSignal, body?: object) {
  const response = await fetch(atlas + path, {
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal,
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2025-06-18', Accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) }),
  });
  if (!response.ok || !response.body) reject();
  if (path === '/api/mcp' && body && !('id' in body)) { await response.body.cancel(); return; }
  if (!response.headers.get('content-type')?.includes('application/json')) reject();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > 65000) { await reader.cancel(); reject(); }
  }
  return JSON.parse(text + decoder.decode());
}

export function checkPeer(manifest: any, graph: any) {
  if (!Array.isArray(manifest.networks) || !Array.isArray(manifest.allowed_peers)) reject();
  const entries = manifest.networks.filter((n: any) => n.name === 'agent_atlas');
  if (entries.length !== 1) reject();
  const entry = entries[0];
  const front = graph.tools?.[0];
  const service = front?.tools?.[0];
  if (entry?.front_man !== 'atlas_guide' || entry.hocon !== './agent_atlas.network.json' ||
    !manifest.allowed_peers?.includes(atlas) || manifest.peer_policy?.deny_origins?.includes(atlas) ||
    manifest.peer_policy?.denied_origins?.includes(atlas) || manifest.coded_tools || graph.tools?.length !== 1 || front.name !== entry.front_man ||
    front.function?.parameters?.type !== 'object' || front.function.parameters.properties?.request?.type !== 'string' || typeof front.instructions !== 'string' ||
    front.tools?.length !== 1 || service?.url !== endpoint || !Array.isArray(service.tools) ||
    !service.tools.includes('search_directory')) reject();
  // Copy only the portable definition needed here. Never load peer scripts, actions, router or links.
  return { commondefs: { replacement_strings: graph.commondefs?.replacement_strings },
    tools: [{ name: front.name, function: front.function, instructions: front.instructions,
      tools: [{ url: endpoint, tools: ['search_directory'] }] }], max_steps: 2 };
}

const pending = new WeakMap<Lookup, ShelfDb>();
export type Lookup = Readonly<{
  endpoint: string; tool: 'search_directory'; args: Readonly<{ query: Topic }>; revision: number; expires: number;
}>;

export function reviewLookup(query: Topic, revision: number, db = defaultDb): Lookup {
  if (!db.sample || !topics.includes(query) || !Number.isSafeInteger(revision) || revision < 0) throw new Error('Permission required.');
  const request = Object.freeze({ endpoint, tool: 'search_directory' as const, args: Object.freeze({ query }),
    revision, expires: Date.now() + 5 * 60_000 });
  pending.set(request, db);
  return request;
}

export function declineLookup(request: Lookup) {
  pending.delete(request);
}

// Called only by the approval button. Consume before awaiting anything, even on cancellation or failure.
export async function findAgents(request: Lookup, cancel: AbortSignal): Promise<Reference[]> {
  const db = pending.get(request);
  if (!db?.sample || !pending.delete(request) || Date.now() >= request.expires) throw new Error('Permission required.');
  const payload = request.args;
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(45000)]);
  signal.throwIfAborted();
  await checkRevision(request.revision, db);
  const engine = await loadEngine(signal);
  await checkRevision(request.revision, db);
  if (Date.now() >= request.expires) throw new Error('Permission required.');
  if (!engine.top.manifest.allowed_peers.includes(atlas)) reject();
  const manifest = await read('/agent-manifest.json', signal);
  const graph = checkPeer(manifest, await read('/agent_atlas.network.json', signal));
  const runtime = (name: string) => import(/* @vite-ignore */ location.origin + '/runtime/' + name + '.js');
  const { AgentNetwork, validateNetwork } = await runtime('kernel');
  const { runAgent, DeadlineClock } = await runtime('runner');
  const network = new AgentNetwork(graph, 'agent_atlas');
  if (network.findFrontMan() !== 'atlas_guide' || validateNetwork(network).errors.length) reject();
  const chain = [location.origin + '::shelfengine', atlas + '::agent_atlas'];
  const composition = { remoteCalls: 1, peerCalls: new Map(), maxRemoteCalls: 1, maxCallsPerPeer: 1,
    agentCalls: 0, maxAgentCalls: 1, deadline: Date.now() + 45000 };
  const ctx = engine._makeCtx({ network, base: atlas + '/', manifest, llm: engine.top.llm, slyData: {},
    chain, composition, isTop: false, history: [] });
  ctx.composition.clock = new DeadlineClock(composition);
  ctx.maxSteps = 2;
  ctx.actions = undefined;
  ctx.resolveRemote = ctx.resolveLink = reject;
  let result: Reference[] | undefined;
  let used = false;
  let id = 0;
  async function rpc(method: string, params: object) {
    const request = { jsonrpc: '2.0', method, params, ...(method !== 'notifications/initialized' && { id: ++id }) };
    const reply = await read('/api/mcp', signal, request);
    if (request.id === undefined) return;
    if (reply?.jsonrpc !== '2.0' || reply.id !== request.id || reply.error || !reply.result) reject();
    return reply.result;
  }
  ctx.resolveMcp = async (ref: { url: string }) => {
    if (ref.url !== endpoint) reject();
    return {
      url: endpoint,
      async listTools() {
        const hello = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {},
          clientInfo: { name: 'shelfengine', version: '3' } });
        if (!hello.capabilities?.tools || !['2025-06-18', '2025-11-25'].includes(hello.protocolVersion)) reject();
        await rpc('notifications/initialized', {});
        const list = await rpc('tools/list', {});
        const tools = list.tools.filter((t: any) => t.name === 'search_directory');
        const tool = tools[0];
        if (tools.length !== 1 || tool.annotations?.readOnlyHint !== true ||
          JSON.stringify(tool.inputSchema?.required) !== '["query"]' ||
          tool.inputSchema?.properties?.query?.type !== 'string') reject();
        return [tool];
      },
      async callTool(name: string, args: unknown) {
        if (used || name !== request.tool || JSON.stringify(args) !== JSON.stringify(payload)) reject();
        used = true;
        await checkRevision(request.revision, db);
        signal.throwIfAborted();
        const reply = await rpc('tools/call', { name, arguments: payload });
        if (reply.isError || reply.content?.length !== 1 || reply.content[0].type !== 'text') reject();
        result = parseDirectory(reply.content[0].text);
        return JSON.stringify({ count: result.length });
      },
    };
  };
  try { await runAgent(ctx, 'atlas_guide', payload.query, null, chain); }
  finally { ctx.composition.clock.end(); }
  signal.throwIfAborted();
  return result || reject();
}
