export function isSafeUrl(url: string): boolean {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || /[\u0000-\u001f\u007f]/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return !!parsed.hostname && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/** Exact identity preserves query, port, fragment and even trailing slash distinctions. */
export function normalizeUrl(url: string): string {
  if (!isSafeUrl(url)) throw new Error('Expected an HTTP or HTTPS URL without credentials.');
  return url;
}

export function getDomain(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}
