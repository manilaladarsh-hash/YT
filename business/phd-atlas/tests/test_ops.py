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


def test_source_report_escapes_table_pipes_and_newlines():
    text = check_sources.report([("x", "app_fee", "https://example.edu", "Fee | USD 85\nnon-refundable")], {})
    assert r"| x | app_fee | Fee \| USD 85 non-refundable | https://example.edu |" in text


def test_source_http_text_extracts_pdf(monkeypatch):
    import requests
    import research

    class FakeResp:
        status_code = 200
        headers = {"Content-Type": "application/pdf"}
        content = b"%PDF-1.4 dummy"
        text = "%PDF-1.4 dummy"
        encoding = "utf-8"
        apparent_encoding = "utf-8"

    monkeypatch.setattr(requests, "get", lambda *a, **kw: FakeResp())
    monkeypatch.setattr(research, "pdf_to_text", lambda data: "Minimum TOEFL iBT score is 80.")
    assert check_sources.http_text("https://example.edu/bulletin.pdf") == "Minimum TOEFL iBT score is 80."


def test_source_http_text_flags_empty_pdf_extraction(monkeypatch):
    import requests
    import research

    class FakeResp:
        status_code = 200
        headers = {"Content-Type": "application/pdf"}
        content = b"%PDF-1.4 empty"
        text = "%PDF-1.4 empty"
        encoding = "utf-8"
        apparent_encoding = "utf-8"

    monkeypatch.setattr(requests, "get", lambda *a, **kw: FakeResp())
    monkeypatch.setattr(research, "pdf_to_text", lambda data: "")
    with pytest.raises(RuntimeError, match="PDF text extraction"):
        check_sources.http_text("https://example.edu/empty.pdf")


def test_source_http_text_fixes_missing_charset_encoding(monkeypatch):
    import requests

    class FakeResp:
        status_code = 200
        headers = {"Content-Type": "text/html"}
        content = "<p>ETH Zürich — ₹190</p>".encode("utf-8")
        encoding = "ISO-8859-1"
        apparent_encoding = "utf-8"

        @property
        def text(self):
            return self.content.decode(self.encoding)

    monkeypatch.setattr(requests, "get", lambda *a, **kw: FakeResp())
    assert check_sources.http_text("https://example.edu/page") == "ETH Zürich — ₹190"


def test_source_http_text_detects_bot_check_200(monkeypatch):
    import requests

    class FakeResp:
        status_code = 200
        headers = {"Content-Type": "text/html; charset=utf-8"}
        content = b"<html><body>Performing security verification</body></html>"
        text = "<html><body>Performing security verification</body></html>"
        encoding = "utf-8"
        apparent_encoding = "utf-8"

    monkeypatch.setattr(requests, "get", lambda *a, **kw: FakeResp())
    with pytest.raises(RuntimeError, match="bot check"):
        check_sources.http_text("https://example.edu/blocked")


def test_live_check_classifies_chromium_and_manual_save_misses_as_unreachable(monkeypatch):
    claims = [
        ("ethz", "toefl_min", "https://ethz.ch/faq", "ETH Zürich does not require an official language certificate"),
        ("oxford", "app_fee", "https://ox.ac.uk/apply", "The application fee is £75 for graduate courses"),
        ("mit", "deadline", "https://mit.edu/apply", "Applications are due December 15 for Fall entry"),
    ]
    monkeypatch.setattr(check_sources, "cited_sources", lambda: iter(claims))
    monkeypatch.setattr(check_sources, "http_text", lambda url, session=None: "Unrelated shell page content")
    methods = {
        "https://ethz.ch/faq": "chromium",
        "https://ox.ac.uk/apply": "manual-save",
        "https://mit.edu/apply": "http",
    }
    monkeypatch.setattr(check_sources, "cached_method", lambda url: methods[url])

    missing, unreachable = check_sources.live_check(workers=1)
    assert missing == [("mit", "deadline", "https://mit.edu/apply", "Applications are due December 15 for Fall entry")]
    assert "https://ethz.ch/faq" in unreachable and "chromium" in unreachable["https://ethz.ch/faq"]
    assert "https://ox.ac.uk/apply" in unreachable and "manual-save" in unreachable["https://ox.ac.uk/apply"]


def test_live_check_concurrent_matches_serial_and_verifies_matching_chromium(monkeypatch):
    claims = [
        ("ethz", "toefl_min", "https://ethz.ch/faq", "ETH Zürich does not require an official language certificate"),
        ("mit", "deadline", "https://mit.edu/apply", "Applications are due December 15 for Fall entry"),
    ]
    monkeypatch.setattr(check_sources, "cited_sources", lambda: iter(claims))
    pages = {
        "https://ethz.ch/faq": "ETH Zürich does not require an official language certificate for doctoral registration.",
        "https://mit.edu/apply": "New page without old deadline wording.",
    }
    monkeypatch.setattr(check_sources, "http_text", lambda url, session=None: pages[url])
    monkeypatch.setattr(check_sources, "cached_method", lambda url: "chromium" if "ethz" in url else "http")

    missing, unreachable = check_sources.live_check(workers=2)
    assert missing == [("mit", "deadline", "https://mit.edu/apply", "Applications are due December 15 for Fall entry")]
    assert unreachable == {}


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
