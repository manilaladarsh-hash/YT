"""Re-fetch every cited source page and report quotes that no longer appear.

A missing quote usually means the program changed a deadline, fee or rule,
so the record needs a human look. Pages that cannot be fetched (bot blocks,
browser-rendered JS pages, manual-save pages, outages) are listed separately;
they are not treated as changes.

Usage:
  python3 scripts/check_sources.py                 # live fetch, markdown report to stdout
  python3 scripts/check_sources.py --out report.md # write full untruncated report to a file
  python3 scripts/check_sources.py --out report.md --summary-out comment.md --max-chars 55000
  python3 scripts/check_sources.py --manifest      # rewrite data/source_manifest.json from the cache
Exit code 0 always for live checks (the report carries the result), so a
scheduled job can open an issue without failing.
"""

import argparse
import hashlib
import json
import subprocess
import sys
import threading
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from validate_data import DATA, norm, quote_parts  # noqa: E402

MANIFEST = ROOT / "data" / "source_manifest.json"
BROWSER_METHODS = frozenset({"chromium", "manual-save", "preview_browser"})
DEFAULT_WORKERS = 16
DEFAULT_TIMEOUT = (10, 20)
DEFAULT_SUMMARY_MAX_CHARS = 55000

_BOT_CHALLENGE_MARKERS = (
    "just a moment...",
    "attention required! | cloudflare",
    "enable javascript and cookies to continue",
    "checking your browser before accessing",
    "pardon our interruption",
    "verify you are human",
)


def cited_sources():
    """Yield (record_id, field, url, quote) for every quoted claim in university and program records."""
    for f in sorted((DATA / "universities").glob("*.json")) + sorted((DATA / "programs").glob("*.json")):
        rec = json.loads(f.read_text(encoding="utf-8"))
        for name, fld in rec["fields"].items():
            pairs = [(fld.get("quote", ""), fld.get("url", ""))]
            pairs += [(a.get("quote", ""), a.get("url", "")) for a in fld.get("also", [])]
            for quote, url in pairs:
                if quote:
                    yield rec["id"], name, url, quote


def _is_pdf_response(r):
    from research import is_pdf

    ct = r.headers.get("Content-Type", "").lower()
    if "pdf" in ct:
        return True
    try:
        return bool(is_pdf(r))
    except Exception:
        content = getattr(r, "content", b"") or b""
        return content[:5] == b"%PDF-"


def _extract_pdf_text(data):
    from research import normalize

    try:
        out = subprocess.run(
            ["pdftotext", "-layout", "-", "-"],
            input=data,
            capture_output=True,
            timeout=60,
        )
    except FileNotFoundError as exc:
        raise RuntimeError("PDF extraction unavailable (pdftotext not installed)") from exc
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("PDF extraction timed out") from exc
    if out.returncode != 0:
        err = out.stderr.decode("utf-8", "replace").strip().splitlines()
        detail = f": {err[0][:80]}" if err else ""
        raise RuntimeError(f"PDF extraction failed (exit {out.returncode}{detail})")
    text = normalize(out.stdout.decode("utf-8", "replace"))
    if not text:
        raise RuntimeError("PDF contained no extractable text")
    return text


def _decode_html(r):
    """Return properly decoded HTML string or raw bytes for BeautifulSoup auto-detection.

    `requests` defaults `r.encoding` to ISO-8859-1 whenever `Content-Type: text/html`
    omits `charset=`, which corrupts UTF-8 pages. Only trust `r.encoding` when the
    server explicitly sent a `charset=` header; otherwise pass raw bytes so lxml/BS4
    sniffs `<meta charset>` and UTF-8 accurately.
    """
    ct = r.headers.get("Content-Type", "")
    raw = getattr(r, "content", None)
    if isinstance(raw, (bytes, bytearray)):
        if "charset=" in ct.lower() and getattr(r, "encoding", None):
            try:
                return bytes(raw).decode(r.encoding, errors="replace")
            except LookupError:
                pass
        return bytes(raw)
    return r.text


def _looks_like_bot_challenge(text):
    if len(text) > 1800:
        return False
    low = text.lower()
    return any(marker in low for marker in _BOT_CHALLENGE_MARKERS)


