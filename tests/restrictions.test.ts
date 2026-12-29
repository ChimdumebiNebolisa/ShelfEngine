import { expect, it } from 'vitest';
import { restriction } from '../src/agent/restrictions';

it.each([
  ['Only the W3C ones', 'www.w3.org', undefined, ''],
  ['Only show results from WWW.W3.ORG.', 'www.w3.org', undefined, ''],
  ['Keep just the first 2 links.', undefined, 2, ''],
  ['Keep 1 keyboard link', undefined, 1, 'keyboard'],
  ['Show W3C only', 'www.w3.org', undefined, ''],
  ['Only links from w3c.org', 'w3c.org', undefined, ''],
  ['Only the keyboard one', undefined, 1, 'keyboard'],
  ['Keep only the keyboard navigation link from W3C.', 'www.w3.org', 1, 'keyboard navigation'],
  ['Only three from example.org', 'example.org', 3, ''],
  ['Only one W3C link', 'www.w3.org', 1, ''],
  ['Only links from www.w3.org.example.com', 'www.w3.org.example.com', undefined, ''],
  ['Only links from w3c.example.org', 'w3c.example.org', undefined, ''],
] as const)('applies a bounded refinement for %s', (message, domain, limit, topic) => {
  expect(restriction(message,true)).toMatchObject({ within: true, domain, limit, topic, problem: undefined });
  expect(restriction(message,false).within).toBe(false);
});

it.each(['Only one or two', 'Only zero links','Only 40 links','Not W3C', 'Don’t include W3C',
  'Only W3C links, 1 please', 'Only one of each', 'Only show Playwright ones', 'Only Mozilla links', 'Only links from W3C and github.com',
  'Only from unidentified', 'Only three from the testing folder', 'At least four links',
])('clarifies unsupported constraints before sending %s', message => {
  expect(restriction(message,true).problem).toContain('Domain');
});

it.each(['Make a shelf from these results','Only official docs','Find accessibility links',
  'Make a shelf about asynchronous tests excluding Playwright','Only include links in the Agentic web / Official docs folder.',
])('leaves the regular model path intact for %s', message => {
  expect(restriction(message,true)).toMatchObject({ requested: false, problem: undefined });
});
