"""Check album photo edges and mixed-size exports in Chromium."""
from base64 import b64decode
import os
import shutil
import struct
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

cases = [
    ("Angespülte Erinnerungen am Piratenstrand", [
        (3, [153, 953], [453, 940]),
    ]),
    ("Kapitäns Schreibtisch nach dem Abenteuer", [
        (5, [313, 1012], [260, 1014]),
    ]),
    ("Erinnerungs-Galerie in der Kapitänskajüte", [
        (4, [477, 1110], [436, 890]),
        (5, [876, 1129], [665, 902]),
    ]),
    ("Piraten-Klassenalbum – Winterfahrt durch Alt-Wien", [
        (5, [1010, 900], [1025, 895]),
    ]),
    ("Winterliche Ankeruhr mit bündigen Goldrahmen", [
        (1, [643, 188], [617, 188]),
    ]),
]
sizes = {
    "Piraten-Klassenalbum – Winterfahrt durch Alt-Wien": (1086, 1448),
    "Winterliche Ankeruhr mit bündigen Goldrahmen": (1491, 1055),
}

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--no-sandbox"]
    )
    page = browser.new_page()
    page.goto(os.environ.get("APP_URL", "http://127.0.0.1:3000/"))
    page.get_by_role("link", name="Klassenfotoalbum").click()
    page.get_by_role("button", name="Vorlagen ansehen").click()
    dialog = page.get_by_role("dialog")
    for template, _ in cases:
        dialog.get_by_role("button", name=template, exact=True).click()
    dialog.get_by_role("button", name=f"{len(cases)} Seiten hinzufügen", exact=True).click()

    photo = b64decode(page.evaluate("""() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 8;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0000ff';
      ctx.fillRect(0, 0, 8, 8);
      return canvas.toDataURL().split(',')[1];
    }"""))
    canvas = page.locator("#album-canvas")
    export = page.get_by_role("button", name="Seite als PNG speichern", exact=True)

    def pixel(coords):
        return canvas.evaluate("""(canvas, [x, y]) => Array.from(
          canvas.getContext('2d').getImageData(x, y, 1, 1).data
        )""", coords)

    exported_pages = []
    for index, (template, frames) in enumerate(cases, start=1):
        page.get_by_role("button", name=f"{index}. {template}", exact=True).click()
        expect(export).to_be_enabled()
        for frame, inside, decoration in frames:
            original = pixel(decoration)
            with page.expect_file_chooser() as chooser:
                page.get_by_role("button", name=f"Foto {frame} hinzufügen").click()
            chooser.value.set_files({"name": "blue.png", "mimeType": "image/png", "buffer": photo})
            expect(page.get_by_role("button", name=f"Foto {frame} auswählen")).to_be_visible()
            expect(export).to_be_enabled()
            red, green, blue, _ = pixel(inside)
            assert red < 5 and green < 5 and blue > 245, (template, frame, inside)
            assert pixel(decoration) == original, (template, frame, decoration)
            page.get_by_role("button", name="Bildausschnitt bestätigen").click()

        with page.expect_download() as downloaded:
            export.click()
        png = downloaded.value.path().read_bytes()
        assert struct.unpack(">II", png[16:24]) == sizes.get(template, (1054, 1492)), template
        exported_pages.append(png)

    with page.expect_download() as downloaded:
        page.get_by_role("button", name="Alle Seiten als PNG-ZIP speichern").click()
    with ZipFile(downloaded.value.path()) as archive:
        assert len(archive.namelist()) == len(cases)
        for name, png in zip(archive.namelist(), exported_pages):
            assert archive.read(name) == png, name

    print("PASS photo masks preserve artwork and individual PNGs match the mixed-size ZIP")
