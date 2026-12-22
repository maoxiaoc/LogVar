import { AsyncLocalStorage } from 'node:async_hooks';
import { lookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';

// Only guard traffic derived from a player-supplied address. Other adapters
// can use the explicitly configured private services and local proxy.
export const playerAddress = new AsyncLocalStorage();
const nonPublic = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],
  ['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]
]) nonPublic.addSubnet(net,bits);
const v6 = new BlockList();
for (const [net,bits] of [['::',3],['4000::',2],['8000::',1],['2001:db8::',32],['2002::',16],['2001::',32]])
  v6.addSubnet(net,bits,'ipv6');

function allowed(ip) {
  const family = isIP(ip);
  return family === 4 ? !nonPublic.check(ip) : family === 6 && !v6.check(ip, 'ipv6');
}
export function publicUrl(input) {
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$|\.$/g,'');
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || !host) return false;
    return isIP(host) ? Boolean(allowed(host)) : host.includes('.') && !/(^|\.)(localhost|local|internal)$/.test(host);
  } catch { return false; }
}

function publicLookup(hostname, options, done) {
  lookup(hostname, { all:true }, (error, rows) => {
    if (error) return done(error);
    if (!rows.length || !rows.every(row => allowed(row.address))) return done(new Error('需要公网地址'));
    const answers = rows.filter(r => !options.family || r.family === options.family);
    if (!answers.length) return done(new Error('没有可用的公网地址'));
    if (options.all) return done(null, answers);
    done(null, answers[0].address, answers[0].family);
  });
}
const agents = { 'http:':new http.Agent({keepAlive:true,lookup:publicLookup}), 'https:':new https.Agent({keepAlive:true,lookup:publicLookup}) };

// Android uses node-fetch. Resolve in the connection's lookup, not as a separate preflight.
export async function fetchForPlayer(input, options) {
  const fetch = (await import('node-fetch')).default;
  if (!playerAddress.getStore()) return fetch(input, options);
  if (process.env.PROXY_URL && String(input).startsWith('http://127.0.0.1:5321/proxy?')) {
    const target = new URL(input).searchParams.get('url');
    if (!publicUrl(target)) throw new Error('无效的公开链接');
    return fetch(input, { ...options, redirect: 'manual' });
  }
  let current = new URL(input);
  const init = { ...options, redirect:'manual', headers:{...options.headers} };
  for (let hops=0; hops<=5; hops++) {
    if (!publicUrl(current)) throw new Error('无效的公开链接');
    const response = await fetch(current, { ...init, agent: agents[current.protocol] });
    const location = response.headers.get('location');
    if (options.redirect === 'manual' || !location || ![301,302,303,307,308].includes(response.status)) return response;
    response.body?.destroy();
    const next = new URL(location,current);
    if (response.status === 303 || (init.method === 'POST' && [301,302].includes(response.status))) {
      init.method = 'GET';
      delete init.body;
      for (const key of Object.keys(init.headers)) if (/^content-/i.test(key)) delete init.headers[key];
    }
    if (current.origin !== next.origin) {
      if (init.body != null) throw new Error('不跨站转发请求体');
      for (const key of Object.keys(init.headers)) if (!/^(accept|accept-language|user-agent|range)$/i.test(key)) delete init.headers[key];
    }
    current = next;
  }
  throw new Error('重定向过多');
}
