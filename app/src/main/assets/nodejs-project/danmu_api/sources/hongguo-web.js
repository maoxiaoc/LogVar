// SPDX-License-Identifier: AGPL-3.0-only
import { convertChineseNumber } from '../utils/common-util.js';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import HongguoSource, { parseWebSeriesDetail } from './hongguo.js';
import { SegmentListResponse } from '../models/dandan-model.js';
const require = createRequire(import.meta.url);
import { globals } from '../configs/globals.js';
import { httpGet } from '../utils/http-util.js';
import { convertToAsciiSum } from '../utils/codec-util.js';
import { addAnime } from '../utils/cache-util.js';
import { generateValidStartDate } from '../utils/time-util.js';

const origin = 'https://hongguoduanju.com';
let catalog;
const headers = {
  referer: origin + '/',
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
};

async function get(path) {
  const response = await httpGet(origin + path, { headers, timeout: 5000 });
  if (response.status && response.status !== 200) throw new Error('红果 HTTP ' + response.status);
  return response.data;
}

function clean(name) {
  return name.toLowerCase().replace(/[\s《》【】()（）:：，,、!！?？·_\-]/g, '');
}

// Only unambiguous season markers are removed. Keep numbers in titles like
// "1988" or "3D版". Short numeric sequels are accepted at the end of a name.
function splitTitle(value) {
  const name = String(value || '').trim()
    .replace(/[(（](?:19|20)\d{2}[)）]/g, '')
    .replace(/(?:第\s*\d+\s*[集话話回]|E(?:P)?\s*\d+)\s*$/i, '')
    .replace(/[》】）)]\s*$/, '').trim();
  const marker = name.match(/(?:第\s*)?([零一二三四五六七八九十百\d]+)\s*[季部]$|(?:season|s)\s*(\d+)$/i)
    || (!/\d{3,}$/.test(name) && name.match(/([1-9]\d?)$/));
  const base = clean(marker ? name.slice(0, marker.index) : name);
  return { base, season: marker ? convertChineseNumber(marker[1] || marker[2]) : null };
}

export function hongguoSeason(params) {
  const field = String(params.season ?? '').trim();
  const declared = field ? splitTitle(/^\d+$/.test(field) ? 'S' + field : field).season : null;
  const inTitle = splitTitle(params.title).season || splitTitle(params.seriesName).season;
  if (declared != null && inTitle && declared !== inTitle) return -1;
  return declared ?? inTitle ?? null;
}

export function acceptsHongguoEpisode(url, params) {
  const route = /^(?:hongguo|hongguomanju):web:\d+:\d+(?::s(\d+))?$/.exec(url);
  if (!route) return true;
  const wanted = hongguoSeason(params);
  return wanted == null || Number(route[1]) === wanted;
}

// The publisher renamed the 785/250-episode series. Other adaptations have
// different timelines and must still be searchable by their full titles.
const formerNames = new Map([
  ['全球死考', '全球终考'], ['全球思考', '全球终考'],
  ['全球死考刚下刑场你让我去考试', '全球终考'],
]);

// Unknown works must have an explicit category. Never infer a track from episode count.
export function publicSeries(payload, query, kind, season) {
  const rows = Array.isArray(payload) ? payload : payload?.searchList;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(item => {
    const data = item?.video_data || {};
    const id = data.series_id || item?.keyword;
    const title = data.series_name || data.series_title || item?.name;
    if (typeof id !== 'string' || !/^\d{18,20}$/.test(id) || typeof title !== 'string') return [];
    const category = [data.category_name, data.series_type_name, data.genre, item.type_name].join(' ');
    const source = /漫剧|动态漫|动画/.test(category) ? 'hongguomanju' : /短剧/.test(category) ? 'hongguo' : null;
    const info = splitTitle(title);
    return source === kind && info.base === query && (info.season ?? 1) === season ? [id] : [];
  });
}

const onlineTitlePattern = (() => {
  try {
    return new RegExp('^[\\p{L}\\p{N} ，。!?！？·《》：:（）()\\-]{2,60}$', 'u');
  } catch {
    // Embedded Node without ICU still needs to accept Chinese titles.
    return /^[A-Za-z0-9\u3007\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A\u{20000}-\u{323AF} ，。!?！？·《》：:（）()\-]{2,60}$/u;
  }
})();
const onlineQueries = new Map();
async function onlineSeries(title) {
  const key = clean(title);
  const prior = onlineQueries.get(key);
  if (prior?.until > Date.now()) return prior.pending;
  if (onlineQueries.size >= 16) onlineQueries.delete(onlineQueries.keys().next().value);
  const pending = httpGet(origin + '/api/search/result/?query=' + encodeURIComponent(title) + '&page=1',
    { headers, timeout: 1800 }).then(({data}) => typeof data === 'string' ? JSON.parse(data) : data)
    .catch(() => null);
  onlineQueries.set(key, { pending, until: Date.now() + 30000 });
  return pending;
}

