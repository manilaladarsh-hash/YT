"""End-to-end checks of the built kit: data integrity, every customer file,
the offline explorer in a real browser (fit engine, My plan, calendar export,
phone layout, load time), and the workbook formulas recalculated by LibreOffice.
Run after `python3 product/build.py`:

    python3 -m pytest -q tests
"""

import csv
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from datetime import date
from pathlib import Path

import pytest
from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "product"))

import build  # noqa: E402
from validate_data import validate  # noqa: E402

OUT = build.OUT
ZIP = build.DIST / f"{build.PRODUCT}-v{build.VERSION}.zip"
SAMPLE = build.DIST / f"Free-Sample-{build.PRODUCT}.pdf"
RECS = build.load()
SIZE_BUDGET = 5_000_000


def node_env():
    env = dict(os.environ)
    env["NODE_PATH"] = subprocess.run([shutil.which("npm") or "npm", "root", "-g"], capture_output=True, text=True, encoding="utf-8").stdout.strip()
    return env


def run_explorer(html):
    res = subprocess.run(["node", str(ROOT / "tests" / "explorer_check.cjs"), str(html)],
                         capture_output=True, text=True, encoding="utf-8", env=node_env(), timeout=300)
    assert res.returncode == 0, res.stderr
    return json.loads(res.stdout)


def pdf_text(path):
    return subprocess.run(["pdftotext", str(path), "-"], capture_output=True, text=True, encoding="utf-8", check=True).stdout


def pdf_pages(path):
    info = subprocess.run(["pdfinfo", str(path)], capture_output=True, text=True, encoding="utf-8", check=True).stdout
    return int(re.search(r"Pages:\s+(\d+)", info).group(1))


def code(r, k):
    return r["fields"][k]["code"]


def expected_fit(r, today):
    """Status for the fixture applicant: bachelor's only, no GRE Subject test, English-medium degree
    instead of a test, only free or waivable fees, needs full funding. Mirrors the explorer's rules."""
    bad = warn = 0
    dl = code(r, "deadline")
    if re.match(r"^\d{4}-\d{2}-\d{2}$", dl) and dl < today:
        bad += 1
    e = code(r, "entry_route")
    bad += e == "Master's usually required"
    warn += e == "Not stated"
    s = code(r, "gre_subject")
    bad += s == "Required"
    warn += s == "Recommended"
    if s == "Not stated" and r["country"] in ("USA", "Canada") and \
            {r["field"], *r["also_fields"]} & {"physics", "math", "statistics", "astronomy"}:
        warn += 1
    w = code(r, "english_waiver")
    bad += w == "No"
    warn += w in ("Conditional", "Check tool", "Not stated")
    fw = code(r, "fee_waiver")
    if not (code(r, "app_fee").startswith("0") or fw in ("No fee", "Available")):
        bad += fw in ("Domestic only", "None")
        warn += fw not in ("Domestic only", "None")
    warn += code(r, "funding") != "Guaranteed"
    return "obstacle" if bad else "check" if warn else "match"


# ---------- data ----------

def test_data_validates():
    errors, warnings, n_unis, n_programs = validate(require_cache=(ROOT / ".cache" / "pages").exists())
    assert errors == []
    assert n_programs == len(RECS) >= 100


def test_saved_page_import_rejects_bot_check_pages(tmp_path):
    bad = tmp_path / "blocked.html"
    bad.write_text("<html><body>Performing security verification</body></html>")
    res = subprocess.run([sys.executable, str(ROOT / "scripts" / "import_saved_page.py"),
                          "https://example.org/blocked", str(bad)], capture_output=True, text=True)
    assert res.returncode != 0 and "bot check" in res.stderr


def test_every_known_value_has_a_quote_and_https_source():
    for r in RECS:
        for name, f in r["fields"].items():
            assert f["url"].startswith("https://"), (r["id"], name)
            if f["code"] not in ("Not stated", "Check tool"):
                assert f["quote"].strip(), (r["id"], name)


