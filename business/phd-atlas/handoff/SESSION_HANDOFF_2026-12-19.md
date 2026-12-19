# STEM PhD Atlas 2027 — Session Handoff (2026-12-19)

- **Branch:** `claude/magical-dirac-6pfq3g` (pushed to `origin/claude/magical-dirac-6pfq3g`; **not** merged/pushed to `main` yet)
- **Workspace:** `/home/antigravity/manilaladarsh-hash/YT` (project: `business/phd-atlas`)
- **Release Gate:** **`GATE PASS`** (`6,674 / 45,870 = 14.55%` `Not stated`; `206` cells below `< 15.0%` ceiling; all `18/18` fields `< 19.6%`)

---

## 1. Completed Work (5 Segmented Commits on `claude/magical-dirac-6pfq3g`)

1. **`2a68d5cc` — CI & Source Watch Fix (4 files):**
   - Root-caused the ongoing Monday `Atlas source watch` GitHub Actions failure emails (`Runs 46570994091 / 47974742577 / 49521888350`): `gh issue comment` hit GitHub's `65,536`-character GraphQL body limit because `scripts/check_sources.py` fed PDFs into `html_to_text` (42.3% false positives), fetched Chromium-only pages over plain HTTP without consulting `data/source_manifest.json` (8.2% false positives), ran sequentially for 58–96 min, and dumped unbounded 340 KB markdown directly into Issue #3.
   - Fixed `scripts/check_sources.py` (PDF detection + `pdftotext` extraction, raw-byte UTF-8 HTML decoding, `source_manifest.json` browser/manual-save bucketing, 16-worker concurrent fetching with pooled sessions, `--summary-out` + `--max-chars 55000` hard cap) and `.github/workflows/atlas-source-watch.yml` (`poppler-utils`, `actions/checkout@v7`, `actions/setup-python@v7`, `actions/upload-artifact@v7`, `concurrency`, `timeout-minutes: 30`, shell byte-cap safety guard).
   - Refreshed `data/source_manifest.json` (`7,589 / 7,589` unique quoted URLs indexed, `0` missing: `6,665` http, `580` chromium, `340` pdf, `4` preview_browser) and expanded `tests/test_ops.py` (`10/10` passed).

2. **`e4ef1f37` — Pipeline & Script Hardening (12 files):**
   - Hardened `scripts/{validate_data,coverage,audit_quality,promote,rec,fx,research}.py`, `scripts/render_fetch.cjs`, `handoff/apply_no_subject_test.py`, and `ops/build_ops_workbook.py`; refreshed `data/fx.json`; added `tests/test_pipeline.py` (`16/16` passed).

3. **`515c797c` — Data Release-Gate Overhaul: `20.24% → 14.55%`, `GATE PASS` (2,352 files):**
   - Verified and promoted Batch 2 & Batch 3 gap-fill passes across **`57` university files** and **`1,252` program files** (`1,042` verified cited `.cache/pages/*.json` modified/added; `1,424` uncited untracked cache files pruned; `0` uncited files committed).
   - Fixed Codex PR #5 bug (`cunygc--earth.json` funding `Guaranteed` → accurate non-guaranteed tier), upgraded `uchicago--{biology,biomed}` `program_page` to HTTPS, and pruned 30 stale `uark` `odd_cache` rows from `handoff/audit_reviewed.csv`.
   - Reduced `Not stated` by **`-2,610` cells** (`9,284/45,870 = 20.24%` → **`6,674/45,870 = 14.55%`**), flipping `coverage.py --gate` to **`GATE PASS`** with `206` cells of safety margin (`physics 19.50%`, `math 18.97%`, `astronomy 18.24%`, all 18 fields `< 19.6%`).

