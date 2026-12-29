import { UniDB } from '@dan-uni/dan-any/core/main/pure';
import {
  ArtplayerMetadata,
  ArtplayerTransformer,
  BahaMetadata,
  BahaTransformer,
  BiliXmlMetadata,
  BiliXmlTransformerConfigurator,
  DanuniJsonMetadata,
  DanuniJsonTransformerConfigurator,
  DanuniPbMetadata,
  DanuniPbTransformer,
  DdplayAdapter,
  DdplayMetadata,
  DdplayTransformer,
  DplayerMetadata,
  DplayerTransformer,
  VodMetadata,
  VodTransformer
} from '@dan-uni/dan-any/adapters';

export const danAnyFormats = [
  ArtplayerMetadata.type,
  BahaMetadata.type,
  BiliXmlMetadata.type,
  DanuniJsonMetadata.type,
  DanuniPbMetadata.type,
  DdplayMetadata.type,
  DplayerMetadata.type,
  VodMetadata.type
];

// The embedded Node 18 lacks copying array methods used by the adapters.
for (const [name, method] of [['toSorted', 'sort'], ['toReversed', 'reverse']]) {
  if (!Array.prototype[name]) Object.defineProperty(Array.prototype, name, {
    configurable: true, writable: true,
    value: function (...args) { return Array.from(this)[method](...args); }
  });
}

export async function convertDanAny(danmuData, format) {
  if (!danAnyFormats.includes(format)) return null;
  // In pinned 2.3.9 init() shares module-level maps. close() replaces only
  // this pure in-memory instance's maps. Detach before the first async import.
  const db = new UniDB().init();
  db.close();
  await db.import(DdplayAdapter(danmuData));

  if (format === VodMetadata.type) return { type: 'json', data: db.export(VodTransformer) };
  if (format === BahaMetadata.type) return { type: 'json', data: db.export(BahaTransformer) };
  if (format === DdplayMetadata.type) return { type: 'json', data: db.export(DdplayTransformer) };
  if (format === BiliXmlMetadata.type) return { type: 'xml', data: db.export(BiliXmlTransformerConfigurator()) };
  if (format === DplayerMetadata.type) return { type: 'json', data: db.export(DplayerTransformer) };
  if (format === DanuniPbMetadata.type) return { type: 'binary', data: db.export(DanuniPbTransformer), filename: 'danuni.binpb' };
  if (format === ArtplayerMetadata.type) return { type: 'json', data: db.export(ArtplayerTransformer) };
  if (format === DanuniJsonMetadata.type) return { type: 'json', data: db.export(DanuniJsonTransformerConfigurator()) };

  return null;
}
