"""Run against the app with Python Playwright and Chromium installed."""
from base64 import b64decode
import os
import shutil
import struct
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--no-sandbox"]
    )
    page = browser.new_page(has_touch=True)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(os.environ.get("APP_URL", "http://127.0.0.1:3000/"))
    page.get_by_role("link", name="Klassenfotoalbum").click()

    first = "Adventkranz im verschneiten Schiffsheck"
    second = "Winterliche Piratenpost im verschneiten Hafen"
    dialog = page.get_by_role("dialog")
    rows = page.locator(".album-page-select")
    zip_button = page.get_by_role("button", name="Alle Seiten als PNG-ZIP speichern")
    expect(zip_button).to_be_disabled()

    page.get_by_role("button", name="Vorlagen ansehen").click()
    for template in (first, second, first):
        dialog.get_by_role("button", name=template, exact=True).click()
    dialog.get_by_role("button", name="3 Seiten hinzufügen", exact=True).click()
    expect(rows).to_have_text([f"1. {first}", f"2. {second}", f"3. {first}"])

    # Another batch can reuse an existing template. Cancel discards only that batch.
    page.get_by_role("button", name="Seiten hinzufügen", exact=True).click()
    dialog.get_by_role("button", name=first, exact=True).click()
    dialog.get_by_role("button", name="Abbrechen").click()
    expect(rows).to_have_count(3)
    page.get_by_role("button", name="Seiten hinzufügen", exact=True).click()
    expect(dialog.get_by_role("status")).to_have_text("0 ausgewählt")
    dialog.get_by_role("button", name=second, exact=True).click()
    dialog.get_by_role("button", name="1 Seite hinzufügen", exact=True).click()
    expect(rows).to_have_text([f"1. {first}", f"2. {second}", f"3. {first}", f"4. {second}"])

    handle = page.get_by_role("button", name=f"Seite 2 ziehen: {second}")
    source = handle.bounding_box()
    target = page.locator("#album-pages li").first.bounding_box()
    page.mouse.move(source["x"] + source["width"] / 2, source["y"] + source["height"] / 2)
    page.mouse.down()
    page.mouse.move(target["x"] + target["width"] / 2, target["y"] + target["height"] / 2, steps=14)
    page.mouse.up()
    expect(rows).to_have_text([f"1. {second}", f"2. {first}", f"3. {first}", f"4. {second}"])

    keyboard_handle = page.get_by_role("button", name=f"Seite 4 ziehen: {second}")
    keyboard_handle.focus()
    page.keyboard.press("Space")
    expect(keyboard_handle).to_have_attribute("aria-pressed", "true")
    # The sensor attaches its key listener after the activation event.
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    page.keyboard.press("ArrowUp")
    expect(page.get_by_text("Position 3.", exact=True)).to_have_count(1)
    page.keyboard.press("Space")
    expected = [f"1. {second}", f"2. {first}", f"3. {second}", f"4. {first}"]
    expect(rows).to_have_text(expected)
    expect(page.locator("#album-storage")).to_have_text("Am Gerät gespeichert")
    page.reload()
    expect(page.locator("#album-storage")).to_have_text("Am Gerät gespeichert")
    expect(rows).to_have_text(expected)
    handle = page.get_by_role("button", name=f"Seite 2 ziehen: {first}")
    source = handle.bounding_box()
    target = page.locator("#album-pages li").first.bounding_box()
    x = source["x"] + source["width"] / 2
    start = source["y"] + source["height"] / 2
    end = target["y"] + target["height"] / 2
    cdp = page.context.new_cdp_session(page)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": start}]})
    for step in range(1, 9):
        y = start + (end - start) * step / 8
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y}]})
    expect(page.get_by_text("Position 1.", exact=True)).to_have_count(1)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    expect(rows).to_have_text([f"1. {first}", f"2. {second}", f"3. {second}", f"4. {first}"])
    # Give just one copy of a duplicated template a photo, then compare the ZIP
    # with the existing single-page export at each position after reordering.
    page.get_by_label("Albumname").fill("Klasse 4A")
    rows.first.click()
    photo = page.evaluate("""() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 10;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'red';
      ctx.fillRect(0, 0, 10, 10);
      return canvas.toDataURL().split(',')[1];
    }""")
    with page.expect_file_chooser() as chooser:
        page.get_by_role("button", name="Foto 1 hinzufügen").click()
    chooser.value.set_files({"name": "photo.png", "mimeType": "image/png", "buffer": b64decode(photo)})
    expect(page.get_by_role("button", name="Foto 1 auswählen")).to_be_visible()
    stage = page.locator("#album-stage")
    for number, label in [(1, "auswählen"), (2, "hinzufügen")]:
        button = page.get_by_role("button", name=f"Foto {number} {label}")
        bounds = button.bounding_box()
        # Drop beyond the central button, inside the actual photo opening.
        x = bounds["x"] + bounds["width"] / 2 + 27
        y = bounds["y"] + bounds["height"] / 2
        data = page.evaluate_handle("""() => {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 10;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#0000ff';
          ctx.fillRect(0, 0, 10, 10);
          const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0));
          const transfer = new DataTransfer();
          transfer.items.add(new File([bytes], 'drop.png', {type: 'image/png'}));
          return transfer;
        }""")
        event = {"dataTransfer": data, "clientX": x, "clientY": y}
        stage.dispatch_event("dragover", event)
        expect(stage.locator(".album-drop-preview")).to_have_count(1)
        stage.dispatch_event("drop", event)
        expect(stage.locator(".album-drop-preview")).to_have_count(0)
        page.wait_for_function("""({x, y}) => {
          const canvas = document.querySelector('#album-canvas');
          const rect = canvas.getBoundingClientRect();
          const [r, g, b] = canvas.getContext('2d').getImageData(
            (x - rect.left) / rect.width * canvas.width,
            (y - rect.top) / rect.height * canvas.height, 1, 1).data;
          return r < 5 && g < 5 && b > 245;
        }""", arg={"x": x, "y": y})
        expect(page.get_by_role("button", name=f"Foto {number} auswählen")).to_be_visible()

    # The first frame retains its custom crop through reload and both export paths.
    zoom = page.get_by_role("spinbutton", name="Fotogröße in Prozent")
    rotation = page.get_by_role("spinbutton", name="Fotodrehung in Grad")
    frame = page.get_by_role("button", name="Foto 1 auswählen")
    frame.click()
    menu = page.get_by_role("toolbar", name="Werkzeuge für das ausgewählte Foto")
    expect(menu).to_be_visible()
    expect(menu.locator("#selected-title")).to_have_text("Foto 01")
    slider = menu.get_by_role("slider", name="Fotovergrößerung")
    expect(slider).to_be_visible()
    slider.press("ArrowRight")
    expect(zoom).not_to_have_value("100")
    menu.get_by_role("button", name="Bildausschnitt zurücksetzen").click()
    expect(zoom).to_have_value("100")
    page.get_by_role("button", name="Bildausschnitt bestätigen").click()
    expect(menu).to_have_count(0)
    frame.click()
    expect(menu).to_be_visible()
    bounds = frame.bounding_box()
    x = bounds["x"] + bounds["width"] / 2
    y = bounds["y"] + bounds["height"] / 2
    page.mouse.move(x, y)
    page.mouse.wheel(0, -120)
    expect(zoom).not_to_have_value("100")
    page.mouse.down()
    page.mouse.move(x + 40, y + 16, steps=5)
    page.mouse.up()

    # A real two-finger gesture changes both scale and rotation.
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [
        {"x": x - 15, "y": y, "id": 1}, {"x": x + 15, "y": y, "id": 2},
    ]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [
        {"x": x - 28, "y": y - 10, "id": 1}, {"x": x + 28, "y": y + 10, "id": 2},
    ]})
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    expect(rotation).not_to_have_value("0")

    zoom.fill("25")
    zoom.press("Enter")
    rotation.fill("45")
    rotation.press("Enter")
    expect(page.locator("#album-storage")).to_have_text("Am Gerät gespeichert")
    page.reload()
    expect(page.locator("#album-storage")).to_have_text("Am Gerät gespeichert")
    frame.click()
    expect(zoom).to_have_value("25")
    expect(rotation).to_have_value("45")

    single = page.get_by_role("button", name="Seite als PNG speichern", exact=True)
    expected_pngs = []
    for row in rows.all():
        row.click()
        expect(single).to_be_enabled()
        with page.expect_download() as download:
            single.click()
        expected_pngs.append(download.value.path().read_bytes())

    with page.expect_download() as download:
        page.get_by_role("button", name="Projekt als JSON speichern").click()
    assert download.value.suggested_filename == "Klasse-4A.json"
    backup = download.value.path().read_bytes()

    restored = browser.new_page()
    restored.goto(page.url)
    import_button = restored.get_by_role("button", name="JSON importieren")
    with restored.expect_file_chooser() as chooser:
        import_button.click()
    chooser.value.set_files({"name": "album.json", "mimeType": "application/json", "buffer": backup})
    expect(restored.get_by_label("Albumname")).to_have_value("Klasse 4A")
    expect(restored.locator(".album-page-select")).to_have_text(
        [f"1. {first}", f"2. {second}", f"3. {second}", f"4. {first}"]
    )
    restored.get_by_role("button", name="Foto 1 auswählen").click()
    expect(restored.get_by_role("spinbutton", name="Fotogröße in Prozent")).to_have_value("25")
    expect(restored.get_by_role("spinbutton", name="Fotodrehung in Grad")).to_have_value("45")
    restored_export = restored.get_by_role("button", name="Seite als PNG speichern", exact=True)
    expect(restored_export).to_be_enabled()
    with restored.expect_download() as download:
        restored_export.click()
    assert download.value.path().read_bytes() == expected_pngs[0]

    with restored.expect_file_chooser() as chooser:
        import_button.click()
    chooser.value.set_files({"name": "invalid.json", "mimeType": "application/json", "buffer": b'{}'})
    expect(restored.get_by_text("Die Datei konnte nicht importiert werden.", exact=False)).to_be_visible()
    expect(restored.locator(".album-page-select")).to_have_count(4)
    expect(restored.locator("#album-storage")).to_have_text("Am Gerät gespeichert")
    restored.reload()
    expect(restored.get_by_label("Albumname")).to_have_value("Klasse 4A")
    restored.close()

    with page.expect_download() as download:
        zip_button.click()
    assert download.value.suggested_filename == "Klasse-4A.zip"
    with ZipFile(download.value.path()) as archive:
        names = [f"Klasse-4A-seite-{i}.png" for i in range(1, 5)]
        assert archive.namelist() == names
        for name, expected_png in zip(names, expected_pngs):
            png = archive.read(name)
            assert png == expected_png
            assert png[:8] == b"\x89PNG\r\n\x1a\n"
            assert struct.unpack(">II", png[16:24]) == (1054, 1492)
    assert expected_pngs[0] != expected_pngs[3], "Only the first copy includes the photo"
    rows.first.click()
    frame.click()
    page.get_by_role("button", name="Bildausschnitt zurücksetzen").click()
    expect(zoom).to_have_value("100")
    expect(rotation).to_have_value("0")
    expect(single).to_be_enabled()
    with page.expect_download() as download:
        single.click()
    assert download.value.path().read_bytes() != expected_pngs[0]
    page.keyboard.press("Escape")
    expect(menu).to_have_count(0)
    page.set_viewport_size({"width": 390, "height": 844})
    frame.scroll_into_view_if_needed()
    frame.click()
    expect(menu).to_be_visible()
    assert menu.evaluate("(element) => getComputedStyle(element).bottom") == "52px"
    menu.get_by_role("button", name="Bildausschnitt bestätigen").click()
    expect(menu).to_have_count(0)
    assert not errors, errors
    print("PASS ordered template batches, duplicates, mouse, touch and keyboard reorder, autosave, photo drops, crop gestures and persistence, single PNG, full ZIP and editable JSON round trip")
