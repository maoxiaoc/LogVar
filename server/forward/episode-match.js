import { getExplicitSeasonNumber } from '../danmu_api/utils/common-util.js';

const specialMarker = /特别篇|特別篇|番外篇?|(?:^|[^a-z])(?:ova|oad|sp|specials?)(?![a-z])/i;
const sourceLabel = /^【[^】]+】\s*/;

export function isSpecialTitle(title) {
  return specialMarker.test(String(title || '').replace(sourceLabel, '').replace(/\s+from\s+\S+\s*$/i, ''));
}

export function episodeNumber(title) {
  const text = String(title || '').replace(sourceLabel, '').trim();
  const match = text.match(/第\s*(\d+)\s*[集话話回]/)
    || text.match(/(?:^|[^a-z0-9])s\d+e(\d+)(?!\d)/i)
    || text.match(/(?:^|[^a-z0-9])(?:ep?|episode|ova|oad|sp|specials?)\s*(\d+)(?!\d)/i)
    || text.match(/(?:特[别別]篇|番外篇?)\s*(\d+)(?!\d)/)
    || text.match(/(?:^|[》」』）)】])\s*(\d+)(?!\d|\.\d)(?=[话話集\s:：.-]|$|(?![季期部])[\u4e00-\u9fff])/);
  const number = Number(match?.[1]);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function requestedNumber(params) {
  for (const value of [params.episode, params.episodeNumber, params.episodeName]) {
    const text = String(value ?? '').trim();
    const number = /^\d+$/.test(text) ? Number(text) : episodeNumber(text);
    if (Number.isSafeInteger(number) && number > 0) return number;
  }
  return params.type === 'movie' ? null : episodeNumber(params.title);
}

export function selectEpisodeList(links, workTitle, params) {
  const number = requestedNumber(params);
  const special = /^0+$/.test(String(params.season ?? '').trim())
    || [params.seriesName, params.title, params.episodeName].some(isSpecialTitle)
    || [params.title, params.episodeName].some(title => /\bS0+E\d+\b/i.test(String(title)));
  const workIsSpecial = isSpecialTitle(workTitle);
  const visible = special
    ? links.filter(link => workIsSpecial || isSpecialTitle(link.title))
    : number ? links.filter(link => !workIsSpecial && !isSpecialTitle(link.title)) : links;
  if (!number) return { visible, selected: null };
  const numbered = visible.map(link => [link, episodeNumber(link.title)]);
  const exact = numbered.filter(([, n]) => n === number);
  if (exact.length === 1) return { visible, selected: exact[0][0] };
  if (numbered.some(([, n]) => n != null)) return { visible: [], selected: null };
  const selected = special ? (visible.length === 1 && number === 1 ? visible[0] : null) : visible[number - 1];
  return { visible: selected ? visible : [], selected: selected || null };
}

const baseName = name => String(name || '')
  .replace(/\s*from\s+\S+\s*$/i, '').replace(/【[^】]+】\s*$/, '')
  .replace(/[(（](?:\d{4}|N\/A)[)）]\s*$/, '')
  .replace(/(?:第\s*[\d一二三四五六七八九十百]+\s*[季部]|S(?:eason)?\s*\d+)\s*$/i, '')
  .replace(/[\s:：·]/g, '').toLowerCase();

// Narrow only the playback response, never the stored manual search list.
export function playbackCandidates(rows, params, query, works) {
  const season = Number(params.season);
  if (rows.length < 2 || !requestedNumber(params) || !Number.isInteger(season) || season < 1 ||
      !(params.seriesName || params.tmdbId) || params.type === 'movie' || params.manual === true) return rows;
  const target = baseName(query);
  const year = String(params.year || String(params.seriesName || '').match(/[(（](\d{4})[）)]$/)?.[1] || '');
  const matches = rows.filter(row => {
    const title = row.animeTitle || '';
    const explicit = getExplicitSeasonNumber(title.split('【')[0]);
    const date = title.match(/[(（](\d{4})[）)]/)?.[1];
    if (explicit !== null && explicit !== season || /【电影】/.test(title)) return false;
    if (!row.mediaMatch && (!target || baseName(title) !== target || (year && date && year !== date))) return false;
    if (!row.mediaMatch && season > 1 && explicit === null) return false;
    const work = works.find(w => String(w.animeId) === String(row.animeId));
    return !!selectEpisodeList(work?.links || [], title, params).selected;
  });
  const linked = matches.filter(row => row.mediaMatch);
  return linked.length === 1 ? linked : matches.length === 1 ? matches : rows;
}
