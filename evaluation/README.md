# Reproduce the search checks

Use Node 22 or later, Git, Chromium and the dependencies in each lockfile. From the V3 repository, choose a fresh baseline directory. These commands create an independent checkout and run the same browser harness against each tree.

```sh
npm ci
npx playwright install chromium
git worktree add --detach ../baseline 2fb1656cd2a19819b543c0101d4913ced8f88d2e
npm ci --prefix ../baseline
node evaluation/retrieval.mjs v2 ../baseline
npm run evaluate:retrieval
```

The first run in each browser context downloads public model assets. The harness uses Vite to serve the named source directory on loopback, bypasses UI and import, and writes [V2](../evidence/retrieval/v2.json) and [V3](../evidence/retrieval/v3.json) results. The V2 checkout uses its original model selection. V3 pins [MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/751bff37182d3f1213fa05d7196b954e230abad9) with 8-bit weights. Both use Transformers.js 3.8.1. Fresh browser profiles keep bookmarks, workers and caches apart. The harness rejects changed fixture text, an unavailable initial model, or V3 constraint violations and query errors.

[Fixtures](fixtures.mjs) define 240 synthetic bookmarks, including 36 manually written targets and 204 generated distractors. Their reserved example domains are never fetched. The dataset expands deterministically to 1,000 bookmarks for timing. A fixed date keeps the 7-day and 30-day windows stable. The fixtures and labels were frozen before V3 search implementation. Eight development cases and 54 held-out cases use different prompts on the same corpus. The same developer wrote the labels and implementation and saw V2 results. These small synthetic checks cannot predict quality for a particular private collection.

## Held-out retrieval

Each of 49 positive tasks counts once. Success@5 counts a relevant link among the first five. MRR@10 averages the reciprocal rank of the first relevant link in the first ten, with zero for misses. Five expected-empty searches are evaluated separately. Violations count results outside the allowed IDs or containing explicitly excluded words among the first ten for constrained tasks. Empty results contribute no denominator, so check retrieval success alongside violations.

| Mode | Success@5 | MRR@10 | Exact hits | Partial hits | Memory hits | Hard-filter hits | Correct empty | Violations |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| V2 text | 38/49 | .7789 | 10/10 | 10/10 | 4/12 | 14/17 | 2/5 | 31/71 |
| V3 text | 41/49 | .8367 | 10/10 | 10/10 | 4/12 | 17/17 | 5/5 | 0/53 |
| V2 hybrid | 45/49 | .8539 | 10/10 | 10/10 | 11/12 | 14/17 | 1/5 | 50/96 |
| V3 hybrid | 48/49 | .9694 | 10/10 | 10/10 | 11/12 | 17/17 | 5/5 | 0/53 |

Hybrid memory MRR increased from .6536 to .8750 with unchanged Success@5. V3 found the moving checklist for the relocation prompt and missed “Managing a remote team” for “supervising colleagues working from home,” which V2 retrieved. Text-only memory MRR fell from .3472 to .3333, and text-only aggregate Success@5 of 83.7% missed the 85% target. Independent arithmetic on the raw browser IDs and labels confirmed the overall counts and MRR values.

## Time in the retrieval service

Recorded on Windows 10.0.26300, Core i7-1355U, Chromium 161.0.8219.4. Cold indexing includes initial model transfer and processing of 240 records. Scale indexing rebuilds all vectors from scratch with cached model assets. Timings measure service calls on 1,000 records after one eight-query warmup, repeating the development set five times. Percentiles use nearest rank across 40 calls, excluding DOM rendering and network inference. Network and host load varied between runs.

| Mode | Warm text p50 / p95 | Warm hybrid p50 / p95 | Cold index, 240 | Cached assets, 1,000 |
| --- | ---: | ---: | ---: | ---: |
| V2 | 66 / 94 ms | 211 / 281 ms | 16.415 s | 22.286 s |
| V3 | 88 / 120 ms | 235 / 307 ms | 36.467 s | 22.755 s |

V3 was slower on each measured timing. The warm text and hybrid p95 values stayed within their 250 ms and 500 ms targets. Cold indexing on 1,000 items was not measured.

## Private worker smoke

Start a production build with `npm run build` and `npm run preview`, then run `node evaluation/private-worker.mjs http://localhost:4173 --offline` using the preview origin. The same command accepts a deployed HTTPS origin. The test imports two synthetic bookmarks in a clean browser profile, indexes and searches them, checks request URLs, headers, request bodies and console for the test marker, and reloads offline to confirm text search. [Recorded evidence](../evidence/retrieval/private-worker.json) lists asset hosts and counts. This covers the exercised flow in Chromium. It cannot establish absence of every possible disclosure in every browser.
