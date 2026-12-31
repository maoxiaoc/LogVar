import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.LOGVAR_ANDROID = '1';
const runtime = process.env.LOGVAR_TEST_RUNTIME || '../app/src/main/assets/nodejs-project/danmu_api/';
const { getSourceByKey } = await import(runtime + 'sources/registry.js');
const { httpGet } = await import(runtime + 'utils/http-util.js');
const { handleRequest } = await import(runtime + 'worker.js');
const dandan = getSourceByKey('dandan');
const config = { SOURCE_ORDER: 'renren', USE_BANGUMI_DATA: 'false', RATE_LIMIT_MAX_REQUESTS: '0', LOG_LEVEL: 'error' };
const request = async (path, params) => {
  const url = new URL(path, 'http://127.0.0.1:9321');
  url.searchParams.set('checkSource', 'dandan');
  for (const [key, value] of Object.entries(params || {})) url.searchParams.set(key, value);
  const response = await handleRequest(new Request(url), config, 'node', '127.0.0.1');
  assert.equal(response.status, 200);
  return response.json();
};

test('source detection distinguishes failed requests, empty results and a valid episode', async t => {
  const originalDir = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'logvar-source-test-'));
  process.chdir(dir);
  let fail = true;
  const server = createServer((req, res) => {
    res.writeHead(fail ? 503 : 200, { connection: 'close' });
    res.end('{}');
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    async function requestFixture() {
      try { await httpGet('http://127.0.0.1:' + server.address().port); }
      catch { return false; } // Mirrors an adapter returning [] after a failed request.
      return true;
    }
    const keyword = '检测作品';
    const search = () => request('/api/v2/search/anime', { keyword });
    let hasResult = false, hasDetail = false;
    t.mock.method(dandan, 'search', async () => await requestFixture() && hasResult
      ? [{ animeId: 123001, animeTitle: keyword, type: 'tvseries', typeDescription: 'TV动画' }]
      : []);
    t.mock.method(dandan, 'getEpisodes', async () => ({
      episodes: hasDetail ? [{ episodeId: 123001001, episodeNumber: 1, episodeTitle: '第1集' }] : [],
    }));

    assert.equal((await search()).sourceCheckStatus, 'request_failed');
    fail = false;
    assert.equal((await search()).sourceCheckStatus, 'no_results');
    hasResult = true;
    assert.equal((await search()).sourceCheckStatus, 'no_episodes');
    hasDetail = true;
    const found = await search();
    assert.equal(found.animes[0].animeId, 123001);
    assert.equal(found.sourceCheckStatus, undefined);
    const details = await request('/api/v2/bangumi/123001');
    const id = details.bangumi.episodes[0].episodeId;
    const comments = () => request('/api/v2/comment/' + id, { format: 'json' });
    let hasComments = false;
    t.mock.method(dandan, 'getEpisodeDanmu', async () => await requestFixture() && hasComments
      ? [{ p: '1,1,16777215', m: '测试弹幕' }] : []);
    fail = true;
    assert.equal((await comments()).sourceCheckStatus, 'request_failed');
    fail = false;
    assert.deepEqual(await comments(), { count: 0, comments: [] });
    hasComments = true;
    assert.equal((await comments()).count, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
    process.chdir(originalDir);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('official direct requests sign the API path and keep credentials out of the URL', async () => {
  const { officialRequest } = await import(runtime + 'utils/dandan-transport.js');
  const sample = { appId: 'fixture-app', appSecret: 'fixture-secret' };
  const query = '/v2/search/anime?keyword=' + encodeURIComponent('词&测试');
  const { url, headers } = officialRequest(query, sample, 1735660800);
  assert.equal(new URL(url).origin, 'https://api.dandanplay.net');
  assert.equal(new URL(url).searchParams.get('keyword'), '词&测试');
  assert.equal(headers['X-AppId'], sample.appId);
  assert.equal(headers['X-Timestamp'], '1735660800');
  assert.equal(headers['X-Signature'], 'LdntVnD57rVR3gmQdZ3U/kbjDDzQkUTdcODrt7AFX04=');
  assert.ok(!url.includes(sample.appSecret));
  assert.throws(() => officialRequest('//outside.example/', sample, 1735660800));
  for (const path of ['/v2/bangumi/123', '/v2/comment/123?withRelated=true', '/v2/search/episodes?anime=fixture']) {
    assert.equal(new URL(officialRequest(path, sample).url).pathname, '/api' + path.split('?')[0]);
  }
});


test('NipaPlay uses one authenticated route for search, details and downloads', async () => {
  const { requestNipa } = await import(runtime + 'utils/dandan-transport.js');
  const calls = [];
  const origin = 'https://nipaplay.aimes-soft.com';
  const token = 'fixture.account.token';
  const get = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/comment/')) return {
      status: 302, headers: { location: 'https://cdn.example.org/comments?fixture=1' },
    };
    return { status: 200, data: url.includes('cdn.example.org') ? { comments: [{ m: 'hello' }] } : {} };
  };
  await requestNipa('/v2/search/anime?keyword=' + encodeURIComponent('博人传'), token, {}, get);
  await requestNipa('/v2/bangumi/12661', token, {}, get);
  const result = await requestNipa('/v2/comment/126610001', token, {}, get);
  assert.equal(result.data.comments.length, 1);
  for (const call of calls.slice(0, 3)) {
    assert.equal(new URL(call.url).origin, origin);
    assert.ok(new URL(call.url).pathname.startsWith('/dandanplay/api/v2/'));
    assert.equal(call.options.headers.Authorization, 'Bearer ' + token);
    assert.equal(call.options.allow_redirects, false);
  }
  assert.equal(calls[3].options.headers.Authorization, undefined);
  assert.equal(calls[3].options.allow_redirects, false);
  await assert.rejects(() => requestNipa('/v2/comment/126610001', token, {}, async () => ({
    status: 302, headers: { location: 'http://cdn.example.org/cleartext' },
  })), /地址无效/);
  await assert.rejects(() => requestNipa('/v2/login/renew', token, {}, get), /路径/);
});
