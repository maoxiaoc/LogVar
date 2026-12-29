// SPDX-License-Identifier: AGPL-3.0-only
import {writeFileSync} from 'node:fs';
process.env.LOGVAR_ANDROID='1';
const root='../../app/src/main/assets/nodejs-project/danmu_api/';
const {Globals}=await import(root+'configs/globals.js');
const {splitBlockedWords,parseBlockedWord}=await import(root+'utils/danmu-util.js');
Globals.init({LOG_LEVEL:'error'});
const cases=[
  ['', ['不拦截']],
  ['，， 字面.* ,  a+b ,', ['字面.*','字面词','aaab','a+b']],
  ['/foo,bar/igy，跳过', ['foo,bar','FoO,Bar','FOO','跳过它']],
  [String.raw`/a\/b,ok/i, /^\d{2,4}$/`, ['A/b,ok','1','12','1234','12345','１２']],
  [String.raw`/\bfoo\b/i, /^\w+$/`,['中文FOO','中','thing_1','猫foo中']],
  ['/[/, /abc/ii, /hi/z', ['[','/[/','abc','/abc/ii','/hi/z','hi']],
  ['/a.b/s, /^b$/m', ['a\nb','a b','d\nb','c']],
  [' /a/ggyy ,/b/i ', ['a','a','B','b','c']],
  ['/^第[0-9]+集$/, 词语，,/(剧透|广告)/', ['第1集','第2集!', '含有词语','这是剧透','有广告']],
].map(([raw,messages])=>{
  const tokens=splitBlockedWords(raw);
  const rules=tokens.map(parseBlockedWord);
  return {raw,tokens,messages,expected:messages.map(text=>rules.some(r=>r.test(text)))};
});
writeFileSync(new URL('blocked.json',import.meta.url),JSON.stringify(cases,null,2)+'\n');
