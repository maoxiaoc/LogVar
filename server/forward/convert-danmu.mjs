import { readFile, writeFile } from 'node:fs/promises';

const adapters = {
  'bili-pb': () => import('@dan-uni/dan-any/adapters/bili/pb'),
  'bili-xml': () => import('@dan-uni/dan-any/adapters/bili/xml'),
  'ddplay-json': () => import('@dan-uni/dan-any/adapters/ddplay/json'),
  'dplayer-json': () => import('@dan-uni/dan-any/adapters/dplayer/json'),
  'artplayer-json': () => import('@dan-uni/dan-any/adapters/artplayer/json'),
  ass: () => import('@dan-uni/dan-any/adapters/generic/ass'),
  'danuni-v3-pb': () => import('@dan-uni/dan-any/adapters/danuni/v3-bundle'),
};

async function main(args) {
  const [from, to, input, output] = args;
  const usage = [
    '用法 node server/forward/convert-danmu.mjs <输入格式> <输出格式> <输入文件> <输出文件>',
    '格式 ' + Object.keys(adapters).join(', '),
  ].join('\n');
  if (args.length === 1 && from === '--help') {
    console.log(usage);
    return;
  }
  if (args.length !== 4 || !Object.hasOwn(adapters, from) || !Object.hasOwn(adapters, to)) {
    throw new Error(usage);
  }
  const [reader, writer] = await Promise.all([adapters[from](), adapters[to]()]);
  const bytes = await readFile(input);
  const bundle = await reader.importBytes(bytes);
  if (!bundle.length) throw new Error('无法按 ' + from + ' 读取输入文件');
  const converted = writer.exportBytes(bundle);
  if (!converted.length) throw new Error('无法输出 ' + to);
  await writeFile(output, converted, { flag: 'wx' });
  console.log('已写入 ' + output);
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
