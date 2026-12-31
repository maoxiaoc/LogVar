import { build, transform } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { brotliCompressSync } from 'node:zlib';
import metadata from './metadata.js';
import { adaptTencentMethod } from './tencent-adapter.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readableForTests = process.argv.includes('--readable-for-tests');
const runtime = await readFile(path.join(root, 'forward/runtime.js'), 'utf8');
const noStorage = 'export async function setLocalRedisKey() {} export async function updateLocalRedisCaches() {}';
const stubs = {
  'node:async_hooks': 'export class AsyncLocalStorage { getStore() { return undefined; } run(store, fn, ...args) { return fn(...args); } }',
  'node:http': 'export default { Agent: class Agent {} };',
  'node:https': 'export default { Agent: class Agent {} };',
  'fs': 'export default {};',
  'path': 'export default {};',
  'redis': 'export function createClient() { throw new Error("Redis is unavailable in Forward"); }',
  'node-fetch': 'export default function() { throw new Error("Network must use Widget.http"); }',
  'local-redis-util.js': noStorage,
  'bangumi-data-util.js': 'export async function ensureBangumiDataReady() { return false; } export async function searchBangumiData() { return []; }',
  'dan-any.js': 'export const danAnyFormats = []; export function convertDanAny() { return null; }',
};

