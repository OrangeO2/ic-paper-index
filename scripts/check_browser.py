"""End-to-end checks using Playwright and an isolated Chromium profile."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("url", nargs="?", default=(ROOT / "index.html").as_uri())
parser.add_argument("--chrome", help="Use a local Chrome installation")
args = parser.parse_args()


def wait_for_corpus(page):
    page.wait_for_function("""() => {
        const manifest = window.PAPERS_MANIFEST
        const diag = window.__EXPLORER_DIAG__
        return diag && manifest.shards.filter(s => diag.activePacks.includes(s.pack))
            .reduce((n, s) => n + s.count, 0) === diag.corpusTotal
    }""", timeout=120000)


def verify_all_rows(page):
    expected = page.evaluate("""() => {
        const active = new Set(window.__EXPLORER_DIAG__.activePacks)
        return window.PAPERS_MANIFEST.shards
            .filter(shard => active.has(shard.pack))
            .reduce((count, shard) => count + shard.count, 0)
    }""")
    page.wait_for_function("""expected =>
        window.__PAPER_EXPLORER__?.getAllRows().length === expected""", arg=expected, timeout=120000)
    assert page.evaluate("window.__PAPER_EXPLORER__.getAllRows().length") == expected
    if set(page.evaluate("__EXPLORER_DIAG__.activePacks")) == {"ic", "rf"}:
        assert expected == 73084


def visit(browser, query):
    page = browser.new_page()
    page.goto(args.url + "#q=" + query, wait_until="domcontentloaded", timeout=90000)
    wait_for_corpus(page)
    verify_all_rows(page)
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
    assert a.evaluate("__EXPLORER_DIAG__.baseTotal") > 0
    expect(a.get_by_test_id("results-count")).to_contain_text(
        f"共 {a.evaluate('__EXPLORER_DIAG__.baseTotal').__format__(',')} 条")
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
    selected_doi = a.evaluate("window.__EXPLORER_DIAG__.helpers.getFilteredRows()[0].doi")
    a.locator("[data-paper-row] input[type=checkbox]").first.check()
    a.get_by_text("★ 批量收藏", exact=True).click()
    a.wait_for_function("doi => window.__PAPER_EXPLORER__?.isBookmarked(doi)", arg=selected_doi)
    field = a.get_by_label("搜索论文", exact=True)
    field.fill("JSSC 2024 LDO")
    a.wait_for_function("__EXPLORER_DIAG__?.query === 'JSSC 2024 LDO' && __EXPLORER_DIAG__.filteredCount > 0")
    expect(a.get_by_test_id("batch-bar")).to_contain_text("其中 1 条不在当前结果中")
    with a.expect_download() as download:
        a.get_by_test_id("batch-bar").get_by_text("导出 JSON", exact=True).click()
    exported = json.loads(download.value.path().read_text(encoding="utf-8-sig"))
    assert selected_doi in [paper.get("doi") for paper in exported["papers"]]
    field.fill("ISSCC 2025 SAR ADC")
    a.wait_for_function("__EXPLORER_DIAG__?.query === 'ISSCC 2025 SAR ADC' && __EXPLORER_DIAG__.filteredCount === 11")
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
    a.wait_for_function("__EXPLORER_DIAG__.filteredCount === 132")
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


def verify_packs(browser, url):
    ctx = browser.new_context(locale="zh-CN", reduced_motion="reduce")
    ctx.add_init_script("""window.__workerStarts = 0
        const OriginalWorker = window.Worker
        window.Worker = class extends OriginalWorker {
            constructor(...args) { super(...args); window.__workerStarts++ }
        }""")
    page = ctx.new_page()
    requests = []
    page.on("request", lambda request: requests.append(urlsplit(request.url).path))
    page.goto(url + "#packs=ic", wait_until="domcontentloaded")
    wait_for_corpus(page)
    verify_all_rows(page)
    assert page.evaluate("__EXPLORER_DIAG__.activePacks") == ["ic"]
    paths = page.evaluate("PAPERS_MANIFEST.shards.filter(s => s.pack === 'rf').map(s => '/' + s.file)")
    assert not any(path.endswith(tuple(paths)) for path in requests)
    page.get_by_test_id("filter-venues").click()
    expected_packs = page.evaluate("[...new Set(PAPERS_MANIFEST.shards.map(s => s.pack))].sort()")
    group = page.get_by_role("group", name="领域分包").get_by_role("button")
    assert sorted(group.evaluate_all("buttons => buttons.map(b => b.dataset.testid.slice(5))")) == expected_packs
    expect(page.get_by_test_id("pack-rf")).to_have_attribute("aria-pressed", "false")
    page.get_by_test_id("pack-rf").click()
    page.wait_for_function("__EXPLORER_DIAG__.activePacks.includes('rf')")
    wait_for_corpus(page)
    verify_all_rows(page)
    assert all(any(path.endswith(shard) for path in requests) for shard in paths)
    assert page.evaluate("window.__workerStarts") == 1
    page.get_by_test_id("pack-rf").click()
    page.wait_for_function("!__EXPLORER_DIAG__.activePacks.includes('rf')")
    wait_for_corpus(page)
    verify_all_rows(page)
    assert page.evaluate("window.__workerStarts") == 1
    assert page.evaluate("JSON.parse(localStorage.getItem('ic-paper-index:packs'))") == ["ic"]
    field = page.get_by_label("搜索论文", exact=True)
    field.fill("ISSCC 2025 SAR ADC")
    page.wait_for_function("__EXPLORER_DIAG__?.query === 'ISSCC 2025 SAR ADC' && __EXPLORER_DIAG__.filteredCount === 11")
    assert page.evaluate("__EXPLORER_DIAG__.baseTotal") > 0
    expect(page.get_by_test_id("results-count")).to_contain_text(
        f"共 {page.evaluate('__EXPLORER_DIAG__.baseTotal').__format__(',')} 条")

    def follow(hash_value, check):
        page.evaluate("hash => { location.hash = hash }", hash_value)
        page.wait_for_function(check)
        wait_for_corpus(page)
        verify_all_rows(page)
        assert page.evaluate("window.__workerStarts") == 1

    follow("#packs=ic&venues=TMTT", "() => __EXPLORER_DIAG__.activePacks.includes('rf') && __EXPLORER_DIAG__.venues[0] === 'TMTT'")
    follow("#packs=ic&q=venue%3ATMTT", "() => __EXPLORER_DIAG__.query === 'venue:TMTT' && __EXPLORER_DIAG__.activePacks.includes('rf')")
    follow("#packs=ic&paper=10.1109%2FTMTT.2010.2077891", "() => __EXPLORER_DIAG__.query === '' && __EXPLORER_DIAG__.activePacks.includes('rf')")
    expect(editor(page)).to_be_visible()
    follow("#q=venue%3AISSCC&paper=10.1109%2FJSSC.2016.2517119",
           "() => __EXPLORER_DIAG__.query === 'venue:ISSCC' && __EXPLORER_DIAG__.activePacks.includes('ic')")
    drawer = page.get_by_test_id("paper-detail-drawer")
    expect(drawer).to_be_visible()
    page.wait_for_timeout(750)
    expect(drawer).to_be_visible()
    assert "Adaptive On/Off Delay-Compensated Active Rectifiers" in drawer.inner_text()
    ctx.close()


def verify_legacy(browser, url):
    page = browser.new_page()
    page.goto(url + "p/59/10.1109-a-sscc67472.2025.11349459.html", wait_until="domcontentloaded")
    expect(editor(page)).to_be_visible(timeout=30000)
    assert page.evaluate("location.hash.toLowerCase()").endswith("10.1109%2fa-sscc67472.2025.11349459")
    assert page.evaluate("PAPERS_MANIFEST.previews") is False
    assert page.evaluate("""PAPERS_MANIFEST.shards.every(s =>
        /^[0-9a-f]{8}$/.test(s.sha8) && s.file.endsWith(s.id + '.' + s.sha8 + '.json'))""")
    page.close()


class PagesHandler(SimpleHTTPRequestHandler):
    def send_error(self, code, message=None, explain=None):
        fallback = ROOT / "_site" / "404.html"
        if code == 404 and fallback.is_file():
            body = fallback.read_bytes()
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().send_error(code, message, explain)

    def log_message(self, format, *args):
        pass


with sync_playwright() as api:
    browser = api.chromium.launch(executable_path=args.chrome, headless=True)
    context = browser.new_context(locale="zh-CN", viewport={"width": 1366, "height": 768})
    try:
        verify(context)
        print("Verified two tabs, conflict handling, backup, public exports, focus, IME and search.")
        verify_packs(browser, args.url)
        print("Verified #packs deep links, selective shard loading, pack preferences and Worker reuse.")
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(PagesHandler, directory=ROOT / "_site")) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                pages_url = f"http://127.0.0.1:{server.server_port}/"
                if not args.url.startswith(("http://", "https://")):
                    verify_packs(browser, pages_url)
                verify_legacy(browser, pages_url)
            finally:
                server.shutdown()
                thread.join()
        print("Verified HTTP shards, content-addressed paths and 404 redirect for a DOI with hyphens.")
    finally:
        browser.close()
