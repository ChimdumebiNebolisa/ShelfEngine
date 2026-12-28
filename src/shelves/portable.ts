import { db as defaultDb, type Shelf } from '../db';
import { buildBookmarksHtml } from '../import/exportBookmarks';
import { isSafeUrl } from '../import/normalizeUrl';

interface PortableShelf {
  version: 1;
  name: string;
  purpose: string;
  provenance: Shelf['source'];
  links: Array<{ url: string; title: string }>;
}

function portableUrl(url: string): boolean {
  if (!isSafeUrl(url)) return false;
  const parsed = new URL(url);
  const secret = /^(access_token|token|id_token|refresh_token|api[_-]?key|auth|password|secret|sig|signature|x-amz-signature|x-goog-signature)$/i;
  return [parsed.searchParams, new URLSearchParams(parsed.hash.slice(1))].every(params => {
    let safe = true;
    params.forEach((_value, key) => { if (secret.test(key)) safe = false; });
    return safe;
  });
}

export function parseShelf(text: string): PortableShelf {
  const shelf: PortableShelf = JSON.parse(text);
  if (!shelf || shelf.version !== 1 ||
      Object.keys(shelf).some(key => !['version', 'name', 'purpose', 'provenance', 'links'].includes(key)) ||
      typeof shelf.name !== 'string' || !shelf.name.trim() || shelf.name.length > 100 ||
      typeof shelf.purpose !== 'string' || shelf.purpose.length > 500 ||
      !['manual', 'agent', 'import'].includes(shelf.provenance) ||
      !Array.isArray(shelf.links) || !shelf.links.length || shelf.links.length > 100 ||
      shelf.links.some(link => !link || Object.keys(link).length !== 2 ||
        typeof link.title !== 'string' || !link.title.trim() || !portableUrl(link.url)) ||
      new Set(shelf.links.map(link => link.url)).size !== shelf.links.length) {
    throw new Error('Invalid shelf file. Expected version 1 with 1–100 distinct public HTTP or HTTPS links.');
  }
  return shelf;
}

export async function exportShelf(id: string, db = defaultDb): Promise<{ html: string; json: string }> {
  return db.transaction('r', db.shelves, db.bookmarks, async () => {
    const shelf = await db.shelves.get(id);
    if (!shelf) throw new Error('Shelf no longer exists.');
    const links = (await db.bookmarks.bulkGet(shelf.bookmarkIds)).map(item => {
      if (!item) throw new Error('A shelf link is unavailable. Review the shelf before exporting.');
      if (!portableUrl(item.url)) throw new Error('Remove unsafe or credential-bearing links before exporting.');
      return { title: item.title, url: item.url };
    });
    const data: PortableShelf = {
      version: 1, name: shelf.name, purpose: shelf.purpose, provenance: shelf.originalSource ?? shelf.source, links,
    };
    const html = buildBookmarksHtml(links.map(link => ({ ...link, folderPath: shelf.name, folderSegments: [shelf.name], addDate: null })));
    return { html, json: JSON.stringify(data, null, 2) };
  });
}
