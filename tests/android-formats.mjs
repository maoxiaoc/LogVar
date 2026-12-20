import test from 'node:test';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
process.env.LOGVAR_ANDROID = '1';
const root = process.env.LOGVAR_TEST_RUNTIME || '../app/src/main/assets/nodejs-project/danmu_api/';

test('All Android output formats keep the requested episode and work on Node 18', async () => {
  const {danAnyFormats} = await import(root+'utils/dan-any.js');
  const {formatDanmuResponse} = await import(root+'utils/danmu-util.js');
  const {simplized, traditionalized} = await import(root+'utils/zh-util.js');
  assert.equal(simplized('電視劇'),'电视剧');
  assert.equal(traditionalized('电视剧'),'電視劇');
  assert.equal(danAnyFormats.length,8);
  for (const format of ['json','xml',...danAnyFormats]) {
    const data = {count:1,comments:[{p:'1.5,1,16777215,[qq]',m:'hello-'+format}]};
    const response=await formatDanmuResponse(data,format);
    assert.equal(response.status,200,format);
    const body=Buffer.from(await response.arrayBuffer()).toString();
    assert.ok(body.includes('hello-'+format),format);
    if (danAnyFormats.includes(format) && format !== 'ddplay.json') {
      assert.notEqual(body,JSON.stringify(data),format + ' silently fell back to JSON');
    }
    if (format === 'bili.xml') assert.match(body,/<d p=/);
    if (format === 'danuni.binpb') assert.ok(!body.startsWith('{'));
  }
});

test('Runtime packages and optional local cache modules load from the Android tree',async()=>{
  const resolve=createRequire(new URL(root+'server.js',import.meta.url)).resolve;
  await import(root+'utils/local-redis-util.js');
  for (const pkg of ['node-fetch','chokidar','pako','redis','brotli','https-proxy-agent']) {
    await import(pathToFileURL(resolve(pkg)).href);
  }
});
