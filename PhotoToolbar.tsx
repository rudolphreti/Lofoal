import type { ComponentPropsWithRef, Ref } from 'react';

interface PhotoToolbarProps {
  hidden?: boolean;
  title?: string;
  toolbarRef?: Ref<HTMLDivElement>;
  actions?: {
    close(): void;
    zoomIn(): void;
    zoomOut(): void;
    replace(): void;
    reset(): void;
    remove(): void;
    rotateLeft(): void;
    rotateRight(): void;
  };
  rangeInput?: ComponentPropsWithRef<'input'>;
  scaleInput?: ComponentPropsWithRef<'input'>;
  rotationInput?: ComponentPropsWithRef<'input'>;
}

export function PhotoToolbar({
  hidden,
  title = 'Foto 01',
  toolbarRef,
  actions,
  rangeInput,
  scaleInput,
  rotationInput,
}: PhotoToolbarProps) {
  return (
    <div
      id="photo-toolbar"
      className="photo-toolbar"
      role="toolbar"
      aria-label="Werkzeuge für das ausgewählte Foto"
      hidden={hidden}
      ref={toolbarRef}
    >
      <div className="photo-toolbar-top">
        <strong id="selected-title">{title}</strong>
        <span>Zwei Finger: Zoom und Drehung</span>
        <button
          id="close-photo-tools"
          onClick={actions?.close}
          className="icon-button"
          aria-label="Bildausschnitt bestätigen"
        >
          <svg>
            <use href="#i-check" />
          </svg>
        </button>
      </div>
      <div className="photo-toolbar-controls">
        <button
          id="photo-minus"
          onClick={actions?.zoomOut}
          className="icon-button"
          aria-label="Foto verkleinern"
        >
          −
        </button>
        <input
          id="photo-zoom"
          type="range"
          min="0.001"
          max="6"
          step="0.001"
          defaultValue={rangeInput?.value === undefined ? '1' : undefined}
          {...rangeInput}
          aria-label="Fotovergrößerung"
        />
        <button
          id="photo-plus"
          onClick={actions?.zoomIn}
          className="icon-button"
          aria-label="Foto vergrößern"
        >
          +
        </button>
        <input
          id="photo-scale"
          type="number"
          inputMode="decimal"
          step="any"
          min="0"
          max="600"
          defaultValue="100"
          {...scaleInput}
          aria-label="Fotogröße in Prozent"
          title="Gib einen beliebigen Prozentwert größer als null ein"
        />
        <span className="scale-unit">%</span>
        <span className="toolbar-divider"></span>
        <button
          id="replace-photo"
          onClick={actions?.replace}
          className="icon-button"
          aria-label="Foto austauschen"
          title="Foto austauschen"
        >
          <svg>
            <use href="#i-swap" />
          </svg>
        </button>
        <button
          id="reset-crop"
          onClick={actions?.reset}
          className="icon-button"
          aria-label="Bildausschnitt zurücksetzen"
          title="Bildausschnitt zurücksetzen"
        >
          <svg>
            <use href="#i-reset" />
          </svg>
        </button>
        <button
          id="remove-photo"
          onClick={actions?.remove}
          className="icon-button"
          aria-label="Ausgewähltes Foto entfernen"
          title="Foto entfernen"
        >
          <svg>
            <use href="#i-trash" />
          </svg>
        </button>
      </div>
      <div className="photo-rotation-controls">
        <span>Drehung</span>
        <button
          id="rotate-left"
          onClick={actions?.rotateLeft}
          className="icon-button"
          aria-label="Foto um 90 Grad nach links drehen"
        >
          ↶
        </button>
        <label>
          <input
            id="photo-rotation"
            type="number"
            step="1"
            defaultValue="0"
            {...rotationInput}
            aria-label="Fotodrehung in Grad"
          />
          °
        </label>
        <button
          id="rotate-right"
          onClick={actions?.rotateRight}
          className="icon-button"
          aria-label="Foto um 90 Grad nach rechts drehen"
        >
          ↷
        </button>
      </div>
    </div>
  );
}
