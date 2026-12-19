# Maintenance schedule

| When | What | Who | Time |
|---|---|---|---|
| Every Monday 13:07 UTC | `Atlas source watch` GitHub Action re-reads cited HTTP/PDF pages concurrently, skips browser-rendered/manual-save URLs via `data/source_manifest.json`, posts a bounded summary (`<55 KB`) to the review issue when quotes change, and uploads the full `report.md` artifact (30-day retention) | Automated | 0 |
| Weekly | Review the source-watch issue (and full workflow artifact if summarized) plus the inbox (see `WEEKLY_CHECKLIST.md`) | You | 20–30 min |
| Monthly in season (Nov, Dec, Jan) | Data refresh session: re-fetch, re-validate, gap-fill/add programs, rebuild, ship as v2.x | AI session, then you upload | ~30 min of your time |
| Launch + 6 weeks | Validation gate decision | You | 15 min |
| Season close | Record results and lessons; set the listing to passive until next cycle | You plus an AI session | 20 min |
| August each year | New-cycle edition (if the gate passed) | AI session, then you upload and relaunch | 1–2 h |

## How a data refresh works
1. `python3 scripts/research.py <url> --refresh --profile` for each changed page, then update staged copies under `data/staging/universities/<uid>.json` or `data/staging/programs/<id>.json` with the new code, value, quote and URL.
2. Validate staging (`python3 scripts/validate_data.py --dir data/staging --require-cache` must report 0 errors, 0 warnings), then promote with `python3 scripts/promote.py <uid> [<uid> ...]`.
3. Run full checks on live data: `python3 scripts/validate_data.py --require-cache`, `python3 scripts/audit_quality.py`, and `python3 scripts/coverage.py --gate`.
4. Refresh `data/source_manifest.json` (`python3 scripts/check_sources.py --manifest`) so the weekly source watch knows every newly cited URL's fetch method.
5. Bump `VERSION` in `product/build.py` when shipping a release, then run `python3 product/build.py`, `python3 store/render_images.py`, and `python3 -m pytest -q tests`.
6. Commit and **merge to `main`** (scheduled GitHub Actions runs only use workflow, script, data, and manifest files on the default branch `main`).

**New or updated universities** are drafted in `data/staging/` (`data/staging/universities/` and `data/staging/programs/`) so a build never ships an unreviewed record. Validate with `python3 scripts/validate_data.py --dir data/staging --require-cache`, review each university, then promote into `data/universities/` and `data/programs/` using `python3 scripts/promote.py <uid> [...]`.

**Sites that block automated reads** (for example UCL, Leeds, UCSF, NUS): the owner opens the page in a normal browser and saves it with Ctrl+S, "Webpage, HTML only". Then run `python3 scripts/import_saved_page.py <url> <saved.html>` and write the record as usual.

## Known automation limits
- Pages imported by hand (`method: manual-save`) or requiring headless Chromium (`method: chromium` / `preview_browser`) are tracked in `data/source_manifest.json`. The weekly watch skips plain HTTP checks on them and summarizes them separately instead of filing false-positive missing-quote alerts; spot-check them during monthly refreshes.
- Sites with strict WAFs (HTTP 403/202) appear in the weekly unreachable breakdown and full `source-watch-report` workflow artifact.
- The weekly check detects disappearing quotes, not newly added options (e.g., a new waiver added without removing old text). The monthly refresh covers that.
