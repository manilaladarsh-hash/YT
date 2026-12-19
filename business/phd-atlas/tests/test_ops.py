"""Checks for the owner-side tooling: financial model arithmetic, the
dashboard workbook's gate formulas (recalculated by LibreOffice), and the
source-watch report format.

    python3 -m pytest -q tests
"""

import shutil
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

import pytest
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "research"))
sys.path.insert(0, str(ROOT / "scripts"))

import financials  # noqa: E402
import check_sources  # noqa: E402

DASH = ROOT / "ops" / "Business-Dashboard.xlsx"


def test_financial_model_balances():
    s = financials.season(10, 0.6, 0.0, 0.1, 10)
    gross = 10 * (0.6 * financials.PPP_PRICE + 0.4 * financials.LIST_PRICE)
    assert s["gross"] == pytest.approx(gross)
    assert s["net"] == pytest.approx(s["gross"] - s["platform_and_card_fees"] - s["refunds"] - s["payout_fee"], abs=0.02)
    assert 0 < s["net"] < s["gross"]


def test_scenarios_are_ordered():
    nets = [financials.season(o1, p, d, r, h)["net"] for (o1, _, p, d, r, h, _) in financials.SCENARIOS.values()]
    assert nets == sorted(nets)


def test_source_report_format():
    text = check_sources.report([("x", "deadline", "https://example.edu", "December 1")], {"https://b.edu": "HTTP 403"})
    assert "no longer match" in text and "| x | deadline |" in text and "could not be fetched" in text
    assert "All reachable" in check_sources.report([], {})


@pytest.mark.skipif(shutil.which("soffice") is None, reason="LibreOffice not installed")
def test_dashboard_gates_and_hours_calculate():
    wb = load_workbook(DASH)
    wa = wb["Weekly actuals"]
    # Two weeks of illustrative inputs (test only, never shipped as data).
    for col, v in zip("BCDEFGHIJKLM", [400, 30, 6, 1, 0, 60, 50, 3, 2, 4, 2, 0]):
        wa[f"{col}2"] = v
    for col, v in zip("BCDEFGHIJKLM", [300, 25, 5, 2, 1, 50, 40, 2, 2, 3, 1, 0]):
        wa[f"{col}3"] = v
    hr = wb["Hours"]
    hr["A2"], hr["B2"], hr["C2"] = date(2026, 10, 28), "Gumroad setup", 45
    hr["A3"], hr["B3"], hr["C3"] = date(2026, 10, 30), "Messages", 30
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "dash.xlsx"
        wb.save(src)
        out = Path(tmp) / "out"
        subprocess.run(["soffice", "--headless", "--calc", "--convert-to", "xlsx", "--outdir", str(out), str(src)],
                       capture_output=True, check=True, timeout=180)
        calc = load_workbook(out / "dash.xlsx", data_only=True)
    g = calc["Gates"]
    assert g["C2"].value == 11 and g["D2"].value == "PASS"      # 11 paid orders
    assert g["C3"].value == 3 and g["D3"].value == "PASS"       # 3 unrelated
    assert g["D4"].value == "PASS"                              # 1/11 refunds = 9%
    assert g["D5"].value == "PASS" and g["D6"].value == "PASS"
    assert g["D9"].value == "PROCEED"
    h = calc["Hours"]
    assert h["H2"].value == pytest.approx(1.25)                 # 75 min in week of Oct 26


class _FakeResponse:
    def __init__(self, status_code=200, content=b"", headers=None, encoding=None, text=None):
        self.status_code = status_code
        self.content = content
        self.headers = headers or {}
        self.encoding = encoding
        self._text = text

    @property
    def text(self):
        if self._text is not None:
            return self._text
        return self.content.decode(self.encoding or "utf-8", errors="replace")


class _FakeSession:
    def __init__(self, response):
        self._response = response
        self.calls = []

    def get(self, url, **kwargs):
        self.calls.append((url, kwargs))
        return self._response


