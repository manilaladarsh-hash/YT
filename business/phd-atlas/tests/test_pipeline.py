"""Unit tests for the data pipeline, validation, coverage, audit, FX, and ops builder scripts.

    python3 -m pytest -v tests/test_pipeline.py
"""

import json
import re
import subprocess
import sys
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "handoff"))
sys.path.insert(0, str(ROOT / "ops"))

import apply_no_subject_test  # noqa: E402
import audit_quality  # noqa: E402
import build_ops_workbook  # noqa: E402
import coverage  # noqa: E402
import fx  # noqa: E402
import promote  # noqa: E402
import rec  # noqa: E402
import research  # noqa: E402
import validate_data  # noqa: E402

SAMPLE_URL = "https://example.edu/admissions"
SAMPLE_QUOTE = "Applications are due December 15, 2026 and the application fee is 75 USD."


def _fld(code="Not stated", value="Not stated", quote="", url=SAMPLE_URL, **extra):
    out = {"code": code, "value": value, "quote": quote, "url": url}
    out.update(extra)
    return out


def _valid_uni(uid="mit", **overrides):
    rec_u = {
        "id": uid,
        "institution": "Test University",
        "country": "USA",
        "region": "Massachusetts",
        "grad_page": SAMPLE_URL,
        "checked": "2026-12-17",
        "fields": {
            "app_fee": _fld("75 USD", "75 USD", SAMPLE_QUOTE),
            "fee_waiver": _fld(),
            "gre_general": _fld(),
            "toefl_min": _fld(),
            "ielts_min": _fld(),
            "english_waiver": _fld(),
        },
        "notes": "",
    }
    rec_u.update(overrides)
    return rec_u


def _valid_prog(uid="mit", field="cs", **overrides):
    rec_p = {
        "id": f"{uid}--{field}",
        "university": uid,
        "field": field,
        "also_fields": [],
        "department": "Computer Science",
        "program_page": SAMPLE_URL,
        "checked": "2026-12-17",
        "fields": {
            "deadline": _fld("2026-12-15", "Dec 15, 2026", SAMPLE_QUOTE),
            "gre_subject": _fld(),
            "supervisor": _fld(),
            "funding": _fld(),
            "entry_route": _fld(),
        },
        "notes": "",
    }
    rec_p.update(overrides)
    return rec_p


def _write_fixture(base: Path, uni=None, prog=None):
    (base / "universities").mkdir(parents=True, exist_ok=True)
    (base / "programs").mkdir(parents=True, exist_ok=True)
    if uni is not None:
        (base / "universities" / f"{uni['id']}.json").write_text(json.dumps(uni), encoding="utf-8")
    if prog is not None:
        (base / "programs" / f"{prog['id']}.json").write_text(json.dumps(prog), encoding="utf-8")


def _patch_cache(monkeypatch, tmp_path, pages=None):
    cache_dir = tmp_path / "cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    pages = pages if pages is not None else {
        "sample.json": {
            "url": SAMPLE_URL,
            "final_url": SAMPLE_URL,
            "status": 200,
            "method": "http",
            "fetched": "2026-12-17",
            "text": SAMPLE_QUOTE,
            "links": [],
        }
    }
    for name, payload in pages.items():
        (cache_dir / name).write_text(json.dumps(payload), encoding="utf-8")
    monkeypatch.setattr(validate_data, "CACHE", cache_dir)
    return cache_dir


# ---------- validate_data.py ----------

def test_validate_rejects_bad_json(tmp_path, monkeypatch):
    _patch_cache(monkeypatch, tmp_path)
    base = tmp_path / "data"
    (base / "universities").mkdir(parents=True)
    (base / "programs").mkdir(parents=True)
    (base / "universities" / "mit.json").write_text("{broken json", encoding="utf-8")
    errors, _, _, _ = validate_data.validate(True, base)
    assert any("universities/mit.json: invalid JSON" in e for e in errors)


def test_validate_rejects_invalid_calendar_dates_and_time_sensitive(tmp_path, monkeypatch):
    _patch_cache(monkeypatch, tmp_path)
    base = tmp_path / "data"
    uni = _valid_uni()
    prog = _valid_prog()
    prog["fields"]["deadline"] = _fld("2026-02-30", "Feb 30", SAMPLE_QUOTE, time_sensitive="2027-04-31")
    _write_fixture(base, uni, prog)
    errors, _, _, _ = validate_data.validate(True, base)
    assert any("not a valid calendar date" in e and ".deadline:" in e for e in errors)
    assert any("time_sensitive '2027-04-31' is not a valid calendar date" in e for e in errors)


