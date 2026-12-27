// SPDX-License-Identifier: AGPL-3.0-only
import { addAnime } from '../danmu_api/utils/cache-util.js';
import { collectSearch, sourceFailed } from './stages.js';

// Each callback owns a fresh runtime. Save source-local results before
// merging mutates the titles, links and identities in the shared detail map.
let previous, snapshot;
export const searchSnapshot = () => snapshot;
export function beginSearch(saved) {
  previous = saved;
  snapshot = undefined;
}

export function reusable(source, route = 'title') {
  const entry = previous?.route === route && previous.sources[source];
  return entry?.until > Date.now() ? entry : null;
}

export function reuseSearch(source, animes, details, route) {
  const entry = reusable(source, route);
  if (!entry) return false;
  for (const anime of entry.details) addAnime(anime, details);
  animes.push(...entry.animes);
  return true;
}

export async function collectSourceResults(tasks, route = 'title') {
  const results = await collectSearch(tasks);
  const now = Date.now();
  const sources = {};
  let retryAt = now + 1800000;
  tasks.forEach(({ key, animes, detailStore }, i) => {
    const complete = results[i].status === 'fulfilled';
    const positive = complete && animes.length && detailStore.size;
    const failed = !complete || (!positive && (sourceFailed(key) || animes.length));
    const until = reusable(key, route)?.until ?? (failed ? 0 : now + (positive ? 1800000 : 60000));
    retryAt = Math.min(retryAt, until);
    if (!failed) sources[key] = { until, animes, details: [...detailStore.values()] };
  });
  snapshot = JSON.parse(JSON.stringify({ route, sources, retryAt }));
  return results;
}