async function details(id) {
  const html = await get('/detail?series_id=' + id);
  const info = typeof html === 'string' && parseWebSeriesDetail(html);
  if (!info || info.series_id !== id || !info.series_name || !Array.isArray(info.vid_list)) return null;
  // The web player may expose only the first few episodes. Never turn the
  // advertised series length into links to inaccessible episodes.
  const videos = info.vid_list.slice(0, info.accessible_episode_cnt ?? info.vid_list.length)
    .map(vid => typeof vid === 'string' && /^v1_[\w-]+$/.test(vid) ? vid : null);
  return { info, videos };
}

export default class HongguoWeb extends HongguoSource {
  constructor(source = 'hongguo') {
    super();
    this.source = source;
    this.currentVideos = new Map();
  }

  async search(keyword) {
    const text = clean(keyword);
    if (!text) return [];
    if (!catalog) {
      // Gradle stages the module catalogue next to this file. Source tests use the original.
      catalog = require(existsSync(new URL('./hongguo-catalog.json', import.meta.url))
        ? './hongguo-catalog.json' : '../../../../../../../server/forward/hongguo-catalog.json');
    }
    const titles = catalog[this.source];
    if (/^\d{18,20}$/.test(text)) {
      if (titles[text]) return [text];
      if (catalog.hongguo[text] || catalog.hongguomanju[text]) return [];
      const enabled = globals.sourceOrderArr.filter(s => s === 'hongguo' || s === 'hongguomanju');
      return enabled.length === 1 && enabled[0] === this.source ? [text] : [];
    }
    const { base } = splitTitle(keyword);
    if (!base) return [];
    const name = this.source === 'hongguomanju' ? formerNames.get(base) || base : base;
    const exact = [], prefixes = [];
    for (const id of Object.keys(titles)) {
      const raw = titles[id];
      if (!clean(raw).startsWith(name)) continue;
      const candidate = splitTitle(raw);
      if (candidate.base === name) exact.push(id);
      else if (name.length >= 2 && candidate.base.startsWith(name)) prefixes.push(id);
    }
    // Keep all seasons until the dispatcher passes its target to handleAnimes.
    return exact.length ? exact : prefixes;
  }

  async handleAnimes(ids, query, output, store, targetSeason) {
    const byId = /^\d{18,20}$/.test(query.trim());
    const wanted = hongguoSeason({ title: query, season: targetSeason }) ?? (byId ? null : 1);
    if (wanted != null && (!Number.isSafeInteger(wanted) || wanted < 1)) return [];
    // Filter before limiting requests, even if the newest season appears first.
    const titles = catalog[this.source];
    ids = ids.filter(id => byId || (splitTitle(titles[id]).season ?? 1) === wanted).slice(0, 3);
    let online = false;
    if (!ids.length && !byId && globals.redOnline && !globals.sourceCheck &&
        onlineTitlePattern.test(query)) {
      const raw = splitTitle(query).base;
      const name = this.source === 'hongguomanju' ? formerNames.get(raw) || raw : raw;
      const data = await onlineSeries(query);
      if (!data) throw new Error('红果在线搜索暂不可用');
      const other = this.source === 'hongguo' ? 'hongguomanju' : 'hongguo';
      ids = [...new Set(publicSeries(data, name, this.source, wanted))]
        .filter(id => !catalog[other][id]).slice(0, 2);
      online = true;
    }
    const source = this.source;
    const type = source === 'hongguo' ? '短剧' : '漫剧';
    const results = [];
    const rows = await Promise.all(ids.map(id => details(id).catch(() => null)));
    if (ids.length && !rows.some(Boolean)) throw new Error("红果详情暂不可用");
    for (const row of rows) {
      if (!row) continue;
      const { info, videos } = row;
      const id = info.series_id;
      const season = splitTitle(info.series_name).season ?? 1;
      if (online) {
        const base = splitTitle(query).base;
        if (splitTitle(info.series_name).base !== (formerNames.get(base) || base)) continue;
      }
      if (wanted != null && season !== wanted) continue;
      const year = info.first_visible_time ? new Date(info.first_visible_time * 1000).getUTCFullYear() : null;
      const links = [];
      videos.forEach((vid, index) => {
        if (!vid) return;
        const name = '第' + (index + 1) + '集';
        // Store a stable episode number, never a temporary web player token.
        links.push({ name, title: '【' + source + '】 ' + name, url: source + ':web:' + id + ':' + (index + 1) + ':s' + season });
      });
      if (!links.length) continue;
      if (store?.__searchScope?.closed) return [];
      if (this.currentVideos.size >= 12) this.currentVideos.delete(this.currentVideos.keys().next().value);
      if (videos.length && videos.every(Boolean)) this.currentVideos.set(id, { videos, season, expires: Date.now() + 300000 });
      const item = {
        animeId: convertToAsciiSum(source + id), bangumiId: id,
        animeTitle: info.series_name + (year ? '(' + year + ')' : '') + ' from ' + source,
        aliases: this.source === 'hongguomanju' && splitTitle(info.series_name).base === '全球终考'
          ? [...formerNames.keys()].map(name => name + '第' + season + '季') : [],
        type, typeDescription: type, imageUrl: info.series_cover || '',
        startDate: generateValidStartDate(year), episodeCount: links.length,
        rating: 0, isFavorited: true, source,
      };
      addAnime({ ...item, links }, store);
      results.push(item);
      output.push(item);
    }
    return results;
  }

