// Synthetic URLs only. Never fetched. Labels fixed before retrieval implementation.
const targets = [
  ['Async code testing with Vitest', 'Testing', 'vitest'],
  ['Playwright browser assertions', 'Testing', 'playwright'],
  ['Official browser agent specification', 'Agents', 'docs'],
  ['Agentic web starter tutorial', 'Agents', 'learn'],
  ['ARIA authoring practices', 'Web Design', 'w3'],
  ['IndexedDB transactions and rollbacks', 'Databases', 'docs'],
  ['How to migrate SQLite tables', 'Databases', 'sql'],
  ['Vector embedding search with MiniLM', 'Search', 'lab'],
  ['Tenant rights for new renters', 'Apartment', 'city'],
  ['Apartment moving checklist', 'Apartment', 'home'],
  ['Balcony gardening in spring', 'Home', 'plants'],
  ['Homemade sourdough bread', 'Recipes', 'bakery'],
  ['Safe cycling in traffic', 'Outdoors', 'city'],
  ['Star photography after dark', 'Photography', 'photo'],
  ['Reduce water usage in summer', 'Home', 'city'],
  ['Typography and contrast guidelines', 'Web Design', 'w3'],
  ['Journey planning by rail', 'Travel', 'trains'],
  ['Learn React hooks', 'Frontend', 'react'],
  ['React performance tuning', 'Frontend', 'react'],
  ['SQL database tutorial', 'Databases', 'learn'],
  ['Agent design inspiration', 'Web Design', 'design'],
  ['Browser agent conformance checker', 'Agents', 'docs'],
  ['Offline storage in web apps', 'Frontend', 'docs'],
  ['Jazz harmony for beginners', 'Music', 'music'],
  ['Accessible keyboard navigation', 'Web Design', 'w3'],
  ['Color palettes for product design', 'Web Design', 'design'],
  ['Running a half marathon', 'Fitness', 'run'],
  ['Pocket guide to city birds', 'Outdoors', 'birds'],
  ['Budget for a first home', 'Finance', 'bank'],
  ['Testing async code with Jest', 'Testing', 'jest'],
  ['Managing a remote team', 'Leadership', 'work'],
  ['Wilderness first aid handbook', 'Outdoors', 'rescue'],
  ['Cafe orders in French', 'Languages', 'fr'],
  ['Web component testing tutorial', 'Testing', 'learn'],
  ['Async code testing with Vitest, part two', 'Testing', 'vitest'],
  ['React server components', 'Frontend', 'react'],
];
const topics = ['Design', 'Dancing', 'Food', 'Business', 'Documentation', 'Work',
  'Fitness', 'Engineering', 'Fashion', 'Culture', 'Conferences', 'Movies',
  'Research', 'JavaScript', 'Camping', 'Algorithms', 'Testing'];
const formats = ['news', 'history', 'directory', 'projects', 'study group', 'highlights',
  'workshop', 'library', 'books', 'case studies', 'resources', 'course'];

// Fixed clock makes rolling-date filters reproducible.
export const clock = Date.UTC(2026, 11, 27, 12);
export function records(size = 240) {
  return Array.from({ length: size }, (_, index) => {
    const id = index + 1;
    const n = index - targets.length;
    const topic = topics[n % topics.length];
    const format = formats[Math.floor(n / topics.length) % formats.length];
    const [title, folderPath, site] = targets[index] ??
      [topic + ' ' + format + ' ' + (2025 - Math.floor(n / 204)), 'Archive', 'public'];
    const domain = site + '.example';
    const path = id === 1 || id === 35 ? '/watch?v=' + id + '#top' : '/link/' + id;
    const addDate = id === 24 ? null : clock / 1000 - id * 86400;
    return { id, title, domain, folderPath, url: 'https://' + domain + path, addDate, createdAt: clock };
  });
}

