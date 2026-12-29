// SPDX-License-Identifier: AGPL-3.0-only
// Keep playback title selection aligned with Forward / Rex 1.2.0.
export function danmuSearchTitle(params) {
  const title = String(params.title || '').trim();
  const series = String(params.seriesName || '').trim();
  const episode = String(params.episodeName || '').trim();
  const native = globalThis.logvarRust?.({op:'title',data:{title,series,
    movie:params.type === 'movie', playback:Boolean(params.type === 'tv' || params.episode || params.episodeNumber || episode)}});
  if (typeof native === 'string') return native;
  if (params.type === 'movie' || /^https?:\/\/|^\d{18,20}$/i.test(title)) return title || series;
  const playback = params.type === 'tv' || params.episode || params.episodeNumber || episode;
  const name = series && playback ? series : title || series;
  if (!playback) return name;
  return name.replace(/\s+第\s*\d+\s*[集话](?:\s*[-—:：].*)?$/, '')
    .replace(/\s*[(（](?:19|20)\d{2}[)）]\s*$/, '').trim() || name;
}