def test_validate_rejects_non_string_checked_and_bad_also(tmp_path, monkeypatch):
    _patch_cache(monkeypatch, tmp_path)
    base = tmp_path / "data"
    uni = _valid_uni(checked=None)
    uni["fields"]["app_fee"]["also"] = "not-a-list"
    prog = _valid_prog(checked=20261217)
    prog["fields"]["deadline"]["also"] = ["not-a-dict", {"quote": 123, "url": None}]
    _write_fixture(base, uni, prog)
    errors, _, _, _ = validate_data.validate(True, base)
    assert any("universities/mit.json: bad 'checked' date" in e for e in errors)
    assert any("programs/mit--cs.json: bad 'checked' date" in e for e in errors)
    assert any("'also' must be a list" in e for e in errors)
    assert any("also[0] must be an object" in e for e in errors)
    assert any("also[1] quote and url must be strings" in e for e in errors)


def test_validate_rejects_empty_or_non_dict_fields(tmp_path, monkeypatch):
    _patch_cache(monkeypatch, tmp_path)
    base = tmp_path / "data"
    uni = _valid_uni()
    uni["fields"]["fee_waiver"] = {}
    uni["fields"]["gre_general"] = None
    _write_fixture(base, uni, _valid_prog())
    errors, _, _, _ = validate_data.validate(True, base)
    assert any("universities/mit.json.fee_waiver: missing 'code'" in e for e in errors)
    assert any("universities/mit.json.gre_general: field must be an object" in e for e in errors)


# ---------- promote.py ----------

def test_promote_rejects_empty_and_missing_uids(tmp_path):
    stage = tmp_path / "staging"
    data = tmp_path / "data"
    (stage / "universities").mkdir(parents=True)
    (stage / "programs").mkdir(parents=True)
    with pytest.raises(SystemExit):
        promote.main([], stage=stage, data=data)
    with pytest.raises(SystemExit, match="nothing staged"):
        promote.main(["mit"], stage=stage, data=data)
    with pytest.raises(SystemExit, match="invalid uid"):
        promote.main(["../evil"], stage=stage, data=data)


def test_promote_rejects_malformed_json(tmp_path, monkeypatch):
    _patch_cache(monkeypatch, tmp_path)
    stage, data = tmp_path / "staging", tmp_path / "data"
    (stage / "universities").mkdir(parents=True)
    (stage / "programs").mkdir(parents=True)
    (stage / "universities" / "mit.json").write_text("{not valid json", encoding="utf-8")
    with pytest.raises(SystemExit, match="not promoted"):
        promote.main(["mit"], stage=stage, data=data)
    assert (stage / "universities" / "mit.json").exists()
    assert not (data / "universities" / "mit.json").exists()


def test_promote_moves_valid_staged_records(tmp_path, monkeypatch):
    _patch_cache(monkeypatch, tmp_path)
    stage, data = tmp_path / "staging", tmp_path / "data"
    _write_fixture(stage, _valid_uni(), _valid_prog())
    promote.main(["mit"], stage=stage, data=data)
    assert (data / "universities" / "mit.json").exists()
    assert (data / "programs" / "mit--cs.json").exists()
    assert not (stage / "universities" / "mit.json").exists()


# ---------- coverage.py ----------

def test_coverage_effective_and_precision_and_gate(tmp_path, monkeypatch, capsys):
    uni = _valid_uni()
    prog = _valid_prog()
    prog["fields"]["app_fee"] = _fld("Not stated")
    prog["fields"]["gre_general"] = _fld("Optional", "Optional", SAMPLE_QUOTE)
    eff = coverage.effective(prog, uni)
    assert eff["app_fee"]["code"] == "75 USD"       # Not stated dept override falls back to uni
    assert eff["gre_general"]["code"] == "Optional"  # stated dept override wins

    base = tmp_path / "data"
    _write_fixture(base, uni, prog)
    monkeypatch.setattr(coverage, "ROOT", tmp_path)
    monkeypatch.setattr(sys, "argv", ["coverage.py", "--dir", "data", "--gate"])
    rc = coverage.main()
    out = capsys.readouterr().out
    assert rc == 1  # fails gate (<180 unis, >15% Not stated)
    # 8 of 11 Not stated (app_fee, deadline, gre_general stated) = 72.73% (2 decimal places)
    assert "8/11 = 72.73%" in out
    assert re.search(r"cs\s+1\s+72\.73%", out)


