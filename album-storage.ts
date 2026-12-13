import { MAX_PHOTO_ZOOM, type Crop } from './core';
import { albumTemplates } from './album-templates';

interface SavedPage {
  template: string;
  photos: (string | null)[];
  crops?: (Crop | null)[];
}
export interface AlbumPage extends SavedPage {
  id: string;
}
export interface AlbumProject {
  title: string;
  pages: AlbumPage[];
}

function resultOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function openAlbum() {
  const request = indexedDB.open('logbuch-class-album', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('albums');
  const database = await resultOf(request);
  try {
    const saved = await resultOf<unknown>(database.transaction('albums').objectStore('albums').get('active'));
    return { database, project: decodeAlbum(saved) };
  } catch (error) {
    database.close();
    throw error;
  }
}

function decodeAlbum(saved: unknown, strict = false): AlbumProject {
  if (saved === undefined) return { title: 'Unser Klassenfotoalbum', pages: [] };
  if (
    !saved ||
    typeof saved !== 'object' ||
    !('title' in saved) ||
    typeof saved.title !== 'string' ||
    (strict && saved.title.length > 80) ||
    !('pages' in saved) ||
    !Array.isArray(saved.pages)
  ) {
    throw new Error('Ungültiges gespeichertes Album');
  }
  const pages = saved.pages.map((page: unknown): AlbumPage => {
    if (
      !page ||
      typeof page !== 'object' ||
      !('template' in page) ||
      typeof page.template !== 'string' ||
      !('photos' in page) ||
      !Array.isArray(page.photos)
    ) {
      throw new Error('Ungültige gespeicherte Albumseite');
    }
    const template = albumTemplates.find((candidate) => candidate.name === page.template);
    if (
      !template ||
      template.frames.length !== page.photos.length ||
      !page.photos.every(
        (photo: unknown) =>
          photo === null || (typeof photo === 'string' && photo.startsWith('data:image/jpeg;base64,')),
      )
    ) {
      throw new Error('Ungültige Vorlage oder ungültige Fotos');
    }
    const storedCrops = 'crops' in page && Array.isArray(page.crops) ? page.crops : [];
    if (
      strict &&
      'crops' in page &&
      (!Array.isArray(page.crops) || page.crops.length !== page.photos.length)
    ) {
      throw new Error('Ungültige Bildausschnitte');
    }
    const crops = page.photos.map((_, index) => {
      const value = storedCrops[index];
      const crop = readCrop(value);
      if (strict && value != null && !crop) throw new Error('Ungültiger Bildausschnitt');
      return crop;
    });
    return { id: crypto.randomUUID(), template: template.name, photos: page.photos, crops };
  });
  return { title: saved.title, pages };
}

function readCrop(value: unknown): Crop | null {
  if (!value || typeof value !== 'object') return null;
  const { zoom, offsetX, offsetY, rotation } = value as Partial<Crop>;
  if (
    typeof zoom !== 'number' ||
    !Number.isFinite(zoom) ||
    zoom <= 0 ||
    zoom > MAX_PHOTO_ZOOM ||
    ![offsetX, offsetY, rotation].every((part) => part === undefined || Number.isFinite(part))
  )
    return null;
  return { zoom, x: 0, y: 0, offsetX, offsetY, rotation };
}

const albumFormat = 'logbuch-class-album';

function storedAlbum({ title, pages }: AlbumProject) {
  return { title, pages: pages.map(({ template, photos, crops }) => ({ template, photos, crops })) };
}

export function encodeAlbumFile(project: AlbumProject): string {
  return JSON.stringify({ format: albumFormat, version: 1, ...storedAlbum(project) });
}

export function decodeAlbumFile(text: string): AlbumProject {
  const data: unknown = JSON.parse(text);
  if (
    !data ||
    typeof data !== 'object' ||
    !('format' in data) ||
    data.format !== albumFormat ||
    !('version' in data) ||
    data.version !== 1
  ) {
    throw new Error('Nicht unterstützte Albumdatei');
  }
  return decodeAlbum(data, true);
}

export function saveAlbum(database: IDBDatabase, project: AlbumProject): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('albums', 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.objectStore('albums').put(storedAlbum(project), 'active');
  });
}
