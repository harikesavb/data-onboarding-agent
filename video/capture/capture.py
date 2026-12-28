# /// script
# requires-python = ">=3.11"
# dependencies = ["playwright"]
# ///
"""Drive the real app through the onboarding flow and record what the video needs.

For every step: a 2x screenshot, the box of the element about to be clicked, and the API calls
that click sent. Output: video/public/capture/*.png and capture.json.

Run from the project root with the app on port 8765 and an AI key in .env:
    uv run video/capture/capture.py --account "Harbor Foods"
Uses the installed Chrome (no browser download). Only the made-up sample files are sent to the model API.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import Locator, Page, sync_playwright

BASE = "http://localhost:8765"
OUT = Path("video/public/capture")
VW, VH, DPR = 1536, 864, 2
ACTIVE = {"received", "mapping", "queued", "running"}


def api(path: str) -> dict:
    with urllib.request.urlopen(BASE + path) as r:
        return json.load(r)


class Recorder:
    def __init__(self, page: Page):
        self.page = page
        self.shots: list[dict] = []
        self.calls: list[dict] = []
        self.t0 = time.time()
        page.on("response", self._on_response)

    def _on_response(self, resp):
        url = resp.url
        if "/api/" not in url:
            return
        self.calls.append({"method": resp.request.method, "path": url.replace(BASE, ""),
                           "status": resp.status, "t": round(time.time() - self.t0, 2)})

    def settle(self, ms: int = 700):
        self.page.wait_for_timeout(ms)

    def shot(self, scene: str, label: str, target: Locator | None = None, full: bool = False,
             kind: str = "view") -> dict:
        box = None
        if target is not None:
            target.scroll_into_view_if_needed()
            self.settle(250)
            b = target.bounding_box()
            box = {k: round(b[k], 1) for k in ("x", "y", "width", "height")}
        name = f"{len(self.shots) + 1:03d}_{scene}.png"
        scroll = self.page.evaluate("window.scrollY")
        self.page.screenshot(path=str(OUT / name), full_page=full)
        h = self.page.evaluate("document.documentElement.scrollHeight") if full else VH
        s = {"file": f"capture/{name}", "scene": scene, "label": label, "kind": kind, "click": box,
             "scrollY": scroll, "full": full, "height": h, "url": self.page.url.replace(BASE, ""),
             "t": round(time.time() - self.t0, 2), "api": []}
        self.shots.append(s)
        print(f"  {name:28s} {label}")
        return s

    def click(self, scene: str, label: str, target: Locator, wait_for: str | None = None,
              settle: int = 900, full: bool = False) -> dict:
        """Screenshot with the target box, click it, then attach the API calls the click caused."""
        s = self.shot(scene, label, target, full=full, kind="click")
        mark = len(self.calls)
        target.click()
        if wait_for:
            self.page.wait_for_selector(f"text={wait_for}", timeout=60_000)
        self.settle(settle)
        s["api"] = [c for c in self.calls[mark:]]
        return s

    def type(self, scene: str, label: str, target: Locator, text: str) -> dict:
        s = self.shot(scene, label, target, kind="type")
        s["text"] = text
        target.fill(text)
        self.settle(200)
        return s

    def wait_run(self, scene: str, run_id: int, until: set[str], every: float = 3.0,
                 limit: float = 600) -> dict:
        """Take a frame every few seconds while the run is working."""
        start = time.time()
        while True:
            r = api(f"/api/runs/{run_id}")
            self.shot(scene, f"run #{run_id} {r['status']}", kind="frame")
            if r["status"] in until:
                return r
            if time.time() - start > limit:
                sys.exit(f"run #{run_id} still {r['status']} after {limit}s")
            self.page.wait_for_timeout(int(every * 1000))


def run_id_from(page: Page) -> int:
    m = re.search(r"#/runs/(\d+)", page.url)
    if not m:
        sys.exit(f"expected a run page, got {page.url}")
    return int(m.group(1))


def review_link(page: Page, source: str) -> Locator:
    return page.locator(f"div:has(> span.mono:text-is('{source}'))").get_by_role("link", name="Review mapping")


def check_ai(run: dict):
    if "rules" in (run.get("mapper") or ""):
        sys.exit(f"run #{run['id']} fell back to rules (model busy). Re-seed and capture again.")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--account", default="Harbor Foods")
    ap.add_argument("--owner", default="meera")
    args = ap.parse_args()

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    acct = args.account

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": VW, "height": VH}, device_scale_factor=DPR)
        page.goto(BASE + "/#/")
        page.evaluate(f"localStorage.setItem('actor', '{args.owner}')")
        page.reload()
        page.wait_for_selector("text=Accounts")
        rec = Recorder(page)
        rec.settle()

        # s03: new account
        print("s03 account")
        rec.click("s03_account", "New account", page.get_by_role("button", name="New account"), settle=600)
        rec.type("s03_account", "Company name", page.locator("#n"), acct)
        rec.type("s03_account", "Owner", page.locator("#o"), args.owner)
        rec.click("s03_account", "Create account", page.get_by_role("button", name="Create account"),
                  wait_for="Sample files")
        rec.shot("s03_account", "Empty account")

        # s04: first export -> intake -> drafts
        print("s04 upload")
        rec.click("s04_upload", "Sample files", page.get_by_role("button", name=re.compile("Sample files")))
        rec.click("s04_upload", "First export", page.get_by_role("button", name=re.compile("^First export")),
                  settle=600)
        page.wait_for_url(re.compile(r"#/runs/\d+"))
        run1 = run_id_from(page)
        r = rec.wait_run("s04_upload", run1, {"needs_review", "failed"}, every=2.5)
        check_ai(r)
        rec.settle(1200)
        rec.shot("s04_upload", "Waiting for review")

        # s05 + s06: review pos_export, approve, then the other three
        print("s05/s06 review + approve")
        order = ["pos_export", "crm_contacts", "legacy_customers", "webshop_orders"]
        for i, src in enumerate(order):
            scene = "s05_review" if i == 0 else "s06_approve"
            rec.click(scene, f"Review {src}", review_link(page, src), wait_for="Approve v1")
            if i == 0:
                rec.shot("s05_review", "Mapping grid", full=True)
            rec.click("s06_approve", f"Approve {src}", page.get_by_role("button", name="Approve v1"),
                      wait_for="approved", settle=1000)
            rec.click("s06_approve", f"Back to run #{run1}",
                      page.get_by_role("link", name=f"#{run1}", exact=True).first, wait_for=f"Run #{run1}")

        # s07: build frames
        print("s07 build")
        r = rec.wait_run("s07_build", run1, {"succeeded", "warning", "failed"}, every=3.0)
        rec.settle(1200)

        # s08: result + output
        print("s08 result")
        rec.shot("s08_result", f"Run #{run1} {r['status']}")
        rec.click("s08_result", "Tests tab", page.get_by_role("button", name=re.compile("^Tests")))
        rec.click("s08_result", "Output tab", page.get_by_role("button", name="Output"), settle=1500)

        # s09: next month's file -> drift -> approve -> warning run
        print("s09 drift")
        rec.click("s09_drift", "Account", page.get_by_role("link", name=acct, exact=True).first,
                  wait_for="Sample files")
        rec.click("s09_drift", "Sample files", page.get_by_role("button", name=re.compile("Sample files")))
        rec.click("s09_drift", "Next month's POS export",
                  page.get_by_role("button", name=re.compile("^Next month")), settle=600)
        page.wait_for_url(re.compile(r"#/runs/\d+"))
        run2 = run_id_from(page)
        r = rec.wait_run("s09_drift", run2, {"needs_review", "failed"}, every=2.5)
        check_ai(r)
        rec.settle(1000)
        rec.click("s09_drift", "Review pos_export v2", review_link(page, "pos_export"), wait_for="Approve v2")
        rec.shot("s09_drift", "Drift draft", full=True)
        rec.click("s09_drift", "Approve v2", page.get_by_role("button", name="Approve v2"),
                  wait_for="approved", settle=1000)
        rec.click("s09_drift", f"Run #{run2}", page.get_by_role("link", name=f"#{run2}", exact=True).first,
                  wait_for=f"Run #{run2}")
        r = rec.wait_run("s09_drift", run2, {"succeeded", "warning", "failed"}, every=3.0)
        rec.settle(1200)
        rec.shot("s09_drift", f"Run #{run2} {r['status']}")

        # s10: quarantine + audit log
        print("s10 quarantine")
        rec.click("s10_quarantine", "Account", page.get_by_role("link", name=acct, exact=True).first,
                  wait_for="Sample files")
        rec.click("s10_quarantine", "Quarantine tab", page.get_by_role("link", name=re.compile("^Quarantine")),
                  settle=1200)
        rec.click("s10_quarantine", "Open record", page.get_by_role("button", name="Record").first)
        rec.click("s10_quarantine", "Audit log tab", page.get_by_role("link", name="Audit log"), settle=1200)

        # s11: evals
        print("s11 evals")
        rec.click("s11_close", "Evals", page.get_by_role("link", name="Evals", exact=True), settle=1500)
        rec.shot("s11_close", "Evals")

        browser.close()

    (OUT / "capture.json").write_text(json.dumps(
        {"viewport": [VW, VH], "dpr": DPR, "account": acct, "runs": [run1, run2], "shots": rec.shots},
        indent=1), encoding="utf-8")
    print(f"{len(rec.shots)} shots -> {OUT / 'capture.json'}")


if __name__ == "__main__":
    main()
