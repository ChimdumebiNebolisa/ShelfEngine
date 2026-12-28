/** Operators are global constraints. OR separates groups of required terms or phrases. */
export interface ParsedQuery {
  terms: string[];
  excludeTerms: string[];
  phrases: string[];
  domain?: string;
  folder?: string;
  orGroups: string[][];
  searchText: string;
}

export function parseQuery(raw: string): ParsedQuery {
  const trimmed = raw.trim();
  if (trimmed.length > 1000) throw new Error('Use a shorter search, up to 1,000 characters.');
  const token = /(?:(site:|domain:|folder:|-))?(?:"([^"]*)"|([^\s"]+))(?=\s|$)\s*/iy;
  const terms: string[] = [];
  const phrases: string[] = [];
  const excludeTerms: string[] = [];
  const groups: string[][] = [[]];
  let domain: string | undefined;
  let folder: string | undefined;

  while (token.lastIndex < trimmed.length) {
    const match = token.exec(trimmed);
    if (!match) throw new Error('Check the quotation marks in your search.');
    const [, operator, quoted, word] = match;
    const value = (quoted ?? word).trim().toLowerCase();
    if (!value || (!operator && quoted == null && /^(?:site:|domain:|folder:|-)$/i.test(word))) {
      throw new Error('Enter a value after each search operator.');
    }
    if (operator === '-') {
      excludeTerms.push(value);
    } else if (operator?.toLowerCase() === 'folder:') {
      if (folder) throw new Error('Use one folder filter at a time.');
      folder = value;
    } else if (operator) {
      if (domain) throw new Error('Use one site filter at a time.');
      domain = value;
    } else if (word?.toLowerCase() === 'or') {
      groups.push([]);
    } else if (quoted != null) {
      phrases.push(value);
      groups[groups.length - 1].push(value);
    } else {
      const words = value.match(/[\p{L}\p{N}_]+/gu) ?? [];
      if (!words.length) continue;
      terms.push(...words);
      groups[groups.length - 1].push(...words);
    }
  }
  if (groups.length > 1 && groups.some(g => !g.length)) {
    throw new Error('Add a search term on each side of OR.');
  }
  const searchText = [...new Set([...terms, ...phrases])].join(' ');
  if (trimmed && !searchText && !domain && !folder && !excludeTerms.length) {
    throw new Error('Enter a search term or filter.');
  }
  return { terms, phrases, excludeTerms, domain, folder, orGroups: groups.length > 1 ? groups : [], searchText };
}
