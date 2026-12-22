import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

process.env.LOGVAR_ANDROID='1';
const root=process.env.LOGVAR_TEST_RUNTIME || '../app/src/main/assets/nodejs-project/danmu_api/';
const cwd=process.cwd(), dir=mkdtempSync(join(tmpdir(),'logvar14-'));
process.chdir(dir);
mkdirSync('.cache');
test.after(()=>{process.chdir(cwd);rmSync(dir,{recursive:true,force:true});});
const {Globals,globals}=await import(root+'configs/globals.js');
const {groupDanmusByMinute}=await import(root+'utils/danmu-util.js');
const {getSourceByKey}=await import(root+'sources/registry.js');
const {getBangumi,searchEpisodes,matchAnime,extractTitleSeasonEpisode,preferredSourceForTitle}=await import(root+'apis/dandan-api.js');
const {addAnime}=await import(root+'utils/cache-util.js');
const {alignSourceTimelines,dubTrack}=await import(root+'utils/merge-util.js');
const {handleRequest}=await import(root+'worker.js');
const env={SOURCE_ORDER:'renren',PLATFORM_ORDER:'renren',LOG_LEVEL:'error',TITLE_TO_CHINESE:'false',USE_BANGUMI_DATA:'false'};
const init=()=>{Globals.init(env);globals.searchCache.clear();globals.commentCache.clear()};
const url=new URL('http://localhost/api/v2/match');
const match=async(fileName,extra={})=>(await matchAnime(url,new Request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fileName,type:'tv',...extra})}),'127.0.0.1')).json();
function stub(t,title,episodes,id) {
  init();
  const src=getSourceByKey('renren');
  t.mock.method(src,'search',async()=>[{animeId:id,bangumiId:'sample'+id,source:'renren',animeTitle:title+'(2026)【动画】from renren',episodeCount:episodes.length}]);
  t.mock.method(src,'handleAnimes',async(rows,query,output,store)=>{
    for(const row of rows){
      addAnime({...row,links:episodes.map((s,i)=>({title:'【renren】 '+s,url:'renren:demo'+id+i}))},store);
      output.push(row);
    }
  });
}
test('missing episode is never replaced with next or last episode',async t=>{
  stub(t,'样本甲',['第1集','第3集'],904101);
  for(const n of [1,2,3]){
    const r=await(await searchEpisodes(new URL('http://localhost/api/v2/search/episodes?anime=样本甲&episode='+n))).json();
    assert.deepEqual(r.animes.flatMap(row=>row.episodes.map(ep=>ep.episodeTitle)),n===2?[]:['【renren】 第'+n+'集']);
    const m=await match('样本甲.S01E0'+n+'.mkv');
    assert.equal(m.isMatched,n!==2);
    if(n!==2)assert.equal(m.matches[0].episodeTitle,'【renren】 第'+n+'集');
  }
  const detail=await (await getBangumi('/bangumi/sample904101')).json();
  assert.deepEqual(detail.bangumi.episodes.map(ep=>Number(ep.episodeNumber)),[1,3]);
  assert.equal((await match('样本甲.S00E01.mkv')).isMatched,false);
  assert.equal((await match('样本甲',{season:0,episode:1})).isMatched,false);
});
test('special episodes require matching series and explicit markers',async t=>{
  stub(t,'样本乙',['第1集','特别篇 第1集'],904102);
  for(const [s,label] of [['0','特别篇 第1集'],['1','第1集']]){
    const r=await (await searchEpisodes(new URL('http://localhost/api/v2/search/episodes?anime=样本乙&episode=1&season='+s))).json();
    assert.deepEqual(r.animes.flatMap(row=>row.episodes.map(ep=>ep.episodeTitle)),['【renren】 '+label]);
  }
  const m=await match('样本乙.S00E01.mkv');
  assert.equal(m.matches[0]?.episodeTitle,'【renren】 特别篇 第1集');
  assert.equal((await match('样本乙.S00E02.mkv')).isMatched,false);
  assert.equal((await match('样本.S00E01.mkv')).isMatched,false);
});
test('Emby naming retains year for exact matching and recognizes unambiguous sequels',async t=>{
  stub(t,'样本丙第二季',['第1集','第2集'],904103);
  const filename='样本丙 (2024) - S02E02 - 标题.mkv';
  assert.deepEqual(await extractTitleSeasonEpisode(filename),{title:'样本丙',year:2024,season:2,episode:2});
  assert.equal((await match(filename)).matches[0]?.episodeTitle,'【renren】 第2集');
});
test('per-title preference is scoped to active sources and exact names',()=>{
  const prefs={...env,LOGVAR_TITLE_SOURCES:encodeURIComponent('示例 A&B')+'=renren'};
  Globals.init(prefs);
  assert.equal(preferredSourceForTitle('示例 A&B 第二季'),'renren');
  assert.equal(preferredSourceForTitle('示例 A&B 续篇'),null);
  Globals.init({...prefs,SOURCE_ORDER:'dandan'});
  assert.equal(preferredSourceForTitle('示例 A&B'),null);
});
test('per-title choice falls back only when the requested episode is absent',async t=>{
  stub(t,'样本丁',['第1集','第2集'],904104);
  Globals.init({...env,SOURCE_ORDER:'renren,dandan',PLATFORM_ORDER:'renren,dandan',LOGVAR_TITLE_SOURCES:encodeURIComponent('样本丁')+'=dandan'});
  const src=getSourceByKey('dandan');
  t.mock.method(src,'search',async()=>[{animeId:904105,bangumiId:'sample904105',source:'dandan',animeTitle:'样本丁(2026)【动画】from dandan',episodeCount:2}]);
  t.mock.method(src,'handleAnimes',async(rows,query,output,store)=>{
    for(const row of rows){
      addAnime({...row,links:[1,3].map(i=>({title:'【dandan】 第'+i+'集',url:'dandan:demo904105'+i}))},store);
      output.push(row);
    }
  });
  assert.equal((await match('样本丁.S01E01.mkv')).matches[0]?.episodeTitle,'【dandan】 第1集');
  assert.equal((await match('样本丁.S01E02.mkv')).matches[0]?.episodeTitle,'【renren】 第2集');
});
test('timeline adjustment does not modify the shared request, 10ms grouping has a fixed anchor',()=>{
  init();
  const item=(n,source='qq')=>({p:n+',1,16777215,['+source+']',m:'同一句'});
  const shared=[item(15)],result=[[item(10,'dandan')],shared];
  alignSourceTimelines(result,['dandan','tencent'],['a','b']);
  assert.equal(parseFloat(result[1][0].p),10);
  assert.equal(parseFloat(shared[0].p),15);
  const rows=[item(251.26),item(251.25,'dandan'),item(251.27,'bilibili')];
  const grouped=groupDanmusByMinute(rows,0,true);
  assert.equal(grouped.length,2);
  assert.match(grouped[0].p,/dandan＆qq/);
  assert.equal(groupDanmusByMinute(rows,0,false).length,3);
  assert.equal(parseFloat(rows[0].p),251.26);
  assert.notEqual(dubTrack('动画（粤语版）'),dubTrack('动画（国语版）'));
});
test('platform sequence wins over array position and segment downloads are bounded',async t=>{
  init();
  const out=getSourceByKey('youku')._processAndFormatEpisodes([{seq:1,title:'开篇'},{seq:3,title:'第2集 续篇'}],'tv');
  assert.equal(out[1].episodeIndex,3);
  assert.match(out[1].title,/第3集/);
  const q=getSourceByKey('iqiyi');let active=0,peak=0;
  t.mock.method(q,'getEpisodeDanmuSegments',async()=>({segmentList:Array.from({length:120},(_,i)=>i)}));
  t.mock.method(q,'getEpisodeSegmentDanmu',async i=>{
    active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,2));active--;
    if(i===17)throw Error('failed segment');
    return [i];
  });
  const all=await q.getEpisodeDanmu('https://www.iqiyi.com/v_123.html');
  assert.equal(peak,12);assert.equal(all.length,119);assert.equal(all[17],18);
});
test('player and admin permissions remain separate for cache management',async()=>{
  const conf={...env,TOKEN:'demo-player',ADMIN_TOKEN:'demo-manager'};
  const request=(path,opts)=>handleRequest(new Request('http://localhost/'+path,opts),conf,'cloudflare','127.0.0.1');
  const results=await Promise.all(['demo-player','demo-manager'].map(key=>request(key+'/api/cache/stats')));
  assert.deepEqual(results.map(r=>r.status),[403,200]);
  assert.equal((await request('demo-player/api/v2/segmentcomment',{method:'POST',body:'bad'})).status,400);
});

