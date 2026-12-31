// SPDX-License-Identifier: AGPL-3.0-only
import metadata from './metadata.js';
export { preparedNotice } from './cache.js';
import { searchMedia } from './media-match.js';
import { acceptsHongguoEpisode, hongguoSeason } from './hongguo.js';
import { episodeNumber, requestedNumber, selectEpisodeList, playbackCandidates } from './episode-match.js';
import { beginSearch, searchSnapshot } from './search-recovery.js';
export { mediaVendor } from './media-match.js';
import { Globals, globals } from '../danmu_api/configs/globals.js';
import { Envs } from '../danmu_api/configs/envs.js';
import { searchAnime, getBangumi } from '../danmu_api/apis/dandan-api.js';
import { findUrlById, findTitleById } from '../danmu_api/utils/cache-util.js';
import { getSourceByKey } from '../danmu_api/sources/registry.js';
import { extractEpisodeTitle } from '../danmu_api/utils/common-util.js';
import { convertToDanmakuJson } from '../danmu_api/utils/danmu-util.js';
import { MERGE_DELIMITER, alignSourceTimelines } from '../danmu_api/utils/merge-util.js';
import { stripLinkOffset, applyOffset } from '../danmu_api/utils/offset-util.js';
import { withStage, collectStage, widgetGet, beginProbeStep, logTiming, sourceFailed, sourceTimedOut, isRequestTimeout } from './stages.js';
import { getCached, putCached, clearModuleCache, beginCacheCallback, cacheEpoch, findPrepared, savePrepared, cachedParts, bypassCache } from './cache.js';
import { sha256 } from '../danmu_api/utils/codec-util.js';
import { configureDandan, dandanFailure } from './dandan.js';
export { dandanReport, attachDandanSession, checkDandanLogin, logoutDandan } from './dandan.js';

const STATE_KEY = `${metadata.id}.state.v1`;
const EMPTY_ANIME_ID = '__empty__';
const DEFAULT_SOURCES = metadata.globalParams.find(p => p.name === 'enabledSources').value;
const ALIASES = { qq: 'tencent', qiyi: 'iqiyi', bilibili1: 'bilibili', mango: 'imgo', hg: 'hongguo', hgmj: 'hongguomanju' };
const DISPLAY_NAMES = { tencent: '腾讯', qq: '腾讯', renren: '人人', dandan: '弹弹', bilibili: 'B站', bilibili1: 'B站', qiyi: 'iqiyi', aiyifan: '爱壹帆', hongguo: '红果短剧', hongguomanju: '红果漫剧' };
for (const allowed of [Envs.ALLOWED_SOURCES, Envs.ALLOWED_PLATFORMS, Envs.MERGE_ALLOWED_SOURCES]) {
  allowed.push('hongguomanju');
}
let loaded = false;
let previousConfig = '';
// The bundle also serializes host callbacks and creates a fresh core per call.
let pending = Promise.resolve();

export function displaySourceNames(title) {
  if (typeof title !== 'string') return title;
  const format = labels => labels.split(/[&＆]/).map(label =>
    Object.prototype.hasOwnProperty.call(DISPLAY_NAMES, label.trim()) ? DISPLAY_NAMES[label.trim()] : label).join('&');
  return title
    .replace(/(\bfrom\s+)([^\s]+)(\s*)$/, (_, prefix, labels, suffix) => prefix + format(labels) + suffix)
    .replace(/【([^】]+)】/g, (_, labels) => `【${format(labels)}】`);
}

// A series has no single winning source: each episode is compared separately.
// Until its raw comments are cached, most-mode episode labels stay blank.
export function displayModeTitle(title, mode = 'mergeAll', actualSource) {
  if (typeof title !== 'string') return title;
  const known = new Set([...Envs.MERGE_ALLOWED_SOURCES, ...Object.keys(DISPLAY_NAMES), ...Object.values(DISPLAY_NAMES)]);
  const label = text => {
    text = text.replace(/^合并：/, '').replace(/^取最多（候选：(.+)）$/, '$1');
    const sources = text.split(/[&＆]/).map(s => s.trim());
    if (!sources.length || sources.some(s => !known.has(s))) return null;
    if (actualSource) {
      const actual = actualSource.split('&');
      if (actual.every(s => known.has(s))) return actual.map(s => DISPLAY_NAMES[s] || s).join('&');
    }
    if (mode === 'most') return '';
    return sources.map(s => DISPLAY_NAMES[s] || s).join('&');
  };
  return title.replace(/(\bfrom\s+)([^\s]+)(\s*)$/, (match, prefix, sources, suffix) => {
    const value = label(sources);
    return value === null ? match : value ? prefix + value + suffix : suffix;
  }).replace(/【([^】]+)】/g, (match, sources) => {
    const value = label(sources);
    return value === null ? match : value ? `【${value}】` : '';
  }).trim();
}