def test_program_labels_are_unique():
    labels = [build.label(r) for r in RECS]
    assert len(labels) == len(set(labels))


# ---------- files ----------

def test_zip_contains_exactly_the_product_files():
    with zipfile.ZipFile(ZIP) as z:
        names = sorted(z.namelist())
    expected = sorted(f"{build.PRODUCT}/{n}" for n in
                      ["Atlas.csv", "Atlas.html", "Atlas.xlsx", "LICENSE.txt", "Playbook.pdf", "START-HERE.pdf"])
    assert names == expected


def test_explorer_fits_the_size_budget():
    assert (OUT / "Atlas.html").stat().st_size <= SIZE_BUDGET


def test_csv_has_one_row_per_program():
    with (OUT / "Atlas.csv").open(encoding="utf-8-sig") as fh:
        rows = list(csv.reader(fh))
    assert len(rows) == len(RECS) + 1
    assert rows[0][:2] == ["Program", "Field"]


def test_playbook_has_all_sections_and_no_unfilled_placeholders():
    text = " ".join(pdf_text(OUT / "Playbook.pdf").split())
    for line in (build.CONTENT / "playbook.md").read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            heading = " ".join(line[3:].split())
            assert heading in text, heading
    assert "{{" not in text and "}}" not in text
    assert f"Version {build.VERSION}" in text


def test_start_here_is_one_page():
    assert pdf_pages(OUT / "START-HERE.pdf") == 1
    start = " ".join(pdf_text(OUT / "START-HERE.pdf").split())
    assert "Your first 15 minutes" in start
    # Gumroad can't email buyers until the seller's first payout, so updates must not be promised by email.
    assert "always serves the newest version" in start and "Gumroad emails you" not in start
    assert "{{" not in start


def test_sample_shows_cards_across_fields():
    text = pdf_text(SAMPLE)
    assert "FREE SAMPLE" in text and "{{" not in text
    assert pdf_pages(SAMPLE) <= 3
    import sample
    chosen = sample.pick(RECS, build)
    assert len(chosen) == sample.N_CARDS
    assert len({r["field"] for r in chosen}) >= 8
    flat = " ".join(text.split())
    for r in chosen:
        assert build.short_uni(r) in flat, build.short_uni(r)
    assert ("Get the full Atlas" in text) == bool(build.PAID_URL)


# ---------- explorer ----------

@pytest.fixture(scope="module")
def explorer():
    return run_explorer(OUT / "Atlas.html")


def test_explorer_loads_offline_without_errors(explorer):
    assert explorer["errors"] == []
    assert explorer["requests"] == [], "explorer tried to reach the network"
    assert explorer["total"] == len(RECS)
    assert explorer["firstPageCards"] == min(48, len(RECS))
    assert explorer["summaryAll"].startswith(f"{len(RECS):,} of")


def test_explorer_loads_fast(explorer):
    assert explorer["loadMs"] < 2000
    assert explorer["phoneLoadMs"] < 2000, "load time on a 4x slower CPU"


def test_explorer_search(explorer):
    also = lambda r: " ".join(build.FIELD_BY_ID[x]["name"] for x in r["also_fields"])
    hay = lambda r: " ".join(filter(None, [build.label(r), r["institution"], r["department"], r["region"], r["country"],
                                           r["field_name"], r["name"], r["notes"], r["uni_notes"], also(r)])).lower()
    hits = sum(1 for r in RECS if "waterloo" in hay(r))
    assert explorer["searchCards"] == hits >= 1


