import { clamp } from './core';

export function positionPhotoToolbarAt(toolbar: HTMLElement, rect: DOMRect, topEdge: number, footer = 42) {
  const visible =
    rect.bottom > topEdge && rect.top < innerHeight - footer && rect.right > 0 && rect.left < innerWidth;
  toolbar.hidden = !visible;
  if (!visible || innerWidth <= 700) return;
  const { offsetWidth: width, offsetHeight: height } = toolbar;
  toolbar.style.left = `${clamp(rect.left + rect.width / 2 - width / 2, 12, innerWidth - width - 12)}px`;
  const below = rect.bottom + 12;
  const top = below + height < innerHeight - footer - 6 ? below : rect.top - height - 12;
  toolbar.style.top = `${clamp(top, topEdge + 8, innerHeight - height - footer - 6)}px`;
}