function publicId(id, kind, params, displayedSource = '', token = '') {
  const digest = Array.from(sha256(encodeURIComponent(JSON.stringify([metadata.version, normalizeConfig(params), displayedSource]))),
    byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 24);
  return `lv2:${kind}:${encodeURIComponent(String(id))}:${digest}:${cacheEpoch()}${token ? ':' + token : ''}`;
}

function originalId(value, kind) {
  const text = String(value ?? '');
  if (!text.startsWith('lv2:')) return value;
  const parts = text.split(':');
  if (![5,6].includes(parts.length) || parts[1] !== kind || !/^[a-f0-9]{24}$/.test(parts[3]) || !/^[a-z0-9-]+$/.test(parts[4]) || (parts[5] && !/^[a-z0-9-]+$/.test(parts[5])))
    throw new Error('弹幕选择 ID 无效，请重新搜索选集。');
  return decodeURIComponent(parts[2]);
}

async function displaySearchResult(result, params) {
  const hiddenCategory = /\s*【(?:网络放送|韩剧|日剧|美剧|泰剧|国产剧|其他|Renren|[23]D[^】]*)】\s*(?=from\s+\S+\s*$|$)/i;
  const animes = [];
  const candidates = playbackCandidates(result.animes || [], params, danmuSearchTitle(params), globals.animes);
  for (const { mediaMatch, ...anime } of candidates) {
    const prepared = animes.length === 0 ? await prepareCurrentEpisode(anime.animeId, params, true) : null;
    const source = prepared?.source || (params.sourceMode === 'most' ? await loadedWorkSource(anime.animeId, params) : null);
    const title = typeof anime.animeTitle === 'string'
      ? anime.animeTitle.replace(hiddenCategory, ' ')
      : anime.animeTitle;
    animes.push({ ...anime,
      animeId: anime.animeId === EMPTY_ANIME_ID ? EMPTY_ANIME_ID : publicId(anime.animeId, 'anime', params, source || '', prepared?.token),
      animeTitle: displayModeTitle(title, params.sourceMode, source),
    });
  }
  return { ...result, animes };
}

function requestedEpisode(params, anime) {
  if (params.commentId !== undefined) {
    const id = Number(originalId(params.commentId, 'episode'));
    return anime.links?.find(link => link.id === id);
  }
  return selectEpisodeList(anime.links || [], anime.animeTitle, params).selected;
}

function preparedKey(url, title, params) {
  return JSON.stringify([JSON.stringify(normalizeConfig(params)), url, title]);
}

async function prepareCurrentEpisode(animeId, params, newSearch = false) {
  const anime = globals.animes.find(a => String(a.animeId) === String(originalId(animeId, 'anime')));
  if (!anime) return null;
  const token = String(animeId || params.animeId || '').split(':')[5];
  const selected = token ? await findPrepared(token) : null;
  const episode = requestedEpisode(params, anime) ||
    (selected && !requestedNumber(params) && anime.links?.find(link => link.id === selected.episodeId));
  if (!episode) {
    // A stale work token must not prevent the player from listing episodes.
    if (token) return null;
    console.warn('[LogVar] 无法预先确定来源：播放器未提供可识别的当前集号，或当前作品没有该集。');
    return null;
  }
  const key = preparedKey(episode.url, episode.title, params);
  let prepared = await findPrepared(key);
  const retry = prepared?.retryAt <= Date.now() && (newSearch || Date.now() >= prepared.recheckAfter);
  if (!prepared?.comments?.length || retry || (newSearch && bypassCache(params))) prepared = await savePrepared(key, {
    ...await loadComments(episode.url, episode.title, params, true), episodeId: episode.id,
  });
  return prepared;
}

