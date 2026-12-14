// Refresh the offline title index manually. Only public names and series IDs
// are shipped. Episode availability and comments are always fetched live.
import { writeFile, rename } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const catalog = {};
for (const [source, channel] of [['hongguo', 'real-drama'], ['hongguomanju', 'comic-drama']]) {
  const titles = new Map();
  const root = 'https://hongguoduanju.com/category/' + channel;
  const first = await readPage(root);
  const genres = new Set([...first.matchAll(new RegExp('href="/category/' + channel + '/([a-z-]+)"', 'g'))].map(m => m[1]));
  for (const genre of ['', ...genres]) {
    const url = genre ? root + '/' + genre : root;
    // Cover the main directory and the top pages of individual genres.
    let pages = genre ? 5 : 34;
    for (let page = 1; page <= pages; page++) {
      const html = page === 1 && !genre ? first : await readPage(url + '?page=' + page);
      const match = html.match(/"recommendList":(\[.*?\]),"pagination":(\{[^}]+\})/s);
      if (!match) throw new Error('Missing directory data: ' + url + ' page ' + page);
      pages = Math.min(pages, JSON.parse(match[2]).totalPages);
      for (const item of JSON.parse(match[1])) {
        if (/^\d+$/.test(item.series_id) && item.series_name) titles.set(item.series_id, item.series_name);
      }
    }
    console.log(channel, genre || 'all', titles.size);
  }
  catalog[source] = Object.fromEntries(titles);
}
const target = new URL('./hongguo-catalog.json', import.meta.url);
const temporary = new URL('./hongguo-catalog.json.tmp', import.meta.url);
await writeFile(temporary, JSON.stringify(catalog, null, 2) + '\n');
await rename(temporary, target);

async function readPage(url) {
  await delay(250);
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(url + ' HTTP ' + response.status);
  return response.text();
}
