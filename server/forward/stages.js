// SPDX-License-Identifier: AGPL-3.0-only
// One module instance belongs to one callback; a closed instance is never reused.
export const LIMITS = Object.freeze({ search: 5000, comments: 10000, total: 30000, request: 15000 });
let active;
export const sourceFailed = source => !!active?.failures.has(source);
export const sourceTimedOut = source => !!active?.timeouts.has(source);
export const isRequestTimeout = error => /超时|等待已结束|timeout|timed?\s*out|-1001|HTTP (408|504)/i
  .test([error?.code, error?.cause?.code, error?.message || error].join(' '));
const CHECK_WINDOW = 11000;
const CHECK_REQUEST = 6000;
const CHECK_RETRY = 3000;

// An optional lookup that failed earlier must not turn a later empty
// download into a timeout. Keep failure tracking scoped to the current step.
export function beginProbeStep(source) {
  if (active?.kind !== 'check') return;
  active.failures.delete(source);
  active.timeouts.delete(source);
}

// Some adapters turn network failures into []. Keep the transport signal
// separate from a successful request which genuinely returned no records.
export function trackRequest(source, request) {
  return async (...args) => {
    const stage = active;
    try {
      const response = await request(...args);
      if ([408, 504].includes(response?.status)) stage?.timeouts.add(source);
      if (response?.status >= 400 && response.status !== 404) stage?.failures.add(source);
      return response;
    } catch (error) {
      if (isRequestTimeout(error)) stage?.timeouts.add(source);
      stage?.failures.add(source);
      throw error;
    }
  };
}
const expired = () => new Error('本轮来源等待已结束。');
const timers = () => globalThis.__LOGVAR_HAS_TIMERS__;
const stageExpired = stage => stage && (stage.closed || Date.now() >= stage.deadline);

// Limit each source independently. Keep the original segment order and let
// the caller reject incomplete data instead of caching a truncated episode.
export async function settleWidgetSegments(tasks) {
  const stage = active;
  let cursor = 0;
  const results = [];
  async function worker() {
    while (cursor < tasks.length) {
      const index = cursor++;
      if (stageExpired(stage)) {
        results[index] = { status: 'rejected', reason: expired() };
        return;
      }
      try {
        results[index] = { status: 'fulfilled', value: await tasks[index]() };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(tasks.length, 12) }, worker));
  return results;
}

export function logTiming(phase, startedAt, detail = {}) {
  console.log('[LogVar耗时] ' + JSON.stringify({ phase, elapsedMs: Date.now() - startedAt, ...detail }));
}

export function markSearchDetails(store, source) {
  if (active) store.__widgetScope = { stage: active, source };
  return store;
}

export function canWriteDetails(store) {
  const scope = store?.__widgetScope;
  return !scope || !stageExpired(scope.stage);
}

// Rex shortcuts ignore timeout. Only probes use the native request API
// (seconds); the playback adapters retain their existing request semantics.
export function hostHttp(url, options, data) {
  if (active?.kind === 'check' && typeof Widget.http.request === 'function') {
    const timeout = Math.max(3, Math.min(CHECK_REQUEST / 1000, Math.ceil(options.timeout / 1000)));
    return Widget.http.request({ ...options, url, timeout, method: data === undefined ? 'GET' : 'POST',
      ...(data === undefined ? {} : { data }) });
  }
  return data === undefined ? Widget.http.get(url, options) : Widget.http.post(url, data, options);
}

// Retry a transient GET at its point of failure, not the entire source.
// Never replay login or other POSTs. Both attempts share the probe deadline.
export async function widgetGet(url, options = {}, key) {
  const stage = active;
  const send = opts => hostHttp(url, opts);
  try {
    const response = await widgetRequest(send, options, key);
    if (stage?.kind !== 'check' || ![408,504].includes(response?.statusCode ?? response?.status)
        || stage.closed || stage.deadline - Date.now() < CHECK_RETRY) return response;
  } catch (error) {
    if (stage?.kind !== 'check' || stage.closed || !isRequestTimeout(error)
        || stage.deadline - Date.now() < CHECK_RETRY) throw error;
  }
  return widgetRequest(send, { ...options, timeout: CHECK_RETRY }, key);
}

export function widgetRequest(send, options = {}, key) {
  const stage = active;
  if (stageExpired(stage)) return Promise.reject(expired());
  if (key && stage?.inflight.has(key)) return stage.inflight.get(key);
  const timeout = Math.min(stage?.kind === 'check' ? CHECK_REQUEST : LIMITS.request, Number(options.timeout) || LIMITS.request,
    stage ? Math.max(1, stage.deadline - Date.now()) : LIMITS.request);
  const sendChecked = () => {
    // A timerless host can only check time at these boundaries. This stops
    // later retries/segments; it cannot interrupt a native request in flight.
    if (stageExpired(stage)) throw expired();
    return send({ ...options, timeout });
  };
  const request = !timers() ? Promise.resolve().then(sendChecked) : new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stage?.requests.delete(cancel);
      fn(value);
    };
    const cancel = () => finish(reject, expired());
    const timer = setTimeout(cancel, timeout);
    stage?.requests.add(cancel);
    // Attach rejection handlers even when the host cannot physically cancel HTTP.
    Promise.resolve().then(() => {
      if (done || stage?.closed) throw expired();
      return sendChecked();
    }).then(value => finish(resolve, value), error => finish(reject, error));
  });
  // A native completion is a chance to enforce a soft deadline even without
  // timers. Never create a synthetic clock through extra HTTP requests.
  const checkpoint = () => stage?.checkpoint?.();
  request.then(checkpoint, checkpoint);
  if (key && stage) {
    stage.inflight.set(key, request);
    const remove = () => stage.inflight.delete(key);
    request.then(remove, remove);
  }
  return request;
}

