"""End-to-end checks using Playwright and an isolated Chromium profile."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("url", nargs="?", default=(ROOT / "index.html").as_uri())
parser.add_argument("--chrome", help="Use a local Chrome installation")
args = parser.parse_args()


def visit(browser, query):
    page = browser.new_page()
    page.goto(args.url + "#q=" + query, wait_until="domcontentloaded", timeout=90000)
    page.wait_for_function("window.__EXPLORER_DIAG__?.corpusTotal === 73084", timeout=120000)
    return page


def editor(page):
    return page.get_by_test_id("drawer-note-textarea")


def open_first(page):
    page.locator(".ex-paper-title").first.click()
    expect(editor(page)).to_be_visible()


def close_detail(page):
    page.keyboard.press("Escape")
    expect(page.get_by_test_id("paper-detail-drawer")).to_have_count(0)


def verify(ctx):
    ctx.add_init_script("""if (!localStorage.getItem('ieee_ssc_explorer_v1'))
        localStorage.setItem('ieee_ssc_explorer_v1', JSON.stringify({
          notes:{demo:'Legacy sample'}, folders:{demo:'Reading'}, bookmarks:{demo:true}
        }))""")
    a = visit(ctx, "ISSCC+2025+SAR+ADC")
    b = visit(ctx, "JSSC+2024+LDO")
    a.wait_for_function("__EXPLORER_DIAG__.savedTotal === 1")
    open_first(a)
    editor(a).fill("Sample note A")
    b.bring_to_front()
    b.get_by_role("tab", name="紧凑", exact=True).click()
    open_first(b)
    editor(b).fill("Sample note B")
    close_detail(b)
    a.bring_to_front()
    a.reload(wait_until="domcontentloaded")
    a.wait_for_function("window.__EXPLORER_DIAG__?.savedTotal === 3", timeout=30000)
    expect(editor(a)).to_have_value("Sample note A")
    a.locator("[data-drawer-panel]").focus()
    a.keyboard.press("Shift+Tab")
    assert a.evaluate("!!document.activeElement.closest('[data-drawer-panel]')")
    close_detail(a)
    a.get_by_test_id("shortcuts-btn").click()
    a.keyboard.press("Tab")
    assert a.evaluate("!!document.activeElement.closest('dialog[open]')")
    a.keyboard.press("Escape")
    a.locator("[data-paper-row] input[type=checkbox]").first.check()
    for fmt in ["CSV", "JSON", "BibTeX"]:
        with a.expect_download() as download:
            a.get_by_test_id("batch-bar").get_by_text("导出 " + fmt, exact=True).click()
        assert "Sample note" not in download.value.path().read_text(encoding="utf-8-sig")
    a.get_by_text("取消勾选", exact=True).click()
    a.locator(".ex-dock-slot").get_by_text("收藏", exact=True).click()
    with a.expect_download() as download:
        a.get_by_text("备份 JSON", exact=True).click()
    backup = json.loads(download.value.path().read_text(encoding="utf-8-sig"))
    assert set(backup["notes"].values()) == {"Legacy sample", "Sample note A", "Sample note B"}
    assert backup["folders"]["demo"] == "Reading"
    a.locator(".ex-dock-slot").get_by_text("论文", exact=True).click()
    a.wait_for_function("__EXPLORER_DIAG__.filteredCount === 11")
    field = a.get_by_label("搜索论文", exact=True)
    field.dispatch_event("compositionstart")
    field.fill("shang")
    a.wait_for_timeout(200)
    assert a.evaluate("__EXPLORER_DIAG__.query") == "ISSCC 2025 SAR ADC"
    field.fill("上海交通大学")
    field.dispatch_event("compositionend")
    a.wait_for_function("__EXPLORER_DIAG__.filteredCount === 400")
    for q in ["SAR", "10-bit", "10b SAR ADC"]:
        field.fill(q)
    a.wait_for_function("__EXPLORER_DIAG__.filteredCount === 133")
    a.set_viewport_size({"width": 320, "height": 720})
    assert a.evaluate("document.documentElement.scrollWidth <= innerWidth")
    a.set_viewport_size({"width": 1366, "height": 768})
    field.fill("ISSCC 2025 SAR ADC")
    a.wait_for_function("__EXPLORER_DIAG__.filteredCount === 11")
    b.goto(args.url + "#q=ISSCC+2025+SAR+ADC")
    b.wait_for_function("__EXPLORER_DIAG__.filteredCount === 11")
    open_first(a)
    open_first(b)
    assert a.url.split("paper=")[-1] == b.url.split("paper=")[-1]
    for page in [a, b]:
        editor(page).focus()
        expect(editor(page)).to_have_value("Sample note A")
    editor(a).fill("Draft one")
    expect(editor(b)).to_have_value("Sample note A")
    editor(b).fill("Draft two")
    for page in [a, b]:
        editor(page).blur()
    expect(b.get_by_text("合并笔记", exact=True)).to_be_visible()
    close_detail(a)
    close_detail(b)
    a.reload(wait_until="domcontentloaded")
    a.wait_for_function("window.__EXPLORER_DIAG__?.filteredCount === 11", timeout=30000)
    open_first(a)
    a.get_by_text("合并笔记", exact=True).click()
    assert set(editor(a).input_value().split()) == {"Draft", "one", "two"}


with sync_playwright() as api:
    browser = api.chromium.launch(executable_path=args.chrome, headless=True)
    context = browser.new_context(locale="zh-CN", viewport={"width": 1366, "height": 768})
    try:
        verify(context)
        print("Verified two tabs, conflict handling, backup, public exports, focus, IME and search.")
    finally:
        browser.close()
