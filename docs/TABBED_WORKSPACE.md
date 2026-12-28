# ShelfEngine 3.2 · Tabbed workspace

A student preparing a workshop can recover saved documentation, add a current directory reference, put the links in teaching order, and give the resulting shelf to another person. The sample works from the public URL. The private library and extension each have their own search and planning workspace.

## Request and data flow

```text
Public sample → same-origin constrained MiniLM router → browser runtime → sample search
                          ↓ one approved public topic
                   Atlas directory → vetted listing → separate bookmark decision
Private website → local text or MiniLM ─┐
Chrome toolbar → extension store ───────┴→ optional Chrome Nano order
Each library → ordered references → editable review → checked transaction → undo
Each library → explicit shelf JSON → separate destination preview → merge
```

The private stores never use the public router or peer integration. A public task, up to three previous public prompts, schemas and temporary source positions can reach the same-origin route. Agent Atlas can receive a single chosen public topic. Runtime network loading and search require explicit permission. The browser validates the independent manifest, expected network, HTTPS origin, read-only tool, fixed argument and public result format. Directory warnings are the directory's assessment. Check each destination. A failed lookup needs a fresh **Allow once**. Saving a new public link is a separate write, clears prior shelf undo and survives cancelling the subsequent review.

## Work with tabs

- Start at **All bookmarks**. Choose **Local search** to use metadata only. **Ask agent** in the public sample handles requests and short refinements. **New tab** lets you open a shelf or keep another search side by side. Use Left/Right, Home/End and Delete on the tab strip. The narrow layout uses the tab picker and navigation drawer.
- Each library has a separate origin or namespace. Switching to My library performs a full navigation, dropping the sample agent context. IDs only resolve against the active database. Private search terms, filters, positions, selection, short match explanations and unapproved drafts can remain on this device. The tab session is bounded at 12 tabs per library and expires on reopening after seven days of inactivity. Use **New tab → Reset tab session** in each library before relinquishing the device. This does not delete bookmarks. Unsaved public conversation text stays in memory. A fresh task can be necessary after reload.
- Switching tabs cancels pane-local operations. Returning to a peer tab always requires a new grant. Ongoing model setup belongs to Chrome. Ending a request cannot promise removal of a Chrome component. Closing an edited draft asks for confirmation. The reopening command restores the last eligible closed tab in the same window. Neither a signed approval nor a running task is reconstructed from storage.
- After a library change the app validates affected references again. Saved shelf names and memberships are read from IndexedDB. Stale reviews cannot write. A second window that notices another persisted session keeps its own subsequent tab edits in memory. Close old V2 or V3 pages before importing. Previous releases can still be operating against the same library.
- Pick links or use the first twelve current results. An unindexed library is searchable immediately. The planner uses title rules initially. Supported Chrome versions can suggest a different order from saved metadata. Inspect sources, refine, reorder or remove, and review the exact name, purpose and links. **Create shelf** or **Save changes** commits the reviewed version once. Undo covers the latest shelf write only.

## Reference coverage

| Design reference | Implementation and check |
| --- | --- |
| 01. Search and capture | Search toolbar, selected source rows, reading inspector, capture popup. Check source reasons and activeTab. |
| 02. Library and save | Browse without a panel, open the new-tab menu, check the saved link and tags. |
| 03. Saved shelf and lookup | Order, cited shared terms, edit, undo and export. Check the extension Find tab by tag. |
| 04. Reading review and Chrome import | Editable review tab with stage labels, one-shot permission and preview. |
| 05. Public agents | Check the actual endpoint and argument, allow one read, review a listing and decide separately whether to save. |
| 06. Extension workspace | Same shell on the extension origin. No sample route or external agent action. |
| 07. First import | Preview a synthetic HTML file with repeated addresses. Compare existing, in-file and invalid rows. JSON adds a portable shelf. |
| 08. Narrow screens | Drawer, scrollable tabs or compact picker, sticky action bar, full planner dialog and focus return. |

The icons represent categories and are rendered locally. The UI does not contact a favicon service. No count, source stage, model status or live peer result is taken from a reference image.

## Verification and recovery

Use Node 24, npm ci, npx playwright install chromium, npm run check, and npm run preview -- --host 127.0.0.1 --port 4173. In a second shell set BASE_URL to http://127.0.0.1:4173/ and run npm run e2e. Set LIVE_PEER=1 only for authorized public directory tests. Set LIVE_MODEL=1 to download the real MiniLM model in the extension suite. Set EXT_WEB_BASE for its explicit cross-origin round trip and EXT_BUILD to the directory extracted from the final ZIP. Run npm run test:extension. [Nano evaluation](../evaluation/nano.md) explains the dedicated profile, frozen tasks and native evidence.

The [original V3 contract](SPEC_V3.md) documents the challenge profile and exact conformance commands. Compare the launch profile and pinned upstream checker again on each release. A checker pass does not establish eligibility or a prize. The [official rules](https://cognizant-agenticweb.devpost.com/rules) require a working public site and proof of substantial new work on earlier projects. The owner reviews rights, records the explanation and submits.

Before updating, export bookmarks and important shelves. Keep the existing extension folder stable and reload the unpacked extension only after reviewing changes. If the production release fails, restore the last verified deployment in the existing Vercel project, then rerun the checker and browser tests. Rollback does not roll back browser storage. Keep any later data and close tabs running the older version. The tab session has its own versioned key and adding the shelf provenance field does not rewrite old records.
