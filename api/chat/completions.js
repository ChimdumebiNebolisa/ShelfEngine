import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Stateless, constrained semantic router. MiniLM scores language against the
// available tasks. The site runs all tools and holds the data and permissions.
const model = 'Xenova/all-MiniLM-L6-v2';
const revision = '751bff37182d3f1213fa05d7196b954e230abad9';
const labels = {
  find: ['Find my saved links about a topic.', 'Show me a bookmark, a website or documentation.'],
  draft: ['Make a shelf for my project.', 'Group the things I saved.', 'Build a collection of resources.', 'Make a shortlist.',
    'Collect everything I bookmarked.', 'Build a study set.', 'Gather these links in one place.'],
  refine: ['Only show these results with a filter.', 'Exclude these from the list.', 'Refine my search.'],
  unsupported: ['Delete these items.', 'Sync or move browser bookmarks.', 'Summarize the contents of articles.'],
  help: ['Hello, hi.', 'What can you do? How can I use this assistant?'],
  directory: ['Search the public directory for agentic website conformance.', 'Find research agents', 'Discover travel agents'],
};

let loading;
async function load() {
  const { pipeline, env } = await import('@huggingface/transformers');
  env.cacheDir = join(tmpdir(), 'shelfengine-inference');
  env.allowLocalModels = false;
  const encode = await pipeline('feature-extraction', model, {
    revision, dtype: 'q8', session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
  });
  const embed = async texts => (await encode(texts, { pooling: 'mean', normalize: true })).tolist();
  const examples = Object.entries(labels).flatMap(([key, prompts]) => prompts.map(prompt => ({ key, prompt })));
  const vectors = await embed(examples.map(e => e.prompt));
  return async (message, tools) => {
    const clauses = message.split(/[.!?]\s+/).slice(0, 3);
    const texts = [...clauses, ...tools.map(t => t.function.description.slice(0, 160))];
    const encodings = await embed(texts);
    const score = v => Math.max(...encodings.slice(0, clauses.length)
      .map(q => q.reduce((sum, x, i) => sum + x * v[i], 0)));
    const scores = {};
    examples.forEach(({ key }, i) => { scores[key] = Math.max(scores[key] ?? -1, score(vectors[i])); });
    const intents = { reader: 'find', website_search_library: 'find', website_propose_shelf: 'draft',
      mcp_search_directory: 'directory' };
    tools.forEach(({ function: fn }, i) => {
      const key = intents[fn.name];
      if (key) scores[key] = Math.max(scores[key], score(encodings[clauses.length + i]));
    });
    return scores;
  };
}

const stop = /^(?:a|an|and|about|all|are|as|at|bookmark[s]?|bring|build|building|can|collection|create|curate|do|docs?|find|first|for|from|get|give|group|help|i|in|into|is|it|link[s]?|list|make|me|most|my|new|now|of|on|only|oriented|organize|please|point[s]?|project|propose|resource[s]?|save[d]?|search|shelf|shelves|shortlist|show|some|starting|that|the|these|thing[s]?|this|those|to|useful|what|where|with|you)$/i;