def http_text(url, *, session=None, timeout=DEFAULT_TIMEOUT):
    import requests
    from research import UA, html_to_text

    client = session if session is not None else requests
    r = client.get(url, headers={"User-Agent": UA}, timeout=timeout)
    if r.status_code != 200:
        raise RuntimeError(f"HTTP {r.status_code}")
    if _is_pdf_response(r):
        return _extract_pdf_text(r.content)
    text = html_to_text(_decode_html(r))
    if _looks_like_bot_challenge(text):
        raise RuntimeError("bot challenge (HTTP 200)")
    return text


def load_manifest(manifest_path=None):
    path = Path(manifest_path) if manifest_path is not None else MANIFEST
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _cache_record_to_manifest_entry(rec):
    fetched = rec.get("fetched") or rec.get("fetched_date") or ""
    raw_method = rec.get("method") or rec.get("via") or "unknown"
    method = str(raw_method).split(" ")[0] if raw_method else "unknown"
    status = rec.get("status", 200)
    text = rec.get("text") or ""
    if not isinstance(text, str):
        text = str(text)
    return {
        "fetched": str(fetched),
        "method": method,
        "status": status,
        "chars": len(text),
        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
    }


def write_manifest(manifest_path=None, cache_dir=None):
    from research import CACHE, cache_paths

    target = Path(manifest_path) if manifest_path is not None else MANIFEST
    cdir = Path(cache_dir) if cache_dir is not None else CACHE

    cited_urls = []
    seen = set()
    for _, _, url, _ in cited_sources():
        if url not in seen:
            seen.add(url)
            cited_urls.append(url)

    out = {}
    unresolved = []
    for url in cited_urls:
        p = (cdir / cache_paths(url).name) if cache_dir is not None else cache_paths(url)
        if not p.exists():
            unresolved.append(url)
            continue
        try:
            rec = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            unresolved.append(url)
            continue
        if isinstance(rec, dict):
            out[url] = _cache_record_to_manifest_entry(rec)
        else:
            unresolved.append(url)

    # Fallback lookup by url/final_url for redirected pages cached under a different key.
    if unresolved and cdir.exists():
        need = set(unresolved)
        for p in sorted(cdir.glob("*.json")):
            if not need:
                break
            try:
                rec = json.loads(p.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(rec, dict):
                continue
            for candidate in (rec.get("url"), rec.get("final_url")):
                if candidate in need:
                    out[candidate] = _cache_record_to_manifest_entry(rec)
                    need.remove(candidate)

    target.write_text(json.dumps(dict(sorted(out.items())), indent=2) + "\n", encoding="utf-8")
    return len(out)


def live_check(workers=DEFAULT_WORKERS, timeout=DEFAULT_TIMEOUT, manifest=None):
    import requests
    from requests.adapters import HTTPAdapter

    claims = list(cited_sources())
    if manifest is None:
        manifest = load_manifest()

    unique_urls = []
    seen = set()
    for _, _, url, _ in claims:
        if url not in seen:
            seen.add(url)
            unique_urls.append(url)

    pages, unreachable = {}, {}
    to_fetch = []
    for url in unique_urls:
        entry = manifest.get(url)
        method = entry.get("method", "") if isinstance(entry, dict) else ""
        if method in BROWSER_METHODS:
            label = "browser-saved" if method == "manual-save" else "browser-rendered"
            unreachable[url] = f"requires {method} ({label})"
        else:
            to_fetch.append(url)

    if to_fetch:
        tls = threading.local()
        sessions = []
        sessions_lock = threading.Lock()

        def get_session():
            sess = getattr(tls, "session", None)
            if sess is None:
                sess = requests.Session()
                adapter = HTTPAdapter(pool_connections=max(4, workers), pool_maxsize=max(4, workers))
                sess.mount("http://", adapter)
                sess.mount("https://", adapter)
                tls.session = sess
                with sessions_lock:
                    sessions.append(sess)
            return sess

        def fetch_one(url):
            try:
                text = http_text(url, session=get_session(), timeout=timeout)
                return url, norm(text.replace("\n", " ")), None
            except Exception as exc:  # network errors, bot blocks, PDF errors
                return url, None, str(exc)[:120]

        max_workers = max(1, min(workers, len(to_fetch)))
        try:
            with ThreadPoolExecutor(max_workers=max_workers) as pool:
                futures = [pool.submit(fetch_one, u) for u in to_fetch]
                for fut in as_completed(futures):
                    url, page_text, err = fut.result()
                    if err is not None:
                        unreachable[url] = err
                    else:
                        pages[url] = page_text
        finally:
            for sess in sessions:
                try:
                    sess.close()
                except Exception:
                    pass

    missing = []
    for pid, field, url, quote in claims:
        if url in unreachable:
            continue
        page = pages.get(url, "")
        lost = [p for p in quote_parts(quote) if norm(p) not in page]
        if lost:
            missing.append((pid, field, url, lost[0]))
    return missing, unreachable


def _escape_md_cell(value):
    s = str(value).replace("\r", " ").replace("\n", " ").replace("\t", " ")
    return s.replace("|", "\\|").strip()


def _categorize_unreachable(why):
    low = why.lower()
    if low.startswith("requires manual-save") or "manual-save" in low:
        return "Manual-save (browser-saved)"
    if low.startswith("requires chromium"):
        return "Requires browser (chromium)"
    if low.startswith("requires preview_browser"):
        return "Requires browser (preview_browser)"
    if why.startswith("HTTP "):
        return why.split()[0] + " " + why.split()[1] if len(why.split()) >= 2 else why
    if "bot challenge" in low:
        return "Bot challenge (HTTP 200)"
    if "pdf extraction" in low or "pdf contained" in low:
        return "PDF extraction error"
    if "timed out" in low or "timeout" in low:
        return "Timeout"
    if "ssl" in low or "certificate" in low:
        return "SSL error"
    if "nameresolution" in low or "failed to resolve" in low:
        return "DNS error"
    if "connection" in low or "remotedisconnected" in low:
        return "Connection error"
    return "Other fetch error"


def _is_high_priority_unreachable(why):
    cat = _categorize_unreachable(why)
    return cat in {"HTTP 404", "HTTP 410", "HTTP 500", "HTTP 502", "HTTP 503", "DNS error", "PDF extraction error"}


def _full_report(missing, unreachable, artifact_url=None):
    lines = [f"# Source watch report: {date.today().isoformat()}", ""]
    if artifact_url:
        lines += [f"Full report artifact: {artifact_url}", ""]
    if missing:
        uniq_urls = len({u for _, _, u, _ in missing})
        lines += [
            f"**{len(missing)} quoted claims no longer match their source page** "
            f"(across {uniq_urls} unique URLs). Review these records:",
            "",
        ]
        lines += ["| Record | Field | Missing text | Source |", "|---|---|---|---|"]
        for pid, field, url, part in missing:
            lines.append(
                f"| {_escape_md_cell(pid)} | {_escape_md_cell(field)} | "
                f"{_escape_md_cell(part[:70])} | {_escape_md_cell(url)} |"
            )
    else:
        lines.append("All reachable source pages still contain their quoted text.")
    if unreachable:
        lines += [
            "",
            f"{len(unreachable)} pages could not be fetched automatically "
            "(bot protection, browser-rendered, or network errors); spot-check by hand if they stay unreachable:",
            "",
        ]
        lines += [f"- {u} ({why})" for u, why in sorted(unreachable.items())]
    return "\n".join(lines) + "\n"


def _compact_report(missing, unreachable, max_chars, artifact_url=None):
    lines = [f"# Source watch report: {date.today().isoformat()}", ""]
    if artifact_url:
        lines += [f"Full untruncated report: [download workflow artifact]({artifact_url})", ""]

    footer_reserve = 300
    unreach_reserve = min(max(2000, max_chars // 4), max(0, max_chars // 2)) if unreachable else 0
    missing_budget = max(800, max_chars - unreach_reserve - footer_reserve)

    if missing:
        grouped = defaultdict(list)
        records = set()
        for pid, field, url, part in missing:
            grouped[url].append((pid, field, part))
            records.add(pid)
        ordered = sorted(grouped.items(), key=lambda kv: (-len(kv[1]), kv[0]))
        lines += [
            f"**{len(missing)} quoted claims no longer match their source page** "
            f"across **{len(ordered)} unique URLs** ({len(records)} records). "
            "Grouped by source URL (highest impact first):",
            "",
            "| Claims | Records | Fields | Sample missing text | Source |",
            "|---:|---|---|---|---|",
        ]
        used = sum(len(ln) + 1 for ln in lines)
        shown_urls = 0
        shown_claims = 0
        for url, items in ordered:
            rec_ids = list(dict.fromkeys(pid for pid, _, _ in items))
            fld_ids = list(dict.fromkeys(fld for _, fld, _ in items))
            rec_str = ", ".join(rec_ids[:3]) + (f" (+{len(rec_ids) - 3})" if len(rec_ids) > 3 else "")
            fld_str = ", ".join(fld_ids[:3]) + (f" (+{len(fld_ids) - 3})" if len(fld_ids) > 3 else "")
            row = (
                f"| {len(items)} | {_escape_md_cell(rec_str)} | {_escape_md_cell(fld_str)} | "
                f"{_escape_md_cell(items[0][2][:60])} | {_escape_md_cell(url)} |"
            )
            if used + len(row) + 1 > missing_budget and shown_urls > 0:
                break
            lines.append(row)
            used += len(row) + 1
            shown_urls += 1
            shown_claims += len(items)
        rem_urls = len(ordered) - shown_urls
        if rem_urls > 0:
            rem_claims = len(missing) - shown_claims
            lines += [
                "",
                f"_... and {rem_urls} more URLs ({rem_claims} claims) omitted to stay under GitHub's "
                "comment size limit. See the full `source-watch-report` workflow artifact._",
            ]
    else:
        lines.append("All reachable source pages still contain their quoted text.")

    if unreachable:
        cats = Counter(_categorize_unreachable(why) for why in unreachable.values())
        lines += [
            "",
            f"{len(unreachable)} pages could not be fetched automatically "
            "(bot protection, browser-rendered, or network errors):",
            "",
            "| Reason | Pages |",
            "|---|---:|",
        ]
        for reason, count in sorted(cats.items(), key=lambda kv: (-kv[1], kv[0])):
            lines.append(f"| {_escape_md_cell(reason)} | {count} |")

        priority_items = sorted((u, why) for u, why in unreachable.items() if _is_high_priority_unreachable(why))
        if priority_items:
            used = sum(len(ln) + 1 for ln in lines)
            section_header = ["", "High-priority unreachable pages (404/5xx/DNS/PDF):", ""]
            header_len = sum(len(ln) + 1 for ln in section_header)
            if used + header_len + 200 < max_chars:
                lines += section_header
                used += header_len
                shown_p = 0
                for u, why in priority_items:
                    bullet = f"- {u} ({why})"
                    if used + len(bullet) + 180 > max_chars:
                        break
                    lines.append(bullet)
                    used += len(bullet) + 1
                    shown_p += 1
                if shown_p < len(priority_items):
                    lines.append(f"- _... and {len(priority_items) - shown_p} more high-priority pages in the full artifact._")
        lines += ["", "_Full list of unreachable pages is in the `source-watch-report` workflow artifact._"]

    text = "\n".join(lines) + "\n"
    if len(text) > max_chars:
        note = "\n\n_(Truncated to stay under GitHub comment size limit; see workflow artifact for full report.)_\n"
        if max_chars <= len(note):
            return text[:max_chars]
        cut = max_chars - len(note)
        nl = text.rfind("\n", 0, cut)
        prefix = text[:nl] if nl > cut // 2 else text[:cut]
        text = prefix + note
    return text


def report(missing, unreachable, *, max_chars=None, artifact_url=None):
    full = _full_report(missing, unreachable, artifact_url=artifact_url)
    if max_chars is None or len(full) <= max_chars:
        return full
    return _compact_report(missing, unreachable, max_chars=max_chars, artifact_url=artifact_url)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", action="store_true")
    ap.add_argument("--out", help="write full untruncated markdown report to this path")
    ap.add_argument("--summary-out", help="write bounded GitHub-comment markdown summary to this path")
    ap.add_argument("--max-chars", type=int, default=DEFAULT_SUMMARY_MAX_CHARS,
                    help="max characters for --summary-out (default: 55000)")
    ap.add_argument("--artifact-url", default="", help="link to the GitHub Actions run/artifact in summaries")
    ap.add_argument("--workers", type=int, default=DEFAULT_WORKERS, help="concurrent HTTP workers")
    args = ap.parse_args()
    if args.manifest:
        print(f"manifest: {write_manifest()} source pages")
        return 0
    missing, unreachable = live_check(workers=args.workers)
    artifact_url = args.artifact_url or None
    full_text = report(missing, unreachable, artifact_url=artifact_url)
    if args.out:
        Path(args.out).write_text(full_text, encoding="utf-8")
    if args.summary_out:
        summary_text = report(missing, unreachable, max_chars=args.max_chars, artifact_url=artifact_url)
        Path(args.summary_out).write_text(summary_text, encoding="utf-8")
        print(summary_text)
    else:
        print(full_text)
    return 0


if __name__ == "__main__":
    sys.exit(main())

