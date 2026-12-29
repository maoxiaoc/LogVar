// SPDX-License-Identifier: AGPL-3.0-only
// Only the Android launcher supplies applicationInfo.nativeLibraryDir.
const path = require('node:path');
module.exports = function loadRust(dir) {
  if (!dir || !path.isAbsolute(dir)) return;
  try {
    const addon = {exports:{}};
    process.dlopen(addon, path.join(dir, 'liblogvar_processing.so'));
    const invoke = request => {
      try {
        const answer = addon.exports.transform(JSON.stringify(request));
        return answer === undefined ? undefined : JSON.parse(answer);
      } catch { return undefined; }
    };
    const probe = invoke({op:'title', data:{title:'LogVar 第1集',series:'',movie:false,playback:true}});
    if (probe === 'LogVar') return invoke;
  } catch { /* Older or incompatible installs use the complete JS implementation. */ }
};