// [stratum, query, any relevant IDs, UI filters, explicit allowed IDs for strict cases]
// A null allowed set means that task measures ranking alone.
export const dev = [
  ['exact', 'Playwright browser assertions', [2]],
  ['partial', 'async test', [1, 30, 35]],
  ['semantic', 'baking with wild yeast', [12]],
  ['hard', 'agent -tutorial', [3, 22], {}, null, ['tutorial']],
  ['hard', '', [3, 4, 22], { folder: 'Agents' }, [3, 4, 22]],
  ['hard', 'sql OR indexeddb', [6, 7, 20], {}, [6, 7, 20]],
  ['hard', '"code testing"', [1, 35], {}, [1, 35]],
  ['none', 'xzkjqvwn', []],
];
export const held = [
  ['exact', 'ARIA authoring practices', [5]],
  ['exact', 'Journey planning by rail', [17]],
  ['exact', 'How to migrate SQLite tables', [7]],
  ['exact', 'Safe cycling in traffic', [13]],
  ['exact', 'Tenant rights for new renters', [9]],
  ['exact', 'Managing a remote team', [31]],
  ['exact', 'Offline storage in web apps', [23]],
  ['exact', 'Color palettes for product design', [26]],
  ['exact', 'Wilderness first aid handbook', [32]],
  ['exact', 'Reduce water usage in summer', [15]],
  ['partial', 'balcony spring', [11]],
  ['partial', 'react perf', [19]],
  ['partial', 'contrast typo', [16]],
  ['partial', 'budget home', [29]],
  ['partial', 'browser conformance', [22]],
  ['partial', 'vitset async', [1,35]],
  ['partial', 'embedding', [8]],
  ['partial', 'saved links about testing async code', [1,30,35]],
  ['partial', 'resources for implementing an agentic website', [3,4,22]],
  ['partial', 'marath', [27]],
  ['semantic', 'taking pictures of the night sky', [14]],
  ['semantic', 'music theory for a new pianist', [24]],
  ['semantic', 'buying a house and saving money', [29]],
  ['semantic', 'looking after plants on the terrace', [11]],
  ['semantic', 'how to ask for coffee in Paris', [33]],
  ['semantic', 'public transport train itinerary', [17]],
  ['semantic', 'how to treat injuries while hiking', [32]],
  ['semantic', 'safely riding my bicycle on busy roads', [13]],
  ['semantic', 'tabbing around a page without a mouse', [25]],
  ['semantic', 'things to do before relocating to a new flat', [10]],
  ['semantic', 'supervising colleagues working from home', [31]],
  ['semantic', 'rollback when writing browser data', [6]],
  ['hard', '', [5,16,25], { domain:'w3.example' }, [5,16,25]],
  ['hard', 'folder:"Web Design"', [5,16,21,25,26], {}, [5,16,21,25,26]],
  ['hard', 'site:react.example hooks', [18], {}, [18,19,36]],
  ['hard', 'folder:Databases -tutorial', [6,7], {}, [6,7]],
  ['hard', 'site:docs.example', [3,6,22,23], {}, [3,6,22,23]],
  ['hard', '', [1,2,3,4,5,6,7], {dateRange:'7d'}, [1,2,3,4,5,6,7]],
  ['hard', 'browser', [3,22], { folder:'Agents', domain:'docs.example' }, [3,22]],
  ['hard', 'react hooks OR rail', [17,18], {}, [17,18]],
  ['hard', '"browser agent" OR "remote team"', [3,22,31], {}, [3,22,31]],
  ['hard', '"web apps"', [23], {}, [23]],
  ['hard', 'testing -tutorial', [1,2,30,35], {}, null, ['tutorial']],
  ['hard', 'testing -async', [2,34], {folder:'Testing'}, [2,34]],
  ['hard', 'agent -design', [3,4,22], {}, null, ['design']],
  ['hard', 'site:W3.EXAMPLE', [5,16,25], {}, [5,16,25]],
  ['hard', 'folder:Testing site:vitest.example', [1,35], {}, [1,35]],
  ['hard', 'react -hooks -server', [19], {folder:'Frontend'}, [19]],
  ['hard', 'folder:Outdoors', [13,28], {dateRange:'30d'}, [13,28]],
  ['none', 'site:missing.example', [], {}, []],
  ['none', 'zzqtvxxpz', []],
  ['none', '"penguin nesting season"', [], {}, []],
  ['none', 'site:docs.example', [], {domain:'music.example'}, []],
  ['none', 'folder:Testing', [], {folder:'Agents'}, []],
];
