// SPDX-License-Identifier: AGPL-3.0-only
// Build-time only. Repackage the locked dictionaries, preserving attribution.
import { createRequire } from 'node:module';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const require = createRequire(new URL('../../server/package.json',import.meta.url));
const base = resolve(dirname(require.resolve('opencc-js/core')), '../..');
const load = async name => (await import(pathToFileURL(require.resolve('opencc-js/'+name)))).default;
const out=resolve('target/opencc');
mkdirSync(out,{recursive:true});
for(const file of ['LICENSE','THIRD_PARTY_LICENSES.md','LICENSES/Apache-2.0.txt']) {
  copyFileSync(resolve(base,file),resolve(out,file.split('/').pop()));
}
const chains = {
  simplified:await load('to/cn'),
  traditional:[[await load('dict/STCharacters')],...await load('to/tw')],
};
const {simplized,traditionalized}=await import('../../app/src/main/assets/nodejs-project/danmu_api/utils/zh-util.js');
for(const [direction,chain] of Object.entries(chains)) {
  writeFileSync(resolve(out,direction+'.json'),JSON.stringify(chain));
  const samples=['電視劇','电视剧','原來如此，後臺測試','发型和头发','網路動畫 𠀀','⿰发发','⿱⿰发发发',''];
  // Exercise every dictionary key, including phrase precedence and Unicode extensions.
  for(const group of chain) for(const dict of group) {
    const keys=dict.split('|').map(row=>row.split(' ')[0]);
    for(let i=0;i<keys.length;i+=100) samples.push(keys.slice(i,i+100).join('|'));
  }
  const convert=direction==='simplified'?simplized:traditionalized;
  writeFileSync(resolve(out,direction+'.checks'),JSON.stringify(samples.map(s=>[s,convert(s)])));
}