def test_coverage_gate_strict_threshold_boundary(tmp_path, monkeypatch, capsys):
    # Construct synthetic report() output right at 15.00% (fail) vs 14.99% (pass)
    fields_data = {f"f{i}": [30, 4, 30] for i in range(12)}  # 13.33% < 25%
    per_uni = {f"u{i}": 1 for i in range(180)}
    monkeypatch.setattr(coverage, "FIELDS", [{"id": f"f{i}"} for i in range(12)])
    monkeypatch.setattr(sys, "argv", ["coverage.py", "--gate"])

    monkeypatch.setattr(coverage, "report", lambda _: (per_uni, [None] * 180, fields_data, per_uni, 150, 1000))
    assert coverage.main() == 1
    assert "15.00%" in capsys.readouterr().out

    monkeypatch.setattr(coverage, "report", lambda _: (per_uni, [None] * 180, fields_data, per_uni, 149, 1000))
    assert coverage.main() == 0
    assert "14.90%" in capsys.readouterr().out


# ---------- audit_quality.py ----------

def test_audit_quality_determinism_also_and_currencies(tmp_path):
    base = tmp_path / "data"
    cache = tmp_path / "cache"
    cache.mkdir(parents=True)
    odd_url = "https://odd.example.edu/policy"
    (cache / "odd.json").write_text(json.dumps({"url": odd_url, "via": "manual-hack", "text": "x"}), encoding="utf-8")

    uni_b = _valid_uni("zeta")
    uni_b["fields"]["app_fee"] = _fld("30000 JPY", "30000 JPY", "Examination payment is ¥30,000 JPY.")
    uni_b["fields"]["fee_waiver"] = _fld(
        "Available",
        "Waiver available",
        "Eligible applicants may request an exemption.",
        also=[{"quote": "Application fee waivers are granted for hardship.", "url": odd_url}],
    )
    uni_a = _valid_uni("alpha")
    uni_a["fields"]["app_fee"] = _fld("100 AUD", "100 AUD", "Applicants pay 100 AUD at submission.")
    _write_fixture(base, uni_b, _valid_prog("zeta", "physics"))
    _write_fixture(base, uni_a, _valid_prog("alpha", "math"))

    n1, out1 = audit_quality.audit(base, cache)
    n2, out2 = audit_quality.audit(base, cache)
    assert n1 == n2 == 4
    assert out1 == out2
    # Expanded currency regex prevents JPY/AUD false-positive off_topic
    assert not any(o[0] == "off_topic" and o[2] == "app_fee" for o in out1)
    # Combined also quote satisfies fee_waiver keyword ("fee"/"waiv")
    assert not any(o[0] == "off_topic" and o[2] == "fee_waiver" for o in out1)
    # Secondary `also` URL pointing at an odd_cache file IS flagged
    assert any(o[0] == "odd_cache" and o[1] == "zeta.json" and o[2] == "fee_waiver" and o[4] == odd_url for o in out1)


# ---------- rec.py ----------

def test_rec_defaults_checked_to_today(tmp_path, monkeypatch):
    monkeypatch.setattr(rec, "UNIVERSITIES", tmp_path / "universities")
    monkeypatch.setattr(rec, "PROGRAMS", tmp_path / "programs")
    today = date.today().isoformat()
    u_path = rec.save_university("testu", "Test U", "USA", "NY", SAMPLE_URL, {"app_fee": ("Not stated", "NS", "", SAMPLE_URL)})
    p_path = rec.save_program("testu", "cs", "CS", SAMPLE_URL, {"deadline": ("Not stated", "NS", "", SAMPLE_URL)})
    assert json.loads(u_path.read_text(encoding="utf-8"))["checked"] == today
    assert json.loads(p_path.read_text(encoding="utf-8"))["checked"] == today
    p_explicit = rec.save_program("testu", "math", "Math", SAMPLE_URL, {"deadline": ("Not stated", "NS", "", SAMPLE_URL)}, checked="2026-11-01")
    assert json.loads(p_explicit.read_text(encoding="utf-8"))["checked"] == "2026-11-01"


# ---------- fx.py ----------