def test_fit_engine_matches_the_rules(explorer):
    today = date.today().isoformat()
    want = {r["id"]: expected_fit(r, today) for r in RECS}
    got = dict(explorer["fit"])
    wrong = [(k, got.get(k), v) for k, v in want.items() if got.get(k) != v]
    assert wrong == []
    counts = {s: sum(v == s for v in want.values()) for s in ("match", "check", "obstacle")}
    summary = " ".join(explorer["summaryFit"].split())
    assert f"{counts['match']} match" in summary and f"{counts['check']} to check" in summary
    assert f"{counts['obstacle']} obstacle" in summary
    assert explorer["feeButtonPressed"] == "true"
    if counts["match"]:
        assert "fit-match" in explorer["firstCardStatus"], "best fit sorts first"


def test_explorer_detail_shows_official_sources(explorer):
    assert explorer["dialogLinks"] and all(u.startswith("https://") for u in explorer["dialogLinks"])
    assert any(t in explorer["dialogText"].lower() for t in ("strong match", "check first", "obstacle"))


def test_my_plan_exports_and_persists(explorer):
    assert explorer["starCount"] == "3"
    assert "Add to calendar (.ics)" in explorer["planText"]
    assert explorer["csvName"] == "my-phd-plan.csv" and explorer["csvLines"] == 4  # header + 3 programs
    assert explorer["persistedStars"] == "3"
    assert explorer["planVisibleAfterReload"] is True
    assert explorer["todoPersisted"] is True


def test_calendar_file_is_valid(explorer):
    assert explorer["icsName"] == "my-phd-deadlines.ics"
    lines = explorer["ics"].split("\r\n")
    assert lines[0] == "BEGIN:VCALENDAR" and lines[-2] == "END:VCALENDAR" and lines[-1] == ""
    n = lines.count("BEGIN:VEVENT")
    assert n >= 1 and n == lines.count("END:VEVENT") == lines.count("TRIGGER:-P7D")
    assert all(len(x.encode()) <= 75 for x in lines)
    starts = [x.split(":")[1] for x in lines if x.startswith("DTSTART;VALUE=DATE:")]
    assert len(starts) == n and all(re.match(r"^\d{8}$", s) and s >= date.today().strftime("%Y%m%d") for s in starts)


def test_explorer_phone_layout(explorer):
    assert explorer["phoneOverflow"] == 0
    assert explorer["phoneGuideOverflow"] == 0


def test_customer_journey_from_downloaded_zip():
    """Unzip the delivered file elsewhere and use it the way a buyer would."""
    with tempfile.TemporaryDirectory() as tmp:
        with zipfile.ZipFile(ZIP) as z:
            z.extractall(tmp)
        folder = Path(tmp) / build.PRODUCT
        assert "Your first 15 minutes" in pdf_text(folder / "START-HERE.pdf")
        out = run_explorer(folder / "Atlas.html")
        assert out["errors"] == [] and out["requests"] == [] and out["total"] == len(RECS)
        wb = load_workbook(folder / "Atlas.xlsx")
        assert wb["Programs"].max_row == len(RECS) + 1


# ---------- workbook ----------

