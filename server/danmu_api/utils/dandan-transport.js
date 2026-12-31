// SPDX-License-Identifier: AGPL-3.0-only
import { httpGet } from './http-util.js';

export const anonymousUrl = path => 'https://api.danmaku.weeblify.app/ddp/v1?path=' + encodeURIComponent(path);

// The player bundle creates a separate module instance for each callback.
let playerGet;
export function setPlayerDandanGet(get) { playerGet = get; }
export function dandanGet(path, options) {
  return playerGet ? playerGet(path, options) : httpGet(anonymousUrl(path), options);
}