export let recoveryNotice = '';
async function preparedComments(commentId, params) {
  const token = String(commentId || '').split(':')[5];
  if (!token) return null;
  const packet = await findPrepared(token);
  const id = Number(originalId(commentId, 'episode'));
  if (packet && packet.episodeId !== id) throw new Error('预加载分集不一致，请重新选集。');
  const url = findUrlById(id), title = findTitleById(id);
  const key = preparedKey(url, title, params);
  if (!packet || packet.key !== key || (packet.retryAt <= Date.now() && Date.now() >= packet.recheckAfter)) {
    if (packet) {
      const [, savedUrl, savedTitle] = JSON.parse(packet.key);
      if (savedUrl !== url || savedTitle !== title) throw new Error('分集来源已改变，请重新选集。');
    }
    const current = await findPrepared(key);
    if (current?.episodeId === id && current.comments?.length && !(current.retryAt <= Date.now())) {
      recoveryNotice = '已复用当前分集预加载';
      return current.comments;
    }
    recoveryNotice = packet ? '设置已变，按当前设置读取' : '旧预加载失效，按分集恢复';
    const selection = await loadComments(url, title, params, true);
    if (selection.comments.length) await savePrepared(key, { ...selection, episodeId: id });
    return selection.comments;
  }
  // Older versions could persist an empty prefetch. Let playback retry instead
  // of treating that transient failure as a completed ten-minute result.
  return packet.comments?.length ? packet.comments : null;
}

function workSourceKey(id, params) {
  return JSON.stringify(['comments', configKey(params), 'workSource', String(id)]);
}

async function loadedWorkSource(id, params) {
  const anime = globals.animes.find(a => String(a.animeId) === String(id));
  if (!anime) return null;
  if (params.commentId !== undefined || requestedNumber(params)) {
    const episode = requestedEpisode(params, anime);
    return episode ? cachedEpisodeSource(episode.url, episode.title, params) : null;
  }
  const last = await getCached(workSourceKey(id, params), params);
  return last?.count > 0 && anime.links?.some(link => link.url === last.url) ? last.source : null;
}

async function rememberLoadedSource(url, params, selection) {
  if (params.sourceMode !== 'most') return;
  for (const anime of globals.animes) {
    if (!anime.links?.some(link => link.url === url)) continue;
    await putCached(workSourceKey(anime.animeId, params), {
      url, source: selection.source, count: selection.comments.length,
    }, 10 * 60 * 1000);
  }
}

function bestCommentSource(results) {
  const processed = results.map(result => ({
    ...result,
    comments: cleanComments(convertToDanmakuJson(normalizeSourceComments(result.comments, result.source), result.source)),
  }));
  processed.sort((a, b) => b.comments.length - a.comments.length || a.source.localeCompare(b.source));
  return processed[0];
}

async function cachedEpisodeSource(url, title, params) {
  if (!url) return null;
  const parts = ['comments', configKey(params), url, title];
  const results = await getCached(JSON.stringify(parts), params);
  if (!Array.isArray(results)) {
    const summary = await getCached(JSON.stringify([...parts, 'winner']), params);
    return summary?.count > 0 ? summary.source : null;
  }
  // getCached returns a copy. Use the same alignment, filtering and tie-breaking
  // as actual output, without shifting the stored raw comments a second time.
  alignSourceTimelines(results.map(r => r.comments), results.map(r => r.source), results.map(r => r.id));
  const best = bestCommentSource(results);
  return best?.comments.length ? best.source : null;
}

async function cacheUnstoredWinner(key, results, cachedRaw) {
  if (cachedRaw || !results.some(r => r.comments.length)) return;
  // A large full episode may exceed the raw cache cap; its compact result can
  // still label the loaded episode accurately. Clearing comments removes both.
  const best = bestCommentSource(results);
  await putCached(JSON.stringify([...JSON.parse(key), 'winner']),
    { source: best?.source, count: best?.comments.length || 0 }, 10 * 60 * 1000);
}