function close(stage) {
  if (stage.closed) return;
  stage.closed = true;
  for (const cancel of [...stage.requests]) cancel();
}

export async function withStage(kind, operation, empty) {
  const startedAt = Date.now();
  const budget = kind === 'check' ? CHECK_WINDOW : LIMITS.total;
  const stage = { kind, startedAt, deadline: startedAt + budget, requests: new Set(), inflight: new Map(), failures: new Set(), timeouts: new Set(), closed: false };
  active = stage;
  if (!timers()) {
    if (kind === 'check') {
      const deadline = new Promise(resolve => {
        stage.checkpoint = () => { if (stageExpired(stage)) resolve(empty); };
      });
      try { return await Promise.race([operation(), deadline]); }
      finally { close(stage); logTiming(kind, startedAt, { timers: false }); }
    }
    console.warn('[LogVar] 宿主无计时器；仅在请求返回时检查预算，在途请求由播放器结束，不能保证5秒/10秒窗口或30秒上限。');
    try { return await operation(); } finally { close(stage); logTiming(kind, startedAt, { timers: false }); }
  }
  let timer;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => {
      if (stage.collector) stage.collector();
      else { close(stage); resolve(empty); }
    }, budget);
  });
  try { return await Promise.race([Promise.resolve().then(operation), deadline]); }
  finally { clearTimeout(timer); close(stage); logTiming(kind, startedAt, { timers: true }); }
}

export function collectStage(tasks, ready, hasCachedResult = false) {
  const stage = active;
  if (!stage) return Promise.allSettled(tasks.map(task => task.promise));
  return new Promise(resolve => {
    const results = tasks.map(() => ({ status: 'rejected', reason: expired() }));
    const completed = new Set();
    let ended = false, timer, firstReady = hasCachedResult;
    if (firstReady) stage.deadline = Math.min(stage.deadline, Date.now() + LIMITS[stage.kind]);
    const logged = new Set();
    const record = (i, result, value) => {
      if (logged.has(i)) return;
      logged.add(i);
      logTiming('source', tasks[i].startedAt ?? stage.startedAt, {
        stage: stage.kind, source: String(tasks[i].key || '').split(':')[0], result,
        count: value?.comments?.length ?? tasks[i].animes?.length ?? null,
      });
    };
    const finish = (stop = true) => {
      if (ended) return;
      ended = true;
      if (timers()) clearTimeout(timer);
      tasks.forEach((_, i) => { if (!completed.has(i)) record(i, '截至返回仍未完成，已舍弃'); });
      // Empty metadata results may fall back to the original title within the
      // same budget. Only leave the stage open if every task already settled.
      if (stop) close(stage);
      stage.collector = undefined;
      stage.checkpoint = undefined;
      resolve(results);
    };
    stage.collector = finish;
    stage.checkpoint = () => { if (stageExpired(stage)) finish(); };
    if (timers()) timer = setTimeout(finish, Math.max(0, stage.deadline - Date.now()));
    if (stage.closed || !tasks.length) { finish(stage.closed); return; }
    tasks.forEach((task, i) => {
      Promise.resolve(task.promise).then(value => {
        if (ended) return;
        if (stageExpired(stage)) { finish(); return; }
        results[i] = { status: 'fulfilled', value };
        completed.add(i);
        const valid = ready(task, value);
        record(i, value?.failed ? '获取失败' : valid ? '有效结果' : '无有效结果', value);
        if (!firstReady && valid) {
          firstReady = true;
          stage.deadline = Math.min(stage.deadline, Date.now() + LIMITS[stage.kind]);
          if (timers()) {
            clearTimeout(timer);
            timer = setTimeout(finish, Math.max(0, stage.deadline - Date.now()));
          }
        }
        if (completed.size === tasks.length) finish(firstReady);
      }, reason => {
        if (ended) return;
        if (stageExpired(stage)) { finish(); return; }
        results[i] = { status: 'rejected', reason };
        completed.add(i);
        record(i, '失败');
        if (completed.size === tasks.length) finish(firstReady);
      });
    });
  });
}

export const collectSearch = tasks => collectStage(tasks, task =>
  task.animes?.some(anime => Number(anime.episodeCount) > 0) && task.detailStore?.size > 0);