@pytest.mark.skipif(shutil.which("soffice") is None, reason="LibreOffice not installed")
def test_workbook_formulas_calculate_in_libreoffice():
    """Fill two shortlist rows, recalculate with LibreOffice, read the results back."""
    wb = load_workbook(OUT / "Atlas.xlsx")
    for name in ["Start", "Programs", "Shortlist", "Budget", "Recommenders", "Supervisor outreach", "Sources"]:
        assert name in wb.sheetnames
    dated = [r for r in RECS if re.match(r"^\d{4}-", code(r, "deadline"))]
    cad = next(r for r in dated if build.fee_parts(code(r, "app_fee"))[1] == "CAD")
    usd = next(r for r in dated if build.fee_parts(code(r, "app_fee"))[1] == "USD")
    sl = wb["Shortlist"]
    sl["A2"] = build.label(cad)
    sl["A3"] = build.label(usd)
    sl["N3"] = "Waived"
    wb["Supervisor outreach"]["E2"] = date(2026, 11, 3)
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "filled.xlsx"
        wb.save(src)
        outdir = Path(tmp) / "out"
        subprocess.run(["soffice", "--headless", "--calc", "--convert-to", "xlsx", "--outdir", str(outdir), str(src)],
                       capture_output=True, check=True, timeout=180)
        calc = load_workbook(outdir / "filled.xlsx", data_only=True)
    s = calc["Shortlist"]
    assert s["B2"].value == cad["country"]
    assert s["E2"].value == build.fee_parts(code(cad, "app_fee"))[0]
    assert s["F2"].value == "CAD"
    assert str(s["C2"].value).startswith(code(cad, "deadline"))
    assert isinstance(s["D2"].value, (int, float))
    assert s["H3"].value == code(usd, "gre_subject")
    b = calc["Budget"]
    col = {c.value: c.column_letter for c in b[1]}
    assert b[f"{col['CAD']}2"].value == build.fee_parts(code(cad, "app_fee"))[0]   # counted
    assert b[f"{col['USD']}2"].value == 0                                          # marked Waived, so excluded
    assert b["B10"].value > 0                                                     # converted to rupees
    assert str(calc["Supervisor outreach"]["F2"].value).startswith("2026-11-13")


# ---------- v2+ overhaul coverage (additive; all 20 baseline tests above kept intact) ----------

_NEW_TOEFL_RX = re.compile(r"^(\d(?:\.\d)?)\s*\(new scale\)", re.I)


def _eval_toefl_fit(t, ts):
    if t is None or t <= 0:
        return None
    if re.match(r"^\d{2,3}$", ts):
        tm = float(ts)
        if tm > 120:
            return "warn"
        if t <= 6:
            return "warn"
        return "bad" if t < tm else "good"
    nm = _NEW_TOEFL_RX.match(ts)
    if nm:
        min_new = float(nm.group(1))
        if t <= 6:
            return "bad" if t < min_new else "good"
        return "warn"
    if ts == "Sections":
        return "warn"
    return None


def _eval_ielts_fit(i, is_):
    if i is None or i <= 0:
        return None
    if re.match(r"^\d(?:\.\d)?$", is_):
        im = float(is_)
        return "bad" if i < im else "good"
    return None


def expected_english_test_fit(r, toefl, ielts, today):
    """Mirror Codex PR #4 english='test' fit rules (new-scale TOEFL, PBT, TOEFL-or-IELTS)."""
    bad = warn = 0
    dl = code(r, "deadline")
    if re.match(r"^\d{4}-\d{2}-\d{2}$", dl) and dl < today:
        bad += 1
    ts, is_ = code(r, "toefl_min"), code(r, "ielts_min")
    if ts != "Not required" and is_ != "Not required":
        t_tone = _eval_toefl_fit(float(toefl) if toefl else None, ts)
        i_tone = _eval_ielts_fit(float(ielts) if ielts else None, is_)
        if t_tone and i_tone:
            if t_tone == "good" or i_tone == "good":
                pass
            elif t_tone == "warn" or i_tone == "warn":
                warn += 1
            else:
                bad += 1
        elif t_tone == "bad" or i_tone == "bad":
            bad += 1
        elif t_tone == "warn" or i_tone == "warn":
            warn += 1
    return "obstacle" if bad else "check" if warn else "match"


def test_explorer_features_suite():
    """Run the full Playwright feature & v2+ regression suite against the built Atlas.html."""
    res = subprocess.run(
        ["node", str(ROOT / "tests" / "explorer_features_check.cjs"), str(OUT / "Atlas.html")],
        capture_output=True, text=True, encoding="utf-8", env=node_env(), timeout=300,
    )
    assert res.returncode == 0, f"{res.stdout}\n{res.stderr}"
    data = json.loads(res.stdout)
    assert data["ok"] is True
    assert data["errors"] == []
    assert data["requests"] == []
    assert data["results"]["pr4FitAndSanitize"]["status"] == "passed"


