type Id = number | string;
type Draft = { ids: Id[]; name: string; purpose: string };
type DraftArgs = Omit<Draft, 'ids'> & { positions: number[] };
type Commit = () => Promise<void>;
interface AgentOptions {
  scope: 'sample';
  message: string;
  history: string[];
  signal: AbortSignal;
  search: (query: string) => Promise<{ id: Id }[]>;
  propose: (ids: Id[], name: string, purpose: string) => Promise<void> | void;
  requestApproval?: (draft: Draft) => Promise<Commit | null>;
  onStep?: (label: string) => void;
}

function untilAbort<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    task.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

// Cognizant's published Engine runs as same-origin modules. It loads and validates
// the graph, registers the page's actions and owns dispatch and streaming.
export async function loadEngine(signal: AbortSignal) {
  signal.throwIfAborted();
  const path = location.origin + '/runtime/engine.js';
  const { Engine } = await import(/* @vite-ignore */ path);
  const engine = new Engine();
  engine.onConsent = async () => 'decline';
  const { network, manifest } = await untilAbort(engine.loadTop(), signal) as typeof engine.top;
  if (network.name !== 'shelfengine' || network.findFrontMan() !== 'curator'
    || manifest.networks[0].front_man !== 'curator' || manifest.coded_tools
    || engine.top.llm.baseUrl !== '/api' || !engine.publisherFundedLLM) {
    throw new Error('Unexpected agent network or inference provider.');
  }
  const model = engine.top.llm;
  const chat = model.chat.bind(model);
  model.chat = (request: { signal: AbortSignal }) => {
    signal.throwIfAborted();
    return chat({ ...request, signal: request.signal ? AbortSignal.any([signal, request.signal]) : signal });
  };
  return engine;
}

export async function runAgent(options: AgentOptions): Promise<string> {
  const { message, history, onStep } = options;
  if (options.scope !== 'sample') throw new Error('The assistant only works with the public sample.');
  if (!message.trim() || message.length > 500) throw new Error('Enter a request of 1 to 500 characters.');
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(90000)]);
  onStep?.('Loading the public agent network…');
  const engine = await loadEngine(signal);
  engine.history = history.slice(-3).map(text => ({ role: 'user', content: text.slice(0, 500) }));

  let ids: Id[] = [];
  let draft: Draft | undefined;
  let approved: Commit | null = null;
  let submitted = false;
  let asked = false;
  const known = (args: DraftArgs): Draft | undefined => {
    const { name, purpose, positions } = args;
    if (typeof name !== 'string' || typeof purpose !== 'string' || !name.trim() || !purpose.trim()
      || !Array.isArray(positions) || !positions.length || positions.some(p => !Number.isInteger(p) || p < 1 || p > ids.length)
      || new Set(positions).size !== positions.length) return;
    return { ids: positions.map(p => ids[p - 1]), name, purpose };
  };
  const matches = (args: DraftArgs) => draft && JSON.stringify(known(args)) === JSON.stringify(draft);

  engine.onActionConfirm = async (items: { action: string; origin: string; arguments: DraftArgs }[]) => {
    signal.throwIfAborted();
    if (asked || items.length !== 1 || items[0].action !== 'apply_shelf'
      || items[0].origin !== location.origin || !draft || !matches(items[0].arguments)
      || !options.requestApproval) return false;
    asked = true;
    approved = await options.requestApproval(structuredClone(draft));
    return !signal.aborted && typeof approved === 'function';
  };

  function action(name: string) {
    const entry = engine.actions.entries.get(location.origin + '/shelfengine#' + name);
    if (!entry) throw new Error('Missing sample action.');
    return entry;
  }
  action('search_library').handler = async ({ query }: { query: string }, context: { signal: AbortSignal }) => {
    signal.throwIfAborted();
    if (!query.trim() || asked) return { ok: false };
    onStep?.('Searching sample bookmark metadata…');
    const rows = await options.search(query);
    signal.throwIfAborted();
    context.signal.throwIfAborted();
    ids = [...new Set(rows.slice(0, 12).map(row => row.id))];
    draft = undefined;
    // Neither durable IDs nor metadata goes to the inference route.
    return { ok: true, positions: ids.map((_, i) => i + 1) };
  };
  action('propose_shelf').handler = async (args: DraftArgs) => {
    signal.throwIfAborted();
    const next = known(args);
    if (draft || !next || asked) return { ok: false, reason: 'Use only current results once.' };
    onStep?.('Preparing your shelf for review…');
    await options.propose([...next.ids], next.name, next.purpose);
    draft = next;
    return { ok: true, count: next.ids.length };
  };
  action('apply_shelf').handler = async (args: DraftArgs) => {
    signal.throwIfAborted();
    if (!approved || !matches(args) || submitted) return { ok: false };
    submitted = true;
    await approved();
    return { ok: true };
  };
  onStep?.('Interpreting your task with MiniLM. First use may take a moment…');
  try {
    const text = await untilAbort<string>(engine.run(message), signal);
    if (!text.trim()) throw new Error('No agent response. Use local search or try again.');
    return text;
  } catch (error) {
    if (submitted) throw new Error('Check your shelves before trying again. The save may have completed.');
    throw error;
  }
}


