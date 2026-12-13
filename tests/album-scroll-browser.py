"""Verify that the album editor stays accessible while browsing a long album."""
from base64 import b64decode
import os
import shutil

from playwright.sync_api import expect, sync_playwright


def scroll_to_row(row):
    row.evaluate("row => window.scrollBy(0, row.getBoundingClientRect().top - innerHeight * 0.76)")
    expect(row).to_be_in_viewport()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--no-sandbox"]
    )
    template = "Piratenklasse im Konzertlicht"
    for width, height in ((1080, 620), (390, 640)):
        page = browser.new_page(viewport={"width": width, "height": height}, has_touch=width <= 700)
        page.goto(os.environ.get("APP_URL", "http://127.0.0.1:3000/"))
        page.get_by_role("link", name="Klassenfotoalbum").click()
        page.get_by_role("button", name="Vorlagen ansehen").click()
        dialog = page.get_by_role("dialog")
        for _ in range(14):
            dialog.get_by_role("button", name=template, exact=True).click()
        dialog.get_by_role("button", name="14 Seiten hinzufügen", exact=True).click()
        rows = page.locator(".album-page-select")
        expect(rows).to_have_count(14)

        editor = page.get_by_role("region", name="Albumseite bearbeiten")
        export = page.get_by_role("button", name="Seite als PNG speichern", exact=True)
        expect(export).to_be_enabled()
        scroll_to_row(rows.nth(9))
        assert page.evaluate("scrollY") > 0
        assert abs(editor.bounding_box()["y"]) <= 1, f"Editor scrolled off screen at {width}px"
        expect(export).to_be_in_viewport()
        rows.nth(9).click()
        expect(rows.nth(9)).to_have_attribute("aria-current", "true")
        assert abs(editor.bounding_box()["y"]) <= 1

        editor.evaluate("editor => { editor.scrollTop = editor.scrollHeight; }")
        assert editor.evaluate("editor => editor.scrollTop") > 0
        lower_frame = page.get_by_role("button", name="Foto 11 hinzufügen", exact=True)
        with page.expect_file_chooser() as picker:
            lower_frame.click()
        photo = page.evaluate("""() => {
          const sample = document.createElement('canvas');
          sample.width = sample.height = 8;
          return sample.toDataURL().split(',')[1];
        }""")
        picker.value.set_files({
            "name": "photo.png", "buffer": b64decode(photo), "mimeType": "image/png",
        })
        toolbar = page.get_by_role("toolbar", name="Werkzeuge für das ausgewählte Foto")
        expect(toolbar).to_be_visible()
        editor.evaluate("editor => { editor.scrollTop = 0; }")
        expect(toolbar).to_be_hidden()
        page.keyboard.press("Escape")

        editor.evaluate("editor => { editor.scrollTop = editor.scrollHeight; }")
        scroll_to_row(rows.nth(10))
        rows.nth(10).click()
        expect(rows.nth(10)).to_have_attribute("aria-current", "true")
        expect(editor).to_have_js_property("scrollTop", 0)
        expect(export).to_be_in_viewport()

        page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
        expect(rows.last).to_be_in_viewport()
        assert abs(editor.bounding_box()["y"]) <= 1, f"Editor shifted at the end of the list at {width}px"
        expect(export).to_be_in_viewport()
        page.close()

    print("PASS sticky album editor, reachable lower frames, and page changes on desktop and mobile")