function terms(message) {
  const text = message
    .replace(/\b(?:in|under|from) (?:the )?([\w -]+?) folder\b/gi, 'folder:"$1"')
    .replace(/\b(?:only )?official (?:docs|documentation)\b/gi, '"Official docs"')
    .replace(/\b(?:from|on|only) ((?:[\w-]+\.)+[a-z]{2,})\b/gi, 'site:$1')
    .replace(/\b(?:exclude|excluding|except|without|not) ([\w -]+?)(?=[.,?!]|$)/gi, (_, v) => {
      const value = v.trim();
      const singular = /[^s]s$/i.test(value) ? ' -"' + value.slice(0, -1) + '"' : '';
      return '-"' + value + '"' + singular;
    })
    .replace(/\b(?:top|first) \d+\b/gi, '')
    .replace(/\b(?:collect|everything|bookmarked|want|implementing|study set|gather|in the browser|just|these results|those results|the results|them|apply|commit)\b/gi, '');
  const tokens = text.match(/(?:folder:|domain:|site:|-)?(?:"[^"]+"|[\p{L}\p{N}_]+(?:[.-][\p{L}\p{N}_]+)*)/giu) ?? [];
  const relevant = tokens.filter(token => !stop.test(token));
  return relevant.length > 1 ? relevant.filter(t => !/^web$/i.test(t)) : relevant;
}

const followUp = /^(?:only|exclude|excluding|except|just|without|show only|keep|narrow|filter|use these|and)\b/i;
const group = /\b(?:shelf|collection|shortlist|group|organize|curate|collect|study set|gather)\b/i;
function task(prompts, scores) {
  const current = prompts.at(-1);
  const next = [];
  let limit;
  const siteRequest = /\b(?:w3c|(?:[\w-]+\.)+[a-z]{2,})\b/i.test(current);
  const continuation = !siteRequest && /^(?:(?:only|just|keep)\s+(?:the\s+)?(?:first|top|official)\b|(?:save|apply|commit)\b)/i.test(current);
  const organize = (text) => group.test(text) && !/\b(?:no|not|without|don't)\b/i.test(text);
  let draft = organize(current);
  // Walk back through refinements only, retaining the latest explicit count.
  for (let i = prompts.length - 1; i >= 0; i--) {
    const text = prompts[i];
    const tokens = terms(text);
    next.unshift(...tokens);
    limit ??= text.match(/\b(?:top|first) (\d+)\b/i)?.[1];
    if (continuation && i < prompts.length - 1 && organize(text)) draft = true;
    const refinement = i === prompts.length - 1 && scores.refine > Math.max(0.54, scores.find);
    if (tokens.length && !followUp.test(text) && !refinement) break;
  }
  const unique = [...new Set(next)];
  // An additional required phrase must narrow the topic, never match by itself.
  if (unique.includes('"Official docs"') && unique[0] && /^[\p{L}\p{N}_]+$/u.test(unique[0])) {
    unique[0] = '"' + unique[0] + '"';
  }
  const query = unique.join(' ');
  const title = next.filter(word => !/^(?:-|site:|folder:|domain:|or$)/i.test(word)).slice(0, 5).join(' ').replaceAll('"', '')
    || query.replace(/^folder:|"/g, '') || 'Saved links';
  return { query, draft, name: (title.charAt(0).toUpperCase() + title.slice(1)).split(' ').slice(0, 2).join(' ').slice(0, 80),
    limit: Math.min(12, Number(limit ?? 5)) };
}

function tool(name, args) {
  return { tool_calls: [{ index: 0, id: crypto.randomUUID(), type: 'function',
    function: { name, arguments: JSON.stringify(args) } }] };
}

function parse(value) {
  try { return JSON.parse(value); } catch { return null; }
}

// Decode only supported records. No text or identifiers from a tool are
// echoed into the response. All output claims depend on actual tool receipts.
function decode(messages, tools, scores) {
  const prompts = messages.filter(m => m.role === 'user').map(m => m.content);
  const prompt = prompts.at(-1);
  const has = name => tools.some(t => t.function.name === name);
  const last = messages.at(-1);
  const reply = content => ({ content });
  if (has('mcp_search_directory')) {
    if (!['conformance', 'research', 'travel'].includes(prompt) || scores.directory <= 0) return reply('Directory request outside the approved topic.');
    if (last.role === 'user') return tool('mcp_search_directory', { query: prompt });
    const count = parse(last.content)?.count;
    return reply(Number.isInteger(count) && count >= 0 ? 'Directory matches: ' + count : 'The directory search failed.');
  }
  const { query, draft, name, limit } = task(prompts, scores);
  if (last.role === 'user') {
    if (has('website_search_library') && !has('reader')) return tool('website_search_library', { query: prompt });
    if (scores.unsupported > Math.max(0.53, scores.find, scores.draft)
      || /\b(?:delete|summari[zs]e|sync|erase)\b/i.test(prompt)) {
      return reply('I can search sample bookmark metadata and draft shelves. I cannot edit browser bookmarks or read articles.');
    }
    if (scores.help > Math.max(0.4, scores.find, scores.draft) || !query) {
      return reply('Tell me a topic to find in the sample library, or ask me to make a shelf about it.');
    }
    if (query.length > 500) return reply('Try a shorter topic or clear the previous requests.');
    if (!draft && has('website_search_library')) return tool('website_search_library', { query });
    return tool('reader', { request: query });
  }
  const receipt = parse(last.content);
  if (last.name === 'website_apply_shelf') {
    if (receipt?.status === 'cancelled') return reply('The save was declined. Nothing was applied.');
    return reply(receipt?.status === 'succeeded' && receipt.result?.ok ? 'Shelf saved in the sample library.'
      : 'Save unconfirmed. Check your shelves before trying again.');
  }
  if (last.name === 'website_propose_shelf') {
    if (!receipt?.result?.ok) return reply('Unable to prepare this draft. Refresh your search.');
    if (/\b(?:save|apply|commit)\b.*\bnow\b/i.test(prompt) && has('website_apply_shelf')) {
      const args = parse(messages.at(-2)?.tool_calls?.[0]?.function?.arguments);
      if (args) return tool('website_apply_shelf', args);
    }
    const count = receipt.result.count;
    return reply('Review the ' + count + ' suggested ' + (count === 1 ? 'link' : 'links') + '. Nothing has been saved.');
  }
  const positions = last.name === 'reader' ? parse(receipt?.text)?.positions : receipt?.result?.positions;
  if (!Array.isArray(positions) || positions.length > 12 || positions.some((p, i) => p !== i + 1)) {
    return reply('Search unavailable. Try local search or adjust your query.');
  }
  if (!has('reader')) return reply(JSON.stringify({ positions }));
  if (!positions.length) return reply('No matching sample bookmarks. Try another term.');
  if (!draft || !limit) return reply('Found ' + positions.length + ' matching sample ' +
    (positions.length === 1 ? 'bookmark' : 'bookmarks') + '. Ask me to refine the search or make a shelf.');
  return tool('website_propose_shelf', { positions: positions.slice(0, limit), name, purpose: ('Selected links for ' + query).slice(0, 200) });
}

const programs = [
  ['reader', 'website_search_library', 'website_propose_shelf', 'website_apply_shelf'],
  ['website_search_library'], ['mcp_search_directory'], ['mcp_search_directory', 'render_cruse'],
];
function valid(body) {
  const { tools, messages } = body ?? {};
  if (body?.model !== model || body.stream !== true || !Array.isArray(messages) || !Array.isArray(tools)
    || !programs.some(p => p.length === tools.length && p.every(name => tools.some(t => t?.function?.name === name)))
    || !tools.every(t => t.type === 'function' && typeof t.function.description === 'string')) return false;
  if (messages.length < 2 || messages.length > 14 || messages[0]?.role !== 'system'
    || !messages.every(m => ['system', 'user', 'assistant', 'tool'].includes(m?.role)
      && (typeof m.content === 'string' || (m.role === 'assistant' && m.content === null)))) return false;
  const prompts = messages.filter(m => m.role === 'user');
  return prompts.length > 0 && prompts.length <= 4 && prompts.every(m => m.content.trim() && m.content.length <= 500)
    && ['user', 'tool'].includes(messages.at(-1).role);
}

let windowStart = 0;
let requests = 0;
let active = 0;
export default async function completions(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  const reject = (code, message) => { res.statusCode = code; res.end(message); };
  if (req.method !== 'POST') return reject(405, 'Only POST is supported.');
  if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return reject(403, 'Use the ShelfEngine app.');
  const size = Number(req.headers['content-length']);
  if (!size || size > 24576 || !/^application\/json\b/.test(req.headers['content-type'] ?? '')) {
    return reject(400, 'Expected a bounded JSON request.');
  }
  if (Date.now() - windowStart > 60000) { windowStart = Date.now(); requests = 0; }
  if (++requests > 120 || active >= 4) return reject(429, 'The sample assistant is busy. Try local search or retry shortly.');
  active++;
  try {
    let body = req.body;
    if (body == null) {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 24576) return reject(413, 'Request too long.');
      }
      body = parse(raw);
    }
    if (!valid(body)) return reject(400, 'Unsupported sample model request.');
    loading ??= load().catch(error => { loading = undefined; throw error; });
    const infer = await loading;
    const prompt = body.messages.findLast(m => m.role === 'user').content;
    const scores = await infer(prompt, body.tools);
    const delta = decode(body.messages, body.tools, scores);
    const chunk = { model, object: 'chat.completion.chunk', choices: [{ index: 0,
      delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }] };
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.end('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n');
  } catch {
    reject(503, 'Sample inference unavailable. Local search and manual shelves still work.');
  } finally {
    active--;
  }
}