const result = await build({
  absWorkingDir: root,
  entryPoints: ['forward/widget.js'],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'LogvarForward',
  target: 'es2020',
  platform: 'neutral',
  minifySyntax: true,
  minifyIdentifiers: !readableForTests,
  minifyWhitespace: !readableForTests,
  charset: readableForTests ? 'ascii' : 'utf8',
  metafile: true,
  define: {
    'globalThis.__FORWARD_WIDGET__': 'true',
  },
  plugins: [{
    name: 'forward-host',
    setup(builder) {
      // Preserve which adapter failed even if it catches the HTTP error.
      builder.onResolve({ filter: /http-util\.js$/ }, args => {
        if (!/[\\/]sources[\\/][^\\/]+\.js$/.test(args.importer) &&
            !/[\\/]forward[\\/]hongguo\.js$/.test(args.importer)) return;
        const name = path.basename(args.importer, '.js');
        return { path: name === 'mango' ? 'imgo' : name, namespace: 'source-http' };
      });
      builder.onLoad({ filter: /.*/, namespace: 'source-http' }, args => ({
        loader: 'js', resolveDir: root,
        contents: `
          import * as http from './danmu_api/utils/http-util.js';
          import { trackRequest } from './forward/stages.js';
          export * from './danmu_api/utils/http-util.js';
          export const httpGet = trackRequest('${args.path}', http.httpGet);
          export const httpPost = trackRequest('${args.path}', http.httpPost);
          export const httpGetWithStreamCheck = trackRequest('${args.path}', http.httpGetWithStreamCheck);
        `,
      }));
      builder.onLoad({ filter: /[\\/]forward[\\/]metadata\.js$/ }, () => ({
        contents: 'export default WidgetMetadata;', loader: 'js',
      }));
      builder.onResolve({ filter: /^(?:node:.*|fs|path|redis|node-fetch)$|(?:^|[\\/])(?:local-redis-util|bangumi-data-util|dan-any)\.js$/ }, args => {
        const name = args.path.startsWith('node:') ? args.path : args.path.split(/[\\/]/).pop();
        if (!(name in stubs)) throw new Error(`Unexpected native dependency: ${args.path}`);
        return { path: name, namespace: 'forward-stub' };
      });
      builder.onLoad({ filter: /.*/, namespace: 'forward-stub' }, args => ({ contents: stubs[args.path], loader: 'js' }));
      builder.onResolve({ filter: /^\.\/dictionary-data$/ }, args => {
        if (/[\\/]brotli[\\/]dec[\\/]dictionary\.js$/.test(args.importer)) {
          return { path: path.join(root, 'node_modules/brotli/dec/dictionary-browser.js') };
        }
      });
      builder.onLoad({ filter: /[\\/]forward[\\/]hongguo-catalog\.json$/ }, async args => {
        const catalog = JSON.parse(await readFile(args.path, 'utf8'));
        // Group IDs and titles separately for Brotli, preserving order and exact string IDs.
        const columns = Object.fromEntries(Object.entries(catalog).map(([key, titles]) =>
          [key, [Object.keys(titles), Object.values(titles)]]));
        const packed = brotliCompressSync(JSON.stringify(columns)).toString('base64');
        return { contents: packed, loader: 'text' };
      });
      // The widget uses the public web catalogue and danmaku API, independently
      // of the Android server's mobile client and its request signing code.
      builder.onLoad({ filter: /[\\/]sources[\\/]registry\.js$/ }, async args => {
        const text = await readFile(args.path, 'utf8');
        const contents = text
          .replace("import HongguoSource from './hongguo.js';", "import HongguoSource from '../../forward/hongguo.js';")
          .replace(/^  \{ key: 'hongguo',.*$/m, "$&\n  { key: 'hongguomanju', logName: '', factory: () => new HongguoSource('hongguomanju'), deps: [] },");
        if (!contents.includes('forward/hongguo.js') || !contents.includes("key: 'hongguomanju'")) {
          throw new Error('Hongguo registry adapter no longer matches core');
        }
        return { contents, loader: 'js', resolveDir: path.dirname(args.path) };
      });
      builder.onLoad({ filter: /[\\/]sources[\\/]aiyifan\.js$/ }, async args => {
        const text = await readFile(args.path, 'utf8');
        const signature = 'waitYearMap(promise, timeoutMs) {';
        // Optional website year enrichment must not break timerless hosts.
        const contents = text.replace(signature, signature + '\n    if (!globalThis.__LOGVAR_HAS_TIMERS__) { promise.catch(() => {}); return Promise.resolve(null); }');
        if (contents === text) throw new Error('Aiyifan year adapter no longer matches the core');
        return { contents, loader: 'js', resolveDir: path.dirname(args.path) };
      });
      builder.onLoad({ filter: /[\\/]sources[\\/]dandan\.js$/ }, async args => {
        // The optional TMDB task can reject after the original search already
        // returned. Consume that rejection within the Forward-only adapter.
        const text = await readFile(args.path, 'utf8');
        let contents = text.replace(/\}\)\(\);(\s*\/\/ 搜索结果预过滤)/,
          '})().catch(() => ({ success: false, source: "tmdb" }));$1');
        if (contents === text) throw new Error('Dandan fallback adapter no longer matches the core');
        // Search fallback/season expansion can revisit the same work. Keep
        // successful details only within this private callback runtime.
        contents += `
const widgetDandanDetails = new Map();
const originalDandanDetails = DandanSource.prototype.getEpisodes;
DandanSource.prototype.getEpisodes = async function(id, title) {
  const key = String(id);
  if (widgetDandanDetails.has(key)) return widgetDandanDetails.get(key);
  const result = await originalDandanDetails.call(this, id, title);
  if (result?.episodes?.length) {
    widgetDandanDetails.set(key, result);
    if (widgetDandanDetails.size > 16) widgetDandanDetails.delete(widgetDandanDetails.keys().next().value);
  }
  return result;
};
`;
        return { contents, loader: 'js', resolveDir: path.dirname(args.path) };
      });
      builder.onLoad({ filter: /[\\/]sources[\\/](?:tencent|mango|iqiyi|youku|bilibili)\.js$/ }, async args => {
        const text = await readFile(args.path, 'utf8');
        const start = text.indexOf('async getEpisodeDanmu(id)');
        const end = text.indexOf('async getEpisodeDanmuSegments(', start);
        if (start < 0 || end < 0) throw new Error('Full-episode adapter no longer matches core: ' + args.path);
        let method = text.slice(start, end)
          .replace(/const (results|settled) = await Promise\.allSettled\((promises|batch)\);/g,
            '$&\nif ($1.some(item => item.status === "rejected")) return [];')
          .replace('if (res.error?.bilibiliCode !== undefined) throw res.error;', 'throw res.error || new Error("弹幕分片未完成");');
        let contents = text.slice(0, start) + method + text.slice(end);
        if (path.basename(args.path) === 'bilibili.js') {
          const call = 'contents = parseDanmakuBase64(response.data);';
          if (!contents.includes(call)) throw new Error('Bilibili decoder adapter no longer matches core');
          contents = "import { decodeBilibiliSegment } from '../../forward/bilibili-v3.js';\n"
            + contents.replace(call, 'contents = await decodeBilibiliSegment(response.data);');
        }
        if (path.basename(args.path) === 'tencent.js') {
          method = adaptTencentMethod(method);
          contents = text.slice(0, start) + method + text.slice(end);
        }
        // IQIYI's segment helper swallowed transport/decode failures as empty
        // segments. Preserve legitimate 404/empty responses, reject failures.
        if (path.basename(args.path) === 'iqiyi.js') {
          const signature = 'async getEpisodeSegmentDanmu(segment)';
          const at = contents.indexOf(signature);
          const head = contents.slice(0, at), tail = contents.slice(at);
          const patched = tail.replace('return []; // 返回空数组而不是抛出错误，保持与getEpisodeDanmu一致的行为', 'throw error;');
          if (at < 0 || patched === tail) throw new Error('IQIYI segment adapter no longer matches core');
          contents = head + patched;
            // Native players may have no timers. Try one alternate official route
            // instead of entering the core's delayed retry loop in that host.
            const replaceIqiyi = (before, after) => {
              if (!contents.includes(before)) throw new Error('IQIYI retry adapter no longer matches core: ' + before);
              contents = contents.replace(before, after);
            };
            replaceIqiyi('const doSearch = async (bypassCache = false) => {', 'const doSearch = async (bypassCache = false, requestUrl = url) => {');
            replaceIqiyi('const resp = await httpGet(url, {', 'const resp = await httpGet(requestUrl, {');
            replaceIqiyi('const MAX_RETRIES = 2;', 'const MAX_RETRIES = globalThis.__LOGVAR_HAS_TIMERS__ ? 2 : 0;');
            replaceIqiyi('let data = await doSearch();', `let data = await doSearch();
      if (!globalThis.__LOGVAR_HAS_TIMERS__ && (!data || String(data.code) === "-1")) {
        log("info", "[iqiyi] 搜索主接口异常，无计时器环境改用备用接口一次");
        data = await doSearch(true, url.replace("https://mesh.if.iqiyi.com/", "https://www.iqiyi.com/prelw/"));
      }`);
            contents = contents.replaceAll('data.code === "-1"', 'String(data.code) === "-1"');
            replaceIqiyi('const MAX_EPISODE_RETRIES = 2;', 'const MAX_EPISODE_RETRIES = globalThis.__LOGVAR_HAS_TIMERS__ ? 2 : 0;');
            replaceIqiyi('const fetchEpisodeData = async (bypassCache = false) => {', 'const fetchEpisodeData = async (bypassCache = false, requestUrl = url) => {');
            // Scope to the base-info helper; other source requests keep their URL.
            const baseAt = contents.indexOf('async _fetchBaseInfoData(entityId)');
            const baseTail = contents.slice(baseAt);
            const basePatched = baseTail.replace('const resp = await httpGet(url, {', 'const resp = await httpGet(requestUrl, {');
            if (basePatched === baseTail) throw new Error('IQIYI base-info URL adapter no longer matches core');
            contents = contents.slice(0, baseAt) + basePatched;
            replaceIqiyi('let data = await fetchEpisodeData();', `let data = await fetchEpisodeData();
    if (!globalThis.__LOGVAR_HAS_TIMERS__ && (!data || data.status_code !== 0 || !data.data || !data.data.template)) {
      log("info", "[iqiyi] 分集主接口异常，无计时器环境改用备用接口一次");
      data = await fetchEpisodeData(true, url.replace("https://www.iqiyi.com/prelw/", "https://mesh.if.iqiyi.com/"));
    }`);
        }
        if (['tencent.js', 'iqiyi.js'].includes(path.basename(args.path))) {
          const body = contents.slice(contents.indexOf('async getEpisodeDanmu(id)'), contents.indexOf('async getEpisodeDanmuSegments(id)'));
          if (!body.includes('promises.push(') || !body.includes('await Promise.allSettled(promises);') ||
              !body.includes('results.some(item => item.status === "rejected")')) {
            throw new Error('Segment queue adapter no longer matches core: ' + args.path);
          }
          const queued = body.replace('promises.push(', 'promises.push(() => ')
            .replace('await Promise.allSettled(promises);', 'await settleWidgetSegments(promises);');
          contents = "import { settleWidgetSegments } from '../../forward/stages.js';\n" + contents.replace(body, () => queued);
        }
        if (contents === text) throw new Error('Segment completeness adapter no longer matches core: ' + args.path);
        return { contents, loader: 'js', resolveDir: path.dirname(args.path) };
      });
      builder.onLoad({ filter: /[\\/]apis[\\/]dandan-api\.js$/ }, async args => {
        const text = await readFile(args.path, 'utf8');
        const contents = text
          .replace('const isolatedDetailStore = new Map();', 'const isolatedDetailStore = markSearchDetails(new Map(), key);')
          .replace('const sourceSearchMap = {};', 'const sourceSearchMap = {}; const sourceStartedAt = {};')
          .replace('const args = meta.extraSearchArgs', 'sourceStartedAt[source] = Date.now(); if (reusable(source)) { sourceSearchMap[source] = Promise.resolve(); continue; } const args = meta.extraSearchArgs')
          .replace('resultData[source] = searchResult;', 'if (reuseSearch(source, isolatedAnimes, isolatedDetailStore)) return; resultData[source] = searchResult;')
          .replace('return { key: source, animes: isolatedAnimes', 'return { key: source, startedAt: sourceStartedAt[source], animes: isolatedAnimes')
          .replace('await collectSearchTasks(pipelineTasks, searchScope)', "await collectSourceResults(pipelineTasks).then(results => { searchScope.closed = true; return { results, partial: results.some(item => item.status === 'rejected') }; })");
        if (!contents.includes('await collectSourceResults(pipelineTasks)') || !contents.includes('reuseSearch(source,') || !contents.includes('reusable(source)')) throw new Error('Search stage adapter no longer matches core');
        return { contents: `import { markSearchDetails } from '../../forward/stages.js';
          import { collectSourceResults, reusable, reuseSearch } from '../../forward/search-recovery.js';\n` + contents,
          loader: 'js', resolveDir: path.dirname(args.path) };
      });
      builder.onLoad({ filter: /[\\/]cache-util\.js$/ }, async args => {
        const text = await readFile(args.path, 'utf8');
        const contents = text.replace('export function addAnime(anime, detailStore = null) {',
          'export function addAnime(anime, detailStore = null) {\n    if (!canWriteDetails(detailStore)) return false;');
        if (contents === text) throw new Error('Cache stage adapter no longer matches core');
        return { contents: `import { canWriteDetails } from ${JSON.stringify(path.join(root, 'forward/stages.js'))};\n` + contents,
          loader: 'js', resolveDir: path.dirname(args.path) };
      });
      builder.onLoad({ filter: /[\\/]http-util\.js$/ }, async args => {
        const text = await readFile(args.path, 'utf8');
        const contents = text
          .replace('export async function httpGet(', 'async function unusedNodeHttpGet(')
          .replace('export async function httpPost(', 'async function unusedNodeHttpPost(')
          .replace('export async function httpGetWithStreamCheck(', 'async function unusedNodeStreamGet(');
        const bridge = `import { widgetRequest, widgetGet, hostHttp } from ${JSON.stringify(path.join(root, 'forward/stages.js'))};
function normalizeHostResponse(response) {
  if (response && response.status === undefined && response.statusCode !== undefined) {
    response = { ...response, status: response.statusCode };
  }
  if (typeof response?.data === 'string') {
    try { return { ...response, data: JSON.parse(response.data) }; } catch (_) {}
  }
  return response;
}
export async function httpGet(url, options = {}) {
  return normalizeHostResponse(await widgetGet(url, options, JSON.stringify(['GET', url, options])));
}
export async function httpPost(url, body, options = {}) {
  return normalizeHostResponse(await widgetRequest(opts => hostHttp(url, opts, body), options));
}
export async function httpGetWithStreamCheck(url, options = {}, check) {
  const response = await httpGet(url, options);
  const text = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
  if (check && !check(text.slice(0, Number(options.sniffLimit) || 32768))) return null;
  return response.data;
}
`;
        return { contents: bridge + contents, loader: 'js', resolveDir: path.dirname(args.path) };
      });
    },
  }],
});

