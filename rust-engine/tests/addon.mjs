// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
process.env.LOGVAR_ANDROID='1';
const root='../../app/src/main/assets/nodejs-project/danmu_api/';
const {default:load}=await import(root+'utils/rust-runtime.cjs');
const {Globals}=await import(root+'configs/globals.js');
const {convertToDanmakuJson}=await import(root+'utils/danmu-util.js');
const {alignSourceTimelines}=await import(root+'utils/merge-util.js');
const {danmuSearchTitle}=await import(root+'utils/playback-title.js');
const real=load(resolve(process.argv[2]));
assert.equal(typeof real,'function','Rust add-on was not loaded');
assert.equal(load(resolve('target/nonexistent')),undefined);
assert.equal(real({op:'bad'}),undefined);
assert.equal(real({op:'bad',data:'a'.repeat(4194305)}),undefined);
let completed=0;
const traced=request=>{
  const answer=real(request);
  assert.notEqual(answer,undefined,request.op);
  completed++;
  return answer;
};
const fixture=name=>JSON.parse(readFileSync(new URL(name,import.meta.url)));
const init=options=>Globals.init({LOG_LEVEL:'error',TITLE_TO_CHINESE:'false',USE_BANGUMI_DATA:'false',...options});
for (const {input,platform,env,expected} of fixture('pipeline.json')) {
  init(env);
  const before=completed;
  globalThis.logvarRust=traced;
  const rows=convertToDanmakuJson(input,platform);
  assert.deepEqual(JSON.parse(JSON.stringify(rows)),expected);
  assert.equal(completed-before,env.BLOCKED_WORDS?.includes('/')?0:1);
}
for (const {base,input,expected} of fixture('reference.json').alignment) {
  const before=completed;
  const rows=alignSourceTimelines([base,input],['dandan','tencent'],['a','b'])[1];
  assert.deepEqual(rows,expected);
  assert.equal(completed-before,base.length?1:0);
}
const titles=[
  {title:'名称 （2022） 第12集 — 详情',type:'tv'},
  {title:'第3话',seriesName:'剧集 (2024)',episode:3},
  {title:'电影 (2024)',type:'movie',seriesName:'其他'},
  {title:'https://example.org/a',episodeName:'第2集',seriesName:'错误'},
  {title:'12345678901234567890',episode:1,seriesName:'错误'},
  {seriesName:'无标题'}, {title:'本片 第 3 话：片名',episodeNumber:'3'},
  {title:'电影 (2023)'}, {title:' (2024) ',type:'tv'},{}
];
for (const data of titles){
  globalThis.logvarRust=undefined;
  const expected=danmuSearchTitle(data);
  const before=completed;
  globalThis.logvarRust=traced;
  assert.equal(danmuSearchTitle(data),expected);
  assert.equal(completed-before,1);
}
init({DANMU_SIMPLIFIED_TRADITIONAL:'simplified'});
const before=completed;
assert.equal(convertToDanmakuJson([{p:'1,1,1',m:'電視劇'}],'qq')[0].m,'电视剧');
assert.equal(completed,before);
console.log(completed+' native calls matched embedded JS; missing library and JS-only cases verified');
