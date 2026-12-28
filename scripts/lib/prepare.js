// Turns an exported photograph into what may enter a public repository: reduced, in sRGB, nothing but pixels.
import sharp from 'sharp';
import YAML from 'yaml';
import { readEmbedded } from './exif.js';

/** Returns { data, info, exif, hasGps }: the clean JPEG, and the shooting data read from the original. */
export async function prepareImage(input, images) {
  const { exif, hasGps } = await readEmbedded(input);
  const edge = images.sourceMaxEdge;
  // rotate() bakes in the EXIF orientation before the metadata is dropped;
  // sharp writes no metadata unless asked to, and converts to sRGB.
  const reduced = sharp(input).rotate().resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true });
  let made;
  // Woods and gravel can weigh more than the limit at the usual quality. A little less is not seen, a refusal is.
  for (const quality of [90, 85, 80, 72]) {
    made = await reduced.clone().jpeg({ quality, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer({ resolveWithObject: true });
    if (made.data.length <= images.sourceMaxBytes) break;
  }
  return { ...made, exif, hasGps };
}

const HEADER = `# Testi e dati di scatto di questa fotografia.
# "en" è facoltativo: se manca, la pagina inglese mostra il testo italiano.
# location: tienila generica (valle, zona), è un sito pubblico.
# Un testo con i due punti va tra virgolette: it: "Alba: il primo sole".
`;

/** The text of a sidecar file. extra: a line of instructions to put after the first one. */
export function sidecarText(doc, extra = '') {
  const [first, ...rest] = HEADER.split('\n');
  return [first, ...(extra ? [extra] : []), ...rest].join('\n') + YAML.stringify(doc);
}
