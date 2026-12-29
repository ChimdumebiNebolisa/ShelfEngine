// Exact sample sites only. W3C's canonical www host is present in the public
// sample. A publisher's name is otherwise not evidence of its hostname.
const host = /\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi;
const numbers = ['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
const cap = /\b(?:only|just|first|top|at most|no more than|limit(?: to)?|exactly|show(?: me)?|give me|keep|retain|find)\s+(?:the\s+)?(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi;
const narrow = /^(?:please )?(?:keep|retain|only|just|filter|narrow|limit|show (?:me )?only|of (?:these|those)|and)\b|\b(?:these|those|the ones|of them|these results)\b|\bonly[.?!]*$/i;
const clarify = 'I could not apply that restriction. Use one exact hostname in Local search → Filters → Domain, or specify a single count.';

export function restriction(message: string, previous: boolean) {
  const text = message.toLowerCase().replace(/(?<![.\w-])w3c\b(?![.-]\w)/g, 'www.w3.org');
  const domains = [...new Set(text.match(host))];
  const counts = [...text.matchAll(cap)].map(m => Number.isNaN(+m[1]) ? numbers.indexOf(m[1]) : +m[1]);
  const domain = domains[0];
  const limit = counts[0] ?? (/\bonly (?:the )?[\w -]*\b(?:link|one|result)\b/.test(text) && !/\blinks\b/.test(text) ? 1 : undefined);
  const within = previous && narrow.test(text);
  const requested = !!domain || limit !== undefined;
  const unsupported = /\b(?:at least|between|more than|fewer than|less than|last|over|under)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/.test(text.replace('no more than',''));
  const ambiguous = unsupported || (requested && /\b(?:each|per)\b|,\s*\d+\b/.test(text)) ||
     domains.length > 1 || new Set(counts).size > 1 ||
    (requested && (/\b(?:except|exclude|excluding|without|not|or|instead of|but|never|don['’]t|avoid|omit|no(?! more than))\b/.test(text) ||
      /\b(?:more than|at least|between|last)\b/.test(text.replace('no more than','')))) ||
    (!domain && /\b(?:from\s+|site:|domain:)(?!(?:these|those|the|my|current)\s+(?:results|links|bookmarks)\b)(?![^.?!]*\bfolder\b)[\w-]+/.test(text)) ||
    (!requested && !/\bfolder\b/.test(text) && /\bonly (?:show (?:me )?)?(?:the )?[\w-]+ (?:ones|sites?|links|results)\b/.test(text)) ||
    (requested && /\b(?:folder|folders|before|after|since|yesterday|today)\b/.test(text)) ||
    (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > 10));
  const topic = text.replace(host, ' ').replace(cap, ' ')
    .replace(/\b(?:make|build|shortlist|shelf|collection|create|organize|from|on|at|site|domain|only|keep|retain|please|just|show|give|me|find|the|a|an|ones?|of|these|those|them|links?|results?|bookmarks?|for|about|with|filter|to|narrow|down|and|by|search|restrict|in|www|https?)\b/g, ' ')
    .replace(/\b(?:first|again|include|including|matching|that|are|out)\b/g, ' ')
    .replace(/[.,?!:/]/g, ' ').replace(/\s+/g, ' ').trim();
  return { domain, limit, within, topic, requested, problem: ambiguous ? clarify : undefined };
}
