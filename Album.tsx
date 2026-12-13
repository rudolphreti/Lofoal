import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { ModuleNav } from './ModuleNav';
import { albumTemplates, gridHeight } from './album-templates';
import {
  defaultCrop,
  frameGeometry,
  loadImage,
  paintAlbumPage,
  prepareAlbumPhoto,
  type AlbumTemplate,
} from './album-canvas';
import {
  decodeAlbumFile,
  encodeAlbumFile,
  openAlbum,
  saveAlbum,
  type AlbumPage,
  type AlbumProject,
} from './album-storage';
import type { Crop } from './core';
import { AlbumPhotoToolbar } from './AlbumPhotoToolbar';
import { IconSprite } from './IconSprite';
import { useAlbumCrop } from './album-crop';
import { imageAsset } from './image-assets';
import { albumFilename, canvasPNG, downloadAlbumFile, exportAlbumZIP } from './album-export';

const templates = new Map(albumTemplates.map((template) => [template.name, template]));
const initialProject: AlbumProject = { title: 'Unser Klassenfotoalbum', pages: [] };

export function Album() {
  const [project, setProject] = useState(initialProject);
  const projectRef = useRef(project);
  const database = useRef<IDBDatabase>(null);
  const saveSequence = useRef(0);
  const [loaded, setLoaded] = useState(false);
  const [storage, setStorage] = useState('Album wird geöffnet …');
  const [message, setMessage] = useState('');
  const [importing, setImporting] = useState(false);
  const [projectMessage, setProjectMessage] = useState('');
  const projectInput = useRef<HTMLInputElement>(null);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  const [pageId, setPageId] = useState<string>();
  const activePageId = useRef<string>(undefined);
  const [frame, setFrame] = useState<number>();
  const picker = useRef<HTMLDialogElement>(null);
  const [queuedPages, setQueuedPages] = useState<AlbumPage[]>([]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const fileInput = useRef<HTMLInputElement>(null);
  const upload = useRef<{ pageId: string; frame: number }>(null);
  const pendingPhoto = useRef(false);
  const active = project.pages.find((page) => page.id === pageId);

  useEffect(() => {
    let mounted = true;
    openAlbum()
      .then(
        ({ database: db, project: saved }) => {
          if (!mounted) {
            db.close();
            return;
          }
          database.current = db;
          projectRef.current = saved;
          setProject(saved);
          activePageId.current = saved.pages[0]?.id;
          setPageId(activePageId.current);
          setStorage('Am Gerät gespeichert');
        },
        () => {
          if (mounted) setStorage('Lokaler Speicher nicht verfügbar. Sichere dein Projekt als JSON.');
        },
      )
      .finally(() => {
        if (mounted) setLoaded(true);
      });
    return () => {
      mounted = false;
      database.current?.close();
      database.current = null;
    };
  }, []);

  function update(next: AlbumProject) {
    projectRef.current = next;
    setProject(next);
    const db = database.current;
    if (!db) return;
    const sequence = ++saveSequence.current;
    setStorage('Wird gespeichert …');
    saveAlbum(db, next).then(
      () => {
        if (sequence === saveSequence.current) setStorage('Am Gerät gespeichert');
      },
      () => {
        if (sequence === saveSequence.current) setStorage('Album konnte nicht gespeichert werden.');
      },
    );
  }

  function selectPage(id: string | undefined) {
    activePageId.current = id;
    setPageId(id);
    setFrame(undefined);
    setMessage('');
  }

  function queuePage(template: AlbumTemplate) {
    const page = {
      id: crypto.randomUUID(),
      template: template.name,
      photos: Array<null>(template.frames.length).fill(null),
    };
    setQueuedPages((pages) => [...pages, page]);
  }

  function addQueuedPages() {
    const first = queuedPages[0];
    if (!first) return;
    const current = projectRef.current;
    update({ ...current, pages: [...current.pages, ...queuedPages] });
    picker.current?.close();
    selectPage(first.id);
  }

  function movePage(from: number, to: number) {
    const current = projectRef.current;
    if (from === to || from < 0 || to < 0 || from >= current.pages.length || to >= current.pages.length)
      return;
    update({ ...current, pages: arrayMove(current.pages, from, to) });
  }

  function removePage(index: number) {
    if (!window.confirm('Diese Albumseite entfernen?')) return;
    const pages = project.pages.filter((_, position) => position !== index);
    update({ ...project, pages });
    if (project.pages[index].id === pageId) selectPage((pages[index] ?? pages[index - 1])?.id);
  }

  function choosePhoto(index: number) {
    if (!active || pendingPhoto.current) return;
    upload.current = { pageId: active.id, frame: index };
    fileInput.current?.click();
  }

  function updatePhoto(id: string, index: number, photo: string | null) {
    const current = projectRef.current;
    if (!current.pages.some((page) => page.id === id)) return;
    update({
      ...current,
      pages: current.pages.map((page) =>
        page.id === id
          ? {
              ...page,
              crops: page.photos.map((_, position) =>
                position === index ? null : (page.crops?.[position] ?? null),
              ),
              photos: page.photos.map((source, position) => (position === index ? photo : source)),
            }
          : page,
      ),
    });
  }

  function updateCrop(id: string, index: number, crop: Crop) {
    const current = projectRef.current;
    update({
      ...current,
      pages: current.pages.map((page) =>
        page.id === id && page.photos[index]
          ? {
              ...page,
              crops: page.photos.map((_, position) =>
                position === index ? crop : (page.crops?.[position] ?? null),
              ),
            }
          : page,
      ),
    });
  }

  function receivePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    const target = upload.current;
    upload.current = null;
    if (file && target) void putPhoto(file, target);
  }

  async function putPhoto(file: File, target: { pageId: string; frame: number }) {
    if (pendingPhoto.current) {
      setMessage('Warte, bis das aktuelle Foto eingefügt wurde.');
      return;
    }
    setMessage('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 30 * 1024 * 1024) {
      setMessage('Wähle ein JPG-, PNG- oder WebP-Foto mit höchstens 30 MB.');
      return;
    }
    pendingPhoto.current = true;
    try {
      updatePhoto(target.pageId, target.frame, await prepareAlbumPhoto(file));
      if (activePageId.current === target.pageId) setFrame(target.frame);
    } catch {
      setMessage('Das Foto konnte nicht geöffnet werden.');
    } finally {
      pendingPhoto.current = false;
    }
  }

  function downloadProject() {
    const snapshot = projectRef.current;
    try {
      const blob = new Blob([encodeAlbumFile(snapshot)], { type: 'application/json' });
      downloadAlbumFile(blob, `${albumFilename(snapshot.title)}.json`);
      setProjectMessage('Projekt als JSON gespeichert.');
    } catch {
      setProjectMessage('Die JSON-Datei konnte nicht erstellt werden.');
    }
  }

  async function importProject(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || importing) return;
    setImporting(true);
    setProjectMessage('Albumdatei wird geprüft …');
    try {
      const next = decodeAlbumFile(await file.text());
      // Decode images before replacing the current album. Validate one at a time
      // so large albums do not keep every decoded bitmap in memory.
      for (const page of next.pages) {
        for (const photo of page.photos) {
          if (photo) await loadImage(photo);
        }
      }
      if (
        projectRef.current.pages.length &&
        !window.confirm('Das aktuelle Album durch das importierte Projekt ersetzen?')
      ) {
        setProjectMessage('Import abgebrochen.');
        return;
      }
      update(next);
      selectPage(next.pages[0]?.id);
      setProjectMessage('Album aus JSON geladen.');
    } catch {
      setProjectMessage(
        'Die Datei konnte nicht importiert werden. Wähle ein gültiges Klassenfotoalbum als JSON.',
      );
    } finally {
      setImporting(false);
    }
  }

  async function downloadAlbum() {
    const snapshot = projectRef.current;
    const total = snapshot.pages.length;
    if (!total || exporting) return;
    setExporting(true);
    setExportMessage(`Seiten werden vorbereitet: 0 / ${total}`);
    try {
      await exportAlbumZIP(snapshot, templates, (completed) =>
        setExportMessage(`Seiten werden vorbereitet: ${completed} / ${total}`),
      );
      setExportMessage('ZIP-Download gestartet.');
    } catch {
      setExportMessage('Das Album konnte nicht als ZIP erstellt werden.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <IconSprite />
      <ModuleNav current="album" />
      <main
        className="album"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault();
        }}
        onDrop={(event) => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault();
        }}
      >
        <header className="album-heading">
          <div>
            <h1>Klassenfotoalbum</h1>
            <p id="album-storage" role="status">
              {storage}
            </p>
          </div>
          <label className="album-name">
            Albumname
            <input
              id="album-title"
              maxLength={80}
              value={project.title}
              disabled={!loaded}
              onChange={(event) => update({ ...project, title: event.currentTarget.value })}
            />
          </label>
          <div className="album-export-all">
            <button
              type="button"
              className="button button-primary"
              disabled={exporting || project.pages.length === 0}
              onClick={downloadAlbum}
            >
              Alle Seiten als PNG-ZIP speichern
            </button>
            <span role="status">{exportMessage}</span>
          </div>
          <div className="album-export-all">
            <div className="album-project-actions">
              <button
                type="button"
                className="button button-light"
                disabled={!loaded || importing}
                onClick={() => projectInput.current?.click()}
              >
                <svg aria-hidden="true">
                  <use href="#i-upload" />
                </svg>{' '}
                JSON importieren
              </button>
              <button
                type="button"
                className="button button-light"
                disabled={!loaded}
                onClick={downloadProject}
              >
                <svg aria-hidden="true">
                  <use href="#i-download" />
                </svg>{' '}
                Projekt als JSON speichern
              </button>
            </div>
            <input
              type="file"
              accept="application/json,.json"
              hidden
              ref={projectInput}
              onChange={importProject}
            />
            <span role="status">{projectMessage}</span>
          </div>
        </header>
        <div className="album-layout">
          <aside className="album-sidebar">
            <div className="album-section-heading">
              <h2>Deine Seiten</h2>
              <button
                className="button button-primary"
                type="button"
                disabled={!loaded}
                onClick={() => picker.current?.showModal()}
              >
                Seiten hinzufügen
              </button>
            </div>
            <DndContext
              sensors={sensors}
              collisionDetection={(args) =>
                args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)
              }
              accessibility={{
                screenReaderInstructions: {
                  draggable:
                    'Mit der Leertaste aufnehmen, mit den Pfeiltasten verschieben, mit der Leertaste ablegen oder mit Escape abbrechen.',
                },
                announcements: {
                  onDragStart: () => 'Seite aufgenommen.',
                  onDragOver: ({ over }) =>
                    over
                      ? `Position ${project.pages.findIndex((page) => page.id === over.id) + 1}.`
                      : undefined,
                  onDragEnd: () => 'Seite abgelegt.',
                  onDragCancel: () => 'Verschieben abgebrochen.',
                },
              }}
              onDragEnd={({ active, over }) => {
                if (!over) return;
                const pages = projectRef.current.pages;
                movePage(
                  pages.findIndex((page) => page.id === active.id),
                  pages.findIndex((page) => page.id === over.id),
                );
              }}
            >
              <SortableContext
                items={project.pages.map(({ id }) => id)}
                strategy={verticalListSortingStrategy}
              >
                <ol id="album-pages">
                  {project.pages.map((page, index) => (
                    <SortableAlbumPage
                      key={page.id}
                      page={page}
                      index={index}
                      count={project.pages.length}
                      selected={page.id === pageId}
                      select={() => selectPage(page.id)}
                      move={(direction) => movePage(index, index + direction)}
                      remove={() => removePage(index)}
                    />
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
          </aside>
          <section className="album-editor" aria-label="Albumseite bearbeiten">
            {active ? (
              <AlbumEditor
                key={active.id}
                page={active}
                pageNumber={project.pages.indexOf(active) + 1}
                title={project.title}
                frame={frame}
                selectFrame={setFrame}
                updateCrop={(index, crop) => updateCrop(active.id, index, crop)}
                choosePhoto={choosePhoto}
                dropPhotos={(index, files) => {
                  if (files.length === 1) void putPhoto(files[0], { pageId: active.id, frame: index });
                  else if (files.length > 1) setMessage('Ziehe jeweils ein Foto in einen Rahmen.');
                }}
                removePhoto={(index) => {
                  updatePhoto(active.id, index, null);
                  setFrame(undefined);
                }}
              />
            ) : (
              <div id="album-empty">
                <h2>Wähle Vorlagen für deine Albumseiten</h2>
                <button
                  className="button button-primary"
                  type="button"
                  disabled={!loaded}
                  onClick={() => picker.current?.showModal()}
                >
                  Vorlagen ansehen
                </button>
              </div>
            )}
            <p id="album-message" role="status">
              {message}
            </p>
          </section>
        </div>
        <input
          id="album-file"
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={receivePhoto}
        />
      </main>
      <dialog
        id="album-picker"
        ref={picker}
        aria-labelledby="album-picker-title"
        onClose={() => setQueuedPages([])}
      >
        <div className="album-section-heading">
          <h2 id="album-picker-title">Seitenvorlage auswählen</h2>
          <form method="dialog">
            <button className="button button-light">Abbrechen</button>
          </form>
        </div>
        <p>Wähle Vorlagen in der gewünschten Reihenfolge. Du kannst dieselbe Vorlage mehrfach wählen.</p>
        {queuedPages.length > 0 && (
          <ol className="album-template-queue" aria-label="Ausgewählte Seiten">
            {queuedPages.map((page, index) => (
              <li key={page.id}>
                <span>{page.template}</span>
                <button
                  type="button"
                  className="button button-light"
                  aria-label={`Auswahl ${index + 1} entfernen: ${page.template}`}
                  onClick={() => setQueuedPages((pages) => pages.filter(({ id }) => id !== page.id))}
                >
                  Entfernen
                </button>
              </li>
            ))}
          </ol>
        )}
        <div className="album-picker-actions">
          <span role="status">{queuedPages.length} ausgewählt</span>
          <button
            type="button"
            className="button button-primary"
            disabled={!queuedPages.length}
            onClick={addQueuedPages}
          >
            {queuedPages.length === 1 ? '1 Seite hinzufügen' : `${queuedPages.length} Seiten hinzufügen`}
          </button>
        </div>
        <div id="album-templates">
          {albumTemplates.map((template) => (
            <button
              key={template.file}
              className="album-template"
              type="button"
              onClick={() => queuePage(template)}
            >
              <img
                src={imageAsset(template.file)}
                loading="lazy"
                alt=""
                width={template.width}
                height={template.height}
              />
              {template.name}
            </button>
          ))}
        </div>
      </dialog>
    </>
  );
}

interface SortableAlbumPageProps {
  page: AlbumPage;
  index: number;
  count: number;
  selected: boolean;
  select(): void;
  move(direction: number): void;
  remove(): void;
}

function SortableAlbumPage({ page, index, count, selected, select, move, remove }: SortableAlbumPageProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: page.id, disabled: count < 2 });
  return (
    <li
      ref={setNodeRef}
      className={isDragging ? 'album-page-dragging' : undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <div className="album-page-row">
        <button
          ref={setActivatorNodeRef}
          className="button button-light album-page-handle"
          type="button"
          {...attributes}
          {...listeners}
          disabled={count < 2}
          aria-label={`Seite ${index + 1} ziehen: ${page.template}`}
        >
          <span aria-hidden="true">⠿</span>
        </button>
        <button
          type="button"
          className="album-page-select"
          aria-current={selected || undefined}
          onClick={select}
        >
          {index + 1}. {page.template}
        </button>
      </div>
      <div className="album-page-actions">
        <button
          type="button"
          className="button button-light"
          disabled={index === 0}
          aria-label={`Seite ${index + 1} nach oben verschieben`}
          onClick={() => move(-1)}
        >
          ↑
        </button>
        <button
          type="button"
          className="button button-light"
          disabled={index === count - 1}
          aria-label={`Seite ${index + 1} nach unten verschieben`}
          onClick={() => move(1)}
        >
          ↓
        </button>
        <button
          type="button"
          className="button button-light"
          aria-label={`Seite ${index + 1} entfernen`}
          onClick={remove}
        >
          Entfernen
        </button>
      </div>
    </li>
  );
}