def test_fit_engine_english_test_rules():
    """Verify Codex PR #4 english='test' rules (new-scale TOEFL, PBT 550, TOEFL-or-IELTS) across all programs."""
    cases = [
        ("new_5_0", "5.0", ""),
        ("new_4_0", "4.0", ""),
        ("old_100", "100", ""),
        ("fail_toefl_pass_ielts", "60", "7.5"),
        ("pass_toefl_fail_ielts", "110", "5.0"),
        ("fail_new_toefl_pass_ielts", "3.5", "7.5"),
        ("fail_both", "60", "5.0"),
    ]
    script = r"""
const path = require("path");
const { pathToFileURL } = require("url");
const { chromium } = require("playwright");
(async () => {
  const file = pathToFileURL(path.resolve(process.argv[1])).href;
  const cases = JSON.parse(process.argv[2]);
  const browser = await chromium.launch();
  const errors = [], requests = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    await ctx.route("**/*", (route) => {
      const u = route.request().url();
      if (/^(file|blob|data):/.test(u)) return route.continue();
      requests.push(u);
      return route.abort();
    });
    const page = await ctx.newPage();
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(file, { waitUntil: "load" });
    await page.waitForFunction(() => window.ATLAS_READY === true, null, { timeout: 20000 });
    const out = await page.evaluate((cases) => {
      const progs = window.atlasTest.programs;
      const blank = { degree: "", sgre: "", ggre: "", english: "test", fees: "", funding: "", supervisor: "", toefl: "", ielts: "" };
      const statuses = {};
      for (const [name, toefl, ielts] of cases) {
        window.atlasTest.setProfile(Object.assign({}, blank, { toefl, ielts }));
        statuses[name] = progs.map(p => [p.id, window.atlasTest.fit(p).status]);
      }
      const now = new Date();
      const todayIso = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const isPast = (p) => /^\d{4}-\d{2}-\d{2}$/.test(p.f.deadline.code) && p.f.deadline.code < todayIso;
      const pbtReal = progs.find(p => /^\d{3}$/.test(p.f.toefl_min.code) && parseFloat(p.f.toefl_min.code) > 120);
      const base = progs.find(p => !isPast(p) && /^\d{2,3}$/.test(p.f.toefl_min.code) && parseFloat(p.f.toefl_min.code) <= 120 && /^\d(?:\.\d)?$/.test(p.f.ielts_min.code));
      const newP = progs.find(p => !isPast(p) && /^4\.5\s*\(new scale\)/i.test(p.f.toefl_min.code))
        || progs.find(p => !isPast(p) && /^(\d(?:\.\d)?)\s*\(new scale\)/i.test(p.f.toefl_min.code));
      const pbtClone = Object.assign({}, base, {
        f: Object.assign({}, base.f, { deadline: { code: "Rolling" }, toefl_min: { code: "550" }, ielts_min: { code: "Not stated" } })
      });
      const evalOne = (prof, prog) => { window.atlasTest.setProfile(Object.assign({}, blank, prof)); return window.atlasTest.fit(prog); };
      return {
        statuses,
        pbtClone: evalOne({ toefl: "100" }, pbtClone),
        pbtReal: pbtReal ? evalOne({ toefl: "100" }, pbtReal) : null,
        newWarn: newP ? evalOne({ toefl: "100" }, newP) : null,
        altFailT: base ? evalOne({ toefl: "50", ielts: "8.0" }, base) : null,
        altFailI: base ? evalOne({ toefl: "115", ielts: "4.5" }, base) : null,
      };
    }, cases);
    await ctx.close();
    process.stdout.write(JSON.stringify({ errors, requests, ...out }));
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
"""
    res = subprocess.run(
        ["node", "-e", script, str(OUT / "Atlas.html"), json.dumps(cases)],
        capture_output=True, text=True, encoding="utf-8", env=node_env(), timeout=180,
    )
    assert res.returncode == 0, res.stderr
    out = json.loads(res.stdout)
    assert out["errors"] == []
    assert out["requests"] == []

    today = date.today().isoformat()
    for name, toefl, ielts in cases:
        want = {r["id"]: expected_english_test_fit(r, toefl, ielts, today) for r in RECS}
        got = dict(out["statuses"][name])
        wrong = [(k, got.get(k), v) for k, v in want.items() if got.get(k) != v]
        assert wrong == [], f"case {name}: {wrong[:5]}"

    # PBT 550 warning (clone + real record if present)
    assert out["pbtClone"]["status"] == "check"
    assert any(r["tone"] == "warn" and "paper-based TOEFL 550" in r["text"] for r in out["pbtClone"]["reasons"])
    assert not any(r["tone"] == "bad" for r in out["pbtClone"]["reasons"])
    if out["pbtReal"]:
        assert any(r["tone"] == "warn" and "paper-based TOEFL 550" in r["text"] for r in out["pbtReal"]["reasons"])
        assert not any(r["tone"] == "bad" and "TOEFL" in r["text"] for r in out["pbtReal"]["reasons"])

    # 0-120 score against 1-6 new-scale program warns instead of failing
    assert out["newWarn"] is not None and out["newWarn"]["status"] == "check"
    assert any(r["tone"] == "warn" and "1–6 scale" in r["text"] for r in out["newWarn"]["reasons"])

    # TOEFL-or-IELTS alternative emits only good reasons when either test passes
    assert out["altFailT"]["status"] == "match" and all(r["tone"] == "good" for r in out["altFailT"]["reasons"])
    assert out["altFailI"]["status"] == "match" and all(r["tone"] == "good" for r in out["altFailI"]["reasons"])


