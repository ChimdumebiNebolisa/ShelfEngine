# ShelfEngine 3.3 · Tabbed workspace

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

- Start at **All bookmarks**. Search uses local metadata by default. Expand the sidebar to open shelves, import, or choose a library. The rail remembers its width in this library. **Ask sample agent** in the public sample handles requests and short refinements. **New tab** lets you open a shelf or keep another search side by side. Use Left/Right, Home/End and Delete on the tab strip. The narrow layout uses the tab picker and navigation drawer.
- **Help & getting started** above Settings opens local guides. Close with Escape or Close. The native workspace and My library show only local workflows. Help never sets up a model, sends a question, or approves a change.
- Each library has a separate origin or namespace. Switching libraries in the same page keeps completed sample results and the last three turns for each eligible sample tab in memory. To start another independent task, choose **New tab → New search → Local search → Ask sample agent**. Switching interrupts pending searches and keeps the question editable in the original tab. It never grants permission to send. Unsent search text stays in memory in this page, separate from the last completed result, until the tab closes, is reset or expires. Clear input edits the draft. Filters apply to the completed local search. Reset clears this tab’s query, filters, sort and selection. IDs only resolve against the active database. Private search terms, filters, positions, selection, short match explanations and unapproved drafts can remain on this device. The tab session is bounded at 12 tabs per library and expires on reopening after seven days of inactivity. Use **New tab → Reset tab session** in each library before relinquishing the device. This does not delete bookmarks. Reloading, closing the agent tab, resetting or clearing a conversation drops its turns. Stale or expired sessions cannot restore them. Only submitted local searches restore after reload, not unsent input.
- Switching tabs cancels pane-local operations. Returning to a peer tab always requires a new grant. Ongoing model setup belongs to Chrome. Ending a request cannot promise removal of a Chrome component. Closing an edited draft asks for confirmation. The reopening command restores the last eligible closed tab in the same window. Neither a signed approval nor a running task is reconstructed from storage.
- After a library change the app validates affected references again. Saved shelf names and memberships are read from IndexedDB. Stale reviews cannot write. A window that notices a competing session keeps a separate copy in session storage until that window closes. The copy contains the same bounded draft fields and expires after seven days. Close old V2 or V3 pages before importing. Previous releases can still be operating against the same library.
- Select links, then choose Plan selected links. Above twelve, explicitly accept the listed subset or return and select fewer. Changes to checkboxes leave an open plan intact. An unindexed library is searchable immediately. The planner uses title rules initially. Supported Chrome versions can suggest a different order from saved metadata. Inspect sources, refine, reorder or remove, and review the exact name, purpose and links. **Create shelf** or **Save changes** commits the reviewed version once. Undo covers the latest shelf write only.

## Release 3.3 interaction checks

| Selected references | Actions and expected outcome |
| --- | --- |
| 01–02, 15–16 | Expand or collapse the same sidebar. Compare active tab, scroll, sort, goal, order and selection. On a phone, open the drawer, press Escape and return to the task. |
| 03–04 | Open the mode picker. Ask opens an independent sample task with a blank first prompt. No question is sent until submission. Return to Local search for the original results. |
| 05–07, 17 | Select links across filters. Inspect out-of-view links by pressing the count. Open the planner deliberately, edit order by pointer or keyboard, review, return to draft and approve. |
| 08 | Check the saved scope, order, manual edits and Undo. Undoing creation removes its tab. Editing an imported shelf preserves the original portable source. |
| 09–10 | Review one destination, tool and topic. Deny or allow one read, select a result, then review saving the link. Cancel the separate shelf review and verify only the link persists. |
| 11 | Settings groups local search, explicit Chrome setup, file operations and privacy. Private web and extension libraries have no public agent controls. |
| 12–14 | Capture a permitted test page in the installed extension. Check the URL again when saving, search by tag, open the native workspace, export a reviewed shelf and preview the JSON in My library. |

A local search longer than 5,000 matches is rerun from the saved query and filters. No remote task runs on restore. The tab descriptor contains the pinned IDs, stage labels, goal, unapproved draft and order source. Public conversation turns, pending grants, permission dialogs and model sessions stay out of persisted tabs. A missing source blocks a stale review. A changed destination requires a new shelf.

## Verification and recovery

Use Node 24, npm ci, npx playwright install chromium, npm run check, and npm run preview -- --host 127.0.0.1 --port 4173. In a second shell set BASE_URL to http://127.0.0.1:4173/ and run npm run e2e. Set LIVE_PEER=1 only for authorized public directory tests. Set LIVE_MODEL=1 to download the real MiniLM model in the extension suite. Set EXT_WEB_BASE for its explicit cross-origin round trip and EXT_BUILD to the directory extracted from the final ZIP. Run npm run test:extension. [Nano evaluation](../evaluation/nano.md) explains the dedicated profile, frozen tasks and native evidence.

The [original V3 contract](SPEC_V3.md) documents the challenge profile and exact conformance commands. Compare the launch profile and pinned upstream checker again on each release. A checker pass does not establish eligibility or a prize. The [official rules](https://cognizant-agenticweb.devpost.com/rules) require a working public site and proof of substantial new work on earlier projects. The owner reviews rights, records the explanation and submits.

Before updating, export bookmarks and important shelves. Keep the existing extension folder stable and reload the unpacked extension only after reviewing changes. If the production release fails, restore the last verified deployment in the existing Vercel project, then rerun the checker and browser tests. Rollback does not roll back browser storage. Keep any later data and close tabs running the older version. The tab session has its own versioned key and adding the shelf provenance field does not rewrite old records.

### Sample agent search

Ask agent sends a question and at most three prior submitted prompts from this task to ShelfEngine’s MiniLM service. It also processes tool instructions, actions and result positions. The service does not receive bookmark records. Stopping cannot recall a request already sent. A public directory search has its own one-use approval.

For a site restriction, use the complete hostname. The sample recognizes W3C as www.w3.org. For a cap, ask for one to ten links. For example, “Only two links from www.w3.org” narrows the previous result set. A fresh “Find” request can search the whole sample. Check each source before saving. Unsupported restrictions may require clarification. Local search offers a Domain filter for exact matching without a model.
