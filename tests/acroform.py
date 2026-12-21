"""Run with npm start, Python Playwright (Chromium + Firefox) and PyMuPDF."""
from pathlib import Path
from shutil import which
from tempfile import TemporaryDirectory

import pymupdf as pdf
from playwright.sync_api import sync_playwright


def create_source(path):
    doc = pdf.open()
    page = doc.new_page(width=600, height=800)
    page.insert_text((70, 70), "Original page")
    w = pdf.Widget()
    w.field_type = pdf.PDF_WIDGET_TYPE_TEXT
    w.field_name, w.field_value = "Existing", "Original"
    w.rect = pdf.Rect(20, 740, 250, 770)
    page.add_widget(w)
    second = doc.new_page(width=600, height=800)
    second.set_cropbox(pdf.Rect(20, 25, 580, 770))
    second.set_rotation(90)
    doc.save(path)


def build(browser, source, target):
    tab = browser.new_page(viewport={"width": 1100, "height": 1200})
    url = "http://127.0.0.1:4173/"
    unexpected = []
    tab.on("request", lambda req: unexpected.append(req.url)
           if req.method != "GET" or req.url.startswith("http") and not req.url.startswith(url)
           else None)
    tab.goto(url)
    tab.click('.card[data-tool="builder"]')
    tab.set_input_files("#file-input", source)
    for i in range(2):
        if i:
            tab.click("#pages-tab")
        tab.locator(".page-thumb").nth(i).click()
        tab.wait_for_function("i => document.querySelector('#stage .viewer-controls span')"
                              "?.textContent === i + ' / 2'", arg=i+1)
        tab.locator("#stage button").get_by_text("+", exact=True).click()
        layer = tab.locator(".form-layer")
        layer.wait_for()
        r = layer.bounding_box()
        tab.mouse.move(r["x"] + .15*r["width"], r["y"] + .2*r["height"])
        tab.mouse.down()
        tab.mouse.move(r["x"] + .5*r["width"], r["y"] + .3*r["height"], steps=5)
        tab.mouse.up()
        tab.locator(".form-bar button").first.click()
        tab.fill(".form-properties input", "Имя")
        if i:
            tab.select_option(".form-properties select", index=1)
            tab.fill(".form-properties textarea", "Привет\nЁж")
        tab.click("#close-panel")
    tab.click("#run")
    with tab.expect_download() as download:
        tab.click("#status a")
    download.value.save_as(target)
    assert not unexpected, unexpected
    with pdf.open(target) as doc:
        assert "Original page" in doc[0].get_text()
        for page in doc:
            widget = list(page.widgets())[-1]
            rect = widget.rect * page.rotation_matrix
            width, height = page.rect.width, page.rect.height
            expected = (.15*width, .2*height, .5*width, .3*height)
            assert all(abs(a-b) < 1 for a, b in zip(rect, expected)), rect
            if page.number:
                assert widget.field_value == "Привет\nЁж"
                assert widget.field_flags & pdf.PDF_TX_FIELD_IS_MULTILINE


def roundtrip(browser, target, saved):
    import base64
    tab = browser.new_page()
    tab.goto(target.as_uri())
    values = {"Имя": "Алёна Ёлкина", "Имя (2)": "Москва\nЛиния два"}
    for key, value in values.items():
        field = tab.locator(f'[name="{key}"]')
        field.click()
        field.fill(value)
        field.press("Tab")
    # Use Firefox's built-in viewer serializer without a native save dialog.
    data = tab.evaluate("async()=> (await PDFViewerApplication.pdfDocument.saveDocument()).toBase64()")
    saved.write_bytes(base64.b64decode(data))
    reopened = browser.new_page()
    reopened.goto(saved.as_uri())
    for key, value in {**values, "Existing": "Original"}.items():
        assert reopened.locator(f'[name="{key}"]').input_value() == value
    with pdf.open(saved) as doc:
        for page, value in zip(doc, values.values()):
            assert value in page.get_text()


if __name__ == "__main__":
    with TemporaryDirectory() as folder, sync_playwright() as playwright:
        source, target, saved = [Path(folder) / name for name in ("source.pdf", "form.pdf", "saved.pdf")]
        create_source(source)
        chrome = playwright.chromium.launch(executable_path=which("chromium"))
        build(chrome, source, target)
        chrome.close()
        firefox = playwright.firefox.launch(firefox_user_prefs={"pdfjs.disabled": False})
        roundtrip(firefox, target, saved)
        firefox.close()
