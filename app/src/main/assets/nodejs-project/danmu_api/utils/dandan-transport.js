import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { httpGet, markSourceRequestFailure } from './http-util.js';
import { playerAddress } from './player-address.js';

const gateway = 'https://api.danmaku.weeblify.app/ddp/v1';
const officialApi = 'https://api.dandanplay.net';
const nipaGateway = 'https://nipaplay.aimes-soft.com/dandanplay';
let credentials;

function configuredCredentials() {
  if (process.env.LOGVAR_ANDROID !== '1') return null;
  if (credentials === undefined) {
    try {
      const { appId, appSecret } = JSON.parse(readFileSync('config/dandan-official.json', 'utf8'));
      credentials = typeof appId === 'string' && typeof appSecret === 'string' && appId && appSecret
        ? { appId, appSecret } : null;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        markSourceRequestFailure();
        throw new Error('无法读取弹弹play 官方接入配置');
      }
      credentials = null;
    }
  }
  return credentials;
}

export function officialRequest(path, { appId, appSecret }, timestamp = Math.floor(Date.now() / 1000)) {
  if (!/^\/v2\/(?:search\/(?:anime|episodes)|(?:bangumi|comment)\/\d+)(?:\?|$)/.test(path)) {
    throw new Error('无效的弹弹play API 路径');
  }
  const url = new URL('/api' + path, officialApi);
  const signature = createHash('sha256')
    .update(appId + timestamp + url.pathname + appSecret, 'utf8').digest('base64');
  return { url: url.href, headers: {
    'X-AppId': appId,
    'X-Timestamp': String(timestamp),
    'X-Signature': signature,
  } };
}

function nipaSession() {
  if (process.env.LOGVAR_ANDROID !== '1') return null;
  try {
    const { token } = JSON.parse(readFileSync('config/dandan-nipaplay.json', 'utf8'));
    if (typeof token !== 'string' || !/^[A-Za-z0-9._~-]{1,12000}$/.test(token)) {
      throw new Error('Invalid session');
    }
    return token;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    markSourceRequestFailure();
    throw new Error('无法读取弹弹play 登录会话');
  }
}

export async function requestNipa(path, token, options = {}, get = httpGet) {
  if (!/^\/v2\/(?:search\/(?:anime|episodes)|(?:bangumi|comment)\/\d+)(?:\?|$)/.test(path)) {
    throw new Error('无效的弹弹play API 路径');
  }
  const url = nipaGateway + '/api' + path;
  const response = await get(url, {
    ...options,
    headers: { ...options.headers, Authorization: 'Bearer ' + token },
    allow_redirects: false,
    validStatusCodes: path.startsWith('/v2/comment/') ? [302] : [],
  });
  if (response.status !== 302) return response;
  const location = new URL(response.headers.location, url);
  if (location.protocol !== 'https:' || location.username || location.password) {
    markSourceRequestFailure();
    throw new Error('弹弹play 弹幕地址无效');
  }
  // Fetch the CDN response without forwarding the account token.
  return playerAddress.run(true, () => get(location.href, {
    signal: options.signal,
    timeout: options.timeout,
    headers: { Accept: 'application/json' },
    allow_redirects: false,
  }));
}

export async function dandanGet(path, options) {
  const token = nipaSession();
  if (token) return requestNipa(path, token, options);
  const configured = configuredCredentials();
  if (!configured) return httpGet(gateway + '?path=' + encodeURIComponent(path), options);

  const { url, headers } = officialRequest(path, configured);
  return httpGet(url, {
    ...options,
    headers: { ...options?.headers, ...headers },
    // The credentials belong to this host only. Do not follow redirects.
    allow_redirects: false,
    timeout: options?.timeout ?? 5000,
  });
}
