// SPDX-License-Identifier: AGPL-3.0-only
import metadata from './metadata.js';

const KEY = `${metadata.id}.cache.v1`;
const EPOCH_KEY = `${metadata.id}.cache.epoch.v1`;
const PREPARED_KEY = `${metadata.id}.prepared.v1`;
const MAX_CHARS = 2000000;
let entries;
let prepared;
let epoch = '0';
export const cacheEpoch = () => epoch;
export async function beginCacheCallback() {
  entries = undefined;
  prepared = undefined;
  const next = String(await Widget.storage.get(EPOCH_KEY) || '0');
  const changed = next !== epoch;
  epoch = next;
  return changed;
}

// Some players silently discard large values. Store the current packet in
// verified pieces if a single write fails. Commit the manifest last.
const chunkKey = i => PREPARED_KEY + '.part.' + i;
const maxParts = 128;
const partsOf = data => Number.isInteger(data?.parts) && data.parts > 0 && data.parts <= maxParts ? data.parts : 0;
let previousParts = 0;
async function clearParts(start, end) {
  for (let i = start; i < end; i++) {
    await Widget.storage.set(chunkKey(i), '');
    if (await Widget.storage.get(chunkKey(i))) throw new Error('预加载分块清理失败');
  }
}
async function saveParts(item) {
  const text = JSON.stringify([item]);
  const size = 60000;
  const parts = Math.ceil(text.length / size);
  if (parts > maxParts) return false;
  let written = 0, committed = false;
  try {
    let pos = 0;
    while (pos < text.length) {
      if (written >= maxParts) return false;
      let end = Math.min(pos + size, text.length);
      if (text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff) end--;
      const key = chunkKey(written++);
      const value = item.token + ':' + text.slice(pos, end);
      await Widget.storage.set(key, value);
      if (await Widget.storage.get(key) !== value) return false;
      pos = end;
    }
    if (String(await Widget.storage.get(EPOCH_KEY) || '0') !== epoch) return false;
    const manifest = JSON.stringify({ parts: written, token: item.token, epoch, expires: item.expires });
    await Widget.storage.set(PREPARED_KEY, manifest);
    committed = (await Widget.storage.get(PREPARED_KEY)) === manifest;
    if (committed) {
      await clearParts(written, previousParts);
      previousParts = written;
      prepared = [item];
      preparedNotice = '分块写入成功 ' + written + '块';
    }
    return committed;
  } finally {
    if (!committed) await clearParts(0, written);
  }
}

async function loadPrepared() {
  if (prepared) return;
  const raw = await Widget.storage.get(PREPARED_KEY);
  let data;
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (_) {}
  previousParts = partsOf(data);
  if (previousParts && data.epoch === epoch && data.expires > Date.now()) {
    try {
      const prefix = data.token + ':';
      const chunks = [];
      for (let i = 0; i < previousParts; i++) {
        const chunk = await Widget.storage.get(chunkKey(i));
        if (!chunk?.startsWith(prefix)) throw new Error('分块不完整');
        chunks.push(chunk.slice(prefix.length));
      }
      const items = JSON.parse(chunks.join(''));
      data = items[0]?.token === data.token ? items : [];
      preparedNotice = '已读取分块 ' + previousParts + '块';
    } catch (_) { data = []; preparedNotice = '分块读取失败'; }
  }
  prepared = Array.isArray(data) ? data.filter(p => p.epoch === epoch && p.expires > Date.now()) : [];
}

export async function findPrepared(keyOrToken) {
  await loadPrepared();
  const item = prepared.find(p => (p.key === keyOrToken || p.token === keyOrToken) && p.expires > Date.now());
  return item ? clone(item) : null;
}

export let preparedNotice = '';
export async function savePrepared(key, selection) {
  if (!Array.isArray(selection.comments) || !selection.comments.length) return null;
  if (String(await Widget.storage.get(EPOCH_KEY) || '0') !== epoch) throw new Error('弹幕缓存已清理，请重新搜索选集。');
  await loadPrepared();
  const item = { key, ...clone(selection), epoch, expires: Date.now() + 600000,
    token: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) };
  const batch = [...prepared.filter(p => p.key !== key), item].slice(-4);
  while (batch.length && JSON.stringify(batch).length > 8000000) batch.shift();
  for (const candidate of batch.length > 1 ? [batch, [item]] : batch.length ? [batch] : []) {
    if (String(await Widget.storage.get(EPOCH_KEY) || '0') !== epoch) throw new Error('弹幕缓存已清理，请重新搜索选集。');
    try {
      await Widget.storage.set(PREPARED_KEY, JSON.stringify(candidate));
      const stored = await Widget.storage.get(PREPARED_KEY);
      const checked = typeof stored === 'string' ? JSON.parse(stored) : stored;
      if (Array.isArray(checked) && checked.some(p => p?.token === item.token)) {
        await clearParts(0, previousParts);
        previousParts = 0;
        prepared = candidate;
        return item;
      }
    } catch (_) { /* Retry with only this episode, then omit the token. */ }
  }
  if (String(await Widget.storage.get(EPOCH_KEY) || '0') !== epoch) throw new Error('弹幕缓存已清理，请重新搜索选集。');
  try { if (await saveParts(item)) return item; } catch (_) {}
  if (String(await Widget.storage.get(EPOCH_KEY) || '0') !== epoch) throw new Error('弹幕缓存已清理，请重新搜索选集。');
  preparedNotice = '预加载未写入，按分集读取 ' + selection.comments.length + '条';
  return { ...selection, token: '' };
}

