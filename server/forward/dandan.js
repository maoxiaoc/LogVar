// SPDX-License-Identifier: AGPL-3.0-only
import { anonymousUrl, setPlayerDandanGet, dandanGet } from '../danmu_api/utils/dandan-transport.js';
import { sha256 } from '../danmu_api/utils/codec-util.js';
import { trackRequest, widgetRequest } from './stages.js';

const gateway = 'https://nipaplay.aimes-soft.com/dandanplay/api';
const notices = new Set();
let failure = '';
export const dandanReport = () => [...notices].join(' ');
export const dandanFailure = () => failure;

function fail(reason) {
  failure = '弹弹play ' + reason;
  throw new Error(failure);
}

// Do not put native error messages, request options or signed URLs in the log.
async function get(url, options) {
  try {
    const response = await widgetRequest(opts => Widget.http.get(url, opts), options, 'dandan:' + url);
    if (typeof response?.data !== 'string') return response;
    let data;
    try { data = JSON.parse(response.data); } catch { data = null; }
    return { ...response, data };
  } catch (error) {
    const status = Number(error?.response?.statusCode || error?.response?.status ||
      String(error?.message || error).match(/HTTP\s+(\d{3})/i)?.[1]);
    if (status) return { status, headers: error?.response?.headers || error?.headers };
    const detail = [error?.code, error?.cause?.code, error?.message || error].join(' ');
    fail(/timeout|timed?\s*out|超时/i.test(detail) ? '请求超时' : '请求失败');
  }
}

function statusOf(response) {
  return Number(response?.statusCode ?? response?.status ?? 200);
}

function checkResponse(response, kind, authenticated) {
  const status = statusOf(response);
  let data = response?.data;
  if (authenticated && (status === 401 || Number(data?.errorCode) === 401)) fail('登录失效，请重新检测登录状态');
  if (!(status >= 200 && status < 300)) fail('请求失败 HTTP ' + status);
  if (!data || typeof data !== 'object' || data.success === false || Number(data.errorCode) > 0) fail('接口异常');
  if (kind === '弹幕') {
    if (!Array.isArray(data.comments)) fail('弹幕响应异常');
    notices.add('弹弹play 弹幕 ' + data.comments.length + ' 条');
  } else if (kind === '详情') {
    if (!('bangumi' in data) || (data.bangumi != null && typeof data.bangumi !== 'object') ||
      (data.bangumi?.episodes != null && !Array.isArray(data.bangumi.episodes))) fail('详情响应异常');
    if (!data.bangumi?.episodes?.some(e => /^[1-9]\d*$/.test(e?.episodeId))) notices.add('弹弹play 详情无有效分集');
  } else {
    if (!Array.isArray(data.animes)) fail('搜索响应异常');
    const animes = data.animes.filter(a => /^[1-9]\d*$/.test(a?.animeId));
    if (data.animes.length && !animes.length) fail('作品 ID 无效');
    if (!animes.length) notices.add(kind === '搜索' ? '弹弹play 无匹配作品' : '弹弹play 无分集');
    data = { ...data, animes };
  }
  return { status, data };
}

// Share only the in-memory session between callbacks in one player runtime.
// Each new runtime or change of credentials requires a fresh login.
let sessions = {};
export function attachDandanSession(shared) { sessions = shared; }

async function login(userName, password) {
  if (!userName || !password) fail('请同时填写账号和密码');
  if (userName.length > 200 || password.length > 512) fail('账号或密码过长');
  let response;
  try {
    response = await widgetRequest(opts => Widget.http.post(gateway + '/v2/login', { userName, password }, opts), {
      headers: { 'Content-Type': 'application/json; charset=UTF-8', Accept: 'application/json' },
      allow_redirects: false,
    });
  } catch (error) {
    const status = Number(error?.response?.statusCode || error?.response?.status ||
      String(error?.message || error).match(/HTTP\s+(\d{3})/i)?.[1]);
    if (!status) fail('登录请求失败，请检查网络');
    response = { status };
  }
  const status = statusOf(response);
  if (status === 401 || status === 403) fail('登录未通过，请检查账号和密码');
  if (!(status >= 200 && status < 300)) fail('登录服务异常 HTTP ' + status);
  let data = response?.data;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { fail('登录响应异常'); }
  }
  if (data?.success === false) fail('登录未通过，请检查账号和密码');
  if (data?.success !== true || typeof data.token !== 'string' || !/^[A-Za-z0-9._~-]{1,12000}$/.test(data.token)) fail('登录响应异常');
  return data.token;
}