4. **`35ab6094` — Product Kit, Explorer v2+ Perf/UX & QA Suite (30 files):**
   - **Performance (`product/build.py` + `product/templates/atlas.html`):** Compact `fmt: 3` string/flag-interned gzip+b64 core + 32 university-sharded lazy detail payloads (`Atlas.html` `2,644,588` B / `2.64 MB`, well under `4.5 MB`), precomputed aggregates, zero startup ICU init, fast-path boot render, `contain` isolation (`firstDetailOpenMs` `3,832 ms → 207 ms`, 18.5× faster).
   - **Fit Engine (Codex PR #4):** Full `english="test"` support for `<n> (new scale)` TOEFL (`1–6` pass/fail + `0–120` scale warning), PBT `550` warning, TOEFL-or-IELTS alternative routing (meeting either test satisfies English), and `sanitizeProfile` enum validation.
   - **UX, Date, Visual & A11y:** Removed 480px `.pane-empty` void (full-width List & Table), `1280px` modal `#detail`, Dec 17 passed-date & `Submitted`/`Interview`/`Decision` triage (never flagged `Overdue`; collapsed checklist; amber `Due soon` vs red `Overdue`), `"Hide passed"` works with blank Situation, 0-event `.ics` guard, WCAG AA `>= 4.5:1` contrast, focus preservation on My plan & Compare toggles, zero `.key` truncations across `360/390/768/1280/1440px`, visually approved across all `14` required + `12` diagnostic Playwright views (Visual Audit v3).
   - **Product Kit & Marketing:** Fixed `Atlas.xlsx` (`0` `Currency=0` cells on free/`Not stated`, `IFERROR` `"Not found"` guard, `Budget` `freeze_panes=B2` + `₹` formatting, 6-stage dropdown, CF, print fit), `Atlas.csv` (`Region` + `State / Province` + `Fee approx. INR`), 6-region `Free-Sample-STEM-PhD-Atlas-2027.pdf`, Asia & Middle East `Playbook.pdf`, `START-HERE.pdf`, updated `store/` (including 4 regenerated `store/images/*.png`) & `launch/` copy.
   - **QA Suite:** Expanded `tests/explorer_features_check.cjs` (`11/11` suites) and `tests/test_product.py` (`26/26` passed — all 20 baseline tests intact + 6 new v2+ tests including LibreOffice formula recalc and `29,190` PR #4 fit-parity checks).

5. **Repo Hygiene, Docs & Handoff Commit (this commit):**
   - Added root `.gitignore`, updated `business/phd-atlas/.gitignore`, removed tracked junk/scratch artifacts (`Claude Setup.exe`, `business/_esf_dump.txt`, `.cachegrep.py`, `.scratch_kw.py`, `dist/Free-Sample-Physics-PhD-Atlas-2027.pdf`, `product/build_v1.py`, `handoff/qa/`, `data/pending/manchester.json`, `.scratch/`, `scratch/`, and uncited 404 cache `.cache/pages/a409dac7db187c77.json`), and refreshed `README.md`, `BUSINESS_PLAN_README.md`, `ops/{MAINTENANCE,WEEKLY_CHECKLIST,EXPENSES}.md`, `data/pending/README.md`, `handoff/{OWNER_REVIEW,PROGRESS,SESSION_HANDOFF_2026-12-19}.md`, and `SECOND_BRAIN_LOG.md`.

---

## 2. Final Verified Checks & Benchmarks (All Exit `0`)

| Check | Exit | Measured Result |
| --- | :---: | --- |
| `python3 scripts/validate_data.py --dir data --require-cache` | `0` | `404 universities, 4170 programs, 0 errors, 0 warnings` |
| `python3 scripts/coverage.py --gate --detail` | `0` | **`GATE PASS`** — `6,674 / 45,870 = 14.55%` (`physics 19.50%`, `math 18.97%`, `astronomy 18.24%`, all 18 fields `< 19.6%`) |
| `python3 scripts/audit_quality.py` | `0` | `4,574 records | generic_page=16, off_topic=104, absence=38, odd_cache=0 | 0 unreviewed` |
| `python3 scripts/check_sources.py --manifest` | `0` | `7,589 / 7,589` unique quoted URLs indexed (`0` missing) |
| `python3 product/build.py` | `0` | `Atlas.html` `2,644,588 B` (`2.64 MB`), `STEM-PhD-Atlas-2027-v2.0.zip` (`8.2 MB`), `Free-Sample-STEM-PhD-Atlas-2027.pdf` (`94 KB`), `Atlas.csv` (`13 MB`), `Atlas.xlsx` (`5.0 MB`), `Playbook.pdf` (`138 KB`), `START-HERE.pdf` (`59 KB`), `warnings: 0` |
| `python3 store/render_images.py` | `0` | Updated `cover-paid.png` (`512K`), `cover-sample.png` (`508K`), `thumb-paid.png` (`216K`), `thumb-sample.png` (`207K`) |
| `python3 -m pytest -v tests` | `0` | **`52 passed in 211.01s`** (`test_ops`: 10/10, `test_pipeline`: 16/16, `test_product`: 26/26) |
| `node tests/explorer_check.cjs` (3 uncontended runs) | `0` | Medians: **`loadMs = 350 ms`** (`328 / 368 / 350`; baseline `771 ms`), **`phoneLoadMs = 1,280 ms`** (`1,235 / 1,280 / 1,322`; baseline `1,621 ms`, `720 ms` under `2,000 ms` gate), `0` errors, `0` requests, `0px` phone & guide overflow |
| `node tests/explorer_features_check.cjs` | `0` | `ok: true` (`11/11` suites, `0` errors, `0` requests, `0px` overflow & `0` `.key` truncations across `360/390/768/1280/1440px`) |
| Visual Audit v3 (Playwright 2× retina) | `PASS` | `14` required + `12` diagnostic screenshots visually inspected; `0` defects remaining |

---

## 3. WAF-Blocked Universities (Owner Saved-Page Import Checklist)

All 4 remain blocked to automated fetchers (`scripts/research.py`, HTTP + Chromium) and can optionally be enriched anytime via `scripts/import_saved_page.py` (see `handoff/OWNER_REVIEW.md` for full URLs):
1. **`ucl`** — Cloudflare HTTP 403 (`16` `generic_page` flags + `32` TOEFL/IELTS level cells across 16 MPhil/PhD prospectus pages).
2. **`leeds`** — HTTP 403 WAF (central PGR fee & English equivalence + EPS / Biological Sciences / Medicine & Health pages; up to `45` non-GRE central cells).
3. **`ucsf`** — Cloudflare 403 (`graduate.ucsf.edu/admissions`, `bms.ucsf.edu`, `neurograd.ucsf.edu`, `tetrad.ucsf.edu`; ~`23` cells).
4. **`nus`** — Imperva/Incapsula WAF (`nusgs.nus.edu.sg/admissions/`, `cde.nus.edu.sg/graduate/graduate-programmes-by-research/`, `medicine.nus.edu.sg/`, `fass.nus.edu.sg/geog/`, `physics.nus.edu.sg/`).

---

## 4. External-Repo & Account Email Triage Notes (Outside `manilaladarsh-hash/YT`)

Items observed during Gmail error triage that live outside this repository and require separate owner action if still active:
- **`manilaladarsh-hash/ILT`** (not attached to this project): 7 CI `Tests (Windows, macOS, Linux)` failure emails (`2026-11-27` `main` Run `46102869085` failed on all 3 OSes; 6 earlier runs on `claude/intelligent-galileo-5l12eb`) + 7 Codex PR review emails (latest PR #5 `2026-12-06`).
- **`manilaladarsh-hash/slichter-magnetic-resonance`** (not attached): Codex PR #1 review email (`2026-11-24`, 2 P2 findings).
- **GitHub Account Admin (`noreply@github.com`):** Fine-grained PAT **`"Hermes Azure controlled editing"`** expired `2026-11-24` (rotate/delete if no longer needed); pending GitHub App permission update notices (`Claude`, `OpenBotGit`).

---

## 5. Exact Next Steps

1. **Merge `claude/magical-dirac-6pfq3g` → `main` (REQUIRED to stop weekly Monday CI failure emails):**
   - GitHub Actions `schedule` triggers only run the workflow committed on the default branch (`main`). Open/merge a PR from `claude/magical-dirac-6pfq3g` to `main`.
2. **Verify fixed Source Watch workflow on `main`:**
   - Run `gh workflow run atlas-source-watch.yml --ref main` and confirm it completes cleanly (~3–6 min), uploads the full `source-watch-report.md` artifact, and posts a bounded (`< 55 KB`) comment on Issue #3 (close/archive old Issue #3 first if desired).
3. **Optional next data expansion (now that `GATE PASS` has `206` cells of margin):**
   - Import saved pages for the 4 WAF-blocked universities (`ucl, leeds, ucsf, nus`) via `scripts/import_saved_page.py`, or resume `CARD 4B` from `python3 handoff/next.py` (**POSTECH**, South Korea, QS `#106`).