def test_csv_has_unambiguous_region_and_state_province():
    """Atlas.csv distinguishes world Region from State / Province and matches build.region_of."""
    with (OUT / "Atlas.csv").open(encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh)
        fields = reader.fieldnames or []
        rows = list(reader)
    assert "Region" in fields and "State / Province" in fields and "Fee approx. INR" in fields
    assert len(rows) == len(RECS)
    by_label = {build.label(r): r for r in RECS}
    valid_regions = {"US", "UK", "Europe", "Canada", "Australia & NZ", "Asia & Middle East", "Latin America"}
    seen_regions = set()
    seen_states = set()
    for row in rows:
        rec = by_label[row["Program"]]
        assert row["Region"] == build.region_of(rec), row["Program"]
        assert row["Region"] in valid_regions
        assert row["State / Province"] == rec["region"], row["Program"]
        seen_regions.add(row["Region"])
        if row["State / Province"]:
            seen_states.add(row["State / Province"])
    assert {"US", "UK", "Europe", "Canada", "Australia & NZ", "Asia & Middle East"} <= seen_regions
    assert not (seen_regions & {"Texas", "England", "Ontario", "California"})
    assert seen_states & {"Texas", "England", "Ontario", "California"}


def test_workbook_v2_structure_and_guards():
    """Atlas.xlsx includes IFERROR guards, blank-currency guard, Budget freeze_panes, and matched stages."""
    wb = load_workbook(OUT / "Atlas.xlsx")
    bd = wb["Budget"]
    assert bd.freeze_panes == "B2"
    assert bd["B10"].number_format == '"₹"#,##0'
    assert wb["Start"]["A1"].alignment.wrap_text is True

    sl = wb["Shortlist"]
    for col in ("B", "C", "E", "F", "G", "H", "I", "J"):
        formula = str(sl[f"{col}2"].value or "")
        assert "IFERROR(" in formula, f"Shortlist!{col}2 missing IFERROR: {formula}"
    assert '=""' in str(sl["F2"].value), "Shortlist!F2 must guard empty currency against displaying 0"
    dvs = list(sl.data_validations.dataValidation)
    assert any(
        "Researching,Contacting,Drafting,Submitted,Interview,Decision" in (dv.formula1 or "")
        for dv in dvs
    ), "Shortlist Status dropdown must match Explorer STAGES"
    assert len(sl.conditional_formatting) >= 1
    for name in ("Start", "Programs", "Shortlist", "Budget"):
        assert wb[name].page_setup.fitToWidth == 1, f"{name} missing fitToWidth=1"


