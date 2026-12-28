// Turns each source JPEG into the responsive AVIF/WebP files the gallery serves.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

// Bump when the encoding pipeline changes, so cached derivatives are rebuilt.
const PIPELINE_VERSION = 1;

const exists = (file) =>
  access(file).then(
    () => true,
    () => false,
  );

/** Long edges to generate: the configured ones that fit, plus the source size when it is smaller than the largest. */
export function targetEdges(sourceLongEdge, configured) {
  const max = configured[configured.length - 1];
  const edges = configured.filter((edge) => edge <= sourceLongEdge);
  if (sourceLongEdge < max && !edges.includes(sourceLongEdge)) edges.push(sourceLongEdge);
  return edges;
}

export function scaledSize(width, height, longEdge) {
  const scale = longEdge / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function encoder(pipeline, format, images) {
  return format === 'avif'
    ? pipeline.avif({ quality: images.avifQuality, effort: 4 })
    : pipeline.webp({ quality: images.webpQuality, effort: 5 });
}

/** What tells one version of a photograph from another in the names of its files: the source bytes and how they are encoded. */
export function mediaHash(source, images) {
  return createHash('sha256')
    .update(source)
    .update(JSON.stringify([PIPELINE_VERSION, images.avifQuality, images.webpQuality]))
    .digest('hex')
    .slice(0, 10);
}

/**
 * The files that are online already, for when the cache is empty: GitHub throws it away after a week without builds, and
 * encoding the whole gallery again takes some twenty seconds per photo. Their names carry the hash of the source and of
 * the settings, so the file with the right name is the right file. It comes from the network all the same: only from that
 * address, and only if it is an image of that size, whole, with nothing else in it. To encode everything again, whatever
 * is online, raise PIPELINE_VERSION.
 * Returns a function that gives the content of one of them, or null.
 */
export function publishedAt(baseUrl) {
  let reachable = true;
  const files = async ({ src, width, height, format }) => {
    if (!reachable) return null;
    let buffer;
    try {
      const response = await fetch(new URL(src, baseUrl), { redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (!response.ok) return null;
      buffer = Buffer.from(await response.arrayBuffer());
    } catch {
      reachable = false; // one wait is enough
      return null;
    }
    try {
      const found = await sharp(buffer).metadata();
      // sharp calls AVIF by the name of its container.
      if (found.format !== (format === 'avif' ? 'heif' : format) || found.width !== width || found.height !== height) return null;
      if (found.exif || found.xmp || found.iptc || found.icc) return null;
      await sharp(buffer).stats(); // reads it all: a file that was cut short has a good beginning
    } catch {
      return null; // not an image: it is encoded again
    }
    files.count += 1;
    return buffer;
  };
  files.count = 0;
  return files;
}

/**
 * Generates every derivative of one photo into `outDir/<id>/`.
 * File names carry a hash of the source bytes and encoder settings: a replaced or
 * re-encoded photo gets new URLs, so browser and CDN caches can never serve a stale one.
 * `cacheDir` keeps finished files between runs (CI restores it) because AVIF encoding is slow; what is not there is
 * looked for in the gallery that is online (`published`, see above).
 */
export async function buildDerivatives(photo, config, outDir, cacheDir, published = async () => null) {
  const source = await readFile(photo.filePath);
  const { images } = config;
  const hash = mediaHash(source, images);
  const photoDir = path.join(outDir, photo.id);
  await mkdir(photoDir, { recursive: true });
  await mkdir(cacheDir, { recursive: true });

  const sources = { avif: [], webp: [] };
  let bytes = 0;
  for (const edge of targetEdges(Math.max(photo.width, photo.height), images.longEdges)) {
    const size = scaledSize(photo.width, photo.height, edge);
    for (const format of ['avif', 'webp']) {
      const name = `${photo.id}-${edge}.${hash}.${format}`;
      const src = `media/${photo.id}/${name}`;
      const cached = path.join(cacheDir, name);
      if (!(await exists(cached))) {
        // rotate() applies the EXIF orientation; sharp drops all metadata on output by default,
        // which is exactly what a public gallery wants (no GPS, no serial numbers).
        const pipeline = sharp(source).rotate().resize({ width: size.width, height: size.height, fit: 'fill' });
        const buffer = (await published({ src, format, ...size })) ?? (await encoder(pipeline, format, images).toBuffer());
        // Write then rename: an interrupted build must never leave a truncated file under the final name.
        const partial = `${cached}.${process.pid}.tmp`;
        await writeFile(partial, buffer);
        await rename(partial, cached);
      }
      await copyFile(cached, path.join(photoDir, name));
      bytes += (await readFile(cached)).length;
      sources[format].push({ w: size.width, h: size.height, src });
    }
  }

  // Tiny blurred preview, inlined in the manifest so tiles are never blank while loading.
  const lqipBuffer = await sharp(source).rotate().resize({ width: 24, height: 24, fit: 'inside' }).blur(1).webp({ quality: 35 }).toBuffer();
  const lqip = `data:image/webp;base64,${lqipBuffer.toString('base64')}`;
  return { sources, lqip, bytes, hash };
}

/** 1200x630 JPEG for link previews (JPEG because social crawlers do not all read AVIF/WebP). */
export async function buildShareImage(photo, outDir) {
  const source = await readFile(photo.filePath);
  const buffer = await sharp(source)
    .rotate()
    .resize({ width: 1200, height: 630, fit: 'cover', position: 'attention' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
  // Fixed name on purpose: its URL is written into the skeleton on the personal site, which is
  // not re-uploaded when photos change. A hashed name would turn into a 404 at the next cover change.
  const name = 'share.jpg';
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, name), buffer);
  return { src: `media/${name}`, bytes: buffer.length };
}
