import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.LOGVAR_ANDROID = '1';
const root = process.env.LOGVAR_TEST_RUNTIME || '../app/src/main/assets/nodejs-project/danmu_api/';
const sandbox = mkdtempSync(join(tmpdir(),'logvar-tests-'));
const originalDir = process.cwd();
process.chdir(sandbox);
mkdirSync('.cache');
test.after(() => {
  process.chdir(originalDir);
  rmSync(sandbox,{recursive:true,force:true});
});
const { handleRequest } = await import(root + 'worker.js');
const { globals, Globals } = await import(root + 'configs/globals.js');
const { getSourceByKey } = await import(root + 'sources/registry.js');
const { getComment, getBangumi } = await import(root + 'apis/dandan-api.js');
const { addAnime } = await import(root + 'utils/cache-util.js');
const { danmuSearchTitle } = await import(root + 'utils/playback-title.js');
const { report, safeTitle, recordPlayback, trace } = await import(root + 'utils/playback.js');
const env = { SOURCE_ORDER:'hg,hgmj,hongguo', PLATFORM_ORDER:'hg,hgmj', LOG_LEVEL:'error',
  MERGE_SOURCE_PAIRS:'hg&hgmj', RATE_LIMIT_MAX_REQUESTS:'0', TITLE_TO_CHINESE:'false' };
const call = async (path,body) => handleRequest(new Request('http://localhost/api/v2/'+path,
  body ? { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) } : {}),env,'cloudflare','127.0.0.1');
const query = async (keyword, options='') => (await call('search/anime?keyword='+encodeURIComponent(keyword)+options)).json();