const externals = Object.values(result.metafile.outputs).flatMap(output => output.imports);
if (process.argv.includes('--sizes')) {
  console.table(Object.entries(Object.values(result.metafile.outputs)[0].inputs)
    .map(([name, info]) => ({ name, bytes: info.bytesInOutput }))
    .sort((a, b) => b.bytes - a.bytes).slice(0, 18));
}
if (externals.length) throw new Error(`Bundle has runtime imports: ${JSON.stringify(externals)}`);
const banner = `var WidgetMetadata = ${JSON.stringify(metadata, null, 2)};\n// SPDX-License-Identifier: AGPL-3.0-only\n// Core based on huangxd-/danmu_api; adapted by maoxiaoc.\n`;
// Each callback gets a private core. Detached host HTTP responses can only
// touch that old core, never a new search's mutable globals or source instances.
const footer = `
var currentLogvar = createLogvarRuntime();
var LogvarForward = {};
for (const key of Object.keys(currentLogvar)) {
  LogvarForward[key] = (...args) => currentLogvar[key](...args);
}
var logvarPending = Promise.resolve();
var logvarInflight = new Map();
var dandanSession = {};
var reportKey = 'logvar.danmu.trace.120.recovery';
async function readReport() {
  try { return JSON.parse(await Widget.storage.get(reportKey) || '[]'); } catch (_) { return []; }
}
async function playbackReport() {
  const rows = await readReport();
  const description = rows.length ? rows.join(' | ') : '暂无调用记录';
  for (const row of rows) console.log('[LogVar诊断] ' + row);
  return [{description, id:'report', type:'url', title:'最近弹幕调用记录'}];
}
async function tracePlayback(name, params, state) {
  try {
    if (name === 'clearDanmuCache') return await Widget.storage.set(reportKey, '[]');
    const rows = await readReport();
    const safe = value => /[:/?=&]/.test(String(value)) ? '…' : String(value || '').slice(0,40);
    const input = name === 'searchDanmu' && state === '开始' ? ['标题', params.title, '剧名', params.seriesName, '季',params.season,'集',params.episode,'搜索词',currentLogvar.danmuSearchTitle(params),'TMDB',params.tmdbId].map(safe).join(' ') : '';
    rows.push([new Date().toISOString().slice(11,19)+'Z',name,input,state].join(' '));
    await Widget.storage.set(reportKey,JSON.stringify(rows.slice(-12)));
  } catch (_) {}
}
function logvarCallback(name, params) {
  const key = JSON.stringify([name, Object.entries(params || {}).sort(([a], [b]) => a.localeCompare(b))]);
  if (logvarInflight.has(key)) return logvarInflight.get(key);
  const queuedAt = Date.now();
  const task = logvarPending.then(async () => {
    const startedAt = Date.now();
    console.log('[LogVar耗时] ' + JSON.stringify({ phase: 'callback-start', callback: name, queueMs: startedAt - queuedAt }));
    currentLogvar = createLogvarRuntime();
    currentLogvar.attachDandanSession(dandanSession);
    try {
      if (name === 'checkDandanLogin' || name === 'logoutDandan') return await currentLogvar[name](params);
      if (name === 'checkDanmuSources') {
        const message = await currentLogvar.checkDanmuSources(params);
        await tracePlayback(name, {}, currentLogvar.probeReport);
        return message;
      }
      const trace = (params?.commentId ?? params?.animeId) !== '__empty__';
      if (trace) await tracePlayback(name, params || {}, '开始');
      const value = await currentLogvar[name](params);
      const summary = value?.animes ? '首项 '+String(value.animes[0]?.animeTitle || '').replace(/https?:[^ ]+/g,'…').slice(0,65)
        : '数量 '+(value?.count ?? value?.length ?? 0);
      if (trace) await tracePlayback(name, {}, summary+' '+currentLogvar.recoveryNotice+' '+currentLogvar.preparedNotice+' '+currentLogvar.dandanReport()+' '+(Date.now()-startedAt)+'ms');
      console.log('[LogVar耗时] ' + JSON.stringify({ phase: 'callback-return', callback: name,
        elapsedMs: Date.now() - startedAt, shape: value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value,
        count: value?.count ?? value?.animes?.length ?? (Array.isArray(value) ? value.length : null) }));
      return value;
    } catch (error) {
      const reason = String(error?.message || '').replace(/https?:[^ ]+/gi,'[URL]').split(/cookie|token|authorization|password/i)[0].slice(0,100);
      await tracePlayback(name, {}, '异常 '+error?.name+' '+reason+' '+(Date.now()-startedAt)+'ms');
      console.log('[LogVar耗时] ' + JSON.stringify({ phase: 'callback-error', callback: name, elapsedMs: Date.now() - startedAt }));
      throw error;
    }
  });
  logvarInflight.set(key, task);
  const remove = () => logvarInflight.delete(key);
  task.then(remove, remove);
  logvarPending = task.catch(() => {});
  return task;
}
function searchDanmu(params) { return logvarCallback('searchDanmu', params); }
function getDetailById(params) { return logvarCallback('getDetailById', params); }
function getCommentsById(params) { return logvarCallback('getCommentsById', params); }
function clearDanmuCache(params) { return logvarCallback('clearDanmuCache', params); }
async function clearDanmuCacheAction(params) {
  if (params?.callbackUrl) return {message:'请在模块操作中清理缓存'};
  try {
    await clearDanmuCache({});
    return {message:'弹幕缓存已清理'};
  } catch {
    return showLogvarResult('清理弹幕缓存', '弹幕缓存清理失败，请重试');
  }
}
async function checkDanmuSources(params) {
  if (params?.callbackUrl) return {message:'请在模块操作中检测弹幕源'};
  let message;
  try { message = await logvarCallback('checkDanmuSources', params || {}); }
  catch { message = '弹幕源检测未完成，请重试'; }
  return showLogvarResult('弹幕源检测', message);
}
async function showLogvarResult(title, message) {
  if (typeof Widget.alert === 'function') {
    try {
      await Widget.alert({title,message,confirmText:'确定'});
      return {};
    } catch {}
  }
  return {message:message.replace(/^✅ /,'')};
}
function checkDandanLogin(params) { return logvarCallback('checkDandanLogin', params); }
function logoutDandan(params) { return logvarCallback('logoutDandan', params); }
async function dandanLoginReport(params) {
  const {message} = await checkDandanLogin(params);
  return [{id:'dandanStatus',type:'url',title:'弹弹play 登录状态',description:message}];
}
`;
const compact = async source => readableForTests ? source : (await transform(source, {
  target: 'es2020', charset: 'utf8', minify: true,
})).code;
const output = (banner + await compact(runtime) + '\nfunction createLogvarRuntime() {\n' + result.outputFiles[0].text + '\nreturn LogvarForward;\n}\n' + await compact(footer)).replace(/[ \t]+$/gm, '');
const filename = `logvar-${metadata.version}.js`;
new vm.Script(output, { filename });
if (readableForTests) {
  process.stdout.write(output);
} else {
  await mkdir(path.join(root, 'dist'), { recursive: true });
  await writeFile(path.join(root, 'dist', filename), output);
  console.log(`Built server/dist/${filename} (${(Buffer.byteLength(output) / 1024).toFixed(0)} KiB), no runtime imports.`);
}