  async getEpisodeDanmu(key) {
    key = String(key).replace(/^(hongguo|hongguomanju):(?=web:)/, '');
    if (!key.startsWith('web:')) return this.source === 'hongguo' ? super.getEpisodeDanmu(key) : [];
    const match = /^web:(\d{18,20}):(\d+)(?::s(\d+))?$/.exec(key);
    if (!match) return [];
    const [, id, episode] = match;
    let record = this.currentVideos.get(id);
    if (!record || record.expires <= Date.now()) {
      const row = await details(id);
      if (!row) return [];
      record = { videos: row.videos, season: splitTitle(row.info.series_name).season ?? 1 };
    }
    if (match[3] && record.season !== Number(match[3])) return [];
    const videos = record.videos;
    const vid = videos?.[Number(episode) - 1];
    if (!vid) return [];
    const path = '/api/pc/danmaku?series_id=' + id + '&item_id=' + encodeURIComponent(vid);
    const comments = new Map();
    // The service advances in milliseconds but takes seconds for the query.
    // Stop at its end marker, or at a stagnant cursor / short-drama safety cap.
    const horizon = 600;
    let start = 0, offset = 0;
    for (let page = 0; page < 24 && start < horizon; page++) {
      const body = await get(path + '&start_time=' + start + '&end_time=' + Math.min(horizon, start + 60)
        + '&video_duration=' + horizon + '&count=50&offset=' + offset);
      const data = body?.data;
      if (!body?.isSuccess || !Array.isArray(data?.items)) throw new Error('红果弹幕数据不可用');
      for (const item of data.items) {
        const t = item.offset_time_ms != null ? Number(item.offset_time_ms) / 1000 : Number(item.offset_time);
        const m = item.content?.trim();
        if (!m || !Number.isFinite(t) || t < 0) continue;
        comments.set(item.id || t + ':' + m, { p: t.toFixed(2) + ',1,16777215,[' + this.source + ']', m, t, like: 0 });
      }
      if (!data.has_more) break;
      const next = Number(data.next_query_time_ms) / 1000;
      const nextOffset = Number(data.next_offset) || 0;
      if (next > start) start = next;
      else if (next !== start || nextOffset <= offset) break;
      offset = nextOffset;
    }
    return [...comments.values()];
  }

  async getEpisodeDanmuSegments(id) {
    if (!String(id).startsWith('web:')) return super.getEpisodeDanmuSegments(id);
    const type = this.source;
    return new SegmentListResponse({ type, duration: 600,
      segmentList: [{ type, segment_start: 0, segment_end: 600, url: type + ':' + id }] });
  }

  async getEpisodeSegmentDanmu(segment) {
    if (String(segment.url).startsWith(this.source + ':web:')) return this.getEpisodeDanmu(segment.url);
    return super.getEpisodeSegmentDanmu(segment);
  }

  formatComments(comments) {
    if (comments[0]?.p) return comments.map(item => ({ ...item, _sourceLabel: this.source === 'hongguo' ? 'hg' : 'hgmj' }));
    return super.formatComments(comments);
  }
}