const clone = value => JSON.parse(JSON.stringify(value));
export const bypassCache = params => params.cacheMode === 'refresh' || params.refresh === true || params.forceRefresh === true;

async function load() {
  if (entries) return;
  try {
    const raw = await Widget.storage.get(KEY);
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    entries = Array.isArray(data) ? data.filter(e => e && typeof e.key === 'string' && e.expires > Date.now()
      && String(e.epoch || '0') === epoch) : [];
  } catch (_) { entries = []; }
}

export async function getCached(key, params) {
  if (bypassCache(params)) return null;
  await load();
  const item = entries.find(e => e.key === key && e.expires > Date.now());
  return item ? clone(item.value) : null;
}

// A recovered search can add a source to an existing episode. Reuse the
// successful raw parts by exact provider and episode URL, before alignment.
export async function cachedParts(config, parts, params) {
  if (bypassCache(params)) return [];
  await load();
  const now = Date.now();
  const wanted = new Set(parts.map(p => p.source + ':' + p.id));
  const found = [];
  for (let i = entries.length - 1; i >= 0 && wanted.size; i--) {
    const entry = entries[i];
    if (entry.expires <= now || !Array.isArray(entry.value)) continue;
    let key;
    try { key = JSON.parse(entry.key); } catch (_) { continue; }
    if (key?.[0] !== 'comments' || key[1] !== config) continue;
    for (const item of entry.value) {
      if (!(item?.comments?.length || item?.retryAt > now) || item.until <= now) continue;
      if (wanted.delete(item.source + ':' + item.id)) found.push(clone(item));
    }
  }
  return found;
}

export async function putCached(key, value, ttl) {
  if (String(await Widget.storage.get(EPOCH_KEY) || '0') !== epoch) return false;
  await load();
  const item = { key, expires: Date.now() + ttl, value: clone(value), epoch };
  if (JSON.stringify(item).length > MAX_CHARS) return false;
  entries = [...entries.filter(e => e.key !== key && e.expires > Date.now()), item].slice(-8);
  while (JSON.stringify(entries).length > MAX_CHARS) entries.shift();
  try { await Widget.storage.set(KEY, JSON.stringify(entries)); return true; }
  catch (_) { console.warn('[LogVar] 缓存保存失败，本次结果仍可使用。'); return false; }
}

export async function clearModuleCache() {
  await beginCacheCallback();
  await load();
  await loadPrepared();
  const removed = entries.length + prepared.length;
  // Invalidate old callbacks before deleting data. All entry types carry an
  // epoch, so an old search cannot restore valid results after this operation.
  const next = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  await Widget.storage.set(EPOCH_KEY, next);
  if (await Widget.storage.get(EPOCH_KEY) !== next) throw new Error('弹幕缓存刷新标记校验失败，存储写入未生效。');
  epoch = next;
  entries = [];
  // Surface storage failures: never report success if the cache wasn't cleared.
  await Widget.storage.set(KEY, JSON.stringify(entries));
  const raw = await Widget.storage.get(KEY);
  let saved;
  try { saved = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (_) {}
  if (!Array.isArray(saved) || saved.length) throw new Error('模块缓存清理校验失败，存储写入未生效。');
  await clearParts(0, previousParts);
  previousParts = 0;
  await Widget.storage.set(PREPARED_KEY, '[]');
  const checkedPrepared = await Widget.storage.get(PREPARED_KEY);
  if (JSON.stringify(typeof checkedPrepared === 'string' ? JSON.parse(checkedPrepared) : checkedPrepared) !== '[]')
    throw new Error('预加载弹幕清理校验失败。');
  prepared = [];
  console.log('[LogVar缓存] ' + JSON.stringify({action:'clear',removed,verified:true,
    cleared:['search','prepared','comments','sourceLabels'],epoch:next}));
  return { removed, verified: true };
}