interface EditorProps {
  page: AlbumPage;
  pageNumber: number;
  title: string;
  frame: number | undefined;
  selectFrame(index: number | undefined): void;
  updateCrop(index: number, crop: Crop): void;
  choosePhoto(index: number): void;
  dropPhotos(index: number, files: FileList): void;
  removePhoto(index: number): void;
}

function AlbumEditor({
  page,
  pageNumber,
  title,
  frame,
  selectFrame,
  updateCrop,
  choosePhoto,
  dropPhotos,
  removePhoto,
}: EditorProps) {
  const template = templates.get(page.template)!;
  const { gridWidth } = template;
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const images = useRef(new Map<string, { promise: Promise<HTMLImageElement>; image?: HTMLImageElement }>());
  function cachedImage(source: string) {
    const existing = images.current.get(source);
    if (existing) return existing.promise;
    const promise = loadImage(source);
    const entry: { promise: Promise<HTMLImageElement>; image?: HTMLImageElement } = { promise };
    images.current.set(source, entry);
    void promise.then(
      (image) => {
        entry.image = image;
      },
      () => {
        if (images.current.get(source) === entry) images.current.delete(source);
      },
    );
    return promise;
  }
  const [dropFrame, setDropFrame] = useState(-1);
  const [frames, setFrames] = useState<ReturnType<typeof frameGeometry>>([]);
  const [painted, setPainted] = useState<AlbumPage>();
  const [error, setError] = useState('');

  const gesture = useAlbumCrop(
    stage,
    (x, y) => {
      const index = frameAt(x, y);
      const source = page.photos[index];
      const image = source ? images.current.get(source)?.image : undefined;
      if (!image) return;
      return { index, box: frames[index], image, crop: page.crops?.[index] ?? defaultCrop };
    },
    pagePoint,
    selectFrame,
    updateCrop,
  );

  useLayoutEffect(() => setFrames(frameGeometry(template)), [template]);
  useEffect(() => {
    const controller = new AbortController();
    const sources = new Set([...page.photos, imageAsset(template.file)]);
    for (const source of images.current.keys()) {
      if (!sources.has(source)) images.current.delete(source);
    }
    setError('');
    const crops = gesture.draft
      ? page.photos.map((_, index) =>
          index === gesture.draft?.index ? gesture.draft.crop : (page.crops?.[index] ?? null),
        )
      : page.crops;
    paintAlbumPage(canvas.current!, template, page.photos, crops, controller.signal, cachedImage).then(
      () => {
        if (!controller.signal.aborted) setPainted(page);
      },
      () => {
        if (!controller.signal.aborted) setError('Die Seite konnte nicht vollständig geladen werden.');
      },
    );
    return () => controller.abort();
  }, [page, template, gesture.draft]);

  function pagePoint(clientX: number, clientY: number) {
    const bounds = stage.current!.getBoundingClientRect();
    return {
      x: ((clientX - bounds.left) / bounds.width) * gridWidth,
      y: ((clientY - bounds.top) / bounds.height) * gridHeight,
    };
  }

  function frameAt(clientX: number, clientY: number) {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return -1;
    const { x, y } = pagePoint(clientX, clientY);
    return frames.findIndex(({ mask }) => ctx.isPointInPath(mask, x, y));
  }

  async function download() {
    if (!canvas.current) return;
    try {
      const png = await canvasPNG(canvas.current);
      downloadAlbumFile(png, `${albumFilename(title)}-seite-${pageNumber}.png`);
    } catch {
      setError('Die PNG-Datei konnte nicht erstellt werden.');
    }
  }

  return (
    <div id="album-page">
      <div className="album-section-heading">
        <h2>{page.template}</h2>
        <button
          className="button button-primary"
          type="button"
          disabled={painted !== page || !!gesture.draft}
          onClick={download}
        >
          Seite als PNG speichern
        </button>
      </div>
      <div
        ref={stage}
        id="album-stage"
        onPointerDown={gesture.pointerDown}
        onClick={(event) => {
          if (event.target === canvas.current && frameAt(event.clientX, event.clientY) < 0)
            selectFrame(undefined);
        }}
        onPointerMove={gesture.pointerMove}
        onPointerUp={gesture.pointerEnd}
        onPointerCancel={gesture.pointerEnd}
        onLostPointerCapture={gesture.pointerEnd}
        className="page-surface"
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          const index = frameAt(event.clientX, event.clientY);
          event.dataTransfer.dropEffect = index < 0 ? 'none' : 'copy';
          setDropFrame(index);
        }}
        onDragLeave={(event) => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
            setDropFrame(-1);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDropFrame(-1);
          const index = frameAt(event.clientX, event.clientY);
          if (index >= 0) dropPhotos(index, event.dataTransfer.files);
        }}
      >
        <canvas
          id="album-canvas"
          ref={canvas}
          width={template.width}
          height={template.height}
          aria-label="Vorschau der Albumseite"
        />
        <svg
          className="album-crop-targets"
          aria-hidden="true"
          viewBox={`0 0 ${gridWidth} ${gridHeight}`}
          preserveAspectRatio="none"
        >
          {template.frames.map(
            (path, index) =>
              page.photos[index] && (
                <path key={index} d={path} className={frame === index ? 'selected' : undefined} />
              ),
          )}
        </svg>
        {dropFrame >= 0 && (
          <svg
            className="album-drop-preview"
            aria-hidden="true"
            viewBox={`0 0 ${gridWidth} ${gridHeight}`}
            preserveAspectRatio="none"
          >
            <path d={template.frames[dropFrame]} />
          </svg>
        )}
        <div className="page-overlays">
          {frames.map((box, index) => {
            const filled = Boolean(page.photos[index]);
            return (
              <button
                key={index}
                className={filled ? 'album-frame album-frame-filled' : 'album-frame'}
                type="button"
                aria-pressed={frame === index}
                aria-label={`Foto ${index + 1} ${filled ? 'auswählen' : 'hinzufügen'}`}
                style={{
                  left: `${((box.x + box.w / 2) / gridWidth) * 100}%`,
                  top: `${((box.y + box.h / 2) / gridHeight) * 100}%`,
                }}
                onKeyDown={(event) => {
                  if (!filled) return;
                  const step = event.shiftKey ? 10 : 2;
                  const delta = {
                    ArrowLeft: [-step, 0],
                    ArrowRight: [step, 0],
                    ArrowUp: [0, -step],
                    ArrowDown: [0, step],
                  }[event.key];
                  if (!delta) return;
                  event.preventDefault();
                  selectFrame(index);
                  const current = page.crops?.[index] ?? defaultCrop;
                  updateCrop(index, {
                    ...current,
                    offsetX: (current.offsetX ?? 0) + delta[0],
                    offsetY: (current.offsetY ?? 0) + delta[1],
                  });
                }}
                onClick={() => {
                  selectFrame(filled ? index : undefined);
                  if (!filled) choosePhoto(index);
                }}
              >
                {filled ? index + 1 : '+'}
              </button>
            );
          })}
        </div>
      </div>
      {frame !== undefined && frames[frame] && page.photos[frame] && (
        <AlbumPhotoToolbar
          key={frame}
          index={frame}
          frame={frames[frame]}
          gridWidth={gridWidth}
          crop={gesture.draft?.index === frame ? gesture.draft.crop : (page.crops?.[frame] ?? defaultCrop)}
          stage={stage}
          change={(crop) => updateCrop(frame, crop)}
          close={() => selectFrame(undefined)}
          replace={() => choosePhoto(frame)}
          remove={() => removePhoto(frame)}
        />
      )}
      {error && <p role="status">{error}</p>}
    </div>
  );
}