def test_check_sources_pdf_extraction_and_fallbacks(monkeypatch):
    # Real PDF response (even without .pdf in URL) routes through pdftotext.
    pdf_resp = _FakeResponse(
        status_code=200,
        content=b"%PDF-1.4\n%fake-binary-stream",
        headers={"Content-Type": "application/pdf"},
    )
    sess = _FakeSession(pdf_resp)

    def fake_run(cmd, **kwargs):
        assert cmd[0] == "pdftotext"
        assert kwargs["input"] == pdf_resp.content
        return subprocess.CompletedProcess(cmd, 0, stdout=b"PhD application deadline is December 15.\n", stderr=b"")

    monkeypatch.setattr(check_sources.subprocess, "run", fake_run)
    text = check_sources.http_text("https://policies.example.edu/download?id=42", session=sess)
    assert "PhD application deadline is December 15." in text

    # Non-zero pdftotext exit raises RuntimeError (treated as unreachable, not missing quotes).
    def fake_run_fail(cmd, **kwargs):
        return subprocess.CompletedProcess(cmd, 1, stdout=b"", stderr=b"Syntax Error: Couldn't find trailer")

    monkeypatch.setattr(check_sources.subprocess, "run", fake_run_fail)
    with pytest.raises(RuntimeError, match="PDF extraction failed"):
        check_sources.http_text("https://policies.example.edu/download?id=42", session=sess)

    # Missing pdftotext binary raises clean RuntimeError.
    def fake_run_missing(cmd, **kwargs):
        raise FileNotFoundError("pdftotext")

    monkeypatch.setattr(check_sources.subprocess, "run", fake_run_missing)
    with pytest.raises(RuntimeError, match="pdftotext not installed"):
        check_sources.http_text("https://policies.example.edu/download?id=42", session=sess)

    # Empty extracted text (e.g. image-only scanned PDF) raises RuntimeError.
    def fake_run_empty(cmd, **kwargs):
        return subprocess.CompletedProcess(cmd, 0, stdout=b"   \n\t ", stderr=b"")

    monkeypatch.setattr(check_sources.subprocess, "run", fake_run_empty)
    with pytest.raises(RuntimeError, match="no extractable text"):
        check_sources.http_text("https://policies.example.edu/download?id=42", session=sess)


def test_check_sources_html_encoding_and_bot_challenge():
    # UTF-8 body served WITHOUT charset= in Content-Type: requests sets encoding='ISO-8859-1',
    # which would mojibake UTF-8 if r.text were used. Passing raw bytes to BS4 must preserve UTF-8.
    utf8_html = "<html><body><p>Tuition waiver — Université de Montréal — ₹0 fee</p></body></html>".encode("utf-8")
    resp_no_charset = _FakeResponse(
        status_code=200,
        content=utf8_html,
        headers={"Content-Type": "text/html"},
        encoding="ISO-8859-1",
    )
    text = check_sources.http_text("https://example.edu/no-charset", session=_FakeSession(resp_no_charset))
    assert "Université de Montréal" in text
    assert "₹0 fee" in text

    # Explicit charset= in header must be honored.
    latin_html = "<html><body><p>Candidature: 50 € — école doctorale</p></body></html>".encode("cp1252")
    resp_explicit = _FakeResponse(
        status_code=200,
        content=latin_html,
        headers={"Content-Type": "text/html; charset=windows-1252"},
        encoding="windows-1252",
    )
    text2 = check_sources.http_text("https://example.edu/cp1252", session=_FakeSession(resp_explicit))
    assert "50 €" in text2
    assert "école doctorale" in text2

    # Short HTTP 200 Cloudflare interstitial must raise RuntimeError (bucketed as unreachable).
    bot_html = b"<html><head><title>Just a moment...</title></head><body>Enable JavaScript and cookies to continue.</body></html>"
    resp_bot = _FakeResponse(status_code=200, content=bot_html, headers={"Content-Type": "text/html; charset=utf-8"}, encoding="utf-8")
    with pytest.raises(RuntimeError, match="bot challenge"):
        check_sources.http_text("https://example.edu/cf", session=_FakeSession(resp_bot))


def test_check_sources_manifest_browser_bucketing_and_concurrency(monkeypatch):
    claims = [
        ("u1--phys", "deadline", "https://ok.example.edu/phd", "Applications are due December 15 each year."),
        ("u2--math", "deadline", "https://changed.example.edu/phd", "Applications are due December 1 each year."),
        ("u3--cs", "funding", "https://js.example.edu/spa", "All admitted PhD students receive full funding."),
        ("u4--bio", "app_fee", "https://manual.example.edu/fees", "The graduate application fee is $75 USD."),
        ("u5--chem", "toefl_min", "https://preview.example.edu/eng", "Minimum TOEFL iBT score is 100 overall."),
    ]
    manifest = {
        "https://ok.example.edu/phd": {"method": "http"},
        "https://changed.example.edu/phd": {"method": "http"},
        "https://js.example.edu/spa": {"method": "chromium"},
        "https://manual.example.edu/fees": {"method": "manual-save"},
        "https://preview.example.edu/eng": {"method": "preview_browser"},
    }
    fetched_urls = []

    def fake_http_text(url, *, session=None, timeout=None):
        fetched_urls.append(url)
        if url == "https://ok.example.edu/phd":
            return "Applications are due December 15 each year."
        if url == "https://changed.example.edu/phd":
            return "Applications are now due January 10 each year."
        raise AssertionError(f"Unexpected HTTP fetch for browser-only URL: {url}")

    monkeypatch.setattr(check_sources, "cited_sources", lambda: iter(claims))
    monkeypatch.setattr(check_sources, "http_text", fake_http_text)

    missing, unreachable = check_sources.live_check(workers=4, manifest=manifest)
    assert set(fetched_urls) == {"https://ok.example.edu/phd", "https://changed.example.edu/phd"}
    assert len(missing) == 1
    assert missing[0][0] == "u2--math"
    assert set(unreachable.keys()) == {
        "https://js.example.edu/spa",
        "https://manual.example.edu/fees",
        "https://preview.example.edu/eng",
    }
    assert "chromium" in unreachable["https://js.example.edu/spa"]
    assert "manual-save" in unreachable["https://manual.example.edu/fees"]
    assert "preview_browser" in unreachable["https://preview.example.edu/eng"]


