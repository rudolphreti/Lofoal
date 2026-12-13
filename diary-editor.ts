import { positionPhotoToolbarAt } from './photo-toolbar-position';
import {
  emptyProject,
  validateProject,
  clamp,
  placement,
  scalePhotoZoom,
  normalizeRotation,
  transformPhoto,
  wheelZoomFactor,
  MAX_PHOTO_ZOOM,
  type Box,
  type Point,
  type Photo,
  type DiaryProject,
} from './core.ts';
import { W, H, pages as pageFiles, frames, fields } from './templates.ts';
import { imageAsset } from './image-assets';

type ControlId =
  | 'undo-button'
  | 'redo-button'
  | 'upload-button'
  | 'import-button'
  | 'replace-photo'
  | 'download-png'
  | 'download-json'
  | 'reset-crop'
  | 'remove-photo'
  | 'photo-minus'
  | 'photo-plus'
  | 'rotate-left'
  | 'rotate-right';
type InputId =
  | 'photo-zoom'
  | 'photo-scale'
  | 'photo-rotation'
  | 'project-title'
  | 'photos-input'
  | 'replace-input'
  | 'json-input';
type EditorElement<T extends string> = T extends ControlId
  ? HTMLButtonElement
  : T extends InputId
    ? HTMLInputElement
    : T extends `page-${number}`
      ? HTMLCanvasElement
      : T extends `text-${string}`
        ? HTMLTextAreaElement
        : T extends `${string}-dialog`
          ? HTMLDialogElement
          : HTMLElement;
