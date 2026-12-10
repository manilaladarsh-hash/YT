"""Re-fetch every cited source page and report quotes that no longer appear.

A missing quote usually means the program changed a deadline, fee or rule,
so the record needs a human look. Pages that cannot be fetched (bot blocks,
outages) are listed separately; they are not treated as changes.

Usage:
  python3 scripts/check_sources.py                 # live fetch, markdown report to stdout
  python3 scripts/check_sources.py --out report.md # also write the report to a file
  python3 scripts/check_sources.py --manifest      # rewrite data/source_manifest.json from the cache
Exit code 0 always for live checks (the report carries the result), so a
scheduled job can open an issue without failing.
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import re
import subprocess
import sys
import threading
from datetime import date
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from validate_data import DATA, norm, quote_parts  # noqa: E402

MANIFEST = ROOT / "data" / "source_manifest.json"
DEFAULT_WORKERS = 10
BOT_MARKERS = (
    "performing security verification",
    "just a moment...",
    "enable javascript and cookies to continue",
    "checking if the site connection is secure",
    "request unsuccessful. incapsula",
    "attention required! | cloudflare",
)
JS_SHELL_MARKERS = (
    "you need to enable javascript to run this app",
    "please enable javascript",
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


def bot_block_reason(raw_html, text):
    """Return a short reason if an HTTP 200 body is a WAF/bot challenge or JS-only shell."""
    raw_low = raw_html.lower()
    if len(text) < 2000 and "_incapsula_resource" in raw_low:
        return "bot check (Incapsula)"
    if len(text) < 2000 and ("cf-browser-verification" in raw_low or "challenge-platform" in raw_low):
        return "bot check (Cloudflare)"
    head = text.lower()[:1000]
    if len(text) < 2000 and any(m in head for m in BOT_MARKERS):
        return "bot check"
    if len(text) < 800 and any(m in head for m in JS_SHELL_MARKERS):
        return "JavaScript-rendered page"
    return ""


def cached_method(url):
    """Return the fetch method recorded in .cache/pages for url, or '' if uncached."""
    from research import cache_paths

    p = cache_paths(url)
    if not p.exists():
        return ""
    try:
        rec = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return ""
    return str(rec.get("method", ""))


def http_text(url, session=None):
    import requests
    from research import UA, html_to_text, is_pdf, pdf_to_text

    getter = session.get if session is not None else requests.get
    r = getter(url, headers={"User-Agent": UA}, timeout=30)
    if r.status_code != 200:
        raise RuntimeError(f"HTTP {r.status_code}")
    if is_pdf(r):
        try:
            text = pdf_to_text(r.content)
        except (FileNotFoundError, subprocess.SubprocessError) as exc:
            raise RuntimeError(f"PDF text extraction failed: {exc}") from exc
        if not text.strip():
            raise RuntimeError("PDF text extraction returned empty text")
        return text
    ctype = r.headers.get("Content-Type", "")
    if "charset=" not in ctype.lower() and r.encoding and r.encoding.lower() in ("iso-8859-1", "latin-1"):
        r.encoding = r.apparent_encoding or "utf-8"
    raw_html = r.text
    text = html_to_text(raw_html)
    blocked = bot_block_reason(raw_html, text)
    if blocked:
        raise RuntimeError(blocked)
    return text


def write_manifest():
    from research import cache_paths

    out = {}
    for _, _, url, _ in cited_sources():
        if url in out:
            continue
        p = cache_paths(url)
        if not p.exists():
            continue
        rec = json.loads(p.read_text(encoding="utf-8"))
        out[url] = {
            "fetched": rec["fetched"],
            "method": rec["method"].split(" ")[0],
            "status": rec["status"],
            "chars": len(rec["text"]),
            "sha256": hashlib.sha256(rec["text"].encode()).hexdigest(),
        }
    MANIFEST.write_text(json.dumps(dict(sorted(out.items())), indent=2) + "\n", encoding="utf-8")
    return len(out)


def live_check(workers=DEFAULT_WORKERS):
    claims = list(cited_sources())
    unique_urls = list(dict.fromkeys(url for _, _, url, _ in claims))
    pages, unreachable = {}, {}

    if workers <= 1 or len(unique_urls) <= 1:
        for url in unique_urls:
            try:
                pages[url] = norm(http_text(url).replace("\n", " "))
            except Exception as exc:  # network errors, bot blocks, PDF extractor errors
                unreachable[url] = str(exc)[:120]
    else:
        import requests

        tls = threading.local()
        sessions = []
        sessions_lock = threading.Lock()

        def fetch_one(url):
            sess = getattr(tls, "session", None)
            if sess is None:
                sess = requests.Session()
                tls.session = sess
                with sessions_lock:
                    sessions.append(sess)
            try:
                return url, norm(http_text(url, session=sess).replace("\n", " ")), None
            except Exception as exc:  # network errors, bot blocks, PDF extractor errors
                return url, None, str(exc)[:120]

        try:
            with ThreadPoolExecutor(max_workers=workers) as pool:
                for url, text, err in pool.map(fetch_one, unique_urls):
                    if err is not None:
                        unreachable[url] = err
                    else:
                        pages[url] = text
        finally:
            for sess in sessions:
                sess.close()

    missing = []
    method_cache = {}
    for pid, field, url, quote in claims:
        if url in unreachable:
            continue
        lost = [p for p in quote_parts(quote) if norm(p) not in pages[url]]
        if not lost:
            continue
        if url not in method_cache:
            method_cache[url] = cached_method(url)
        cm = method_cache[url]
        if cm == "manual-save" or cm.startswith("chromium"):
            unreachable[url] = f"requires browser ({cm.split()[0]}); plain HTTP did not contain quote"
            continue
        missing.append((pid, field, url, lost[0]))
    return missing, unreachable


def _md_cell(text, limit=70):
    return re.sub(r"\s+", " ", text).strip()[:limit].replace("|", r"\|")


def report(missing, unreachable):
    lines = [f"# Source watch report: {date.today().isoformat()}", ""]
    if missing:
        lines += [f"**{len(missing)} quoted claims no longer match their source page.** Review these records:", ""]
        lines += ["| Record | Field | Missing text | Source |", "|---|---|---|---|"]
        for pid, field, url, part in missing:
            lines.append(f"| {pid} | {field} | {_md_cell(part)} | {url} |")
    else:
        lines.append("All reachable source pages still contain their quoted text.")
    if unreachable:
        lines += ["", f"{len(unreachable)} pages could not be fetched automatically (often bot protection); spot-check by hand if they stay unreachable:", ""]
        lines += [f"- {u} ({why})" for u, why in sorted(unreachable.items())]
    return "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", action="store_true")
    ap.add_argument("--out")
    ap.add_argument("--workers", type=int, default=DEFAULT_WORKERS, help="concurrent HTTP fetches (default 10)")
    args = ap.parse_args()
    if args.manifest:
        print(f"manifest: {write_manifest()} source pages")
        return 0
    missing, unreachable = live_check(workers=max(1, args.workers))
    text = report(missing, unreachable)
    print(text)
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
