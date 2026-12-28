import { previewSnapshot } from './importService';
import { folderFields, type ParsedBookmark } from './parseBookmarksHtml';

// Chrome has no read-only bookmarks permission. Never retain the capability for review.
export async function chromeSnapshot() {
  if (location.protocol !== 'chrome-extension:') throw new Error('Use the ShelfEngine extension.');
  const grant: chrome.permissions.Permissions = { permissions: ['bookmarks'] };
  if (!await chrome.permissions.request(grant)) throw new Error('Access declined. No bookmarks read.');
  let tree: chrome.bookmarks.BookmarkTreeNode[];
  try { tree = await chrome.bookmarks.getTree(); }
  finally {
    try {
      await chrome.permissions.remove(grant);
      if (await chrome.permissions.contains(grant)) throw new Error();
    } catch {
      throw new Error('Could not confirm permission removal. Check ShelfEngine in Chrome’s extension settings. No bookmarks imported.');
    }
  }
  const links: ParsedBookmark[] = [];
  function visit(nodes: chrome.bookmarks.BookmarkTreeNode[], path: string[]) {
    for (const item of nodes) {
      if (item.children) visit(item.children, item.title ? [...path, item.title] : path);
      else links.push({
        title: item.title.trim() || item.url || '', url: item.url || '', ...folderFields(path),
        addDate: item.dateAdded ? Math.floor(item.dateAdded / 1000) : null,
      });
    }
  }
  visit(tree, []);
  return previewSnapshot(links);
}