test('Playback search preserves movies, IDs and links, prefers series and cleans episode suffixes',()=>{
  for (const title of ['https://example.org/player/1','7697459724635098174'])
    assert.equal(danmuSearchTitle({title,seriesName:'其他',episode:2}),title);
  assert.equal(danmuSearchTitle({type:'movie',title:'1988 (2024)',seriesName:'其他'}),'1988 (2024)');
  assert.equal(danmuSearchTitle({title:'第一桶金',seriesName:'偷天父子兵 (2026) 第 1 集 - 第一桶金',type:'tv'}),'偷天父子兵');
  for (const name of ['main.js','main.cjs']) {
    const entry=readFileSync(new URL(root+'../'+name,import.meta.url),'utf8');
    assert.equal(entry.match(/SOURCE_ORDER=([^']+)/)[1].split(',').length,10);
    assert.doesNotMatch(entry.match(/MERGE_SOURCE_PAIRS=([^']+)/)[1],/hongguo/);
  }
});

test('Public Hongguo routes, source checks, aliases, seasons and actual comments', async t=>{
  Globals.init(env);
  assert.deepEqual(globals.sourceOrderArr,['hongguo','hongguomanju']);
  assert.deepEqual(globals.mergeSourcePairs,[]);
  const red=getSourceByKey('hongguo');
  const short=(await red.search('与君朝朝赴明月'))[0];
  const names={ [short]:'与君朝朝赴明月', '7697459724635098174':'全球终考第一季','7703760419889876030':'全球终考第二季' };
  let downloads=0;
  t.mock.method(globalThis,'fetch',async input=>{
    const url=new URL(input), id=url.searchParams.get('series_id');
    assert.equal(url.hostname,'hongguoduanju.com');
    if(url.pathname==='/detail'){
      const seriesDetail={series_name:names[id],series_id:id,first_visible_time:1770000000,
        accessible_episode_cnt:2,vid_list:['v1_first','v1_second','v1_private']};
      return new Response('<script>'+JSON.stringify({seriesDetail})+'</script>',{headers:{'content-type':'text/html'}});
    }
    assert.equal(url.pathname,'/api/pc/danmaku');
    downloads++;
    const more=url.searchParams.get('start_time')==='0';
    const items=[{id:'1',content:'首条弹幕',offset_time_ms:450}];
    if(!more)items.push({id:'2',content:'弹幕二',offset_time_ms:30200});
    return Response.json({isSuccess:true,data:{items,has_more:more,next_query_time_ms:30000,next_offset:0}});
  });
  for(const [title,source,display,shortKey] of [['与君朝朝赴明月','hongguo','红果短剧','hg'],['全球死考','hongguomanju','红果漫剧','hgmj']]){
    const check='checkSource='+source;
    const {animes}=await query(title,'&'+check);
    assert.equal(animes.length,1);
    assert.ok(animes[0].animeTitle.endsWith('from '+display),animes[0].animeTitle);
    const id=animes[0].animeId;
    const {bangumi}=await(await call('bangumi/'+id+'?'+check)).json();
    assert.equal(bangumi.episodes.length,2);
    assert.equal(bangumi.episodes[1].episodeTitle,'【'+display+'】 第2集');
    const path='comment/'+bangumi.episodes[1].episodeId+'?format=json';
    const result=await(await call(path+'&'+check)).json();
    assert.equal(result.count,2);
    assert.ok(result.comments[0].p.endsWith('['+shortKey+']'));
    assert.equal((await call(path+'&season=2')).status,404);
    assert.equal((await call('bangumi/'+id+'?season=2')).status,404);
    const before=downloads;
    await call(path);
    await call(path);
    assert.ok(downloads<=before+2);
  }
  const first=(await query('全球死考')).animes[0];
  const second=(await query('全球死考','&season=2')).animes[0];
  assert.match(first.animeTitle,/第一季/);
  assert.match(second.animeTitle,/第二季/);
  assert.notEqual(first.animeId,second.animeId);
  assert.equal((await query('全球死考','&season=9')).animes.length,0);
  assert.equal((await query('全球死考 S02','&season=1')).animes.length,0);
  assert.equal((await query('全球死考 S02')).animes[0].animeId,second.animeId);
  const episodes=await (await call('search/episodes?anime=全球死考&season=2&episode=1')).json();
  assert.equal(episodes.animes[0].animeId,second.animeId);
  const preview=await query('全球死考','&season=2&episode=2');
  assert.match(preview.animes[0].animeTitle,/第二季.*from 红果漫剧/);
  const beforePreview=downloads;
  const selected=await(await call('bangumi/'+second.animeId+'?season=2&episode=2')).json();
  assert.match(selected.bangumi.episodes[1].episodeTitle,/红果漫剧/);
  assert.equal(downloads,beforePreview);
  const match=await(await call('match',{fileName:'副标题 S02E01',seriesName:'全球死考',type:'tv'})).json();
  assert.equal(match.isMatched,true,JSON.stringify(match));
  assert.match(match.matches[0].animeTitle,/第二季.*from 红果漫剧/);
  assert.match(match.matches[0].episodeTitle,/【红果漫剧】 第1集/);
});

test('Category cleanup and preloading only the first selected work', async t=>{
  const source = getSourceByKey('renren');
  const requests = [];
  const sample = [
    { animeId: 901001, bangumiId: 'fixtureA', source: 'renren', animeTitle: '示例(2026)【美剧】from renren', episodeCount: 2 },
    { animeId: 901002, bangumiId: 'fixtureB', source: 'renren', animeTitle: '示例(2026)【动画】from renren', episodeCount: 2 }
  ];
  t.mock.method(source, 'search', async()=>sample);
  t.mock.method(source, 'handleAnimes', async (rows, query, output, store) => {
    for (const row of rows) {
      addAnime({...row, links:[1,2].map(n=>({title:'【renren】 第'+n+'集',url:'renren:'+row.bangumiId+n}))},store);
      output.push(row);
    }
  });
  t.mock.method(source,'getComments',async id=>{
    requests.push(id);
    return [{p:'1,1,16777215,[renren]',m:'示例'}];
  });
  const request = async path => (await handleRequest(new Request('http://localhost/api/v2/'+path),
    {...env,SOURCE_ORDER:'renren',PLATFORM_ORDER:'renren'},'cloudflare','127.0.0.1')).json();
  const result=await request('search/anime?keyword=示例&episode=2');
  assert.deepEqual(requests,['fixtureA2']);
  assert.equal(result.animes[0].animeTitle,'示例(2026) from 人人');
  assert.equal(result.animes[1].animeTitle,'示例(2026)【动画】from 人人');
  await request('bangumi/901002?episode=2');
  assert.deepEqual(requests,['fixtureA2','fixtureB2']);
  globals.searchCache.clear();
  globals.commentCache.clear();
  source.search.mock.mockImplementation(async()=>{globals.commentCache.clear();return sample;});
  await request('search/anime?keyword=示例&episode=1');
  assert.deepEqual(requests,['fixtureA2','fixtureB2'],'old search must not schedule new previews');
  assert.equal(globals.commentCache.size,0);
});

test('Clearing or changing settings blocks late cache writes, preserves episode route',async t=>{
  Globals.init({SOURCE_ORDER:'renren'});
  addAnime({animeId:987712,bangumiId:'fixture13',animeTitle:'测试(2026)',source:'renren',
    links:[{title:'【renren】 第1集',url:'renren:fixture13'}]});
  const ep=(await(await getBangumi('/api/v2/bangumi/987712')).json()).bangumi.episodes[0];
  const load=()=>getComment('/api/v2/comment/'+ep.episodeId,'json',false,'127.0.0.1');
  let resolve;
  const pending=new Promise(r=>resolve=r);
  const mock=t.mock.method(getSourceByKey('renren'),'getComments',async()=>pending);
  const stale=load();
  globals.commentCache.clear();
  resolve([{p:'1,1,16777215,[renren]',m:'弹幕'}]);
  assert.equal((await(await stale).json()).count,1);
  assert.equal(globals.commentCache.size,0);
  await load();await load();
  assert.equal(mock.mock.calls.length,2);
  Globals.init({SOURCE_ORDER:'renren',BLOCKED_WORDS:'重新过滤'});
  assert.equal(globals.commentCache.size,0);
  await load();
  assert.equal(mock.mock.calls.length,3);
  Globals.init({SOURCE_ORDER:'dandan'});
  assert.equal((await (await load()).json()).count,0);
  assert.equal(mock.mock.calls.length,3,'disabled source must not be contacted');
});

test('Local history keeps 12 rows and omits sensitive fields and URLs',async()=>{
  for(const text of ['https://host/secret','cookie:secret','token=secret','C:\\private\\path','1234567891234']) assert.equal(safeTitle(text),'');
  assert.doesNotMatch(report({title:'测试',sources:{},token:'private',clientIp:'192.168.1.2'}),/private|192\.168/);
  const cwd=process.cwd(),temp=mkdtempSync(join(tmpdir(),'logvar-trace-'));
  try{
    process.chdir(temp); mkdirSync('.cache');
    for(let i=0;i<14;i++)await recordPlayback('测试',async()=>{trace({count:i});return new Response();});
    const rows=JSON.parse(readFileSync('.cache/playback.json','utf8'));
    assert.equal(rows.length,12); assert.match(rows[0],/共 13 条/);assert.match(rows.at(-1),/共 2 条/);
  }finally{process.chdir(cwd);rmSync(temp,{recursive:true,force:true});}
});

test('Old merged links only download still-enabled sources, including when one remains', async t => {
  Globals.init({SOURCE_ORDER:'renren,dandan'});
  addAnime({animeId:987713,bangumiId:'merged13',animeTitle:'合并测试(2026)',source:'renren',
    links:[{title:'【renren&dandan】 第1集',url:'renren:a$$$dandan:b'}]});
  const ep=(await(await getBangumi('/api/v2/bangumi/987713')).json()).bangumi.episodes[0];
  const load=async()=> (await getComment('/api/v2/comment/'+ep.episodeId,'json',false,'127.0.0.1')).json();
  const disabled=t.mock.method(getSourceByKey('renren'),'getEpisodeDanmu',async()=>[]);
  const active=getSourceByKey('dandan');
  const fetch=t.mock.method(active,'getEpisodeDanmu',async()=>[{p:'1,1,16777215,[dandan]',m:'仅弹弹'}]);
  t.mock.method(active,'formatComments',rows=>rows);
  Globals.init({SOURCE_ORDER:'dandan'});
  assert.equal((await load()).comments[0].m,'仅弹弹');
  assert.equal(fetch.mock.calls.length,1);
  assert.equal(fetch.mock.calls[0].arguments[0],'b');
  assert.equal(disabled.mock.calls.length,0);
  Globals.init({SOURCE_ORDER:''});
  assert.equal((await load()).count,0);
  assert.equal(fetch.mock.calls.length,1);
  assert.equal(disabled.mock.calls.length,0);
});
