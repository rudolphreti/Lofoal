import { Zip, ZipPassThrough } from 'fflate';
import { paintAlbumPage, type AlbumTemplate } from './album-canvas';
import type { AlbumProject } from './album-storage';

export function albumFilename(title: string) {
  return (title.trim() || 'Klassenfotoalbum').replace(/[^\p{L}\p{N}_-]+/gu, '-');
}

export function canvasPNG(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG export failed'));
    }, 'image/png');
  });
}

export function downloadAlbumFile(blob: Blob, filename: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export async function exportAlbumZIP(
  { title, pages }: AlbumProject,
  templates: ReadonlyMap<string, AlbumTemplate>,
  reportProgress: (completed: number) => void,
) {
  const canvas = document.createElement('canvas');
  const parts: BlobPart[] = [];
  const archive = new Zip((error, data) => {
    if (error) throw error;
    parts.push(Uint8Array.from(data));
  });
  const name = albumFilename(title);
  const digits = String(pages.length).length;
  try {
    for (const [index, page] of pages.entries()) {
      const template = templates.get(page.template);
      if (!template) throw new Error('Album template unavailable');
      canvas.width = template.width;
      canvas.height = template.height;
      await paintAlbumPage(canvas, template, page.photos, page.crops);
      const png = await canvasPNG(canvas);
      const number = String(index + 1).padStart(digits, '0');
      const entry = new ZipPassThrough(`${name}-seite-${number}.png`);
      archive.add(entry);
      entry.push(new Uint8Array(await png.arrayBuffer()), true);
      reportProgress(index + 1);
    }
    archive.end();
    downloadAlbumFile(new Blob(parts, { type: 'application/zip' }), `${name}.zip`);
  } finally {
    archive.terminate();
  }
}