export function normalizeConfig(params = {}) {
  const sources = [...new Set((String(params.enabledSources ?? '').trim() || DEFAULT_SOURCES)
    .split(/[,，\s]+/).filter(Boolean).map(key => ALIASES[key] || key).filter(key => key !== 'aiyifan'))].sort();
  if (!sources.length || sources.some(key => !Envs.MERGE_ALLOWED_SOURCES.includes(key))) {
    throw new Error('启用来源为空或包含不支持的名称，请检查模块配置。');
  }
  const mode = params.sourceMode || 'mergeAll';
  if (!['mergeAll', 'most'].includes(mode)) throw new Error('不支持的弹幕处理方式。');
  const minutes = Number(String(params.groupMinute ?? '').trim() || '1');
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > 30) throw new Error('去重间隔应为 0～30 分钟。');
  // Same-name live action and animated adaptations have independent timelines.
  const mergeable = sources.filter(source => source !== 'hongguo' && source !== 'hongguomanju');
  const account = sources.includes('dandan') && String(params.dandanAccount || '').trim();
  return {
    ...(sources.includes('dandan') && (account || params.dandanPassword) ? {
      DANDAN_SESSION_ID: account && params.dandanPassword ? Array.from(sha256(encodeURIComponent(account))).slice(0, 16).join('.') : 'incomplete',
    } : {}),
    SOURCE_ORDER: sources.join(','),
    MERGE_SOURCE_PAIRS: mergeable.length > 1 ? mergeable.join('&') : '',
    MAX_DANMU_SOURCE: String(mode === 'most'),
    PLATFORM_ORDER: '',
    BILIBILI_COOKIE: String(params.bilibiliCookie || ''),
    BLOCKED_WORDS: String(params.blockedWords || ''),
    GROUP_MINUTE: String(minutes),
    DANMU_LIMIT: '0',
    OTHER_SERVER: 'disabled',
    LOG_LEVEL: 'warn',
    USE_BANGUMI_DATA: 'false',
    REMEMBER_LAST_SELECT: 'false',
    MAX_ANIMES: '100',
  };
}

async function restoreState() {
  if (loaded) return;
  loaded = true;
  try {
    const stored = await Widget.storage.get(STATE_KEY);
    if (!stored) return;
    const state = typeof stored === 'string' ? JSON.parse(stored) : stored;
    if (!Array.isArray(state.animes) || !Array.isArray(state.episodeIds) || !Number.isSafeInteger(state.episodeNum)) return;
    globals.animes = state.animes;
    globals.episodeIds = state.episodeIds;
    globals.episodeNum = state.episodeNum;
  } catch (_) {
    console.warn('[LogVar] 忽略损坏的分集缓存，请重新搜索。');
  }
}

async function saveState() {
  try {
    await Widget.storage.set(STATE_KEY, JSON.stringify({
      animes: globals.animes,
      episodeIds: globals.episodeIds,
      episodeNum: globals.episodeNum,
    }));
  } catch (_) {
    console.warn('[LogVar] 无法保存分集缓存，脚本重载后需要重新搜索。');
  }
}

function state() {
  return { animes: globals.animes, episodeIds: globals.episodeIds, episodeNum: globals.episodeNum };
}

function restoreCachedState(saved) {
  if (!saved || !Array.isArray(saved.animes) || !Array.isArray(saved.episodeIds) || !Number.isSafeInteger(saved.episodeNum)) return false;
  const current = new Map(globals.episodeIds.map(e => [e.id, e]));
  if (saved.episodeIds.some(e => current.has(e.id) && current.get(e.id).url !== e.url)) return false;
  for (const episode of saved.episodeIds) current.set(episode.id, episode);
  globals.episodeIds = [...current.values()];
  const animes = new Map(globals.animes.map(a => [String(a.animeId), a]));
  for (const anime of saved.animes) animes.set(String(anime.animeId), anime);
  globals.animes = [...animes.values()].slice(-100);
  globals.episodeNum = Math.max(globals.episodeNum, saved.episodeNum);
  return true;
}

function keepReturnedState(before, animes) {
  // Sources may have committed some titles before their entire pipeline expired.
  // Persist only returned identities; unfinished/late titles cannot leak into cache.
  const ids = new Set(animes.map(a => String(a.animeId)));
  const accepted = globals.animes.filter(a => ids.has(String(a.animeId)));
  globals.animes = [...before.animes.filter(a => !ids.has(String(a.animeId))), ...accepted].slice(-100);
  const episodes = new Set([...before.episodeIds.map(e => e.id), ...accepted.flatMap(a => a.links || []).map(e => e.id)]);
  globals.episodeIds = globals.episodeIds.filter(e => episodes.has(e.id));
}

function configKey(params) {
  const { MAX_DANMU_SOURCE, ...config } = normalizeConfig(params);
  return JSON.stringify(config);
}

function run(params, operation) {
  const task = pending.then(async () => {
    if (await beginCacheCallback()) {
      globals.searchCache.clear();
      globals.commentCache.clear();
    }
    const env = normalizeConfig(params);
    configureDandan(env.DANDAN_SESSION_ID ? params : {});
    const config = JSON.stringify(env);
    Globals.init(env);
    globals.deployPlatform = 'forward';
    if (previousConfig !== config) {
      globals.searchCache.clear();
      globals.commentCache.clear();
      previousConfig = config;
    }
    await restoreState();
    const result = await operation();
    await saveState();
    return result;
  });
  pending = task.catch(() => {});
  return task;
}

