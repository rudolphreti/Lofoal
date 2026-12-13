import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { PhotoToolbar } from './PhotoToolbar';
import { defaultCrop } from './album-canvas';
import { gridHeight } from './album-templates';
import { MAX_PHOTO_ZOOM, normalizeRotation, scalePhotoZoom, type Crop, type Box } from './core';
import { positionPhotoToolbarAt } from './photo-toolbar-position';

interface Props {
  index: number;
  frame: Box;
  gridWidth: number;
  crop: Crop;
  stage: RefObject<HTMLDivElement | null>;
  change(crop: Crop): void;
  close(): void;
  replace(): void;
  remove(): void;
}

export function AlbumPhotoToolbar({ index, frame, gridWidth, crop, stage, change, close, replace, remove }: Props) {
  const toolbar = useRef<HTMLDivElement>(null);
  const scale = useRef<HTMLInputElement>(null);
  const angle = useRef<HTMLInputElement>(null);
  const zoomText = String(Number((crop.zoom * 100).toPrecision(12)));
  const angleText = String(Number((crop.rotation ?? 0).toFixed(1)));

  useLayoutEffect(() => {
    if (scale.current && document.activeElement !== scale.current) scale.current.value = zoomText;
    if (angle.current && document.activeElement !== angle.current) angle.current.value = angleText;
  }, [zoomText, angleText]);

  useLayoutEffect(() => {
    const element = stage.current;
    const menu = toolbar.current;
    const editor = element?.closest('.album-editor');
    if (!element || !menu || !editor) return;

    const reposition = () => {
      const bounds = element.getBoundingClientRect();
      const sx = bounds.width / gridWidth;
      const sy = bounds.height / gridHeight;
      const photo = new DOMRect(bounds.left + frame.x * sx, bounds.top + frame.y * sy, frame.w * sx, frame.h * sy);
      const viewport = editor.getBoundingClientRect();
      if (photo.bottom <= viewport.top || photo.top >= viewport.bottom) {
        menu.hidden = true;
        return;
      }
      positionPhotoToolbarAt(menu, photo, 0, 0);
    };
    reposition();
    const observer = new ResizeObserver(reposition);
    observer.observe(element);
    observer.observe(editor);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [frame, gridWidth, stage]);

  useEffect(() => {
    const listeners = new AbortController();
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (event.target instanceof Element && !event.target.closest('#album-stage, .photo-toolbar, dialog'))
          close();
      },
      { signal: listeners.signal },
    );
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' && !document.querySelector('dialog[open]')) close();
      },
      { signal: listeners.signal },
    );
    return () => listeners.abort();
  }, [close]);

  function blurOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') event.currentTarget.blur();
  }

  return (
    <PhotoToolbar
      title={`Foto ${String(index + 1).padStart(2, '0')}`}
      toolbarRef={toolbar}
      actions={{
        close,
        replace,
        remove,
        reset: () => change(defaultCrop),
        zoomOut: () => change({ ...crop, zoom: scalePhotoZoom(crop.zoom, 1 / 1.1) }),
        zoomIn: () => change({ ...crop, zoom: scalePhotoZoom(crop.zoom, 1.1) }),
        rotateLeft: () => change({ ...crop, rotation: normalizeRotation((crop.rotation ?? 0) - 90) }),
        rotateRight: () => change({ ...crop, rotation: normalizeRotation((crop.rotation ?? 0) + 90) }),
      }}
      rangeInput={{
        value: Math.max(0.001, crop.zoom),
        onChange: (event) => change({ ...crop, zoom: event.currentTarget.valueAsNumber }),
      }}
      scaleInput={{
        ref: scale,
        defaultValue: zoomText,
        onChange: (event) => {
          const zoom = event.currentTarget.valueAsNumber / 100;
          if (zoom > 0 && zoom <= MAX_PHOTO_ZOOM) {
            event.currentTarget.removeAttribute('aria-invalid');
            change({ ...crop, zoom });
          } else event.currentTarget.setAttribute('aria-invalid', 'true');
        },
        onBlur: (event) => {
          event.currentTarget.value = zoomText;
          event.currentTarget.removeAttribute('aria-invalid');
        },
        onKeyDown: blurOnEnter,
      }}
      rotationInput={{
        ref: angle,
        defaultValue: angleText,
        onChange: (event) => {
          const rotation = event.currentTarget.valueAsNumber;
          if (Number.isFinite(rotation)) change({ ...crop, rotation: normalizeRotation(rotation) });
        },
        onBlur: (event) => {
          event.currentTarget.value = angleText;
        },
        onKeyDown: blurOnEnter,
      }}
    />
  );
}