type Frame = (typeof frames)[number];
type Field = (typeof fields)[number];
interface Gesture {
  center: Point;
  angle: number;
  distance: number;
}
interface Drag {
  kind: 'drag';
  i: number;
  pointers: Map<number, Point>;
  remembered: boolean;
  base: Photo;
  start: Gesture;
}
type Interaction = Drag | { kind: 'wheel'; i: number };
type EditorEvents = HTMLElementEventMap & DocumentEventMap & WindowEventMap;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function startDiary() {
  const listeners = new AbortController();
  const { signal } = listeners;
  function listen<K extends keyof EditorEvents>(
    target: EventTarget,
    type: K,
    handler: (event: EditorEvents[K]) => void,
    options?: AddEventListenerOptions,
  ) {
    target.addEventListener(type, handler as EventListener, { ...options, signal });
  }
  const pages = pageFiles.map(imageAsset);
  function $<T extends string>(id: T): EditorElement<T> {
    const element = document.getElementById(id);
    if (!element) throw new Error(`Bedienelement fehlt: ${id}`);
    return element as EditorElement<T>;
  }

  function canvasContext(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas ist nicht verfügbar.');
    return ctx;
  }
  const icon = (name: string) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const cache = new Map<string, { img: HTMLImageElement; promise: Promise<HTMLImageElement> }>();
  let state = emptyProject(),
    view = 'spread',
    preview = false;
  let selected: number | null = null;
  let db: IDBDatabase | undefined;
  let saveTimer: number | undefined, toastTimer: number | undefined;
  let saveSequence = 0,
    busy = false,
    zoom = 1,
    initialized = false,
    recoveryBlocked = false;
  const history: DiaryProject[] = [];
  let future: DiaryProject[] = [];
  let interaction: Interaction | null = null;
  let pngURLs: string[] = [];
  const clone = structuredClone;

  function toast(message: string, error = false) {
    clearTimeout(toastTimer);
    $('toast').textContent = message;
    $('toast').classList.toggle('error', error);
    $('toast').hidden = false;
    toastTimer = window.setTimeout(
      () => {
        $('toast').hidden = true;
      },
      error ? 7000 : 4200,
    );
  }
  function status(text: string, error = false) {
    $('save-status').replaceChildren(
      Object.assign(document.createElement('span'), { className: 'status-dot' }),
      document.createTextNode(text),
    );
    $('save-status').classList.toggle('error', error);
    $('save-status').title = text;
  }
  function openDatabase() {
    return new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('logbuch-studio', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('projects');
      request.onerror = () => reject(request.error);
      request.onblocked = () =>
        reject(new Error('Schließe andere Tabs mit dem Logbuch und lade die Seite neu.'));
      request.onsuccess = () => resolve(request.result);
    });
  }
  function persist() {
    clearTimeout(saveTimer);
    if (!initialized) return;
    if (recoveryBlocked) {
      status('Lesefehler — JSON importieren', true);
      return;
    }
    if (!db) {
      status('Speichern nicht verfügbar — JSON sichern', true);
      return;
    }
    const sequence = ++saveSequence;
    try {
      const tx = db.transaction('projects', 'readwrite');
      tx.objectStore('projects').put(clone(state), 'active');
      tx.oncomplete = () => {
        if (!signal.aborted && sequence === saveSequence) status('Am Gerät gespeichert');
      };
      tx.onerror = () => {
        if (signal.aborted) return;
        status('Nicht gespeichert — JSON sichern', true);
        toast(
          'Das Projekt konnte nicht am Gerät gespeichert werden. Gib Speicherplatz frei oder lade eine JSON-Sicherungskopie herunter.',
          true,
        );
      };
      tx.onabort = tx.onerror;
    } catch {
      status('Speichern nicht verfügbar — JSON sichern', true);
    }
  }
  function changed(immediate = false) {
    clearPNGDownloads();
    state.updatedAt = new Date().toISOString();
    status('Wird gespeichert …');
    clearTimeout(saveTimer);
    if (immediate) persist();
    else saveTimer = window.setTimeout(persist, 250);
    updateHistoryButtons();
  }
  function remember() {
    history.push(clone(state));
    if (history.length > 24) history.shift();
    future = [];
  }
  function updateHistoryButtons() {
    $('undo-button').disabled = !history.length || busy;
    $('redo-button').disabled = !future.length || busy;
  }
  function restoreHistory(redo = false) {
    if (busy) return;
    const source = redo ? future : history,
      target = redo ? history : future;
    if (!source.length) return;
    target.push(clone(state));
    state = source.pop()!;
    syncAll();
    changed(true);
  }
  function imageFor(src: string) {
    if (!cache.has(src)) {
      const img = new Image();
      const promise = new Promise<HTMLImageElement>((resolve, reject) => {
        img.onload = () => resolve(img);
        img.onerror = () => {
          cache.delete(src);
          reject(new Error('Das Foto konnte nicht gelesen werden. Verwende JPG, PNG oder WebP.'));
        };
      });
      img.src = src;
      cache.set(src, { img, promise });
    }
    return cache.get(src)!.promise;
  }
  function setBusy(value: boolean) {
    busy = value;
    document.body.classList.toggle('busy', value);
    for (const id of [
      'upload-button',
      'import-button',
      'replace-photo',
      'download-png',
      'download-json',
    ] as const)
      $(id).disabled = value;
    $('project-title').disabled = value;
    document
      .querySelectorAll<HTMLTextAreaElement | HTMLButtonElement>('.inline-text,.mood-button')
      .forEach((e) => (e.disabled = value));
    updateOverlays();
    updatePhotoToolbar();
    updateHistoryButtons();
  }
  async function processPhoto(file: File) {
    if (file.size > 30 * 1024 * 1024) throw new Error(`„${file.name}“ ist größer als 30 MB.`);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
      throw new Error(`„${file.name}“: Unterstützt werden JPG, PNG und WebP.`);
    const url = URL.createObjectURL(file);
    try {
      const img = await imageFor(url);
      if (!img.naturalWidth || !img.naturalHeight) throw new Error('Das Foto hat ungültige Abmessungen.');
      const factor = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * factor);
      canvas.height = Math.round(img.naturalHeight * factor);
      const ctx = canvasContext(canvas);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL('image/jpeg', 0.91);
      await imageFor(src);
      return { src, name: file.name.slice(0, 255), zoom: 1, x: 0, y: 0 };
    } finally {
      URL.revokeObjectURL(url);
      cache.delete(url);
    }
  }
  async function addPhotos(files: FileList | null, replacement: number | null = null) {
    if (busy || !files?.length) return;
    const slots =
      replacement === null ? state.photos.map((p, i) => (p ? -1 : i)).filter((i) => i >= 0) : [replacement];
    if (!slots.length) {
      toast('Alle Rahmen sind belegt. Wähle ein Foto und klicke auf „Foto austauschen“.');
      return;
    }
    const picked = [...files].slice(0, slots.length);
    setBusy(true);
    const result: Photo[] = [],
      errors: string[] = [];
    try {
      for (const file of picked) {
        try {
          result.push(await processPhoto(file));
        } catch (error) {
          errors.push(errorText(error));
        }
      }
      if (result.length) {
        remember();
        result.forEach((photo, i) => {
          state.photos[slots[i]] = photo;
        });
        selected = slots[0];
        syncAll();
        changed(true);
        navigator.storage?.persist?.().catch(() => {});
        const extra =
          files.length > slots.length ? ' Weitere Dateien wurden übersprungen. Es gibt 9 Rahmen.' : '';
        toast(`${result.length} ${result.length === 1 ? 'Foto hinzugefügt' : 'Fotos hinzugefügt'}.${extra}`);
      }
      if (errors.length) toast(errors.join(' '), true);
    } catch (error) {
      toast(errorText(error), true);
    } finally {
      setBusy(false);
    }
  }

  function textLayout(ctx: CanvasRenderingContext2D, text: string, field: Field) {
    let size = field.size,
      lines,
      lineHeight;
    const single = field.h <= 35;
    const width = field.w - 4;
    const wrap = () => {
      ctx.font = `${size}px Georgia, "Times New Roman", serif`;
      if (single) return [text.replace(/[\r\n]+/g, ' ')];
      const result = [];
      for (const paragraph of text.split('\n')) {
        let line = '';
        for (const word of paragraph.split(/\s+/)) {
          if (ctx.measureText((line ? line + ' ' : '') + word).width <= width)
            line += (line ? ' ' : '') + word;
          else {
            if (line) result.push(line);
            line = '';
            for (const char of word) {
              if (ctx.measureText(line + char).width > width && line) {
                result.push(line);
                line = '';
              }
              line += char;
            }
          }
        }
        result.push(line);
      }
      return result;
    };
    while (true) {
      lines = wrap();
      lineHeight = field.line ? (field.line * size) / field.size : size * 1.15;
      if (
        (lines.length * lineHeight <= field.h && (!single || ctx.measureText(lines[0]).width <= width)) ||
        size <= 8
      )
        break;
      size -= 0.5;
    }
    const metrics = ctx.measureText('Mg');
    const ascent = metrics.fontBoundingBoxAscent ?? size * 0.9;
    const descent = metrics.fontBoundingBoxDescent ?? size * 0.2;
    return { lines, size, lineHeight, baseline: (lineHeight - ascent - descent) / 2 + ascent };
  }
  function drawWrapped(ctx: CanvasRenderingContext2D, text: string, field: Field) {
    if (!text) return;
    ctx.save();
    const layout = textLayout(ctx, text, field);
    ctx.beginPath();
    ctx.rect(field.x, field.y, field.w, field.h);
    ctx.clip();
    ctx.fillStyle = '#173456';
    ctx.textBaseline = 'alphabetic';
    layout.lines.forEach((line, i) =>
      ctx.fillText(line, field.x + 2, field.y + layout.baseline + i * layout.lineHeight),
    );
    ctx.restore();
  }

  function renderPage(ctx: CanvasRenderingContext2D, page: number) {
    ctx.clearRect(0, 0, W, H);
    const bg = cache.get(pages[page])?.img;
    if (bg?.complete && bg.naturalWidth) ctx.drawImage(bg, 0, 0, W, H);
    frames.forEach((frame, i) => {
      const photo = state.photos[i],
        img = photo && cache.get(photo.src)?.img;
      if (frame.page !== page || !photo || !img?.complete || !img.naturalWidth) return;
      const pos = placement(img.naturalWidth, img.naturalHeight, frame, photo);
      ctx.save();
      ctx.clip(new Path2D(frame.path));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.translate(pos.x + pos.w / 2, pos.y + pos.h / 2);
      ctx.rotate(((photo.rotation ?? 0) * Math.PI) / 180);
      ctx.drawImage(img, -pos.w / 2, -pos.h / 2, pos.w, pos.h);
      ctx.restore();
    });
    fields.filter((f) => f.page === page).forEach((f) => drawWrapped(ctx, state.texts[f.id], f));
  }
  let renderPending = false;
  function render() {
    if (renderPending) return;
    renderPending = true;
    requestAnimationFrame(() => {
      renderPending = false;
      if (signal.aborted) return;
      for (let p = 0; p < 2; p++) renderPage(canvasContext($(`page-${p}`)), p);
    });
  }
  function positionElement(element: HTMLElement, box: Box) {
    element.style.left = `${(box.x / W) * 100}%`;
    element.style.top = `${(box.y / H) * 100}%`;
    element.style.width = `${(box.w / W) * 100}%`;
    element.style.height = `${(box.h / H) * 100}%`;
  }
  function buildOverlays() {
    for (let p = 0; p < 2; p++) $(`overlays-${p}`).replaceChildren();
    frames.forEach((frame, i) => {
      const el = document.createElement('button');
      el.className = 'frame-overlay';
      el.dataset.frame = String(i);
      el.setAttribute('aria-label', `Foto ${i + 1}: ${frame.name}`);
      el.title = 'Klicken, um ein Foto hinzuzufügen. Ziehen, um den Bildausschnitt zu ändern.';
      positionElement(el, frame);
      if (frame.shape === 'Kreis') el.classList.add('circle');
      el.addEventListener('click', () => {
        if (busy || movedPhoto) {
          movedPhoto = false;
          return;
        }
        selectFrame(i);
        if (!state.photos[i]) choosePhoto(i);
      });
      el.addEventListener('dblclick', () => {
        if (!busy && state.photos[i]) choosePhoto(i);
      });
      el.addEventListener('pointerdown', (e) => startDrag(e, i));
      el.addEventListener('pointermove', moveDrag);
      el.addEventListener('pointerup', endDrag);
      el.addEventListener('pointercancel', endDrag);
      el.addEventListener('lostpointercapture', endDrag);
      el.addEventListener(
        'wheel',
        (e) => {
          const photo = state.photos[i];
          if (!photo || busy || interaction?.kind === 'drag') return;
          e.preventDefault();
          selectFrame(i);
          if (!interaction || interaction.i !== i) {
            remember();
            interaction = { kind: 'wheel', i };
          }
          const frame = frames[i],
            img = cache.get(photo.src)!.img;
          state.photos[i] = transformPhoto(
            img.naturalWidth,
            img.naturalHeight,
            frame,
            photo,
            wheelZoomFactor(e.deltaY, e.deltaMode),
            pagePoint(e, frame),
          );
          updatePhotoToolbar();
          render();
          changed();
          clearTimeout(wheelTimer);
          wheelTimer = window.setTimeout(() => {
            interaction = null;
          }, 300);
        },
        { passive: false },
      );
      el.addEventListener('keydown', (e) => {
        const photo = state.photos[i];
        if (!photo || busy || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        selectFrame(i);
        remember();
        const frame = frames[i],
          img = cache.get(photo.src)!.img;
        const scale = $(`page-${frame.page}`).getBoundingClientRect().width / W;
        const amount = (e.shiftKey ? 20 : 3) / scale;
        const dx = e.key === 'ArrowLeft' ? -amount : e.key === 'ArrowRight' ? amount : 0;
        const dy = e.key === 'ArrowUp' ? -amount : e.key === 'ArrowDown' ? amount : 0;
        state.photos[i] = transformPhoto(
          img.naturalWidth,
          img.naturalHeight,
          frame,
          photo,
          1,
          { x: 0, y: 0 },
          { x: dx, y: dy },
        );
        render();
        changed();
      });
      el.addEventListener('dragover', (e) => {
        e.preventDefault();
        el.classList.add('drop-target');
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
      el.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.remove('drop-target');
        selected = i;
        void addPhotos(e.dataTransfer?.files ?? null, i);
      });
      $(`overlays-${frame.page}`).append(el);
    });
    fields.forEach((field) => {
      const input = document.createElement('textarea');
      input.id = `text-${field.id}`;
      input.dataset.field = field.id;
      input.className = 'inline-text';
      input.setAttribute('aria-label', field.label);
      input.title = field.label;
      input.maxLength = field.max;
      input.spellcheck = false;
      input.placeholder = field.id.startsWith('caption')
        ? 'Bildunterschrift hinzufügen …'
        : 'Hier schreiben …';
      input.value = state.texts[field.id];
      input.rows = 1;
      input.wrap = field.h <= 35 ? 'off' : 'soft';
      positionElement(input, field);
      let edited = false;
      input.addEventListener('focus', () => {
        edited = false;
        deselectPhoto();
        if (innerWidth < 700) {
          if (view === 'spread') setView(String(field.page));
          const scale = $(`page-${field.page}`).getBoundingClientRect().width / W;
          if (field.size * scale < 14) {
            zoom = Math.min(4, (zoom * 16) / (field.size * scale));
            updateViewZoom();
          }
          requestAnimationFrame(() => input.scrollIntoView({ block: 'center', inline: 'center' }));
        }
      });
      input.addEventListener('input', () => {
        if (busy) return;
        if (!edited) {
          remember();
          edited = true;
        }
        state.texts[field.id] = input.value;
        syncInlineMetrics();
        render();
        changed();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (field.h <= 35 || e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          input.blur();
        }
      });
      input.addEventListener('beforeinput', (e) => {
        if (field.h <= 35 && e.inputType === 'insertLineBreak') e.preventDefault();
      });
      input.addEventListener('paste', (e) => {
        if (field.h > 35) return;
        const text = e.clipboardData?.getData('text/plain') ?? '';
        if (!/[\r\n]/.test(text)) return;
        e.preventDefault();
        const start = input.selectionStart,
          end = input.selectionEnd;
        const cleaned = text
          .replace(/[\r\n]+/g, ' ')
          .slice(0, field.max - (input.value.length - end + start));
        input.setRangeText(cleaned, start, end, 'end');
        input.dispatchEvent(new Event('input'));
      });
      input.addEventListener('blur', () => {
        edited = false;
        input.scrollTop = 0;
        input.scrollLeft = 0;
        persist();
      });
      $(`overlays-${field.page}`).append(input);
    });
    updateOverlays();
  }

  let wheelTimer: number | undefined,
    movedPhoto = false,
    replacementTarget: number | null = null;
  function choosePhoto(i: number) {
    replacementTarget = i;
    $('replace-input').click();
  }
  function pagePoint(e: { clientX: number; clientY: number }, frame: Frame) {
    const rect = $(`page-${frame.page}`).getBoundingClientRect();
    return { x: ((e.clientX - rect.left) * W) / rect.width, y: ((e.clientY - rect.top) * H) / rect.height };
  }
  function gesturePoints(pointers: Map<number, Point>): Gesture {
    const points = [...pointers.values()];
    const a = points[0],
      b = points[1] ?? a;
    return {
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      distance: Math.hypot(a.x - b.x, a.y - b.y),
    };
  }
  function rebaseDrag(drag: Drag) {
    drag.base = clone(state.photos[drag.i]!);
    drag.start = gesturePoints(drag.pointers);
  }
  function startDrag(e: PointerEvent, i: number) {
    const photo = state.photos[i];
    if (busy || !photo || e.button !== 0) return;
    if (interaction?.kind === 'drag' && interaction.i !== i) return;
    if (interaction?.kind !== 'drag') {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      selectFrame(i);
      clearTimeout(wheelTimer);
      movedPhoto = false;
      const point = pagePoint(e, frames[i]);
      interaction = {
        kind: 'drag',
        i,
        pointers: new Map(),
        remembered: false,
        base: clone(photo),
        start: { center: point, angle: 0, distance: 0 },
      };
    }
    const drag = interaction;
    if (drag.pointers.size >= 2) return;
    drag.pointers.set(e.pointerId, pagePoint(e, frames[i]));
    rebaseDrag(drag);
    if (e.currentTarget instanceof Element) e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  function moveDrag(e: PointerEvent) {
    const drag = interaction;
    if (drag?.kind !== 'drag' || !drag.pointers.has(e.pointerId)) return;
    drag.pointers.set(e.pointerId, pagePoint(e, frames[drag.i]));
    const current = gesturePoints(drag.pointers);
    const scale = $(`page-${frames[drag.i].page}`).getBoundingClientRect().width / W;
    const rotationDelta = drag.start.distance > 0 ? normalizeRotation(current.angle - drag.start.angle) : 0;
    const movement = Math.hypot(
      current.center.x - drag.start.center.x,
      current.center.y - drag.start.center.y,
    );
    if (
      !drag.remembered &&
      Math.max(
        movement,
        Math.abs(current.distance - drag.start.distance),
        (Math.abs(rotationDelta) * drag.start.distance) / 60,
      ) *
        scale <
        2
    )
      return;
    if (!drag.remembered) {
      remember();
      drag.remembered = true;
    }
    movedPhoto = true;
    const img = cache.get(drag.base.src)!.img;
    const factor = drag.start.distance > 0 ? current.distance / drag.start.distance : 1;
    state.photos[drag.i] = transformPhoto(
      img.naturalWidth,
      img.naturalHeight,
      frames[drag.i],
      drag.base,
      Math.max(factor, Number.EPSILON),
      drag.start.center,
      current.center,
      rotationDelta,
    );
    updatePhotoToolbar();
    render();
    changed();
    e.preventDefault();
  }
  function endDrag(e: PointerEvent) {
    const drag = interaction;
    if (drag?.kind !== 'drag' || !drag.pointers.has(e.pointerId)) return;
    drag.pointers.delete(e.pointerId);
    if (drag.pointers.size) rebaseDrag(drag);
    else {
      interaction = null;
      if (drag.remembered) changed(true);
    }
  }
  function updateOverlays() {
    document.querySelectorAll<HTMLButtonElement>('[data-frame]').forEach((el) => {
      const i = Number(el.dataset.frame),
        filled = !!state.photos[i];
      el.classList.toggle('selected', i === selected);
      el.classList.toggle('filled', filled);
      el.innerHTML = filled ? '' : icon('plus') + '<span>Foto hinzufügen</span>';
      el.setAttribute('aria-pressed', String(i === selected));
      el.disabled = busy;
    });
    document
      .querySelectorAll<HTMLElement>('[data-mood]')
      .forEach((el) => el.setAttribute('aria-pressed', String(Number(el.dataset.mood) === state.mood)));
    for (let p = 0; p < 2; p++) $(`overlays-${p}`).classList.toggle('preview', preview);
    syncInlineMetrics();
  }
  function selectFrame(i: number) {
    selected = i;
    zoomEditing = false;
    if (view !== 'spread' && Number(view) !== frames[i].page) setView(String(frames[i].page));
    updateOverlays();
    updatePhotoToolbar();
  }
  function deselectPhoto() {
    selected = null;
    updateOverlays();
    updatePhotoToolbar();
  }
  function updatePhotoToolbar() {
    const photo = selected === null ? null : state.photos[selected];
    $('photo-toolbar').hidden = !photo || preview;
    if (!photo || selected === null) return;
    $('selected-title').textContent = `Foto ${String(selected + 1).padStart(2, '0')}`;
    $('photo-zoom').value = String(photo.zoom);
    if (document.activeElement !== $('photo-rotation'))
      $('photo-rotation').value = String(Number((photo.rotation ?? 0).toFixed(1)));
    if (document.activeElement !== $('photo-scale')) {
      $('photo-scale').value = String(Number((photo.zoom * 100).toPrecision(12)));
      $('photo-scale').removeAttribute('aria-invalid');
    }
    for (const id of [
      'photo-zoom',
      'photo-scale',
      'reset-crop',
      'remove-photo',
      'photo-minus',
      'photo-plus',
      'photo-rotation',
      'rotate-left',
      'rotate-right',
    ] as const)
      $(id).disabled = busy;
    positionPhotoToolbar();
  }
  function positionPhotoToolbar() {
    const toolbar = $('photo-toolbar');
    if (selected === null || !state.photos[selected] || preview) {
      toolbar.hidden = true;
      return;
    }
    const el = document.querySelector(`[data-frame="${selected}"]`);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const topEdge = document.querySelector('.workspace-toolbar')!.getBoundingClientRect().bottom;
    positionPhotoToolbarAt(toolbar, rect, topEdge);
  }
  const measure = canvasContext(document.createElement('canvas'));
  function syncInlineMetrics() {
    for (const field of fields) {
      const input = document.getElementById(`text-${field.id}`);
      if (!input) continue;
      const scale = $(`page-${field.page}`).getBoundingClientRect().width / W;
      if (!scale) continue;
      const layout = textLayout(measure, state.texts[field.id], field);
      input.style.fontSize = `${layout.size * scale}px`;
      input.style.lineHeight = `${layout.lineHeight * scale}px`;
      input.style.paddingLeft = `${2 * scale}px`;
      input.style.paddingRight = `${2 * scale}px`;
    }
  }
  function setView(value: string | undefined) {
    view = value ?? 'spread';
    document
      .querySelectorAll<HTMLElement>('[data-view]')
      .forEach((el) => el.classList.toggle('active', el.dataset.view === view));
    $('spread').classList.toggle('single', view !== 'spread');
    document
      .querySelectorAll<HTMLElement>('.page-wrap')
      .forEach((el) => (el.hidden = view !== 'spread' && el.dataset.page !== view));
    zoom = 1;
    updateViewZoom();
  }
  function updateViewZoom() {
    $('spread').style.width = `${zoom * 100}%`;
    $('spread').style.maxWidth = zoom === 1 ? (view === 'spread' ? '1260px' : '900px') : 'none';
    $('fit-button').textContent = zoom === 1 ? 'Einpassen' : `${Math.round(zoom * 100)}%`;
    requestAnimationFrame(() => {
      if (!signal.aborted) {
        syncInlineMetrics();
        positionPhotoToolbar();
      }
    });
  }
  function syncAll() {
    $('project-title').value = state.title;
    $('photo-count').textContent = `${state.photos.filter(Boolean).length} / 9`;
    for (const field of fields) $(`text-${field.id}`).value = state.texts[field.id];
    updateOverlays();
    updatePhotoToolbar();
    render();
    updateHistoryButtons();
  }

  function download(blob: Blob, name: string) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
  function filename() {
    return (state.title.trim() || 'piraten-logbuch').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 80);
  }
  function clearPNGDownloads() {
    pngURLs.forEach((url) => URL.revokeObjectURL(url));
    pngURLs = [];
    $('png-downloads').hidden = true;
    $('png-download-links').replaceChildren();
  }
  async function exportPNG() {
    if (busy) return;
    setBusy(true);
    try {
      await Promise.all(
        [...pages, ...state.photos.filter((p) => p !== null).map((p) => p.src)].map(imageFor),
      );
      const blobs = await Promise.all(
        pages.map(async (_, page) => {
          const canvas = document.createElement('canvas');
          canvas.width = W;
          canvas.height = H;
          renderPage(canvasContext(canvas), page);
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
          if (!blob) throw new Error(`Die PNG-Datei für Seite ${page + 1} konnte nicht erstellt werden.`);
          return blob;
        }),
      );
      clearPNGDownloads();
      blobs.forEach((blob, page) => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        pngURLs.push(link.href);
        link.download = `${filename()}-seite-${page + 1}.png`;
        link.className = 'button button-light';
        link.textContent = `Seite ${page + 1} herunterladen`;
        $('png-download-links').append(link);
      });
      $('png-downloads').hidden = false;
      // Keep individual links available if the browser limits automatic downloads.
      $('png-download-links')
        .querySelectorAll('a')
        .forEach((link) => link.click());
      toast('Zwei einzelne PNG-Dateien sind fertig — eine pro Seite.');
    } catch (error) {
      toast(errorText(error), true);
    } finally {
      setBusy(false);
    }
  }
  async function importJSON(file?: File) {
    if (!file || busy) return;
    if (file.size > 120 * 1024 * 1024) {
      toast('Die JSON-Datei ist größer als 120 MB.', true);
      return;
    }
    setBusy(true);
    try {
      const project = validateProject(JSON.parse(await file.text()));
      await Promise.all(project.photos.filter((p) => p !== null).map((p) => imageFor(p.src)));
      remember();
      state = project;
      recoveryBlocked = false;
      syncAll();
      changed(true);
      toast('Projekt geladen. Du kannst deine Geschichte weiterschreiben.');
    } catch (error) {
      toast(
        error instanceof SyntaxError
          ? 'Ungültige JSON-Datei. Wähle eine aus Logbuch exportierte Datei.'
          : errorText(error),
        true,
      );
    } finally {
      setBusy(false);
    }
  }

  listen($('upload-button'), 'click', () => $('photos-input').click());
  listen($('photos-input'), 'change', async () => {
    await addPhotos($('photos-input').files);
    $('photos-input').value = '';
  });
  listen($('replace-photo'), 'click', () => {
    if (selected !== null) choosePhoto(selected);
  });
  listen($('replace-input'), 'change', async () => {
    const target = replacementTarget ?? selected;
    if (target !== null) await addPhotos($('replace-input').files, target);
    replacementTarget = null;
    $('replace-input').value = '';
  });
  listen($('import-button'), 'click', () => $('json-input').click());
  listen($('json-input'), 'change', async () => {
    await importJSON($('json-input').files?.[0]);
    $('json-input').value = '';
  });
  listen($('remove-photo'), 'click', () => {
    if (busy || selected === null || !state.photos[selected]) return;
    remember();
    state.photos[selected] = null;
    syncAll();
    changed(true);
    toast('Foto entfernt. Du kannst diese Änderung rückgängig machen.');
  });
  listen($('reset-crop'), 'click', () => {
    if (busy || selected === null || !state.photos[selected]) return;
    remember();
    Object.assign(state.photos[selected]!, { zoom: 1, x: 0, y: 0, offsetX: 0, offsetY: 0, rotation: 0 });
    updatePhotoToolbar();
    render();
    changed(true);
  });
  let zoomEditing = false;
  listen($('photo-zoom'), 'input', () => {
    if (busy || selected === null || !state.photos[selected]) return;
    if (!zoomEditing) {
      remember();
      zoomEditing = true;
    }
    state.photos[selected]!.zoom = Number($('photo-zoom').value);
    updatePhotoToolbar();
    render();
    changed();
  });
  listen($('photo-zoom'), 'change', () => {
    zoomEditing = false;
    persist();
  });
  listen($('photo-zoom'), 'blur', () => {
    zoomEditing = false;
  });
  listen($('photo-scale'), 'input', () => {
    if (busy || selected === null || !state.photos[selected]) return;
    const value = Number($('photo-scale').value),
      photoZoom = value / 100;
    if (
      !$('photo-scale').value ||
      !Number.isFinite(photoZoom) ||
      photoZoom <= 0 ||
      photoZoom > MAX_PHOTO_ZOOM
    ) {
      $('photo-scale').setAttribute('aria-invalid', 'true');
      return;
    }
    $('photo-scale').removeAttribute('aria-invalid');
    if (!zoomEditing) {
      remember();
      zoomEditing = true;
    }
    state.photos[selected]!.zoom = photoZoom;
    updatePhotoToolbar();
    render();
    changed();
  });
  listen($('photo-scale'), 'blur', () => {
    zoomEditing = false;
    updatePhotoToolbar();
    persist();
  });
  listen($('photo-scale'), 'keydown', (e) => {
    if (e.key === 'Enter') $('photo-scale').blur();
  });
  let rotationEditing = false;
  function rotateSelected(angle: number) {
    if (busy || selected === null || !state.photos[selected]) return;
    state.photos[selected]!.rotation = normalizeRotation(angle);
    updatePhotoToolbar();
    render();
    changed();
  }
  listen($('photo-rotation'), 'input', () => {
    if (
      busy ||
      selected === null ||
      !state.photos[selected] ||
      !$('photo-rotation').value ||
      !Number.isFinite(Number($('photo-rotation').value))
    )
      return;
    if (!rotationEditing) {
      remember();
      rotationEditing = true;
    }
    rotateSelected(Number($('photo-rotation').value));
  });
  listen($('photo-rotation'), 'blur', () => {
    rotationEditing = false;
    $('photo-rotation').value = String(selected === null ? 0 : (state.photos[selected]?.rotation ?? 0));
    persist();
  });
  listen($('photo-rotation'), 'keydown', (e) => {
    if (e.key === 'Enter') $('photo-rotation').blur();
  });
  for (const [id, delta] of [
    ['rotate-left', -90],
    ['rotate-right', 90],
  ] as const) {
    listen($(id), 'click', () => {
      if (busy || selected === null || !state.photos[selected]) return;
      remember();
      rotateSelected((state.photos[selected]!.rotation ?? 0) + delta);
      persist();
    });
  }
  let titleEditing = false;
  listen($('project-title'), 'input', () => {
    if (!titleEditing) {
      remember();
      titleEditing = true;
    }
    state.title = $('project-title').value;
    changed();
  });
  listen($('project-title'), 'blur', () => {
    titleEditing = false;
    persist();
  });
  listen($('undo-button'), 'click', () => restoreHistory());
  listen($('redo-button'), 'click', () => restoreHistory(true));
  document
    .querySelectorAll<HTMLElement>('[data-view]')
    .forEach((el) => listen(el, 'click', () => setView(el.dataset.view)));
  listen($('preview-button'), 'click', () => {
    preview = !preview;
    $('preview-button').setAttribute('aria-pressed', String(preview));
    updateOverlays();
    updatePhotoToolbar();
  });
  listen($('zoom-in'), 'click', () => {
    zoom = clamp(zoom + 0.25, 0.5, 4);
    updateViewZoom();
  });
  listen($('zoom-out'), 'click', () => {
    zoom = clamp(zoom - 0.25, 0.5, 4);
    updateViewZoom();
  });
  listen($('fit-button'), 'click', () => {
    zoom = 1;
    updateViewZoom();
  });
  listen($('export-button'), 'click', () => $('export-dialog').showModal());
  listen($('help-button'), 'click', () => $('help-dialog').showModal());
  document
    .querySelectorAll('.close-dialog')
    .forEach((el) => listen(el, 'click', () => el.closest('dialog')?.close()));
  document.querySelectorAll('dialog').forEach((el) =>
    listen(el, 'click', (e) => {
      if (e.target === el) {
        const r = el.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          el.close();
      }
    }),
  );
  listen($('download-png'), 'click', exportPNG);
  listen($('download-json'), 'click', () => {
    persist();
    download(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }), `${filename()}.json`);
    $('export-dialog').close();
    toast('Projekt als JSON mit Fotos, Bildausschnitten und Texten gespeichert.');
  });
  const dropZone = $('upload-button');
  listen(dropZone, 'dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragging');
  });
  listen(dropZone, 'dragleave', () => dropZone.classList.remove('dragging'));
  listen(dropZone, 'drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragging');
    void addPhotos(e.dataTransfer?.files ?? null);
  });
  listen(document, 'dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  listen(document, 'drop', (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  listen($('close-photo-tools'), 'click', deselectPhoto);
  function changePhotoZoom(factor: number) {
    if (busy || selected === null || !state.photos[selected]) return;
    const photo = state.photos[selected]!;
    remember();
    photo.zoom = scalePhotoZoom(photo.zoom, factor);
    updatePhotoToolbar();
    render();
    changed();
  }
  listen($('photo-minus'), 'click', () => changePhotoZoom(1 / 1.1));
  listen($('photo-plus'), 'click', () => changePhotoZoom(1.1));
  listen(document, 'pointerdown', (e) => {
    if (
      selected !== null &&
      e.target instanceof Element &&
      !e.target.closest('.frame-overlay,.photo-toolbar,#replace-input')
    )
      deselectPhoto();
  });
  listen(document, 'keydown', (e) => {
    if (!(e.target instanceof Element)) return;
    if (e.key === 'Escape' && !e.target.closest('dialog')) deselectPhoto();
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'z' &&
      !['INPUT', 'TEXTAREA'].includes(e.target.tagName)
    ) {
      e.preventDefault();
      restoreHistory(e.shiftKey);
    }
  });
  listen(window, 'scroll', positionPhotoToolbar, { capture: true });
  listen(window, 'resize', () => {
    syncInlineMetrics();
    positionPhotoToolbar();
  });
  const pageObserver = new ResizeObserver(() => {
    syncInlineMetrics();
    positionPhotoToolbar();
  });
  document.querySelectorAll('.page-surface').forEach((el) => pageObserver.observe(el));
  listen(document, 'visibilitychange', () => {
    if (document.hidden) persist();
  });
  listen(window, 'pagehide', persist);

  async function init() {
    setBusy(true);
    status('Projekt wird geladen …');
    buildOverlays();
    syncAll();
    if (innerWidth < 700) setView('0');
    let storageReady = false;
    try {
      const database = await openDatabase();
      if (signal.aborted) {
        database.close();
        return;
      }
      db = database;
      const saved = await new Promise((resolve, reject) => {
        const request = database.transaction('projects').objectStore('projects').get('active');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (signal.aborted) return;
      if (saved) {
        try {
          const project = validateProject(saved);
          await Promise.all(project.photos.filter((p) => p !== null).map((p) => imageFor(p.src)));
          if (signal.aborted) return;
          state = project;
          syncAll();
        } catch {
          if (signal.aborted) return;
          toast(
            'Das gespeicherte Projekt konnte nicht gelesen werden. Importiere eine JSON-Sicherungskopie. Der vorhandene Stand wird nicht überschrieben.',
            true,
          );
          recoveryBlocked = true;
          status('Lesefehler — JSON importieren', true);
        }
      }
      storageReady = !recoveryBlocked;
    } catch {
      if (signal.aborted) return;
      status('Speichern nicht verfügbar — JSON sichern', true);
      toast(
        'Dieser Browser blockiert das lokale Speichern. Sichere dein Projekt über den JSON-Export.',
        true,
      );
    }
    try {
      await Promise.all(pages.map(imageFor));
      if (!signal.aborted) render();
    } catch {
      if (signal.aborted) return;
      toast('Die Vorlage konnte nicht geladen werden. Lade die Seite neu.', true);
    }
    if (!signal.aborted) {
      initialized = true;
      setBusy(false);
      if (storageReady) status('Am Gerät gespeichert');
    }
  }
  void init();
  return () => {
    listeners.abort();
    pageObserver.disconnect();
    clearTimeout(saveTimer);
    clearTimeout(toastTimer);
    clearTimeout(wheelTimer);
    pngURLs.forEach((url) => URL.revokeObjectURL(url));
    document.body.classList.remove('busy');
    db?.close();
  };
}