test('public links accept public IPv4 and IPv6 and refuse local addresses',async()=>{
  const {publicUrl}=await import(root+'utils/player-address.js');
  for(const url of ['https://example.org','https://8.8.8.8','https://[2606:4700:4700::1111]']) assert.ok(publicUrl(url),url);
  for(const url of ['file:///example','http://localhost','http://127.0.0.1','http://[::1]','http://[::ffff:127.0.0.1]','http://192.168.1.1','http://10.2.3.4']) assert.equal(publicUrl(url),false,url);
  const bad=await handleRequest(new Request('http://localhost/api/v2/comment?url=http://localhost'),env,'cloudflare','127.0.0.1');
  assert.equal(bad.status,400);
});

test('Red Fruit supplemental search only accepts identified tracks, seasons and complete IDs',async()=>{
  const {publicSeries}=await import(root+'sources/hongguo-web.js');
  const rows=['漫剧','短剧','','漫剧'].map((label,index)=>({video_data:{category_name:label,
    series_id:'700000000000000000'+index,series_name:index===3?'样本第一季':'样本第二季'}}));
  assert.deepEqual(publicSeries({searchList:rows},'样本','hongguomanju',2),['7000000000000000000']);
  assert.deepEqual(publicSeries(rows,'样本','hongguo',2),['7000000000000000001']);
});