export function danmuSearchTitle(params) {
  const title = String(params.title || '').trim();
  const series = String(params.seriesName || '').trim();
  const episode = String(params.episodeName || '').trim();
  if (params.type === 'movie' || /^https?:\/\/|^\d{18,20}$/i.test(title)) return title || series;
  const playback = params.type === 'tv' || params.episode || params.episodeNumber || episode;
  const name = series && playback ? series : title || series;
  if (!playback) return name;
  return name.replace(/\s+第\s*\d+\s*[集话](?:\s*[-—:：].*)?$/, '')
    .replace(/\s*[(（](?:19|20)\d{2}[)）]\s*$/, '').trim() || name;
}

export function searchDanmu(params = {}) {
  return run(params, async () => {
    const title = danmuSearchTitle(params);
    const searchKey = ['search', configKey(params), title, params.tmdbId, params.type, params.season, 'per-source-v1'];
    const redSources = globals.sourceOrderArr.filter(s => s === 'hongguo' || s === 'hongguomanju');
    if (redSources.length) {
      const season = hongguoSeason(params);
      for (const source of redSources) getSourceByKey(source).requestedSeason = season;
      searchKey.push('hongguo-season-v1', season);
    }
    const key = JSON.stringify(searchKey);
    const cached = await getCached(key, params);
    if (cached && !(cached.snapshot?.retryAt <= Date.now()) && restoreCachedState(cached.state)) {
      return displaySearchResult(cached.result, params);
    }
    beginSearch(cached?.snapshot);
    const before = { animes: [...globals.animes], episodeIds: [...globals.episodeIds] };
    const result = await withStage('search', async () => {
      const matched = /^https?:\/\//i.test(title) ? null : await searchMedia(params);
      if (matched !== null) return { animes: matched };
      if (!title) return { animes: [] };
      // Routing argument only; no HTTP server is started.
      const query = `keyword=${encodeURIComponent(title)}${params.season ? `&season=${encodeURIComponent(params.season)}` : ''}`;
      return (await searchAnime(new URL(`https://logvar.invalid/api/v2/search/anime?${query}`))).json();
    }, { animes: [] });
    if (result.success === false) throw new Error(result.errorMessage || '弹幕搜索失败。');
    keepReturnedState(before, result.animes || []);
    const animes = (result.animes || []).map(anime => ({
      ...anime, episodeCount: globals.animes.find(a => a.animeId === anime.animeId)?.links?.length || anime.episodeCount,
      animeTitle: displaySourceNames(anime.animeTitle),
    }));
    const reason = globals.sourceOrderArr.length === 1 && globals.sourceOrderArr[0] === 'dandan' && dandanFailure();
    const response = { animes: animes.length || !title ? animes : [{ animeId: EMPTY_ANIME_ID, animeTitle: '😭 ' + (reason || '未匹配到资源') }] };
    const snapshot = searchSnapshot();
    if (animes.length || snapshot?.retryAt > Date.now()) {
      await putCached(key, { result: response, state: state(), snapshot }, 30 * 60 * 1000);
    }
    return displaySearchResult(response, params);
  });
}

export function getDetailById(params = {}) {
  if (params.animeId === EMPTY_ANIME_ID) return Promise.resolve(null);
  return run(params, async () => {
    if (params.animeId === undefined || params.animeId === null) return [];
    const selected = globals.animes.find(a => String(a.animeId) === String(originalId(params.animeId, 'anime')));
    if (!acceptsHongguoEpisode(selected?.links?.[0]?.url, params)) return [];
    const result = await (await getBangumi(`https://logvar.invalid/api/v2/bangumi/${originalId(params.animeId, 'anime')}`)).json();
    if (!result.bangumi) throw new Error('分集信息已失效，请重新搜索弹幕。');
    const { visible } = selectEpisodeList(
      (result.bangumi.episodes || []).map(episode => ({ episode, title: episode.episodeTitle })),
      result.bangumi.animeTitle,
      params,
    );
    const packet = await prepareCurrentEpisode(params.animeId, params);
    const episodes = [];
    for (const { episode, title } of visible) {
      const id = Number(episode.episodeId);
      const ready = packet?.episodeId === id ? packet : null;
      const source = ready ? ready.source : params.sourceMode === 'most'
        ? await cachedEpisodeSource(findUrlById(id), findTitleById(id), params) : null;
      const number = episodeNumber(title);
      episodes.push({ ...episode, episodeNumber: number == null ? episode.episodeNumber : String(number),
        episodeId: publicId(id, 'episode', params, source || '', ready?.token), episodeTitle: displayModeTitle(title, params.sourceMode, source) });
    }
    return episodes;
  });
}

