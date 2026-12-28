# Reading-order checks

Run from the release checkout after `npm ci` on Windows with Node 24, PowerShell 7, Windows tar, desktop Chrome Stable and Playwright Chromium. Use a new output folder for each run. Keep failed attempts. The [frozen tasks](nano-tasks.json) contain the source IDs, shuffles, stage labels, scoring and repetition rules. Their SHA-256 is checked before use.

## Text and title controls

This command launches a fresh Chromium profile on the deployed private web app. It skips both model setup and inference. A loopback production preview URL can be added as the last argument. A Vite development server opens live-reload sockets and cannot pass the release network check.

```powershell
New-Item -ItemType Directory -Force ../reading-evidence
node evaluation/nano.mjs control ../reading-evidence/control
```

## Chrome Stable

Use only a dedicated, account-free test profile with synthetic data. The harness resets the app's tab session and merges the fixture. It rejects unknown bookmarks or existing shelves. Never expose the debugging port to another device. Close the test browser after measurement and keep the browser profile out of evidence bundles.

```powershell
$profile = Join-Path (Resolve-Path '../reading-evidence') 'nano-profile'
& 'C:\Program Files\Google\Chrome\Application\chrome.exe' "--user-data-dir=$profile" --remote-debugging-port=9336 --no-first-run --no-default-browser-check about:blank
```

Extract the release ZIP. In this test instance only, open chrome://extensions, enable Developer mode and choose **Load unpacked**. Select the folder containing manifest.json. Open ShelfEngine's workspace from the toolbar and leave exactly one workspace tab open. Use the installed build before adding any other test links. Keep the native install and version evidence alongside this run.

If [Chrome's Prompt API](https://developer.chrome.com/docs/ai/prompt-api) needs setup, [Chrome controls the download](https://developer.chrome.com/docs/ai/inform-users-of-model-download), which may take several GB and many minutes. Setup is off by default. To authorize one visible setup click per invocation, set `$env:SHELF_NANO_SETUP = '1'` before the run. Clear it with `Remove-Item Env:SHELF_NANO_SETUP` afterward. The setup probe is logged under `safety` separately from measured tasks. It records displayed progress, skips installation when ready, and stops further requests if setup fails. MiniLM assets may download for the local index. Execute the two runs sequentially.

```powershell
$env:SHELF_SYNTHETIC_ONLY = '1'
node evaluation/nano.mjs extension ../reading-evidence/extension ../ShelfEngine-Extension.zip
node evaluation/nano.mjs web ../reading-evidence/web
```

## Reading the evidence

- The extension run checks the installed manifest, HTML, script, style and runtime files against the ZIP. The web run records the origin and entry assets. A final loopback preview URL argument selects a local candidate for the web run. Keep candidate and deployed runs separate. Pair each result with the release commit and deployment evidence.
- Each task measures the visible retrieval order, default title rules and, in Stable, a real button click when Nano is ready. The document-level diagnostic event reports each validated source letter and stage. The harness maps letters back to the original list and verifies the rendered result, review, explicit save, reload and undo. Only complete validated native results count. The two repeat tasks and 12-link case are reported separately.
- `results.json` records attempts, coverage, exact order, pair and stage counts, elapsed time, screenshots by task, and sampled Windows process memory. First-request timing may include session warm-up. Later requests create fresh sessions. Private commit and working set cover browser-reported processes only. Stage labels are subjective. Small synthetic results do not establish general quality.
- The safety cases exercise rules without inference, stop, tab switching and planner closure after the first decision, and a prewarmed page with CDP offline emulation. Reload checks app persistence. Browser restart and native permission decisions require separate evidence.
- The privacy check scans the tested page’s request URLs, headers, bodies, protocol events, sent WebSocket frames and console for independent synthetic markers. It stores counts and hostnames. It cannot observe every browser-process or operating-system transfer. Machine policy fields are limited to the local machine registry. A null field means no value was observed there.
- `nativeVerified` requires a validated, approved, persisted and undone model suggestion. `complete` additionally requires the full matrix and clean network checks. Inspect every failed or missing attempt. A control run never verifies Nano.
