// SPDX-License-Identifier: AGPL-3.0-only
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

const playback = new AsyncLocalStorage();
const file = '.cache/playback.json';
const labels = { tencent: '腾讯', iqiyi: '爱奇艺', imgo: '芒果', bilibili: 'B站', youku: '优酷',
  renren: '人人', hanjutv: '韩剧TV', dandan: '弹弹', hongguo: '红果短剧', hongguomanju: '红果漫剧' };

export function trace(fields) {
  const row = playback.getStore();
  if (row) Object.assign(row, fields);
}
export function sourceStatus(source, status) {
  const row = playback.getStore();
  if (row && Object.hasOwn(labels, source)) row.sources[labels[source]] = status;
}

export function safeTitle(value) {
  const title = String(value || '').replace(/\s*from\s+[\w&＆]+$/i, '').replace(/^【[^】]+】\s*/, '').trim();
  if (/[\/\\?=&:@#%\x00-\x1f]|token|cookie|authorization|password|[a-z0-9_-]{24,}|\d{8,}/i.test(title)) return '';
  return title.slice(0, 60);
}

// Only an allowlist of fields reaches app-private storage. No requests, URLs or error text.
export function report(row) {
  const summary = [safeTitle(row.title), safeTitle(row.episode)].filter(Boolean).join(' · ');
  const results = Object.entries(row.sources).map(([name, status]) => name + ' ' + status);
  return [new Date().toLocaleTimeString('zh-CN', {hour12:false}) + '  ' + row.action + '  ' + row.elapsed + ' ms',
    summary, results.join(' · '), [row.mode, row.cache, row.status,
      row.searchMs != null ? '搜索 ' + row.searchMs + ' ms' : '',
      row.downloadMs != null ? '下载 ' + row.downloadMs + ' ms' : '',
      row.beforeFilter != null ? '过滤去重 ' + row.beforeFilter + ' → ' + row.afterFilter + ' 条' : '',
      row.count != null ? '共 ' + row.count + ' 条' : ''].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
}

export async function recordPlayback(action, fn) {
  if (process.env.LOGVAR_ANDROID !== '1' || playback.getStore()) return fn();
  const row = { action, sources: {} }, start = Date.now();
  return playback.run(row, async () => {
    try {
      const res = await fn();
      if (!res.ok) row.status = '请求失败 ' + res.status;
      return res;
    } catch (error) {
      row.status = '请求异常';
      throw error;
    } finally {
      row.elapsed = Date.now() - start;
      try {
        let rows = [];
        if (existsSync(file)) {
          try { rows = JSON.parse(readFileSync(file, 'utf8')); } catch { /* Recover a corrupt local record. */ }
          if (!Array.isArray(rows)) rows = [];
        }
        writeFileSync(file + '.tmp', JSON.stringify([report(row), ...rows.slice(0, 11)]));
        renameSync(file + '.tmp', file);
      } catch { /* Recording must never interrupt playback. */ }
    }
  });
}