@pytest.mark.skipif(shutil.which("soffice") is None, reason="LibreOffice not installed")
def test_workbook_v2_fixes_in_libreoffice():
    """Recalculate Shortlist with free, Not stated, and typo rows: 0 Currency=0 cells and clean IFERROR."""
    wb = load_workbook(OUT / "Atlas.xlsx")
    free_rec = next(r for r in RECS if code(r, "app_fee").startswith("0"))
    ns_rec = next(r for r in RECS if code(r, "app_fee") == "Not stated")
    sl = wb["Shortlist"]
    sl["A2"] = build.label(free_rec)
    sl["A3"] = build.label(ns_rec)
    sl["A4"] = "Nonexistent University · Typo PhD"
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "v2_fixes.xlsx"
        wb.save(src)
        outdir = Path(tmp) / "out"
        subprocess.run(["soffice", "--headless", "--calc", "--convert-to", "xlsx", "--outdir", str(outdir), str(src)],
                       capture_output=True, check=True, timeout=180)
        calc = load_workbook(outdir / "v2_fixes.xlsx", data_only=True)
    s = calc["Shortlist"]
    # Free and Not stated rows must never display Currency = 0
    assert s["F2"].value in ("", None), f"free row Currency showed {s['F2'].value!r}"
    assert s["F3"].value in ("", None), f"Not stated row Currency showed {s['F3'].value!r}"
    for r in range(5, 42):
        assert s[f"F{r}"].value in ("", None), f"empty Shortlist!F{r} showed {s[f'F{r}'].value!r}"
    # Typo row must be guarded by IFERROR (zero #N/A across B:C, E:J)
    for col in ("B", "C", "E", "G", "H", "I", "J"):
        val = s[f"{col}4"].value
        assert not str(val).startswith("#"), f"Shortlist!{col}4 erupted error: {val!r}"
        assert val == "Not found", f"Shortlist!{col}4 expected 'Not found', got {val!r}"
    assert s["F4"].value in ("", None), f"Shortlist!F4 expected blank on typo, got {s['F4'].value!r}"


def test_sample_covers_six_regions_and_playbook_covers_asia():
    """Free-Sample spans all 6 world regions and Playbook.pdf covers Asia & Middle East."""
    import sample
    chosen = sample.pick(RECS, build)
    regions = {build.region_of(r) for r in chosen}
    assert set(sample.REGION_ORDER) <= regions, f"Free-Sample missing regions: {set(sample.REGION_ORDER) - regions}"
    assert len({r["uni"] for r in chosen}) == len(chosen), "Free-Sample cards must be distinct universities"

    sample_text = " ".join(pdf_text(SAMPLE).split())
    assert "6 regions" in sample_text or "6 world regions" in sample_text
    assert "Reply to your receipt for a free copy" not in sample_text
    for reg in sample.REGION_ORDER:
        reg_unis = [build.short_uni(r) for r in chosen if build.region_of(r) == reg]
        assert any(u in sample_text for u in reg_unis), f"Free-Sample PDF missing university for region {reg}"

    playbook_text = " ".join(pdf_text(OUT / "Playbook.pdf").split())
    values = build.stats(RECS)
    assert "Asia and the Middle East" in playbook_text
    assert f"{values['N_ASIA']} Asia & Middle East" in playbook_text
    assert "Asia isn't covered" not in playbook_text
    assert "Alaska Fairbanks, Alaska Fairbanks" not in playbook_text

