// SPDX-License-Identifier: AGPL-3.0-only
import {writeFileSync} from 'node:fs';
process.env.LOGVAR_ANDROID='1';
const root='../../app/src/main/assets/nodejs-project/danmu_api/';
const {Globals}=await import(root+'configs/globals.js');
const {convertToDanmakuJson}=await import(root+'utils/danmu-util.js');
const row = (t,m,extra={})=>({p:t+',1,16777215,[qq]',m,...extra});
const cases=[
  [[], 'qq'],
  ['<i><d p="1.125,5,25,123,0,0,0,0">剧透</d><d p="2,1,456,[qq]">ABC &amp; 你好</d></i>', 'qq',{BLOCKED_WORDS:'剧透'}],
  [{danmuku:[[0,'top','#ff0000',null,'a'],[1,'bottom','#abcdef',null,'b'],[2,'right','',null,'c']]},'qiyi'],
  [[{progress:1111,mode:4,color:0,content:'测试',color_v2:{type:1},like:100},{timepoint:'1.125',ct:5,color:123,content:'冲'}],'bilibili1'],
  [[row(1,'AA'),row(1,'重复',{like:2}),row(1.01,'重复',{like:3}),row(2,'abc')],'qq',{BLOCKED_WORDS:'/a+/i',GROUP_MINUTE:'1'}],
  [[row(1,'多源',{_sourceLabel:'qq',realTimeSource:'renren'}),row(1.01,'多源',{_sourceLabel:'bilibili',like:999})],'qq',{GROUP_MINUTE:'0'}],
  [[row(1,'保留'),row(1,'保留'),row(0,'排序')],'qq',{GROUP_MINUTE:'0'}],
  [[4,5,99,100,999,1000,1250,10000,12500].map((like,i)=>row(i,'点赞'+i,{like})),'韩小圈'],
  [[row(2,'无点赞',{like:10000})],'qq',{LIKE_SWITCH:'false'}],
  [[{p:'3,4,25,123,4,5,6,7,8',m:'有色顶端'}],'dandan',{CONVERT_TOP_BOTTOM_TO_SCROLL:'true',CONVERT_COLOR:'white'}],
  [Array.from({length:9},(_,i)=>row(i,'取样'+i)),'qq',{DANMU_LIMIT:'0.004'}],
  [[row(1,'1',{_sourceLabel:'hgmj'}),{},row(61,'2',{realTimeSource:'qq'})],'qq'],
].map(([input,platform,env={}])=>{
  Globals.init({LOG_LEVEL:'error',TITLE_TO_CHINESE:'false',USE_BANGUMI_DATA:'false',...env});
  return {input,platform,env,expected:convertToDanmakuJson(input,platform)};
});
writeFileSync(new URL('pipeline.json',import.meta.url),JSON.stringify(cases,null,2)+'\n');