def test_fx_covers_all_schema_currencies_and_handles_fallback():
    schema_match = re.search(r"\(([A-Z|]+)\)", validate_data.FEE_RE.pattern)
    schema_currencies = set(schema_match.group(1).split("|"))
    assert schema_currencies.issubset(set(fx.ALL_CURRENCIES))
    assert "INR" in fx.ALL_CURRENCIES

    boc_obs = {"d": "2026-12-16"}
    for series in fx.SERIES.values():
        boc_obs[series] = {"v": "1.25"}

    class FakeResp:
        def __init__(self, payload):
            self._payload = payload
        def raise_for_status(self):
            return None
        def json(self):
            return self._payload

    class FakeSessionOK:
        def get(self, url, timeout=30):
            if "bankofcanada" in url:
                return FakeResp({"observations": [boc_obs]})
            return FakeResp({"rates": {c: 2.0 for c in fx.EXTRA_CURRENCIES}})

    out = fx.fetch_rates(session=FakeSessionOK())
    assert set(fx.ALL_CURRENCIES).issubset(set(out["cad_per_unit"].keys()))
    assert out["cad_per_unit"]["DKK"] == pytest.approx(0.5)

    class FakeSessionFallbackDown:
        def get(self, url, timeout=30):
            if "bankofcanada" in url:
                return FakeResp({"observations": [boc_obs]})
            raise RuntimeError("offline")

    out_fb_fail = fx.fetch_rates(session=FakeSessionFallbackDown())
    assert out_fb_fail["cad_per_unit"]["USD"] == 1.25
    assert "fallback_currencies" not in out_fb_fail


# ---------- research.py & render_fetch.cjs ----------

def test_research_pdf_detection_and_returncode(monkeypatch):
    assert research.is_pdf(SimpleNamespace(content=b"%PDF-1.7...", headers={}))
    assert research.is_pdf(SimpleNamespace(content=b"<html>", headers={"Content-Type": "application/pdf"}))
    assert not research.is_pdf(SimpleNamespace(content=b"<html>", headers={"Content-Type": "text/html"}))

    def fake_fail(*args, **kwargs):
        return SimpleNamespace(returncode=1, stdout=b"", stderr=b"Syntax Error: Couldn't find trailer")

    monkeypatch.setattr(subprocess, "run", fake_fail)
    with pytest.raises(RuntimeError, match="pdftotext failed"):
        research.pdf_to_text(b"%PDF-broken")


def test_render_fetch_does_not_mask_http_errors():
    js = (ROOT / "scripts" / "render_fetch.cjs").read_text(encoding="utf-8")
    assert "status < 400" in js


# ---------- handoff/apply_no_subject_test.py ----------

def test_apply_no_subject_test_derives_fields_from_fields_json(tmp_path):
    has_test = apply_no_subject_test.subject_test_fields()
    assert has_test == {"physics", "astronomy", "math", "statistics", "neuro"}

    base = tmp_path / "data"
    for fid in ("physics", "astronomy", "math", "statistics", "neuro", "chemistry", "biology", "cs"):
        _write_fixture(base, prog=_valid_prog("mit", fid))
    changed = apply_no_subject_test.apply_dir(str(base))
    assert changed == 3
    for fid in ("physics", "astronomy", "math", "statistics", "neuro"):
        d = json.loads((base / "programs" / f"mit--{fid}.json").read_text(encoding="utf-8"))
        assert d["fields"]["gre_subject"]["code"] == "Not stated"
    for fid in ("chemistry", "biology", "cs"):
        d = json.loads((base / "programs" / f"mit--{fid}.json").read_text(encoding="utf-8"))
        assert d["fields"]["gre_subject"]["code"] == "No subject test"


# ---------- ops/build_ops_workbook.py ----------

def test_build_ops_workbook_generation_and_fixes(tmp_path):
    out = build_ops_workbook.build(tmp_path / "Business-Dashboard.xlsx")
    assert out.exists()
    wb = load_workbook(out)
    assert set(["Read me", "Weekly actuals", "Gates", "Forecast", "Expenses", "Hours"]).issubset(wb.sheetnames)

    ex = wb["Expenses"]
    assert ex["C21"].value == "=SUM(C2:C20)"
    for col in range(1, 7):
        assert ex.cell(row=20, column=col).fill.fgColor.rgb == build_ops_workbook.INPUT.fgColor.rgb

    gates = wb["Gates"]
    formulas = [rule.formula for cf in gates.conditional_formatting for rule in cf.rules]
    assert ['"PASS"'] in formulas
    assert ['"FAIL"'] in formulas
    assert ['"FIX"'] in formulas
