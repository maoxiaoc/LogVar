// SPDX-License-Identifier: AGPL-3.0-only
// Run from rust-engine after installing the embedded runtime's locked dependencies.
import {writeFileSync} from 'node:fs';
process.env.LOGVAR_ANDROID = '1';
const root = '../../app/src/main/assets/nodejs-project/danmu_api/';
const {Globals} = await import(root + 'configs/globals.js');
const {alignSourceTimelines} = await import(root + 'utils/merge-util.js');
const {groupDanmusByMinute,convertDanmuToXml} = await import(root + 'utils/danmu-util.js');
Globals.init({LOG_LEVEL:'error',USE_BANGUMI_DATA:'false',TITLE_TO_CHINESE:'false'});
const item = (t, label='qq', m='同一句', extra={}) =>
  ({p:t+',1,16777215,['+label+']',m,...extra});
const dd = (t, text) => item(t,'dandan',text);
// Anchor, ordering and shared-array cases from tests/android-beta14.mjs.
const rows = [item(251.26),dd(251.25),item(251.27,'bilibili')];
const groups = [
  [['文字','666','001','12','4294967295'].map(text=>item(5,'qq',text)),0,true],
  [rows,0,true], [rows,0,false], [[],0,true],
  [[item(1,'qq','重复',{like:2,cid:12}),item(1.01,'qq','重复',{color_v2:'blue',like:1}),
    item(1.02,'qq','重复'),item(2,'qq','另一个')],0,true],
  [[item(50,'qq&imgo'),dd(1),item(60),item(100),item(119)],1,true],
  [[item(1,'qq','a X2'),item(1,'bilibili','a'),item(1,'imgo','b')],0,true],
].map(([input,minutes,multi]) => ({input,minutes,multi,expected:groupDanmusByMinute(input,minutes,multi)}));
const alignment = [
  [[dd(1.125)],[item(3.125)]],
  [[dd(10)],[item(15)]],
  [[dd(10,'Hello!'),dd(12,'你好')],[item(5,'qq','hello'),item(7,'qq','你，好！')]],
  [[dd(10),dd(20,'另一个')],[item(15),item(40,'qq','无关')]],
  [[dd(8),dd(4)],[item(10),item(2,'qq','其他')]],
  [[dd(10)],[{content:'同一句',progress:15000,t:15}]],
  [[dd(10)],[item(9.5)]],
  [[dd(5,'A'),dd(9,'B')],[item(8,'qq','a'),item(11,'qq','b')]],
  [[],[item(1)]],
].map(([base,input]) => ({base,input,expected:alignSourceTimelines([base,input],['dandan','tencent'],['a','b'])[1]}));
const xml = [
  [],
  [item(1.25,'qq','<A> & 中文'),{p:'5,,,',m:'hello-xml'}],
  [{p:'1.15,5,25,qq',m:'引号"'},{p:'0.05,1,<&",qq',m:'A & B'}],
].map(input => {
  let id = 0;
  const expected = convertDanmuToXml({comments:input})
    .replace(/,\d{11}"(?=>)/g, () => ','+String(id++).padStart(11,'0')+'"');
  return {input,expected};
});
writeFileSync(new URL('reference.json',import.meta.url),JSON.stringify({groups,alignment,xml},null,2)+'\n');
