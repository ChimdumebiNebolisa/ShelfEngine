# ShelfEngine

[Tab and privacy guide](docs/TABBED_WORKSPACE.md) · [Open the workspace](https://shelf-engine.vercel.app/) · [V3 architecture and release checks](docs/SPEC_V3.md) · [Retrieval evaluation](evaluation/README.md) · [Install the Chrome extension](extension/README.md) · [On-device reading lists](docs/LOCAL_AI.md)

Find a link from the words you remember. Put a few links in order, describe what you need them for and come back to the shelf later. A link can belong to several shelves without moving the original bookmark.

## Try it

1. Open the sample library. Choose **Ask sample agent** in the sidebar or Local search menu. Pick **Browser agents**, then **Ask agent**. Try “Only official docs” as a follow-up.
2. Review the matching titles, folders and domains. For an optional public directory lookup, choose **Add a public agent**. Choose **Review lookup**. Check both destinations and the public query before allowing one search. Select a result and choose **Review selected public link**.
3. Choose **Review shelf**, or **Save link & review shelf** after choosing a public reference. Edit the name, purpose, order or selection. **Create shelf** saves to this browser. Reopen it to edit, undo or export a browser bookmark file or portable shelf JSON.
4. Open **Plan a reading list** from a shelf, results or a selection. Use **Refine** with “first 3” or “exclude testing”. On supported devices, ask Chrome’s optional Gemini Nano model to suggest an order based on your reading goal. Inspect the numbered sources. Review and approve separately.

Use **New tab** to keep searches and shelves open. Checking a link changes only your selection. The planner pins the sources you chose at entry. Close it to start a different list. When more than twelve links are available, review the first twelve or select a smaller group. The reading review opens a modal with a recoverable draft. If the library changes, remove any missing links and choose **Review current links** before saving again. If the destination changed, the draft creates a separate shelf. Use **New tab → Reset tab session** to remove remembered searches and drafts from the active workspace.

The sample assistant uses real MiniLM inference for intent scoring with a constrained set of actions. It works with metadata. It cannot read pages, summarize articles or change Chrome bookmarks. Public example prompts and tool positions go to this site's model route. Keep personal information out of the sample input.

## Work privately

[My library](https://shelf-engine.vercel.app/?library=private) uses a separate IndexedDB database. Close older ShelfEngine tabs and pause old versions of the sync extension before you import. The new extension saves to its own private database. Its optional one-time Chrome snapshot previews additions before you import. Transfer selected shelves between the app and extension by JSON. No extension is required for the site.

Export bookmarks as HTML in your browser’s bookmark manager. In **Import & backup**, save a backup before a replacement. The 12 MB upload limit applies to browser exports and shelf JSON. Larger HTML backups created by ShelfEngine can be restored directly. Merge keeps existing titles and folders for identical URLs. Replace requires confirmation and rejects invalid entries and removals that would break a shelf. Older versions collapsed some URLs. Recover lost query strings and fragments from your original browser file.

Local text search is immediately available. **Possible duplicates** compares tracking and anchor variants without deleting links. Try `site:github.com`, `folder:"Apartment project"`, a quoted phrase, `-tutorial` or `OR`. **Text search ready → Build local index** downloads model assets and processes the metadata in a browser worker. Text results remain usable when indexing or inference fails. The app does not send private queries or records to the sample agent. The local reading planner can use Chrome’s built-in Prompt API after a separate action. A large first-run download may be required. Keyword ordering, text search and approval work independently of both optional models. The external model asset hosts receive ordinary download requests. Opening a link contacts its destination.

Storage is per browser profile and origin. Export important work before clearing site data. A bookmark backup contains all links and may include sensitive addresses. Export each shelf separately. Undo is limited to the last shelf edit or creation. Importing clears undo.

## Run and verify

Use Node 24 with npm. The sample router runs in the Vite development and preview servers and as a Vercel function in production. First use downloads pinned public MiniLM weights. It requires no account or API key.

```sh
npm ci
npm run check
npx playwright install chromium
npm run dev
```

Run `npm run e2e` in another terminal. Set `BASE_URL` for another instance and `LIVE_PEER=1` to exercise Agent Atlas with the public word “conformance”. The private suite uses only synthetic bookmarks in isolated Chromium profiles. The live directory can be unavailable. See [the evaluation](evaluation/README.md) for comparison commands, data and timing limitations.

The project began in February 2026. [The March V2 baseline](https://github.com/ChimdumebiNebolisa/ShelfEngine/commit/2fb1656cd2a19819b543c0101d4913ced8f88d2e) already supported local indexing, bookmark HTML, search, retrieval-only chat and optional extension sync. V3 adds the shared workspace, data safeguards, independent sample library, reversible shelves, review workflow, browser agent, scoped peer lookup and automated checks. The previous [architecture](ARCHITECTURE.md) and V2 specifications describe the earlier release.

The previous sync extension has been replaced with a Manifest V3 capture and search tool. It requests activeTab on capture and can request bookmarks for one snapshot. See [the extension guide](extension/README.md) for installation, data transfer and test coverage.

The repository license applies to ShelfEngine code. The upstream [browser runtime](public/runtime/README.md) includes its [Apache 2.0 license](public/runtime/LICENSE.txt).
