# ShelfEngine for Chrome

The unpacked Manifest V3 build keeps a library in the extension’s own IndexedDB. No account, store registration, provider key or subscription is required. It works without either model.

## Install the release

1. Extract the entire extension ZIP into a permanent folder. The folder should contain manifest.json, popup.html, workspace.html, assets and ort. Keep the full directory in place.
2. Open chrome://extensions in a current desktop Chrome profile, turn on Developer mode, choose **Load unpacked** and select the folder containing manifest.json. Chrome may prevent unpacked extensions on managed devices.
3. Pin ShelfEngine in Chrome’s extension menu. On a normal HTTP or HTTPS page, choose ShelfEngine. Check the title and address, add comma-separated tags or choose a suggestion, then select **Save link**. If the page or library changes first, reopen the popup to review the current page. Reopening shows committed data. A pending save interrupted by closing the popup can still require a fresh Save. Restricted pages offer search only.
4. Choose **Organize on a shelf** to open that link as a selection. The workspace also opens via **Open workspace** or Alt+Shift+K where available. If Chrome reports a conflict, use chrome://extensions/shortcuts to assign a different key.

To build from source, use Node 24, run `npm ci` and `npm run build:extension` in the repository root, then load **dist-extension**. The extension source directory is not the compiled package.

## Use the library

The popup’s Find a link tab searches titles, tags, sites and addresses. In the workspace use **Settings → Search & indexing → Text search ready → Build local index** to download model data and add local MiniLM matches. Rebuild after changes. If it fails, the original text results remain usable.

Use **Plan a reading list** on search results or a selection. Each plan accepts up to 12 sources. For a larger set, confirm the displayed subset or adjust the selection. A local rule orders titles by reading stage. On supported devices, a separate action calls Chrome’s Prompt API to suggest a new order and stage for each source. Chrome may need a large one-time download. **Stop Gemini Nano** cancels the request. Chrome manages the cache and may continue a component download. Review the order, name, membership and purpose before saving. Undo applies to the most recent shelf change. Saving a page or importing clears that undo.

## Tabs and transfer

**New tab** opens independent local searches and shelves. Reset the current tab session from the same menu. Tab state can include local queries, filters, selected IDs, source reasons and drafts for up to seven days since last use. Reload requires new permission for any further directory or bookmark operation. The extension has no public agent controls. Close other versions before an upgrade. To update in place, back up first, keep a copy of the previous distribution, replace its files in the same folder and click Reload at chrome://extensions.

Expand the sidebar. **Import Chrome bookmarks → Preview Chrome bookmarks** requests the optional bookmarks permission, reads one snapshot and releases access. Review the exact new links before importing. The merge only adds missing, valid HTTP or HTTPS addresses. Chrome changes to existing titles, moves and deletions do not overwrite your saved library. Repeat this action for new bookmarks. ShelfEngine never writes to Chrome bookmarks or crawls browser history.

The web app uses a separate origin. To move a shelf between the two, export its JSON and expand the sidebar and import it with **Import & backup → Merge** at the destination. JSON contains the ordered links, name, purpose and source. It omits private tags. A full HTML backup includes tags and all URLs, including sensitive query strings. Export shelves separately. Back up before removing the extension or changing its folder, either of which can make the old storage unavailable.

## Permissions and verification

The only required permission is activeTab. It provides access to the current page URL and title when you click. The extension has no persistent site access, injected content scripts, clipboard, history or broad tabs permission. The optional bookmarks permission includes write capabilities because Chrome does not provide a narrower grant. The extension calls only getTree. Model JavaScript and WebAssembly ship inside the package. Optional model assets come from Hugging Face and Chrome manages its own Gemini Nano download.

Run `npx playwright install chromium`, build the extension, then run `npm run test:extension`. Set `LIVE_MODEL=1` to include the actual model download and paraphrase search. The tests load an unpacked extension in a temporary Chromium profile and trigger the toolbar action. Chrome permission-dialog outcomes are separate API fixtures. They do not certify the native browser dialog on a managed device.

If upgrading from the legacy ShelfEngine Sync extension, export important data, then disable that version. The new package has no bridge to an open browser tab. Old queued changes are not imported automatically.
