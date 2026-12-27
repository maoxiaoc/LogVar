import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const cwd=process.cwd();
const base=process.env.LOGVAR_TEST_RUNTIME
  ? new URL(process.env.LOGVAR_TEST_RUNTIME,import.meta.url)
  : pathToFileURL(join(cwd,'app/src/main/assets/nodejs-project/danmu_api')+'/');
const tmp=mkdtempSync(join(tmpdir(),'logvar-merge-check-'));
process.chdir(tmp);
mkdirSync('.cache');
process.env.LOGVAR_ANDROID='1';
test.after(()=>{process.chdir(cwd);rmSync(tmp,{recursive:true,force:true});});
const mod=n=>import(new URL(n,base));
const {Globals,globals}=await mod('configs/globals.js');
const {getSourceByKey}=await mod('sources/registry.js');
const {findSecondaryMatches}=await mod('utils/merge-util.js');
const {addAnime}=await mod('utils/cache-util.js');
const {searchAnime,getBangumi,getComment}=await mod('apis/dandan-api.js');
Globals.init({SOURCE_ORDER:'renren,hanjutv,youku',PLATFORM_ORDER:'renren,hanjutv,youku',MERGE_SOURCE_PAIRS:'renren&hanjutv&youku',LOG_LEVEL:'error',USE_BANGUMI_DATA:'false',TITLE_TO_CHINESE:'false',SEARCH_CACHE_MINUTES:'10',COMMENT_CACHE_MINUTES:'30',COMMENT_CACHE_MIN_COUNT:'0'});
let id=723000;
const make=(name,type,source,count,code)=> {
 const animeId=++id;
 return {animeId,bangumiId:'fixture'+animeId,animeTitle:name+'(2026)【'+type+'】from '+source,type:'tv',typeDescription:type,source,episodeCount:count,startDate:'2026-01-01',links:Array.from({length:count},(_,i)=>({title:'【'+source+'】 第'+(i+1)+'集',url:source+':'+code+(i+1)}))};
};
const query='天赋';
const main=make(query,'韩剧','renren',7,'tv');
const alt=make(query,'韩剧','hanjutv',7,'hj');
const others=['天赋无限','迷络天赋','至强天赋','绝世天赋','天赋'].map(n=>make(n,'动漫','youku',65,n));
test('merge rejects similar short names and same-year type conflicts',()=>{
  const sameKind = make('天赋', '韩剧', 'youku', 7, 'same');
  const similarDrama = make('绝世天赋', '韩剧', 'youku', 7, 'different');
  for (const primary of [main, alt]) {
    const matches = findSecondaryMatches(primary, [...others, sameKind, similarDrama], new Set(), ['youku']);
    assert.deepEqual(matches.map(row => row.animeId), [sameKind.animeId]);
  }
});
let calls={};
function setSource(key,factory){
 const source=getSourceByKey(key);
 source.search=async()=>{ calls[key]=(calls[key]||0)+1;return factory(); };
 source.handleAnimes=async (rows,_q,output,store)=>{
   for(const entry of rows) {
    const row=structuredClone(entry);
    addAnime(row,store);
    output.push(row);
   }
 };
}
test('search retries failed sources and reuses successful sources',async()=>{
  calls = {};
  const {httpGet}=await mod('utils/http-util.js');
  const {createServer}=await import('node:http');
  const server=createServer((req,res)=>{res.writeHead(searchIssue?503:200, {connection:'close'});res.end();});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let searchIssue=true;
  try {
    setSource('renren',()=>[main]);
    setSource('hanjutv',async()=>{
      try { await httpGet('http://127.0.0.1:'+server.address().port);return [alt]; }
      catch { return []; }
    });
    setSource('youku',()=>others);
    const doSearch=async()=> {
     const r=await(await searchAnime(new URL('http://localhost/api/v2/search/anime?keyword='+encodeURIComponent(query)))).json();
     const row=r.animes.find(x=>x.animeTitle.startsWith(query+'('));
     const detail=row?(await(await getBangumi('/api/v2/bangumi/'+row.animeId)).json()).bangumi:null;
     return {rows:r.animes.map(x=>[x.animeTitle,x.episodeCount]),firstEpisodes:detail?.episodes.length,calls:{...calls}};
    };
    const first=await doSearch();
    assert.deepEqual(first.rows[0],['天赋(2026)【韩剧】from renren',7]);
    searchIssue=false;
    const recovered=await doSearch();
    assert.deepEqual(recovered.rows[0],['天赋(2026)【韩剧】from renren&hanjutv',7]);
    assert.equal(recovered.firstEpisodes,7);
    assert.deepEqual(recovered.calls,{renren:1,hanjutv:2,youku:1});
  } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('merged playback recovers a failed download without fetching successful sources again',async()=>{
  const mix=make('合并错误样本','韩剧','renren',1,'mix');
  mix.links[0].url='renren:fixtureRenren$$$hanjutv:fixtureHanju';
  addAnime(mix);
  const episodeId=(await (await getBangumi('/api/v2/bangumi/'+mix.animeId)).json()).bangumi.episodes[0].episodeId;
  let fail=true,renrenGet=0,hanjuGet=0;
  const renren=getSourceByKey('renren'),hanju=getSourceByKey('hanjutv');
  const comment=(time,m)=>[{p:time+',1,25,16777215,0,0,0,0',m}];
  renren.getEpisodeDanmu=async()=>{renrenGet++;return comment(1,'人人结果')};
  hanju.getEpisodeDanmu=async()=>{hanjuGet++;if(fail)throw Error('simulated comment failure');return comment(4,'韩剧 TV 恢复')};
  renren.formatComments=hanju.formatComments=rows=>rows;
  const load=async()=> (await(await getComment('/api/v2/comment/'+episodeId,'json',false,'127.0.0.1')).json()).comments.map(x=>x.m);
  assert.deepEqual(await load(),['人人结果']);
  fail=false;
  assert.deepEqual(await load(),['人人结果','韩剧 TV 恢复']);
  assert.equal(renrenGet,1);
  assert.equal(hanjuGet,2);
});

test('legitimate empty results expire and cache clear forces the next download', async t => {
  globals.commentCache.clear();
  const mix = make('短期缓存样本', '韩剧', 'renren', 1, 'empty');
  mix.links[0].url = 'renren:fixtureEmptyRenren$$$hanjutv:fixtureEmptyHanju';
  addAnime(mix);
  const details = await (await getBangumi('/api/v2/bangumi/' + mix.animeId)).json();
  const path = '/api/v2/comment/' + details.bangumi.episodes[0].episodeId;
  const fetch = async () => (await (await getComment(path, 'json', false, '127.0.0.1')).json()).count;
  const renren = getSourceByKey('renren'), hanju = getSourceByKey('hanjutv');
  let good = 0, empty = 0;
  t.mock.method(renren, 'getEpisodeDanmu', async () => {
    good++;
    return [{ p: '1,1,25,16777215,0,0,0,0', m: '已有弹幕' }];
  });
  t.mock.method(hanju, 'getEpisodeDanmu', async () => {
    empty++;
    return empty === 1 ? [] : [{ p: '3,1,25,16777215,0,0,0,0', m: '后来新增的弹幕' }];
  });
  assert.equal(await fetch(), 1);
  assert.equal(await fetch(), 1);
  assert.deepEqual([good, empty], [1, 1]);
  const now = Date.now();
  const date = t.mock.method(Date, 'now', () => now + 61000);
  try {
    assert.equal(await fetch(), 2);
    assert.deepEqual([good, empty], [1, 2]);
  } finally { date.mock.restore(); }
  globals.commentCache.clear();
  assert.equal(await fetch(), 2);
  assert.deepEqual([good, empty], [2, 3]);
});
