import { importBytes } from '@dan-uni/dan-any/adapters/bili/pb';
import { DanmakuBundleSchema } from '@dan-uni/dan-any/gen/dan_any/v3/bundle_pb.js';
import { fromBinary } from '@bufbuild/protobuf';
import { base64ToBytes, parseDanmakuBase64 } from '../danmu_api/utils/codec-util.js';

async function decodeNativeRecords(base64) {
  const bundle = fromBinary(DanmakuBundleSchema, await importBytes(base64ToBytes(base64)));
  const records = new Map();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const { id, data } of bundle.records) {
    const body = data?.content?.body;
    if (body?.case !== 'native') continue;
    try {
      const text = decoder.decode(body.value);
      if (Array.isArray(JSON.parse(text))) records.set(id, { progress: Number(data.time?.positionMs), text });
    } catch (_) { /* Unsupported or malformed native payload. */ }
  }
  return records;
}

export async function decodeBilibiliSegment(base64) {
  const comments = parseDanmakuBase64(base64);
  // Preserve native IDs, likes, gradients and modes from the current source
  // parser. Only invoke the v3 adapter when advanced text needs conversion.
  if (!comments.some(comment => comment.mode === 7)) return comments;

  try {
    const records = await decodeNativeRecords(base64);
    for (const comment of comments) {
      if (comment.mode !== 7) continue;
      const record = records.get(comment.idStr || String(comment.id));
      if (record?.progress === comment.progress) comment.content = record.text;
    }
  } catch (_) {
    // Existing UTF-8 decoding remains available when the adapter rejects input.
  }
  return comments;
}
