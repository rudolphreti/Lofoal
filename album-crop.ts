import { useEffect, useEffectEvent, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { defaultCrop } from './album-canvas';
import { transformPhoto, wheelZoomFactor, type Box, type Crop, type Point } from './core';

interface CropTarget {
  index: number;
  box: Box;
  image: HTMLImageElement;
  crop: Crop;
}

function gesture(pointers: Map<number, Point>) {
  const [a, b = a] = pointers.values();
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.hypot(b.x - a.x, b.y - a.y),
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
  };
}

export function useAlbumCrop(
  stage: RefObject<HTMLDivElement | null>,
  targetAt: (x: number, y: number) => CropTarget | undefined,
  pointAt: (x: number, y: number) => Point,
  select: (index: number) => void,
  commit: (index: number, crop: Crop) => void,
) {
  const [draft, setDraft] = useState<{ index: number; crop: Crop }>();
  const drag = useRef<
    | (CropTarget & {
        pointers: Map<number, Point>;
        start: ReturnType<typeof gesture>;
        current: Crop;
        changed: boolean;
      })
    | null
  >(null);

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const point = pointAt(event.clientX, event.clientY);
    let active = drag.current;
    if (!active) {
      const target = targetAt(event.clientX, event.clientY);
      if (!target) return;
      const pointers = new Map([[event.pointerId, point]]);
      active = { ...target, pointers, start: gesture(pointers), current: target.crop, changed: false };
      drag.current = active;
      select(active.index);
    } else {
      if (active.pointers.size >= 2) return;
      active.pointers.set(event.pointerId, point);
      active.crop = active.current;
      active.start = gesture(active.pointers);
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active?.pointers.has(event.pointerId)) return;
    active.pointers.set(event.pointerId, pointAt(event.clientX, event.clientY));
    const next = gesture(active.pointers);
    const { start, crop, image, box } = active;
    const factor = start.distance ? Math.max(Number.EPSILON, next.distance / start.distance) : 1;
    const angle = start.distance ? next.angle - start.angle : 0;
    active.current = transformPhoto(
      image.naturalWidth,
      image.naturalHeight,
      box,
      crop,
      factor,
      start.center,
      next.center,
      angle,
    );
    active.changed = true;
    setDraft({ index: active.index, crop: active.current });
  }

  function pointerEnd(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active?.pointers.delete(event.pointerId)) return;
    if (active.pointers.size) {
      active.crop = active.current;
      active.start = gesture(active.pointers);
      return;
    }
    drag.current = null;
    if (active.changed) commit(active.index, active.current);
    setDraft(undefined);
  }

  const wheel = useEffectEvent((event: WheelEvent) => {
    if (drag.current || event.ctrlKey || event.metaKey) return;
    const target = targetAt(event.clientX, event.clientY);
    if (!target) return;
    event.preventDefault();
    const { index, image, box, crop } = target;
    const point = pointAt(event.clientX, event.clientY);
    select(index);
    commit(
      index,
      transformPhoto(
        image.naturalWidth,
        image.naturalHeight,
        box,
        crop ?? defaultCrop,
        wheelZoomFactor(event.deltaY, event.deltaMode),
        point,
      ),
    );
  });

  useEffect(() => {
    const element = stage.current;
    const onWheel = (event: WheelEvent) => wheel(event);
    element?.addEventListener('wheel', onWheel, { passive: false });
    return () => element?.removeEventListener('wheel', onWheel);
  }, [stage]);

  return { draft, pointerDown, pointerMove, pointerEnd };
}
