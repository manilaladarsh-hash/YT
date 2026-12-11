# STEM PhD Atlas 2027 — Session Handoff (2026-12-10)

Branch: `claude/magical-dirac-6pfq3g`
Remote HEAD: `db28289b31d411a0b47c70f5db963a3850e112d5` (`origin/claude/magical-dirac-6pfq3g` == local `HEAD`)
Workspace: `/home/antigravity/manilaladarsh-hash/YT` (project: `business/phd-atlas`)

## 1. Completed Work

### Environment Setup
- Created repeatable bootstrap script `/home/antigravity/env-setup.sh` (`-rwxr-xr-x`, 2,153 bytes) provisioning Python 3, `pytest`, `pandoc`, `poppler`/`pdftotext`, LibreOffice (`soffice`), Node.js, and Playwright + Chromium for full-kit builds and tests.

### Track 1 — Verified Research, Gap-Fills & CARD 7 Doc Refresh (10 Pushed Commits on `origin/claude/magical-dirac-6pfq3g`)
Ten sequential commits (zero UI, test, staging, scratch, or unreferenced cache files pushed):

1. **Checkpoint 1 — King Fahd University of Petroleum & Minerals (`kfupm`, QS #63, Dhahran, Saudi Arabia)**
   - Commit: `f58a9c73` (`f58a9c73c63b4010e38b391ed996d93cb313d24a`), 56 files (`kfupm.json`, 11 `kfupm--*.json`, 39 new `.cache/pages/*.json` [40th `01312ace19c6e634.json` already tracked], `universities.json`, `qs_top300.csv`, logs).
   - Live after push: `399 of 407` listed universities, `4,086` programs, `9,469/44,946 = 21%` Not stated (`+37/121 = 30.6%` on `kfupm`).
2. **Checkpoint 2 — Kyoto University (`kyoto`, QS #64, Kyoto, Japan)**
   - Commit: `71f04845` (`71f04845f259aa2405cb5781456392791d994cad`), 63 files (`kyoto.json`, all 18 `kyoto--*.json`, 39 new `.cache/pages/*.json` [40th already tracked], `universities.json`, `qs_top300.csv`, logs).
   - Live after push: `400 of 408` listed universities, `4,104` programs, `9,533/45,144 = 21%` Not stated (`+64/198 = 32.3%` on `kyoto`).
3. **Checkpoint 3 — Korea Advanced Institute of Science and Technology (`kaist`, QS #65, Daejeon, South Korea)**
   - Commit: `22bfabc4` (`22bfabc434b9117d668bf4d7b2efa23dd505b79c`), 49 files (`kaist.json`, 15 `kaist--*.json` covering 17/18 fields, 28 new `.cache/pages/*.json` [29th already tracked], `universities.json`, `qs_top300.csv`, logs).
   - Live after push: `401 of 409` listed universities, `4,119` programs, `9,536/45,309 = 21%` Not stated (`+3/165 = 1.8%` on `kaist`).
4. **Checkpoint 4 — High-Impact UK/AU Gap-Fill Batch 1 (`sheffield`, `qut`, `birmingham`, `southampton`, `monash`, CARD 6)**
   - Commit: `0a61a6ba` (`0a61a6ba7335258096acb763f5c0a4d5833b34b8`), 34 files (5 university records + 16 program overrides across 76 programs, exact 10 new/refreshed `.cache/pages/*.json`, logs).
   - Reduced `Not stated` by **`-192` cells** (`51% -> 28%` across 76 programs: `sheffield` `48% -> 12%` [-68], `qut` `65% -> 38%` [-42, incl. 14 `Check tool`], `birmingham` `47% -> 34%` [-24, `cityuhk` pattern], `southampton` `48% -> 30%` [-30], `monash` `47% -> 29%` [-28]).
   - Live after push: `401` universities, `4,119` programs, `9,344/45,309 = 20.62%` (`21%`) Not stated.
5. **Checkpoint 5 — The University of Osaka (`osaka`, QS #95, Osaka, Japan)**
   - Commit: `83e72c1f` (`83e72c1fe00a6ffb6f3a57fe9ff01feb508589a7`), 62 files (`osaka.json`, 16 `osaka--*.json` covering all 18 fields, exact 40 new `.cache/pages/*.json` [41st already tracked], `universities.json`, `qs_top300.csv`, logs).
   - Live after push: `402 of 410` listed universities, `4,135` programs, `9,392/45,485 = 21%` Not stated (`+48/176 = 27.3%` on `osaka`).
6. **Checkpoint 6 — Institute of Science Tokyo (`isct`, QS #=97, Tokyo, Japan)**
   - Commit: `bc81f2d3` (`bc81f2d30660351703f031dae841286b005a43dc`), 61 files (`isct.json`, 17 `isct--*.json` covering all 18 fields, exact 38 new `.cache/pages/*.json` [39th already tracked], `universities.json`, `qs_top300.csv`, logs).
   - Live after push: `403 of 411` listed universities, `4,152` programs, `9,424/45,672 = 21%` Not stated (`+32/187 = 17.1%` on `isct`).
7. **Checkpoint 7 — Tohoku University (`tohoku`, QS #102, Sendai, Japan)**
   - Commit: `21696547` (`216965477d1e8dc7ef267b9728bbdd9a00a1aa06`), 65 files (`tohoku.json`, 18 standalone `tohoku--*.json` covering all 18 fields, exact 41 new `.cache/pages/*.json` [42nd already tracked], `universities.json`, `qs_top300.csv`, logs).
   - Live after push: `404 of 412` listed universities, `4,170` programs, `9,468/45,870 = 21%` Not stated (`+44/198 = 22.2%` on `tohoku`).
8. **Checkpoint 8 — High-Impact UK/AU Gap-Fill Batch 2 (`nottingham`, `liverpool`, `uwa`, CARD 6)**
   - Commit: `2a9cf5e8` (`2a9cf5e8a3cee519be50e42bf6b7da8b7c866bd6`), 32 files (3 university records + 21 program overrides across 45 programs, exact 4 new/modified `.cache/pages/*.json`, `audit_reviewed.csv`, logs; `leeds` HTTP 403 WAF & `lund` genuinely `Not stated` centrally -> prudently unstaged).
   - Reduced `Not stated` by **`-101` cells** (`nottingham` `39% -> 30%` [-16], `liverpool` `39% -> 13%` [-43], `uwa` `50% -> 23%` [-42]; `math -7`, `physics -7`; 9 department `ielts_min` overrides corrected inaccurate live central inheritance).
   - Live after push: `404` universities, `4,170` programs, `9,367/45,870 = 20.42%` (`20%`) Not stated (`physics 25% -> 24%`).
9. **Checkpoint 9 — Targeted US/Canada Mathematics PhD Gap-Fill Batch (48 `*--math.json` programs, CARD 6)**
   - Commit: `26efafc0` (`26efafc05ba0139ca6936d731a2d14e63c90eadd`), 93 files (48 US/Canada `*--math.json` programs, exact 42 new `.cache/pages/*.json`, logs; `data/staging/` left completely empty).
   - Reduced `Not stated` by **`-83` cells** (`supervisor` 24, `funding` 22, `gre_general` 13, `entry_route` 10, `gre_subject` 7, `deadline` 6, `fee_waiver` 1; 0 regressions; 0 audit flags).
   - **Per-field gate milestone achieved:** **ALL 18 of 18 Atlas fields are now strictly `<25%` Not stated** (`math`: `852/3,575 = 23.83%` [rounded `24%`]; `physics`: `944/3,861 = 24.45%` [rounded `24%`]; `statistics` `23% -> 22%`; all other 15 fields `19%–22%`). Overall `Not stated`: **`9,284/45,870 = 20.24%`** (`20%`).
10. **CARD 7 — Business Docs Refresh (`404` universities, `4,170` programs)**
    - Commit: `db28289b` (`db28289b31d411a0b47c70f5db963a3850e112d5`), 11 files (`BUSINESS_PLAN_README.md`, `store/LISTING_COPY.md`, 6 `launch/messages/*.md`, `dist/Free-Sample-STEM-PhD-Atlas-2027.pdf`, `PROGRESS.md`, `SECOND_BRAIN_LOG.md`; zero `product/`, `tests/`, `scratch/`, `SESSION_HANDOFF`, or `.cache/pages/` files staged).
- **Cumulative Track 1 session net (Checkpoints 1–9 + CARD 7):** `+6` QS Top 300 high-income universities (`398 -> 404` covered, `412` listed), `+95` STEM PhD programs (`4,075 -> 4,170`), `-376` `Not stated` cells resolved via gap-fills (`-192` + `-101` + `-83`) for a net `-148` `Not stated` reduction overall (`9,432/44,825 = 21.04%` -> `9,284/45,870 = 20.24%`), and **all 18/18 fields `<25%`**.

### Track 2 — Local Full Website Overhaul & Final Full-Kit Verification (Uncommitted Local Only)
- Modified `business/phd-atlas/product/build.py`:
  - Added `"rates": FX["cad_per_unit"]` (16 `cad_per_unit` currencies: `CAD, USD, GBP, EUR, CHF, INR, SEK, NOK, AUD, NZD, SGD, HKD, JPY, KRW, TWD, PLN`) to `A.fx` in `explorer_payload`, preserving `date` (`"2026-11-13"`), `source` (`"Bank of Canada daily average exchange rates"`), and `usd_inr` (`94.23`).
- Overhauled `business/phd-atlas/product/templates/atlas.html` (zero external URLs / zero network calls):
  - **Editorial Design System (Light & Dark):** Warm archival paper light theme & deep ink-slate dark theme (zero violet-on-dark), segmented nav pill track, overflow-clipped 3px fit/triage accent bars, flush hairline 3-metric card band, custom SVG chevrons on selects, `tabular-nums`, `prefers-reduced-motion`, quiet borderless provenance text (`AGENTS.md` layout-first minimalism); `DETAIL` moved to `<script id="atlas-detail" type="text/plain">` with shared university fields, lazy `hayOf()`, and `content-visibility: auto`.
  - **Live Currency Switcher (`#currencySel`, `atlas2-currency`, default `"INR"`):** `INR/USD/EUR/GBP/CAD/AUD/LOCAL` powered by `A.fx.rates` with safe fallback; live-updates cards, table, fit obstacle copy, Evidence Drawer (with original-currency hint), Comparison table, My plan KPI (`#planFeeKpi`), and checklist fee tasks; persists across reload & Backup/Restore JSON (`data.preferences.currency`).
  - **Upgraded Discovery & Filters:** Grouped **Regions & Countries** multi-select (`#pop-region`, `profile.countries` persisted in `atlas2-profile`, `#activeChips`, Saved Searches, and Backup/Restore) with non-truncating `+N` picker badges, plus `No GRE` (`data-quick="nogre"`) and `English waiver` (`data-quick="engwaiver"`) quick filters.
  - **Right-Docked Slide-Over Evidence Drawer (`<dialog id="detail" class="drawer">`):** Flush right edge full-height on desktop (`640×900` at `1440×900`), full-height sheet `<= 600px`, sticky header with inline stage selector (`#detailStage`) when starred (syncs across Programs & My plan), verbatim quotes + `Source ↗`, compact provenance chips, fixed queued-close race and clean Escape / `#dClose` focus return.
  - **Comparison, My plan Triage & 2-Column Guide (plus Features 1–5):** Plan Backup & Restore (schema validation, preview dialog, retired-ID Copy/Download, Merge/Replace, CSV Stage/Notes), Deadline Triage (`<=7d` urgent + `time_sensitive` chips, provenance/timezone badges, RFC 5545 `.ics`, mobile `Triage & checklists` directly below `.triage-bar`), Saved Searches & active filter chips, Side-by-side Evidence Comparison up to 4 programs (sticky headers & left column, `Differences only`, flush quote panels + `Source ↗`, synced star state), 15 search aliases (`"waterloo"` unchanged at `14` hits) + roving-tabindex keyboard nav, centered 2-column Guide (`#guideBody.guide-grid`) with Currencies & FX section, and zero literal `"null"` DOM render defects.
- Expanded `business/phd-atlas/tests/explorer_features_check.cjs` covering the live Currency Switcher (`INR -> USD -> EUR -> LOCAL -> INR`, reload & Backup/Restore), Country Multi-Select (`Japan` 87 + `Germany` 105 = 192 union), Slide-Over Evidence Drawer geometry & inline `#detailStage` sync, `No GRE` (`1,699`) / `English waiver` (`1,981`) quick filters, Features 1–5, null-node guards, and `0px` horizontal overflow across `360px`/`390px`/`768px`/`1440px` on all 6 views.
- Visual audit approved across all 8 required views (desktop light/dark programs, drawer, compare, plan triage, guide, mobile programs, mobile plan) + 10 diagnostic views over 2 audit rounds (`0` console/page errors, `0` external requests, `0px` overflow).
- Rebuilt full product kit locally on the updated `404`-university / `4,170`-program dataset (`26efafc0`) via `python3 product/build.py` (with the generated CARD 7 docs already pushed in `db28289b`, while `product/build.py`, `product/templates/atlas.html`, and `tests/explorer_features_check.cjs` remain strictly local uncommitted pending owner push authorization).

## 2. Final Verification Results & Exit Codes

All commands executed from `/home/antigravity/manilaladarsh-hash/YT/business/phd-atlas` on the `404`-university / `4,170`-program dataset (`26efafc0`) + local Track 2 full website overhaul:

| Check | Exit Code | Measured Result |
| --- | :---: | --- |
| `python3 scripts/validate_data.py --dir data --require-cache` | `0` | `404 universities, 4170 programs, 0 errors, 0 warnings` |
| `bash handoff/check.sh` | `0` | `ALL CHECKS PASSED`; `audit_quality.py`: `4574 records checked`, `generic_page 16`, `off_topic 111`, `absence 38`, `odd_cache 0` |
| `python3 scripts/coverage.py --gate` | `1` | `GATE NOT MET` (overall `9,284/45,870 = 20.24%` [`20%`] vs `<15%` ceiling; **all 18/18 per-field gates strictly `<25%`**: `19%–24%`, incl. `math 23.83% [24%]`, `physics 24.45% [24%]`) |
| `python3 product/build.py` (FULL kit) | `0` | `built dist/STEM-PhD-Atlas-2027-v2.0.zip with 4170 programs; warnings: 0`; `Atlas.html` = `2,344,334` B (`2.34 MB` <= `5 MB`); ZIP = `8,017,003` B (`8.02 MB`); Free Sample PDF = `94,739` B (`94.7 KB`); kit includes `Atlas.csv` (`13.10 MB`), `Atlas.xlsx` (`4.99 MB`), `Playbook.pdf` (`126.0 KB`), `START-HERE.pdf` (`52.8 KB`), `LICENSE.txt` (`1.7 KB`) |
| `NODE_PATH="$(npm root -g)" node tests/explorer_check.cjs dist/STEM-PhD-Atlas-2027/Atlas.html` | `0` | `loadMs: 425`, 4x `phoneLoadMs: 1560`, `phoneOverflow: 0`, `phoneGuideOverflow: 0`, `total: 4170`, `firstPageCards: 48`, `waterloo: 14`, `starCount: 3`, `csvLines: 4`, reload persistence: `true`, `errors: []`, `requests: []` |
| `NODE_PATH="$(npm root -g)" node tests/explorer_features_check.cjs dist/STEM-PhD-Atlas-2027/Atlas.html` | `0` | `ALL PASS`: Currency Switcher (`INR -> USD -> EUR -> LOCAL -> INR`, KPI `₹24,500 -> $260 -> €236 -> 165 USD + 135 CAD -> ₹24,500`), Country Multi-Select (`Japan 87 + Germany 105 = 192`), Slide-Over Drawer (`640×900`, inline `#detailStage`), Quick Filters (`No GRE 1,699`, `English waiver 1,981`), Features 1–5 + null-node guards, `0px` overflow at `360px`/`390px`/`768px`/`1440px` across all 6 views (`find`/`findBusy`/`detailDlg`/`compareDlg`/`plan`/`guide`), `errors: []`, `requests: []` |
| Visual audit (Playwright 2x retina, 8 required + 10 diagnostic views) | `PASS` | Approved across all 8 views (desktop light/dark, drawer, compare, plan triage, guide, mobile programs/plan); `0` console/page errors, `0` external requests, `0px` horizontal overflow at `1440px`/`390px` |
| `python3 -m pytest -q tests` | `0` | **24 passed, 0 failed, 0 skipped** (`105.17s`, including LibreOffice formula + PDF/ZIP tests) |
| `python3 handoff/next.py` | `0` | `CARD 4B`: **Pohang University of Science and Technology (POSTECH)**, `South Korea`, `qs_rank_2027: 106` |

## 3. Unresolved Evidence & Release Gate Gap

- **Release gate (`coverage.py --gate`, `rc=1`):** All **18 of 18 per-field `<25%` ceilings are MET** (`19%–24%`: `physics 24.45%`, `math 23.83%`, `astronomy 22%`, `neuro 22%`, `statistics 22%`, `materials 21%`, `datasci 21%`, `cs/environment/ece/mech/chemeng/civil 20%`, `chemistry/biology/biomed/earth/bme 19%`). Only the overall `<15%` ceiling remains unmet (`9,284/45,870 = 20.24%`, needing ~2,404 fewer `Not stated` cells across the dataset).
- **Owner review items logged in `business/phd-atlas/handoff/OWNER_REVIEW.md`:**
  - `kfupm`: TOEFL/IELTS source conflicts (`chemistry`/`mech`/`chemeng`) preserved via `cityuhk` pattern; GRE caveats; Direct PhD vs Bulletin M.S. wording; login-gated portal (`app_fee`/`fee_waiver` `Not stated`); 5 companion PhDs in notes.
  - `kyoto`: MEXT Univ. Rec. General AY2027 discontinuation; Biostudies `fee_waiver` inheritance; Medicine 3-yr phaseout + closed Apr 2027 cycles (`neuro`/`statistics`); optional Science English-exam waiver; invalid SSL cert avoided; companion PhDs across 11 fields.
  - `kaist`: Dept vs central Guide advisor wording differences; `math` Integrated-only Fall 2027 intake; `cbe.kaist.ac.kr` DNS error handled via CoE page; companion PhDs in notes.
  - `osaka`: AY2027 MEXT General abolition & JST SPRING living-stipend restriction to Japanese nationals (`funding: Competitive`); 2-column Science IPC/SISC Master's-only English sections & Medicine optional written-exam exemption kept `Not stated`; Engineering Science `"above 79"` coded `79`; `osaka--ece` HTTPS workaround for invalid TLS cert on `eei.eng.osaka-u.ac.jp`; companion PhDs in notes.
  - `isct`: Verified two-campus S&E (`30000 JPY`, external English `Not required` from Spring 2025) vs Medical & Dental Sciences (`36000 JPY`, on-site TOEFL-ITP kept `Not stated`) split; undated IGP(C) Fall 2027 & MD Sept 2027 calls; MEXT Priority slot caps (PSIL `None`, eMAT `8 or none*` overseas-only) & Post-SPRING UIRE transition; companion PhDs (`stm`, `is`, `els`, etc.) in notes.
  - `tohoku`: TU-AGS LEAP Standard Track (`Typical`, JPY 1.272M/yr universal without intl tuition waiver) vs competitive DP-Track (JPY 2.4M/yr + full tuition waiver); intl Master's tuition rise to JPY 900k/yr while Doctoral stays JPY 535.8k/yr; `cs` Group 3 TOEFL `79` vs Group 2 unfloored; `civil` `"desirable"` `3.5`/`5.5`; `earth` sister Geophysics GRE Subject note; Apr 2027 Medicine Integrated Medicine reorganization; `chemistry` HTTPS workaround for invalid TLS cert on `chem.tohoku.ac.jp`; companion PhDs in notes.
  - Gap-fill batches (`sheffield`/`qut`/`birmingham`/`southampton`/`monash`, `nottingham`/`liverpool`/`uwa`, 48 US/Canada `*--math.json`): `leeds` blocked by HTTP 403 WAF across all live domains (needs unblocked re-check); `lund` confirmed genuinely `Not stated` centrally for PhD; `liverpool.json` `"no charge"` triggers 3 verified literal-`"fee"` regex false positives whitelisted in `handoff/audit_reviewed.csv`; `birmingham` 4 unconfirmed PhDs & `liverpool` `civil`/`mech` kept `Not stated` via `cityuhk` pattern; `qut` `english_waiver: Check tool`; `utoronto--math` unblocked via Chromium (`2026-12-04`, `Guaranteed`); `uab--math` `fee_waiver: None`; `tamu--math` `gre_subject: Required`; `northwestern--math` skipped stale Fall 2024 GRE FAQ; 5 recurring-date math deadlines carry `inferred: "year"`.
  - `.src.md` marketing copy: `store/LISTING_COPY.src.md` and `launch/` `.src.md` templates still list only US/UK/Europe/Canada/Australia (left untouched per CARD 7 rules pending owner preference on updating marketing copy for Asia & Middle East).
- **Notion:** Not connected in this environment; all checkpoints logged locally to `SECOND_BRAIN_LOG.md`, `handoff/PROGRESS.md`, `handoff/OWNER_REVIEW.md`, and this handoff file.

## 4. Commit & Local Working-Tree Status

- **Pushed to `origin/claude/magical-dirac-6pfq3g` (10 commits on top of `e0dd86c3`):**
  - `f58a9c73` (`kfupm`), `71f04845` (`kyoto`), `22bfabc4` (`kaist`), `0a61a6ba` (gap-fill batch 1), `83e72c1f` (`osaka`), `bc81f2d3` (`isct`), `21696547` (`tohoku`), `2a9cf5e8` (gap-fill batch 2), `26efafc0` (gap-fill 48 US/Canada math PhDs), `db28289b` (CARD 7 business docs refresh).
- **Kept uncommitted locally (do NOT blindly `git add -A`):**
  - Track 2 full website overhaul & tests: `M business/phd-atlas/product/build.py`, `M business/phd-atlas/product/templates/atlas.html`, `?? business/phd-atlas/tests/explorer_features_check.cjs`.
  - Gitignored full-kit outputs: `dist/STEM-PhD-Atlas-2027/` and `dist/STEM-PhD-Atlas-2027-v2.0.zip`.
  - Local disk handoff updates: `M SECOND_BRAIN_LOG.md`, `M business/phd-atlas/handoff/PROGRESS.md`, `?? business/phd-atlas/handoff/SESSION_HANDOFF_2026-12-10.md`.
  - Exploratory scratch scripts & unused caches: `?? business/phd-atlas/scratch/{gapfill_batch,gapfill_uni,write_isct,write_kaist,write_kfupm,write_kyoto,write_osaka,write_tohoku}.py` (8 scripts) and 450 exploratory/unreferenced `.cache/pages/*.json` files (`443 ??`, `7 M`).

## 5. Exact Next Tasks

1. **Track 1 — QS Top 300 High-Income Expansion (`CARD 4B`):**
   - Next in `handoff/next.py`: **Pohang University of Science and Technology (POSTECH)** (`South Korea`, QS WUR 2027 `#106`), followed by **King Saud University** (`Saudi Arabia`, QS `#107`), **Sungkyunkwan University (SKKU)** (`South Korea`, QS `#108`), **Qatar University** (`Qatar`, QS `#109`), and **Sapienza University of Rome** (`Italy`, QS `#=111`).
2. **Track 1 — High-Yield Gap-Fills Toward `<15%` Overall Gate (`CARD 6`):**
   - Continue university-level and program-level gap-fills (re-check `leeds` from an unblocked IP; target remaining European/UK/AU/US universities with central `Not stated` rules) to drive overall `Not stated` from `20.24%` (`9,284/45,870`) down toward `<15%` while keeping all 18/18 fields `<25%`.
3. **Track 2 — Product / UI Push Authorization:**
   - Owner to review local `product/build.py`, `product/templates/atlas.html` (`dist/STEM-PhD-Atlas-2027/Atlas.html`, `2,344,334` B / `2.34 MB`, `loadMs 425`, 4x `phoneLoadMs 1560`, `0px` overflow at `360/390/768/1440px`, visual audit approved across 8 views), and `tests/explorer_features_check.cjs` (`24/24` pytest passing), authorize committing/pushing Track 2 UI changes on `claude/magical-dirac-6pfq3g` (or merging with any local Windows UI overhaul), and decide whether to update `store/LISTING_COPY.src.md` / `launch/` `.src.md` templates to include Asia & Middle East coverage.
