export interface ParsedBookmark {
  url: string;
  title: string;
  folderPath: string;
  addDate: number | null;
  tags?: string;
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
    return { url, title, folderPath: folders.join('/'), addDate, ...(safe ? { tags } : {}) };
  });
}
