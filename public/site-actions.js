// Only the application can bind actions to a particular, short-lived sample run.
// A frame loading the public bridge has no handlers or database access.
const draft = {
  type: 'object', additionalProperties: false,
  properties: {
    positions: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 12 }, minItems: 1, maxItems: 12 },
    name: { type: 'string', minLength: 1, maxLength: 80 },
    purpose: { type: 'string', minLength: 1, maxLength: 200 },
  },
  required: ['positions', 'name', 'purpose'],
};

export function registerActions({ register }) {
  function action(name, description, effect, inputSchema) {
    register({
      name, description, inputSchema, effect, availability: 'local-only', timeoutMs: 18000,
      execute(args, context) {
        if (!this.handler) return { ok: false, reason: 'Start a sample session in ShelfEngine.' };
        return this.handler(args, context);
      },
    });
  }
  action('search_library', 'Search for saved links and return their temporary positions in ranked order.', 'read', {
    type: 'object', additionalProperties: false, required: ['query'],
    properties: { query: { type: 'string', minLength: 1, maxLength: 1000 } },
  });
  action('propose_shelf', 'Group matching links into a new shelf or shortlist for review. Saves nothing.', 'read', draft);
  action('apply_shelf', 'Ask to save this exact draft now. Requires browser approval.', 'irreversible', draft);
}
