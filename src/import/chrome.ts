import { previewImport } from './importService';
import { buildBookmarksHtml, type ExportBookmark } from './exportBookmarks';
import { isSafeUrl } from './normalizeUrl';

// Snapshot only. Chrome has no narrower read-only permission for this API.
export async function chromeSnapshot() {
  if (location.protocol !== 'chrome-extension:') throw new Error('Use the ShelfEngine extension.');
  const grant: chrome.permissions.Permissions = { permissions: ['bookmarks'] };
  if (!await chrome.permissions.request(grant)) throw new Error('Access declined. No bookmarks read.');
  let tree: chrome.bookmarks.BookmarkTreeNode[];
  try { tree = await chrome.bookmarks.getTree(); }
  finally { await chrome.permissions.remove(grant); }
  const links: ExportBookmark[] = [];
  let unsupported = 0;
  function visit(nodes: chrome.bookmarks.BookmarkTreeNode[], path: string[]) {
    for (const item of nodes) {
      if (item.children) visit(item.children, item.title ? [...path, item.title] : path);
      else if (item.url && isSafeUrl(item.url)) links.push({ title: item.title || item.url, url: item.url,
        folderPath: path.join('/'), addDate: item.dateAdded ? Math.floor(item.dateAdded / 1000) : null });
      else unsupported++;
    }
  }
  visit(tree, []);
  return { plan: await previewImport(buildBookmarksHtml(links)), unsupported };
}