export function cleanComments(comments) {
  const seen = new Set();
  return (Array.isArray(comments) ? comments : []).filter(item => {
    if (!item || typeof item.p !== 'string' || typeof item.m !== 'string' || !item.m.trim()) return false;
    const stamp = item.p.split(',')[0];
    if (!stamp.trim()) return false;
    const time = Number(stamp);
    if (!Number.isFinite(time) || time < 0) return false;
    const key = `${time.toFixed(2)}:${item.m.trim()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => Number(a.p.split(',')[0]) - Number(b.p.split(',')[0]));
}

// Keep the registry and cache keys stable when shortening public source codes.
function sourceCode(source) {
  return source === 'hongguo' ? 'hg' : source === 'hongguomanju' ? 'hgmj' : source;
}

export function normalizeSourceComments(comments, source) {
  return (Array.isArray(comments) ? comments : []).flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    let p = item.p;
    let text = item.m;
    if (typeof p !== 'string') {
      const time = item.progress !== undefined ? Number(item.progress) / 1000 : Number(item.timepoint);
      if (!Number.isFinite(time)) return [];
      p = [time, item.mode ?? item.ct ?? 1, item.color ?? 16777215, `[${source}]`].join(',');
      text = item.content;
    }
    const stamp = p.split(',')[0];
    if (!stamp.trim() || !Number.isFinite(Number(stamp)) || Number(stamp) < 0 || typeof text !== 'string' || !text.trim()) return [];
    return [{ p, m: text, cid: item.cid, like: item.like, color_v2: item.color_v2,
      _sourceLabel: sourceCode(item._sourceLabel || source), realTimeSource: item.realTimeSource }];
  });
}

function selectCommentResult(sourceResults, mode) {
  // The exact same comparison is used to label a loaded episode on re-entry.
  if (mode === 'most') {
    const best = bestCommentSource(sourceResults);
    return { comments: best?.comments || [], source: best?.comments.length ? best.source : null };
  }
  sourceResults = sourceResults.map(result => ({ ...result, comments: normalizeSourceComments(result.comments, result.source) }));
  const combined = sourceResults.flatMap(result => result.comments.map(item => ({ ...item, _sourceLabel: sourceCode(result.source) })));
  const sources = [...new Set(sourceResults.filter(result =>
    cleanComments(convertToDanmakuJson(result.comments, result.source)).length > 0).map(result => result.source))];
  return { comments: cleanComments(convertToDanmakuJson(combined, sourceResults.map(result => result.source).join('＆'))), source: sources.join('&') || null };
}

export function selectComments(sourceResults, mode) {
  return selectCommentResult(sourceResults, mode).comments;
}

async function downloadPart(instance, source, link, url, checking = false) {
  const rawId = link.startsWith(source + ':') ? link.slice(source.length + 1) : link;
  const meta = stripLinkOffset(rawId);
  let id = meta.cleanUrl;
  if (source === 'bilibili' && /^https?:\/\/b23\.tv\//i.test(id)) {
    const response = await widgetGet(id, { allow_redirects: false });
    const location = response.headers?.location || response.headers?.Location;
    if (location) id = new URL(location, id).toString();
  }
  if (checking && ['tencent', 'imgo', 'iqiyi', 'bilibili', 'youku'].includes(source)) {
    const { segmentList = [], missingSession } = await instance.getEpisodeDanmuSegments(id, true) || {};
    if (missingSession) return null;
    if (segmentList.length) beginProbeStep(source);
    // An opening sequence can be empty. Sample up to two later segments
    // before reporting an empty sample, never scheduling the full episode.
    for (const index of new Set([0, Math.floor(segmentList.length / 3), Math.floor(segmentList.length * 2 / 3)])) {
      if (!segmentList[index]) continue;
      const raw = await instance.getEpisodeSegmentDanmu(segmentList[index]);
      const valid = normalizeSourceComments(instance.formatComments(raw), source);
      if (valid.length) return valid;
      if (sourceTimedOut(source)) break;
    }
    return [];
  }
  const raw = checking ? await instance.getEpisodeDanmu(id, [], true)
    : await instance.getEpisodeDanmu(id, url.split(MERGE_DELIMITER));
  const valid = normalizeSourceComments(instance.formatComments(raw), source);
  if (!meta.offset) return valid;
  const duration = valid.reduce((max, item) => Math.max(max, Number(item.p.split(',')[0])), 1);
  return applyOffset(valid, meta.offset, { usePercent: meta.percent, videoDuration: duration });
}

const samples = [
  ['tencent', '腾讯视频', '斗罗大陆系列小剧场'],
  ['iqiyi', '爱奇艺', '苍兰诀第2季'],
  ['imgo', '芒果TV', '大侦探第十一季'],
  ['bilibili', 'B站', '我的三体第四季'],
  ['youku', '优酷', '少年白马醉春风'],
  ['dandan', '弹弹play', 'FX战士久留美'],
  ['renren', '人人影视', '爱情怎么翻译'],
  ['hanjutv', '韩剧TV', '苦尽柑来遇见你'],
  ['hongguo', '红果短剧', '与君朝朝赴明月'],
  ['hongguomanju', '红果漫剧', '全球终考'],
];

async function probeSource(source, title, report) {
  const step = phase => {
    beginProbeStep(source);
    report.phase = phase;
  };
  const reason = fallback => {
    if (sourceTimedOut(source)) return '请求超时';
    if (source === 'dandan' && dandanFailure()) return dandanFailure().replace(/^弹弹play /, '');
    return sourceFailed(source) ? '请求失败' : fallback;
  };
  try {
    const instance = getSourceByKey(source);
    step('搜索');
    const matches = await instance.search(title);
    if (!matches || (Array.isArray(matches) && !matches.length)) return reason('无匹配作品');
    const details = new Map();
    step('分集');
    await instance.handleAnimes(matches, title, [], details, null, source === 'imgo');
    const link = [...details.values()].slice(0, 3).flatMap(work => work.links || [])
      .find(ep => typeof ep?.url === 'string' && ep.url && !ep.url.includes(MERGE_DELIMITER));
    if (!link) return reason('无有效分集');
    step('下载');
    const comments = await downloadPart(instance, source, link.url, link.url, true);
    if (comments === null) return '缺少会话信息';
    return comments.length ? '' : reason('样本无弹幕');
  } catch (error) {
    return reason(isRequestTimeout(error) ? '请求超时' : '请求失败');
  }
}

export async function checkDanmuSources(params = {}) {
  // Fresh callback core: no playback state restore, cache reads or saves.
  Globals.init(normalizeConfig({ bilibiliCookie: params.bilibiliCookie }));
  globals.deployPlatform = 'forward';
  const loggedIn = configureDandan(params);
  const started = Date.now();
  const reports = samples.map(() => ({ phase: '搜索' }));
  await withStage('check', () => Promise.all(samples.map(async ([source, , title], i) => {
    const report = reports[i];
    report.reason = await probeSource(source, title, report);
    report.ms = Date.now() - started;
  })), null);
  const reasons = reports.map(report => report.reason ?? '请求超时');
  probeReport = reports.map(({phase,ms},i) => {
    const [key,name] = samples[i];
    const route = key === 'dandan' ? (loggedIn ? ' NipaPlay' : ' Weeblify') : '';
    const state = ms === undefined ? phase + '未完成' : reasons[i] ? phase + ' ' + reasons[i] : '正常';
    return name + route + ' ' + state + ' ' + (ms ?? Date.now()-started) + 'ms';
  }).join(' / ');
  const errors = reasons.flatMap((reason, i) => reason ? ['❌ ' + samples[i][1] + '：' + reason] : []);
  if (!errors.length) return '✅ 弹幕源全部可用';
  if (errors.length === samples.length) return '❌ 暂无可用弹幕源';
  return errors.join('\n');
}

export let probeReport = '';

export async function loadComments(url, title, params = {}, selectionOnly = false) {
  const enabled = new Set(globals.sourceOrderArr);
  const parts = url.includes(MERGE_DELIMITER)
    ? url.split(MERGE_DELIMITER).map(part => {
      const colon = part.indexOf(':');
      return { source: part.slice(0, colon), id: part.slice(colon + 1) };
    })
    : [{ source: extractEpisodeTitle(title || ''), id: url }];
  const unique = [...new Map(parts.map(part => {
    part.source = ALIASES[part.source] || part.source;
    return [`${part.source}:${part.id}`, part];
  })).values()].filter(part => enabled.has(part.source));
  const key = JSON.stringify(['comments', configKey(params), url, title]);
  const reused = await cachedParts(configKey(params), unique, params);
  const same = (a, b) => a.source === b.source && a.id === b.id;
  const missing = unique.filter(part => !reused.some(item => same(item, part)));
  const fromCache = missing.length === 0;
  const fetched = fromCache ? [] : await withStage('comments', async () => {
    const tasks = missing.map(part => ({ key: part.source, startedAt: Date.now(), promise: (async () => {
    try {
      const instance = getSourceByKey(part.source);
      if (!instance) return { ...part, comments: [] };
      const comments = await downloadPart(instance, part.source, part.id, url);
      return { ...part, comments, failed: !comments.length && sourceFailed(part.source) };
    } catch (_) {
      console.warn(`[LogVar] ${part.source} 获取失败，继续使用其他来源。`);
      return { ...part, comments: [], failed: true };
    }
    })() }));
    const settled = await collectStage(tasks, (_, result) =>
      cleanComments(convertToDanmakuJson(result.comments, result.source)).length > 0, reused.some(r => r.comments.length));
    return settled.flatMap(item => item.status === 'fulfilled' ? [item.value] : []);
  }, []);
  const now = Date.now();
  for (const result of fetched) {
    result.until = now + 600000;
    if (!result.comments.length) result.retryAt = result.failed ? 0 : now + 60000;
  }
  const available = [...reused, ...fetched];
  const results = unique.map(part => available.find(item => same(item, part))).filter(Boolean);
  if (fromCache) console.log('[LogVar耗时] ' + JSON.stringify({ phase: 'comments-cache', hit: true, sources: results.map(result => result.source) }));
  // Cache pre-alignment source data so each strategy operates on the same raw
  // batch, without aligning an already shifted cache entry for a second time.
  let cachedRaw = fromCache;
  if (!fromCache && results.some(result => result.comments.length)) {
    cachedRaw = await putCached(key, results, Math.min(...results.map(r => r.until || now + 600000)) - now);
  }
  const alignStarted = Date.now();
  alignSourceTimelines(results.map(result => result.comments), results.map(result => result.source), results.map(result => result.id));
  logTiming('align', alignStarted);
  await cacheUnstoredWinner(key, results, cachedRaw);
  const selectionStarted = Date.now();
  const selection = selectCommentResult(results, globals.maxDanmuSource ? 'most' : 'mergeAll');
  if (results.length < unique.length || results.some(r => !r.comments.length)) {
    selection.retryAt = results.length < unique.length ? 0 : Math.min(...results.filter(r => !r.comments.length).map(r => r.retryAt || 0));
    // Let the initial search/detail/playback chain consume one consistent
    // packet. A new search or a subsequent reload may retry missing parts.
    selection.recheckAfter = now + 5000;
  }
  logTiming(globals.maxDanmuSource ? 'compare' : 'merge', selectionStarted, { count: selection.comments.length, source: selection.source });
  await rememberLoadedSource(url, params, selection);
  return selectionOnly ? selection : selection.comments;
}

export function getCommentsById(params = {}) {
  if ((params.commentId ?? params.animeId) === EMPTY_ANIME_ID) return Promise.resolve(null);
  return run(params, async () => {
    const id = Number(originalId(params.commentId, 'episode'));
    if (!Number.isSafeInteger(id)) throw new Error('弹幕分集 ID 无效，请重新选集。');
    const url = findUrlById(id);
    if (!url) throw new Error('分集缓存已失效，请重新搜索并选集。');
    if (!acceptsHongguoEpisode(url, params)) return { count: 0, comments: [] };
    const comments = await preparedComments(params.commentId, params) || await loadComments(url, findTitleById(id), params);
    return { count: comments.length, comments };
  });
}

export async function clearDanmuCache() {
  const result = await clearModuleCache();
  globals.searchCache.clear();
  globals.commentCache.clear();
  return [{ id: 'logvar-cache-cleared', type: 'url', title: '✅ 弹幕缓存已清理',
    description: `已校验删除 ${result.removed} 项缓存，已清理搜索结果、预加载弹幕、已下载弹幕和来源标签记录，并更新刷新标记。请重新搜索并选择该集。` }];
}
