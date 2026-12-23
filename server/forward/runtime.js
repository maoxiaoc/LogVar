// Small fallbacks for JavaScriptCore hosts without the Web API globals.
// Network access is exclusively through Widget.http, never a local server.
(function () {
  // dan-any and protobuf use the Encoding API. Some JavaScriptCore hosts
  // provide neither. These fallbacks implement the UTF-8 operations used here.
  if (typeof globalThis.TextEncoder === 'undefined') {
    globalThis.TextEncoder = class TextEncoder {
      encode(input = '') {
        const out = [];
        for (const character of String(input)) {
          let cp = character.codePointAt(0);
          if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
          if (cp < 0x80) out.push(cp);
          else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
          else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
          else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
        }
        return Uint8Array.from(out);
      }
    };
  }
  if (typeof globalThis.TextDecoder === 'undefined') {
    globalThis.TextDecoder = class TextDecoder {
      constructor(_label, options = {}) {
        this.fatal = !!options.fatal;
      }
      decode(input = new Uint8Array()) {
        const bytes = ArrayBuffer.isView(input)
          ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : new Uint8Array(input);
        let out = '';
        for (let i = 0; i < bytes.length;) {
          const leading = bytes[i++];
          if (leading < 0x80) {
            out += String.fromCharCode(leading);
            continue;
          }
          const width = leading < 0xc2 ? 0 : leading < 0xe0 ? 2 : leading < 0xf0 ? 3 : leading < 0xf5 ? 4 : 0;
          let cp = leading & (0x7f >> width);
          let valid = width > 0;
          for (let j = 1; valid && j < width; j++) {
            const next = bytes[i];
            const min = j === 1 && leading === 0xe0 ? 0xa0 : j === 1 && leading === 0xf0 ? 0x90 : 0x80;
            const max = j === 1 && leading === 0xed ? 0x9f : j === 1 && leading === 0xf4 ? 0x8f : 0xbf;
            valid = next >= min && next <= max;
            if (valid) { cp = (cp << 6) | (next & 63); i++; }
          }
          if (!valid && this.fatal) throw new TypeError('Invalid UTF-8');
          out += valid ? String.fromCodePoint(cp) : '\ufffd';
        }
        return out.replace(/^\ufeff/, '');
      }
    };
  }
  if (typeof globalThis.URLSearchParams === 'undefined') {
    globalThis.URLSearchParams = class URLSearchParams {
      constructor(input = '') {
        const decode = value => decodeURIComponent(value.replace(/\+/g, ' '));
        this.pairs = typeof input === 'string'
          ? input.replace(/^\?/, '').split('&').filter(Boolean).map(pair => {
            const at = pair.indexOf('=');
            return at < 0 ? [decode(pair), ''] : [decode(pair.slice(0, at)), decode(pair.slice(at + 1))];
          })
          : Array.isArray(input) ? input.map(pair => [...pair]) : Object.entries(input);
      }
      get(key) { return this.pairs.find(pair => pair[0] === String(key))?.[1] ?? null; }
      getAll(key) { return this.pairs.filter(pair => pair[0] === String(key)).map(pair => pair[1]); }
      has(key) { return this.pairs.some(pair => pair[0] === String(key)); }
      append(key, value) { this.pairs.push([String(key), String(value)]); }
      delete(key) { this.pairs = this.pairs.filter(pair => pair[0] !== String(key)); }
      set(key, value) { this.delete(key); this.append(key, value); }
      sort() { this.pairs.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0); }
      entries() { return this.pairs[Symbol.iterator](); }
      keys() { return this.pairs.map(pair => pair[0])[Symbol.iterator](); }
      forEach(fn) { this.pairs.forEach(pair => fn(pair[1], pair[0], this)); }
      [Symbol.iterator]() { return this.entries(); }
      toString() { return this.pairs.map(pair => pair.map(value => encodeURIComponent(String(value))).join('=')).join('&'); }
    };
  }
  if (typeof globalThis.URL === 'undefined') {
    globalThis.URL = class URL {
      constructor(input, base) {
        let text = String(input);
        if (!/^https?:\/\//i.test(text)) {
          if (!base) throw new TypeError('URL requires an HTTP(S) base');
          const parent = new URL(String(base));
          if (text.startsWith('//')) text = parent.protocol + text;
          else if (text.startsWith('?')) text = parent.origin + parent.pathname + text;
          else if (text.startsWith('#')) text = parent.origin + parent.pathname + parent.search + text;
          else text = parent.origin + (text.startsWith('/') ? text : parent.pathname.replace(/[^/]*$/, '') + text);
        }
        const match = text.match(/^(https?:)\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i);
        if (!match) throw new TypeError('Invalid HTTP(S) URL');
        this.protocol = match[1];
        this.host = match[2];
        const parts = [];
        for (const part of (match[3] || '/').split('/')) {
          if (part === '..') parts.pop();
          else if (part !== '.') parts.push(part);
        }
        this.pathname = parts.join('/') || '/';
        this.search = match[4] || '';
        this.hash = match[5] || '';
      }
      get hostname() { return this.host.replace(/:\d+$/, ''); }
      get origin() { return this.protocol + '//' + this.host; }
      get search() { const text = this.searchParams.toString(); return text ? '?' + text : ''; }
      set search(value) { this.searchParams = new URLSearchParams(String(value)); }
      get href() { return this.toString(); }
      toString() { return this.origin + this.pathname + this.search + this.hash; }
    };
  }
  if (typeof globalThis.Headers === 'undefined') {
    globalThis.Headers = class Headers {
      constructor(input = {}) {
        this.values = new Map();
        const entries = typeof input.entries === 'function' ? input.entries() : Object.entries(input);
        for (const [key, value] of entries) this.set(key, value);
      }
      set(key, value) { this.values.set(String(key).toLowerCase(), String(value)); }
      get(key) { return this.values.get(String(key).toLowerCase()) ?? null; }
      forEach(fn) { this.values.forEach((value, key) => fn(value, key, this)); }
      entries() { return this.values.entries(); }
      [Symbol.iterator]() { return this.entries(); }
    };
  }
  if (typeof globalThis.Response === 'undefined') {
    globalThis.Response = class Response {
      constructor(body, options = {}) {
        this._body = body;
        this.status = options.status ?? 200;
        this.ok = this.status >= 200 && this.status < 300;
        this.headers = new Headers(options.headers);
      }
      async json() { return typeof this._body === 'string' ? JSON.parse(this._body) : this._body; }
      async text() { return typeof this._body === 'string' ? this._body : JSON.stringify(this._body); }
      clone() { return new Response(this._body, { status: this.status, headers: this.headers }); }
    };
  }
  if (typeof globalThis.atob === 'undefined') {
    globalThis.atob = function (text) {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      let bits = 0, value = 0, output = '';
      for (const char of String(text).replace(/\s|=/g, '')) {
        const number = chars.indexOf(char);
        if (number < 0) throw new TypeError('Invalid base64');
        value = (value << 6) | number;
        bits += 6;
        if (bits >= 8) { bits -= 8; output += String.fromCharCode((value >> bits) & 255); }
      }
      return output;
    };
  }
  if (typeof globalThis.AbortController === 'undefined') {
    globalThis.AbortController = class AbortController {
      constructor() {
        const listeners = new Set();
        this.signal = {
          aborted: false,
          addEventListener(type, fn) { if (type === 'abort') listeners.add(fn); },
          removeEventListener(type, fn) { if (type === 'abort') listeners.delete(fn); },
          _listeners: listeners,
        };
      }
      abort() {
        if (this.signal.aborted) return;
        this.signal.aborted = true;
        for (const fn of this.signal._listeners) fn({ type: 'abort' });
      }
    };
  }
  // Never turn a real delay/timeout into an immediate callback. Hosts that lack
  // timers reject only affected source paths instead of spinning or aborting all requests.
  globalThis.__LOGVAR_HAS_TIMERS__ = typeof globalThis.setTimeout === 'function';
  if (typeof globalThis.setTimeout === 'undefined') {
    globalThis.setTimeout = function () { throw new Error('当前播放器脚本环境不支持计时器。'); };
    globalThis.clearTimeout = function () {};
  }
})();
