import { backupHeader } from './exportBookmarks';

export const importLimit = 12 * 1024 * 1024;

export interface ParsedBookmark {
  url: string;
  title: string;
  folderPath: string;
  folderSegments?: readonly string[];
  addDate: number | null;
  tags?: string;
}

// Keep the display path and store exact segments only where splitting would lose information.
export function folderFields(folders: string[]) {
  const folderPath = folders.join('/');
  return folders.some(name => name.includes('/') || !name)
    ? { folderPath, folderSegments: Object.freeze([...folders]) } : { folderPath };
}

/** Parse Netscape bookmark links as inert template content. Never load imported resources. */
export function parseBookmarksHtml(html: string): ParsedBookmark[] {
  const template = document.createElement('template');
  template.innerHTML = html;
  return Array.from(template.content.querySelectorAll('dl dt > a'), (link) => {
    const url = link.getAttribute('href') ?? '';
    const title = link.textContent?.trim() || url;
    const value = link.getAttribute('add_date');
    const seconds = value && /^\d+$/.test(value) ? Number(value) : 0;
    const addDate = Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null;
    const folders: string[] = [];
    for (let parent = link.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName !== 'DL') continue;
      const previous = parent.previousElementSibling;
      const header = previous?.tagName === 'DT' ? previous.firstElementChild : previous;
      if (header?.tagName === 'H3') folders.unshift(header.textContent?.trim() ?? '');
    }
    const tags = link.getAttribute('tags')?.trim();
    const safe = tags && tags.length <= 280 && !/[\u0000-\u001f]/.test(tags);
    return { url, title, ...folderFields(folders), addDate, ...(safe ? { tags } : {}) };
  });
}

// Validate our exporter's exact format without creating one giant DOM tree.
export async function readLargeBackup(file: Blob): Promise<ParsedBookmark[]> {
  const invalid = new Error(file.size > importLimit
    ? 'Choose a complete ShelfEngine HTML backup or a file no larger than 12 MB.'
    : 'Choose a complete ShelfEngine HTML backup. This file is incomplete or has changed.');
  if (await file.slice(0, backupHeader.length).text() !== backupHeader) throw invalid;
  const reader = file.slice(backupHeader.length).stream().pipeThrough(new TextDecoderStream('utf-8', { fatal: true })).getReader();
  const rows: ParsedBookmark[] = [];
  const folders: string[] = [];
  let buffer = '', opening = false, closed = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const records = buffer.split('>\n');
      buffer = records.pop()!;
      // A single escaped field can grow up to sixfold, even in a small source file.
      if (buffer.length > 7 * importLimit) throw invalid;
      for (const record of records) {
        const line = record.trimStart() + '>';
        if (closed) throw invalid;
        if (opening) {
          if (line !== '<dl>') throw invalid;
          opening = false;
        } else if (line === '</dl>') {
          if (folders.length) folders.pop();
          else closed = true;
        } else if (/^<dt><h3 add_date="0">[^<>]*<\/h3>$/.test(line)) {
          const template = document.createElement('template');
          template.innerHTML = line;
          folders.push(template.content.textContent?.trim() ?? '');
          opening = true;
        } else {
          if (!/^<dt><a href="[^"<>]*" add_date="\d+"(?: tags="[^"<>]*")?>[^<>]*<\/a>$/.test(line)) throw invalid;
          const [link] = parseBookmarksHtml('<dl>' + line + '</dl>');
          rows.push({ ...link, ...folderFields(folders) });
        }
      }
    }
    if (!closed || buffer || !rows.length) throw invalid;
    return rows;
  } finally {
    await reader.cancel();
  }
}
