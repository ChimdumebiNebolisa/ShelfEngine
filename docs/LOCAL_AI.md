# Reading lists, evidence and private execution

The deployed site and unpacked extension both ship the pinned ONNX Runtime module and WebAssembly binary. Opting into MiniLM can fetch public model files from Hugging Face and its file CDN. Development mode may still use the library’s default jsDelivr runtime. Gemini Nano setup is managed separately by Chrome. None of these downloads is needed for text search.

Start with the [3.3 workspace guide](TABBED_WORKSPACE.md) and the [installed extension benchmark](../evaluation/nano.md). The earlier four-task evaluation below is retained for comparison. The newer evaluation separately identifies real native inference, title rules, text retrieval and unavailable devices.

The root app keeps its published Open Agentic Web runtime and its no-key MiniLM intent route. The optional planner works on either library and in the installed extension. It has no access to the remote agent’s tools. The two web databases and the extension database remain separate.

## Trace one request

1. Search saved metadata. Text matches appear first. If the user built the index, MiniLM reranks and can recover related titles. Hard filters apply before ranking. A newer query cancels earlier UI updates.
2. Select a set of results or open the planner directly. The planner pins up to 12 links from the current selection, shelf or results. Confirm the displayed subset if you exceed that limit. Settings → On-device AI checks support and can start setup. The planner runs inference only on request. Selections can span searches. Similar-address review discards known tracking parameters and anchors only in its comparison key. It never changes or deletes bookmarks.
3. The default order uses explicit title rules. On supported devices, users can request a new order with Gemini Nano. Temporary letters refer only to the current list. The model receives a bounded goal, title, domain, tags and folder. It receives no link paths, permanent IDs, tools or history. It cannot fetch pages. An imported title may itself contain sensitive words, so inference stays in Chrome.
4. The [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api) is checked on the document with English text input and output. Opening the planner checks availability without creating a session. A separate click starts setup. Chrome handles component downloads. The planner displays reported progress, cancels through AbortSignal, times out slow attempts and destroys created sessions. [Hardware requirements](https://developer.chrome.com/docs/ai/get-started) vary. Missing, refused or failed inference leaves the current list intact.
5. A JSON schema limits each decision to a remaining source letter and one of five reading stages. The application independently checks the letter, stage and field count, removes the chosen letter from the available set, and asks for the next link in the same local session. Only a complete list is shown. Cancelling or rejecting any step discards all partial choices. Untrusted output never supplies a URL, tool, command or approval. A suggestion is discarded on any validation failure.
6. Refine with `only docs`, `exclude testing`, `first 3` or `reverse`. Each edit acts on the remaining links. Reset restores the original proposal. The evidence view assembles shared terms from real titles and tags and links the source numbers to the current list. These are relationships in saved metadata, not assertions about article contents.
7. Review and approve. Snapshot and revision checks protect against changed libraries and repeated submissions. An order summary is cleared when membership or order changes during review. The resulting shelf can be reopened, exported, edited or undone. The activity list records recent operations for the current task in memory.

## Independent public service

Only in the public sample, the visitor can request one Atlas directory search. Allowed topics are `conformance`, `research` and `travel`. The dialog shows the exact query and recipient. Denial makes no contact. The browser loads the independent manifest and network, checks the front agent and permits only the read-only directory tool. Returned offerings and warnings come from Atlas. Results can change or be unavailable. An approved link import and a shelf approval are separate writes. The directory supplies live third-party listings and assessments absent from the sample library. No general search or private library context is exposed.

## What the comparison measures

`node evaluation/reading.mjs http://localhost:4173 ../evidence baseline` runs a synthetic, 12-link, four-task browser evaluation against a production preview. It downloads the real retrieval model. The intended order is frozen in the script. The baseline records raw retrieval and the current rules as separate controls. No assertion equates retrieval rank with pedagogical quality.

Use Node 24, PowerShell 7, desktop Chrome Stable and Playwright on Windows. Start `npm run preview -- --host localhost --port 4173` after building. A separate `nano` run uses Chrome Stable with normal device checks and its own dedicated profile. Set CHROME_PATH for a nonstandard executable. Running the nano command expressly requests Chrome's optional model download on eligible machines. Use a dedicated nonpersonal account-free profile. It can take several GB. Never point a test at an existing personal profile. You can also supply https://shelf-engine.vercel.app as the origin. No prompts or completions are mocked in this harness.

For each task compare which source appears first, the number of correctly ordered pairs out of three, exact order, source membership, approval and undo, timing and optional model status. Stored measurements include page traffic, test markers, browser process private commit, working sets and main-frame heap samples. Memory is sampled for processes Chrome exposes. This does not measure total OS or GPU memory. Timing depends on hardware, background load and component caches. The companion fixed retrieval evaluation measures ranking and filters without invoking the planner. Tests with injected lifecycle events are labelled separately in the browser suite.

## Test the deployed sample agent

With the repository dependencies and the Playwright browser installed, run `node evaluation/agent-tools.mjs ../agent-tools.json` from the repository root. The harness uses only the public sample on https://shelf-engine.vercel.app. It opens a fresh browser context for each scenario. It records real streamed model responses as tool names and arguments, checks each against the functions advertised on that turn, and compares the proposed order with the visible search results. A refusal must leave no shelf. Accepted shelves must survive reload and undo. Elapsed turn times include the network and browser.

These four scenarios cover a narrowing request for official documentation, declining an immediate save, applying a new limit before approving a save, and excluding a named tool. They assess the constrained MiniLM route. The separate reading experiment tests Chrome’s generative model.

## Run a local reasoning comparison

The following PowerShell commands run the two controls and, on eligible Windows devices, an optional actual Chrome session on the deployed private library. Use a new output folder for each comparison. Check available storage before opting in. The Chrome run can initiate a large download and leaves a dedicated test profile under the output directory unless SHELF_TEST_PROFILE names a different test directory ending in nano-profile. Keep browser profiles out of reports and commits.

```powershell
node evaluation/reading.mjs https://shelf-engine.vercel.app ../shelf-review baseline
node evaluation/reading.mjs https://shelf-engine.vercel.app ../shelf-review nano
```

Only a task with the success status and a recorded nano order is a model response. The absence of an order denotes an unavailable or rejected suggestion. Compare the three orders within a single Chrome run. The four fixed tasks use one folder per topic and test sequencing of three known links. They do not measure discovery across a whole library.