export function logoutDandan(params = {}) {
  if (params.callbackUrl) return { message: '请在模块操作中退出登录' };
  sessions.current = null;
  return { message: '已退出本机登录，请确认账号和密码已清空', refresh: true,
    globalParams: { dandanAccount: '', dandanPassword: '' } };
}

export async function checkDandanLogin(params = {}) {
  if (params.callbackUrl) return { message: '请在模块操作中检测登录' };
  sessions.current = null;
  if (!configureDandan(params)) return { message: '未登录，当前使用 Weeblify 匿名通道' };
  try {
    await dandanGet('/v2/search/anime?keyword=' + encodeURIComponent('FX战士久留美'), {});
    return { message: '弹弹play 已登录，NipaPlay 搜索接口可用' };
  } catch {
    if (sessions.current?.token) return { message: '弹弹play 登录成功，但搜索验证失败。' + (failure || '') };
    return { message: failure || '弹弹play 登录检测失败' };
  }
}

export function configureDandan(params) {
  notices.clear();
  failure = '';
  const userName = String(params.dandanAccount || '').trim();
  const password = String(params.dandanPassword || '');
  const auth = !!(userName || password);
  // Never persist the password fingerprint or token in Widget.storage.
  const key = auth && Array.from(sha256(encodeURIComponent(JSON.stringify([userName,password])))).join('.');
  if (!auth || sessions.current?.key !== key) sessions.current = auth ? { key } : null;
  const session = sessions.current;
  let attempt;
  const acquire = () => {
    if (!attempt) attempt = login(userName, password).then(value => (session.token = value));
    return attempt;
  };
  setPlayerDandanGet(trackRequest('dandan', async (path, options) => {
    const kind = path.startsWith('/v2/comment/') ? '弹幕' : path.startsWith('/v2/bangumi/') ? '详情'
      : path.startsWith('/v2/search/episodes?') ? '分集搜索' : '搜索';
    const route = auth ? 'NipaPlay' : 'Weeblify';
    try {
      if (!/^\/v2\/(?:search\/(?:anime|episodes)|(?:bangumi|comment)\/[1-9]\d*)(?:\?|$)/.test(path)) fail('请求路径无效');
      let token = auth && (session.token || await acquire());
      const authorized = (follow = false) => get(gateway + path, {
        ...options, headers: { ...options.headers, Authorization: 'Bearer ' + token }, allow_redirects: follow,
      });
      let response = token ? await authorized() : await get(anonymousUrl(path), options);
      const expired = r => statusOf(r) === 401 || Number(r?.data?.errorCode) === 401;
      if (token && expired(response)) {
        if (session.token === token) session.token = null;
        if (!attempt || token !== (await attempt)) {
          token = await acquire();
          response = await authorized();
        }
        if (expired(response) && session.token === token) session.token = null;
      }
      if (token && kind === '弹幕' && statusOf(response) === 302) {
        const cdn = Object.entries(response.headers || {}).find(([k]) => k.toLowerCase() === 'location')?.[1];
        if (cdn) {
          if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(:443)?\/[^\s\\]*$/i.test(cdn) || cdn.includes(token)) fail('不安全的弹幕地址');
          response = await get(cdn, { headers: { Accept: 'application/json' }, allow_redirects: false });
        } else {
          // Rex can hide Location and throw HTTP 302. Retry the original GET
          // once, using the host's native cross-origin redirect handling.
          notices.add('弹弹play 302 由播放器跟随');
          response = await authorized(true);
          if (statusOf(response) === 302) fail('播放器未完成 302 跳转');
        }
      }
      const result = checkResponse(response, kind, !!token);
      notices.add(route + ' ' + kind + '成功');
      return result;
    } catch (error) {
      notices.add(route + ' ' + kind + ' ' + (failure || '弹弹play 请求失败'));
      throw error;
    }
  }));
  return auth;
}
