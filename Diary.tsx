import { PhotoToolbar } from './PhotoToolbar';
import { IconSprite } from './IconSprite';
import { useEffect } from 'react';
import { ModuleNav } from './ModuleNav';
import { startDiary } from './diary-editor';

export function Diary() {
  useEffect(() => startDiary(), []);
  return (
    <>
      <IconSprite />
      <ModuleNav current="diary" />
      <header className="app-header">
        <a className="brand" href="./" aria-label="Logbuch — Startseite">
          <span className="brand-mark">
            <svg>
              <use href="#i-anchor" />
            </svg>
          </span>
          <span>
            logbuch<span className="brand-dot">.</span>
          </span>
          <span className="studio-label">STUDIO</span>
        </a>
        <span className="header-divider"></span>
        <div className="project-name">
          <input
            id="project-title"
            aria-label="Projektname"
            maxLength={80}
            defaultValue="Unser großes Abenteuer"
          />
          <span className="project-tag">Persönliches Projekt</span>
        </div>
        <div className="header-actions">
          <span id="save-status" className="save-status" role="status">
            <span className="status-dot"></span> Projekt wird geladen …
          </span>
          <button className="button button-quiet" id="help-button" aria-label="So funktioniert’s">
            <svg>
              <use href="#i-info" />
            </svg>
          </button>
          <span className="action-divider"></span>
          <button className="button button-light" id="upload-button">
            <svg>
              <use href="#i-plus" />
            </svg>
            <span>Fotos hinzufügen</span>
          </button>
          <button className="button button-light" id="import-button">
            <svg>
              <use href="#i-upload" />
            </svg>
            <span>JSON importieren</span>
          </button>
          <button className="button button-primary" id="export-button">
            <svg>
              <use href="#i-download" />
            </svg>
            Exportieren<span className="export-count">2</span>
          </button>
        </div>
      </header>
      <main className="editor">
        <section className="workspace" aria-label="Logbuch bearbeiten">
          <div className="workspace-toolbar">
            <div className="view-switch" role="group" aria-label="Seitenansicht">
              <button className="active" data-view="spread">
                <svg>
                  <use href="#i-book" />
                </svg>
                Beide Seiten
              </button>
              <button data-view="0">1</button>
              <button data-view="1">2</button>
            </div>
            <p className="editing-hint">
              Klicke auf einen Rahmen für ein Foto oder auf ein Textfeld zum Schreiben.
            </p>
            <div className="history-controls">
              <button
                className="icon-button"
                id="undo-button"
                aria-label="Rückgängig"
                title="Rückgängig (Strg+Z)"
                disabled
              >
                <svg>
                  <use href="#i-undo" />
                </svg>
              </button>
              <button
                className="icon-button"
                id="redo-button"
                aria-label="Wiederholen"
                title="Wiederholen (Strg+Umschalt+Z)"
                disabled
              >
                <svg>
                  <use href="#i-redo" />
                </svg>
              </button>
              <span className="toolbar-divider"></span>
              <button
                className="icon-button"
                id="preview-button"
                aria-label="Vorschau ohne Markierungen"
                title="Vorschau ohne Markierungen"
                aria-pressed="false"
              >
                <svg>
                  <use href="#i-eye" />
                </svg>
              </button>
            </div>
          </div>
          <div className="canvas-scroller" id="canvas-scroller">
            <div className="spread" id="spread">
              <article className="page-wrap" data-page="0">
                <div className="page-caption">
                  <span>SEITE 01</span>
                  <span>Unsere Reise</span>
                </div>
                <div className="page-surface">
                  <canvas
                    id="page-0"
                    width="1054"
                    height="1492"
                    aria-label="Erste Seite: Reisetagebuch"
                  ></canvas>
                  <div className="page-overlays" id="overlays-0"></div>
                </div>
              </article>
              <article className="page-wrap" data-page="1">
                <div className="page-caption">
                  <span>SEITE 02</span>
                  <span>Abenteuer in Bildern</span>
                </div>
                <div className="page-surface">
                  <canvas
                    id="page-1"
                    width="1054"
                    height="1492"
                    aria-label="Zweite Seite: acht Fotos und Erinnerungen"
                  ></canvas>
                  <div className="page-overlays" id="overlays-1"></div>
                </div>
              </article>
            </div>
          </div>
          <div className="workspace-footer">
            <span className="photo-count-label">
              <svg>
                <use href="#i-image" />
              </svg>
              <span id="photo-count">0 / 9</span>
              <span>Fotos</span>
            </span>
            <span>
              <span className="live-dot"></span>Alle Änderungen werden automatisch gespeichert
            </span>
            <div className="canvas-zoom">
              <button className="icon-button" id="zoom-out" aria-label="Seiten verkleinern">
                −
              </button>
              <button id="fit-button" title="An die Ansicht anpassen">
                Einpassen
              </button>
              <button className="icon-button" id="zoom-in" aria-label="Seiten vergrößern">
                +
              </button>
            </div>
          </div>
        </section>
      </main>
      <PhotoToolbar hidden />
      <input id="photos-input" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden />
      <input id="replace-input" type="file" accept="image/jpeg,image/png,image/webp" hidden />
      <input id="json-input" type="file" accept="application/json,.json" hidden />
      <div id="toast" className="toast" role="status" hidden></div>
      <dialog id="export-dialog">
        <div className="dialog-top">
          <div>
            <span className="eyebrow">BEREIT ZUM SPEICHERN</span>
            <h2>Erinnerungen zum Mitnehmen.</h2>
          </div>
          <button className="icon-button close-dialog" aria-label="Schließen">
            <svg>
              <use href="#i-close" />
            </svg>
          </button>
        </div>
        <p>Beide Seiten, alle Fotos und deine Geschichte.</p>
        <button id="download-png" className="export-option">
          <span className="export-icon">
            <svg>
              <use href="#i-image" />
            </svg>
          </span>
          <span>
            <strong>PNG herunterladen</strong>
            <small>2 einzelne Dateien · jeweils 1054 × 1492 px</small>
          </span>
          <svg>
            <use href="#i-download" />
          </svg>
        </button>
        <section id="png-downloads" hidden>
          <p>Deine Dateien sind fertig. Du kannst jede Seite auch einzeln herunterladen.</p>
          <div id="png-download-links"></div>
        </section>
        <button id="download-json" className="export-option">
          <span className="export-icon">
            <svg>
              <use href="#i-book" />
            </svg>
          </span>
          <span>
            <strong>Projekt als JSON speichern</strong>
            <small>Fotos, Bildausschnitte und Texte · zum Weiterbearbeiten</small>
          </span>
          <svg>
            <use href="#i-download" />
          </svg>
        </button>
        <div className="dialog-note">
          <svg>
            <use href="#i-info" />
          </svg>
          Die JSON-Datei ist deine Sicherungskopie. Importiere sie auf einem anderen Gerät, um
          weiterzuarbeiten.
        </div>
      </dialog>
      <dialog id="help-dialog">
        <div className="dialog-top">
          <div>
            <span className="eyebrow">WILLKOMMEN AN BORD</span>
            <h2>Dein Logbuch in 3 Schritten.</h2>
          </div>
          <button className="icon-button close-dialog" aria-label="Schließen">
            <svg>
              <use href="#i-close" />
            </svg>
          </button>
        </div>
        <ol className="help-steps">
          <li>
            <strong>9 Fotos hinzufügen</strong>
            <span>
              Wähle alle Fotos auf einmal aus oder füge sie einzeln hinzu. Das erste kommt auf die erste
              Seite, die übrigen auf die zweite. Du kannst auch einen Rahmen anklicken oder eine Datei
              hineinziehen.
            </span>
          </li>
          <li>
            <strong>Gestalten und erzählen</strong>
            <span>
              Verschiebe Fotos frei im Rahmen. Am Smartphone verschiebst du mit einem Finger; mit zwei Fingern
              kannst du zoomen und drehen. Mit dem Regler oder dem Mausrad änderst du die Größe. Du kannst
              auch einen beliebigen positiven Prozentwert eingeben. Freie Flächen bleiben weiß. Klicke auf ein
              Textfeld und schreibe direkt auf die Seite. Die Fotowerkzeuge erscheinen beim ausgewählten
              Rahmen.
            </span>
          </li>
          <li>
            <strong>Erinnerungen sichern</strong>
            <span>
              Lade beide Seiten als einzelne PNG-Dateien herunter oder speichere das bearbeitbare Projekt als
              JSON. Alle Änderungen werden automatisch auf diesem Gerät gespeichert.
            </span>
          </li>
        </ol>
        <p className="dialog-note">
          Dein Projekt bleibt im selben Browser unter derselben Adresse gespeichert. Beim Löschen der
          Websitedaten geht es verloren. Bewahre deshalb eine JSON-Sicherungskopie auf.
        </p>
        <button className="button button-primary full close-dialog">
          Auf ins Abenteuer
          <svg>
            <use href="#i-chevron" />
          </svg>
        </button>
      </dialog>
    </>
  );
}