def test_check_sources_pipe_escaping():
    missing = [
        ("uni|1", "deadline", "https://example.edu/a|b", "Fall | Spring\ndeadline is Dec 1"),
    ]
    full = check_sources.report(missing, {})
    assert r"uni\|1" in full
    assert r"Fall \| Spring deadline is Dec 1" in full
    assert r"https://example.edu/a\|b" in full
    # Every table data row must have exactly 4 unescaped interior column separators (5 total unescaped '|').
    data_rows = [ln for ln in full.splitlines() if ln.startswith("| uni")]
    assert len(data_rows) == 1
    unescaped_pipes = data_rows[0].replace(r"\|", "").count("|")
    assert unescaped_pipes == 5


def test_check_sources_write_manifest_odd_cache_safety(monkeypatch, tmp_path):
    import hashlib
    import json

    url_normal = "https://normal.example.edu/phd"
    url_odd = "https://odd.example.edu/phd"
    url_redirect = "https://final.example.edu/phd"
    url_corrupt = "https://corrupt.example.edu/phd"

    def hname(u):
        return hashlib.sha1(u.encode()).hexdigest()[:16] + ".json"

    # Normal cache entry
    (tmp_path / hname(url_normal)).write_text(json.dumps({
        "url": url_normal, "fetched": "2026-11-01", "method": "http (cached)", "status": 200, "text": "hello world",
    }), encoding="utf-8")
    # Odd cache entry missing fetched, method, status (uses fetched_date & via instead)
    (tmp_path / hname(url_odd)).write_text(json.dumps({
        "url": url_odd, "fetched_date": "2026-10-30", "via": "preview_browser", "text": "odd page text",
    }), encoding="utf-8")
    # Redirected cache entry stored under original URL hash, matched via final_url
    (tmp_path / hname("https://old-redir.example.edu/phd")).write_text(json.dumps({
        "url": "https://old-redir.example.edu/phd", "final_url": url_redirect,
        "fetched": "2026-11-05", "method": "pdf", "status": 200, "text": "redirected pdf",
    }), encoding="utf-8")
    # Corrupt JSON file must not crash manifest generation
    (tmp_path / hname(url_corrupt)).write_text("{not valid json", encoding="utf-8")

    claims = [
        ("r1", "deadline", url_normal, "hello world quote"),
        ("r2", "deadline", url_odd, "odd page text quote"),
        ("r3", "deadline", url_redirect, "redirected pdf quote"),
        ("r4", "deadline", url_corrupt, "corrupt quote"),
    ]
    monkeypatch.setattr(check_sources, "cited_sources", lambda: iter(claims))

    manifest_file = tmp_path / "source_manifest.json"
    count = check_sources.write_manifest(manifest_path=manifest_file, cache_dir=tmp_path)
    assert count == 3
    data = json.loads(manifest_file.read_text(encoding="utf-8"))
    assert data[url_normal]["method"] == "http"
    assert data[url_odd]["method"] == "preview_browser"
    assert data[url_odd]["fetched"] == "2026-10-30"
    assert data[url_odd]["status"] == 200
    assert data[url_redirect]["method"] == "pdf"
    assert url_corrupt not in data


def test_check_sources_report_max_chars_cap_large_dataset():
    # Stress test: 5,000 missing claims across 500 URLs + 1,000 unreachable URLs.
    missing = [
        (f"uni{i % 250}--field{i % 10}", "deadline", f"https://uni{i % 500}.example.edu/admissions/phd-requirements",
         f"Application deadline for Fall 2027 cohort #{i} | extra pipe text")
        for i in range(5000)
    ]
    unreachable = {}
    for i in range(1000):
        if i < 400:
            why = "HTTP 403"
        elif i < 700:
            why = "requires chromium (browser-rendered)"
        elif i < 900:
            why = "HTTP 202"
        else:
            why = "HTTP 404"
        unreachable[f"https://blocked{i}.example.edu/grad/apply"] = why

    artifact_url = "https://github.com/manilaladarsh-hash/YT/actions/runs/99999"
    summary = check_sources.report(missing, unreachable, max_chars=55000, artifact_url=artifact_url)
    assert len(summary) <= 55000
    assert len(summary) < 65536
    assert "5000 quoted claims no longer match" in summary
    assert "1000 pages could not be fetched" in summary
    assert artifact_url in summary
    assert "Requires browser (chromium)" in summary
    assert "HTTP 403" in summary
    assert "HTTP 404" in summary
    assert r"\|" in summary

    # Tight cap must also never exceed max_chars.
    tiny = check_sources.report(missing, unreachable, max_chars=1200, artifact_url=artifact_url)
    assert len(tiny) <= 1200
    assert "no longer match" in tiny

