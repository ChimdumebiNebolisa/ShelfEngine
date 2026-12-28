# V3 product contract

[The 3.2 workspace guide](TABBED_WORKSPACE.md) describes the current UI, session retention, migration and release workflow. The approval and namespace rules below continue to apply.

The current release adds [local reading lists and citation checks](LOCAL_AI.md) and replaces the extension bridge with a [standalone MV3 library](../extension/README.md). Private planning can use Gemini Nano through Chrome's Prompt API without contacting the public agent. The two web libraries and extension have separate storage.

The working unit is a shelf of links with a purpose, order and source. The app runs without sign-in. Search is restricted to saved metadata. The application never fetches the pages in a library. V3 supersedes the V2 constraints on a retrieval-only chat, URL normalization, extension bridge and serverless inference. The previous architecture, guardrails and milestone documents remain the historical record.

## Data boundaries

- The root uses the isolated `ShelfEngine-sample` database. Opening My library explicitly selects the original `ShelfEngine` database with an additive Dexie upgrade. Bookmark IDs and URLs remain unchanged. Only safe HTTP(S) addresses open. Earlier V2 tabs may still write to the same store. Close them first.
- Local search uses one candidate filter, MiniSearch and optional reranking using current normalized MiniLM vectors. Worker assets may be downloaded. Titles, domains, folders and vectors stay local. Stale vectors are ignored. A browser can clear storage and quotas still apply.
- The published Open Agentic Web agent exists only on the sample side. The current message and up to three recent user prompts travel to the same-origin Vercel function. The browser keeps the mapping from temporary positions to actual IDs. The model route receives its instructions, tool schemas, numeric positions, action arguments and receipts. No account, provider key, general remote inference gateway or browser-history permissions are required. The optional directory task uses its own fresh context.
- The model route runs quantized MiniLM for semantic task scoring with constrained decoding. The runtime uses a browser-controlled loop to call the tools. A tool schema, arguments and actual search results bound every proposal. Model output cannot authorize a save. The router accepts bounded streaming requests for the supported tool sets, with per-process concurrency and request limits. These limits do not guarantee aggregate availability across instances. The deployment uses the existing Vercel project and free public model weights. There is no paid provider fallback.
- Only the reviewed draft can be committed. Its immutable snapshot carries a one-use identifier, digest, base revision, name, purpose and ordered distinct bookmark IDs. A transaction revalidates revision, target and all links. A second submission conflicts. The latest shelf edit retains one undo snapshot. Imports preview before a single transaction. JSON imports use a unique suffix on shelf name conflicts.
- A user can separately permit one directory search from [Agent Atlas](https://agent-atlas-phi.vercel.app/agent_atlas). The browser verifies the published network and runs its front agent with the caller's model and only the read-only search tool. The application restricts discovery to that origin and capability. No peer scripts, browser credentials, personal queries or local tools enter this session. The public search argument is restricted to one user-selected topic from `conformance`, `research` or `travel`. No returned address is opened automatically. Atlas assessments describe the directory's own checks. Saving one link explicitly imports that public reference before the shelf is reviewed. Declining the later shelf does not remove this separately saved bookmark.

## Release evidence map

| P0 | Implementation | Verification |
| --- | --- | --- |
| CORE-01, CORE-02 | db, import, explicit extension capture and snapshot preview | storage and extension tests, private browser backup, cancellation, stale state, migration and failure injection |
| CORE-03, CORE-04 | search, embeddings, workers, Results | search tests, frozen retrieval cases, private-worker offline run |
| CORE-05, SHELF-01, SHELF-02 | shelves, Review, LibraryTools | storage tests and private browser round trips, reorder, undo after reload and export preview |
| AGENT-01, AGENT-02 | public graph and runtime, agent/run, API, useWorkspace | agent unit tests and workspace browser test with model traffic and prior prompts |
| AGENT-03, AGENT-04 | site actions, draft validation, approval closure, shelf transaction | registry tests, explicit decline and approval, two-tab conflict and replay tests |
| PEER-01, PEER-02 | peer, PeerDialog, manifest policy | peer tests, upstream partner check and LIVE_PEER browser test with real cross-origin calls |
| PRIV-01, PRIV-02, PRIV-03 | separate stores, sample adapter, model route, consent | private synthetic marker capture, denied and failed directory requests, unsupported inference inputs |
| UX-01, QA-01 | responsive workspace, native dialogs, CI | private and sample E2E, axe, keyboard, build and release checker |

## Challenge checks

[Official rules](https://cognizant-agenticweb.devpost.com/rules) require a public browser site, network JSON, runtime, working UI, documentation of substantial updates for prior projects, a description, screenshot and personally explained browser video on public YouTube. Maintain free access through judging. The author must confirm eligibility, registration, ownership and recording permissions and submit the entry. Passing a technical check does not decide eligibility or judging.

The [opening snapshot](https://github.com/cognizant-ai-labs/agentic-web/tree/e4a8727d5c6807233b8976f28494bbdac7bc1c6e) used profile 0.2. The [pinned reference](https://github.com/cognizant-ai-labs/agentic-web/tree/a5efcf59148eebb7f37a97874532f9f6d03637df) uses 0.3. The specification diff changed dates, references and wording without a material change to the implemented requirements. The copied runtime uses its dependency-free browser runner. Alternate UI and LangChain integrations are unused.

From this checkout, with Node 24 and Chrome or Chromium, run the following commands using a fresh upstream directory.

```sh
git clone https://github.com/cognizant-ai-labs/agentic-web.git ../agentic-web
git -C ../agentic-web checkout --detach a5efcf59148eebb7f37a97874532f9f6d03637df
node ../agentic-web/skills/agentify-website/scripts/build_network.mjs public/shelfengine.hocon --manifest public/agent-manifest.json --check
node ../agentic-web/skills/agentify-website/scripts/check_partner.mjs https://agent-atlas-phi.vercel.app/agent_atlas --origin https://shelf-engine.vercel.app
node ../agentic-web/conformance/check_site.mjs https://shelf-engine.vercel.app/ --json
```

Run the checker against each release. Its scripted responses exercise the protocol and its separate real request checks the model endpoint. The explicit approval and Atlas flows require separate browser verification. The directory search requires a new consent for each topic. See [evaluation details](../evaluation/README.md) for honest limits on retrieval and latency.
