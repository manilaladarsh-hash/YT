"""Free sample PDF: a dozen program cards across fields and all world regions, plus what the full kit adds.

Programs are picked from the data at build time (round-robin across world regions,
preferring upcoming deadlines, rich official quotes and distinct fields), so the sample
follows the research waves.
"""

import html
import re
from datetime import date

N_CARDS = 12
REGION_ORDER = ["US", "UK", "Europe", "Canada", "Australia & NZ", "Asia & Middle East"]
QUOTE_FIELDS = ("deadline", "funding", "english_waiver", "fee_waiver", "supervisor", "app_fee", "entry_route", "gre_general")
SAMPLE_PRICE_LINE = (
    "Priced for students: about ₹190 in India (Gumroad shows rupees and accepts UPI), $5 elsewhere. "
    "A batch licence covers up to 30 students for about ₹750. "
    "Can't afford it? Reply to your free-sample download email or contact the author for a free copy."
)
CARD_FIELDS = [("deadline", "Deadline"), ("app_fee", "Fee"), ("fee_waiver", "Fee waiver"), ("funding", "Funding"),
               ("gre_general", "GRE General"), ("gre_subject", "Subject GRE"), ("english_waiver", "English waiver"),
               ("supervisor", "Supervisor"), ("entry_route", "Entry")]
TONE = {
    "fee_waiver": {"Available": "good", "No fee": "good", "Limited": "warn", "Domestic only": "bad", "None": "bad"},
    "gre_general": {"Required": "bad", "Recommended": "warn", "Optional": "good", "Not required": "good", "Not considered": "good"},
    "gre_subject": {"Required": "bad", "Recommended": "warn", "Optional": "good", "Not required": "good", "Not considered": "good", "No subject test": "good"},
    "english_waiver": {"Yes": "good", "Conditional": "warn", "No": "bad", "Check tool": "warn"},
    "supervisor": {"Required": "warn", "Recommended": "warn", "Not required": "good"},
    "funding": {"Guaranteed": "good", "Typical": "good", "Competitive": "warn"},
    "entry_route": {"Direct from bachelor's": "good", "Either": "good", "Master's usually required": "warn"},
}
CSS = """
.cards { display: grid; grid-template-columns: 1fr; gap: 5.5pt; }
.card { border: 1px solid #dcdfe4; border-left: 3pt solid var(--gc); border-radius: 5pt; padding: 5.5pt 9pt; break-inside: avoid; font-size: 8.3pt; }
.card header { display: flex; align-items: baseline; gap: 6pt; margin-bottom: 3pt; }
.card .ftag { margin-left: auto; font-size: 7.4pt; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--gc); white-space: nowrap; flex-shrink: 0; }
.card h3 { margin: 0; font-size: 10.5pt; white-space: nowrap; flex-shrink: 0; }
.card .meta { color: #5b6573; font-size: 7.9pt; min-width: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.card dl { display: grid; grid-template-columns: max-content 1.25fr max-content 1fr max-content 1fr; gap: 1.5pt 6pt; margin: 0; align-items: baseline; }
.card dd { white-space: nowrap; }
.card dt { color: #5b6573; }
.card dd { margin: 0; }
.card q { display: block; margin-top: 3.5pt; padding: 2.5pt 6pt; background: #f4f6f8; border-left: 2pt solid #1f5f8b; font-size: 7.8pt; quotes: "\\201C" "\\201D"; }
.card .src { font-size: 7.4pt; }
.facts li { margin: 2.5pt 0; }
"""
GROUP_COLOR = {"Physical sciences": "#2a5fa8", "Mathematical sciences": "#6b3fa0", "Computing": "#0f7a73",
               "Life sciences": "#2e7d32", "Earth & environment": "#8a5a14", "Engineering": "#b3471f"}

_RULE_WORDS = re.compile(
    r"\b(deadline|deadlines|apply|application|applications|accept|accepts|accepted|accepting|open|submit|submission|"
    r"round|intake|semester|fall|autumn|spring|january|february|march|april|may|june|july|august|september|october|"
    r"november|december|jan|feb|mar|apr|aug|sep|oct|nov|dec|fund|funding|funded|stipend|tuition|fellowship|scholarship|"
    r"waive|waived|waiver|exempt|fee|supervisor|advisor|adviser|require|requires|required|must|year)\b",
    re.I,
)
_VERB_HINT = re.compile(
    r"\b(is|are|be|will|must|may|can|should|have|has|accept|accepts|accepted|apply|submit|submitted|waive|waived|"
    r"exempt|fund|funded|provide|provides|offer|offers|require|requires|required|close|closes|open|start|commence|"
    r"receive|welcome|consider|considered|admit|admitted)\b",
    re.I,
)


_MONTH_OR_MONEY = re.compile(
    r"\b(january|february|march|april|may|june|july|august|september|october|november|december|"
    r"jan|feb|mar|apr|aug|sep|oct|nov|dec|usd|gbp|eur|cad|aud|sgd|hkd|jpy|krw|twd)\b|[£$€₹]",
    re.I,
)


def stated(r, b):
    return sum(r["fields"][k]["code"] != "Not stated" for k in b.ALL_FIELDS)


def _clean_seg(seg):
    return " ".join(seg.split()).strip(" -–—;|")


def _is_dept_list(s):
    parts = [p.strip() for p in s.split(",") if p.strip()]
    return len(parts) >= 4 and not _VERB_HINT.search(s)


def _is_heading(s):
    words = [w for w in re.findall(r"[A-Za-z]+", s) if len(w) > 2]
    if not words:
        return True
    title_ratio = sum(1 for w in words if w[0].isupper()) / len(words)
    return title_ratio >= 0.75 and not _VERB_HINT.search(s) and not _MONTH_OR_MONEY.search(s)


def _trim_quote(text, limit=185):
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(" ,;:")
    return cut + "…"


def _rich_segment(f):
    """Extract a rich sentence (>40 chars with a real rule or date), skipping bare headings/lists."""
    raw = (f.get("quote") or "").strip()
    if not raw:
        return None
    segs = [_clean_seg(s) for s in raw.split(" | ") if _clean_seg(s)]
    best = None
    for i, seg in enumerate(segs):
        cand = seg
        if i > 0 and segs[i - 1].endswith(":") and len(segs[i - 1]) <= 36:
            cand = f"{segs[i - 1]} {seg}"
        cand = cand.rstrip(":")
        if (len(cand) > 40 and not _is_dept_list(cand) and not _is_heading(cand)
                and _RULE_WORDS.search(cand) and (_VERB_HINT.search(cand) or _MONTH_OR_MONEY.search(cand))):
            score = (1 if _VERB_HINT.search(cand) else 0, 1 if _MONTH_OR_MONEY.search(cand) else 0,
                     1 if re.search(r"\d", cand) else 0, 1 if len(cand) <= 185 else 0, min(len(cand), 185))
            if best is None or score > best[0]:
                best = (score, cand)
    if best:
        return best[1]
    if len(segs) >= 2:
        joined = f"{segs[0].rstrip(':')}: {segs[1]}"
        if (len(joined) > 40 and not _is_dept_list(joined) and not _is_heading(joined)
                and _RULE_WORDS.search(joined) and (_VERB_HINT.search(joined) or _MONTH_OR_MONEY.search(joined))):
            return joined
    return None


def best_quote(r, b):
    """Pick the highest-signal official quote (>40 chars with rule/date) and its source URL."""
    for k in QUOTE_FIELDS:
        f = r["fields"][k]
        seg = _rich_segment(f)
        if seg:
            return _trim_quote(seg), f["url"], (2 if k == "deadline" else 1)
    for k in b.ALL_FIELDS:
        f = r["fields"][k]
        if f.get("quote"):
            segs = [_clean_seg(s) for s in f["quote"].split(" | ") if _clean_seg(s)]
            if segs:
                return _trim_quote(max(segs, key=len)), f["url"], 0
    return None, None, 0


def _deadline_tier(r, b, today):
    dl = b.deadline_date(r)
    if dl is not None:
        return 2 if dl.isoformat() >= today else 0
    return 1 if r["fields"]["deadline"]["code"] in ("Rolling", "Per position") else 0


def pick(recs, b):
    """Pick N_CARDS programs spanning all available world regions and >=8 distinct fields.

    Prefers upcoming deadlines (relative to today), rich sentence quotes (>40 chars),
    and high documentation completeness, with round-robin regional coverage.
    """
    today = date.today().isoformat()
    qtier = {r["id"]: best_quote(r, b)[2] for r in recs}

    def rank_key(r):
        return (
            -_deadline_tier(r, b, today),
            -qtier[r["id"]],
            -stated(r, b),
            len(b.short_uni(r)) > 26,
            b.label(r),
        )

    ranked = sorted(recs, key=rank_key)
    by_region = {}
    for r in ranked:
        by_region.setdefault(b.region_of(r), []).append(r)

    present = set(by_region)
    region_cycle = [reg for reg in REGION_ORDER if reg in present] + sorted(present - set(REGION_ORDER))

    chosen, fields, unis = [], set(), set()
    # Round-robin across all regions so every world region is represented across distinct fields.
    while len(chosen) < N_CARDS:
        added = False
        for reg in region_cycle:
            if len(chosen) >= N_CARDS:
                break
            for r in by_region[reg]:
                if r["field"] not in fields and r["uni"] not in unis:
                    chosen.append(r)
                    fields.add(r["field"])
                    unis.add(r["uni"])
                    added = True
                    break
        if not added:
            break

    # Fallbacks for tiny/single-region datasets so we always return up to N_CARDS.
    for require_new_field in (True, False):
        for require_new_uni in (True, False):
            for r in ranked:
                if len(chosen) >= N_CARDS:
                    break
                if r in chosen:
                    continue
                if require_new_field and r["field"] in fields:
                    continue
                if require_new_uni and r["uni"] in unis:
                    continue
                chosen.append(r)
                fields.add(r["field"])
                unis.add(r["uni"])

    order = [f["id"] for f in b.TAXONOMY["fields"]]
    return sorted(chosen[:N_CARDS], key=lambda r: (order.index(r["field"]), b.label(r)))


def cell(k, r, b):
    f = r["fields"][k]
    code = f["code"]
    if code == "Not stated":
        return "<span class='badge na'>Not stated</span>"
    if k == "deadline":
        text = b.deadline_text(r) + (" (inferred)" if f.get("inferred") else "")
    elif k == "app_fee":
        inr = b.fee_inr(r)
        text = "No fee" if code.startswith("0") else (f"≈ {b.fmt_inr(inr)} ({code})" if inr else code)
    else:
        text = code
    tone = TONE.get(k, {}).get(code, "")
    return f"<span class='badge {tone}'>{html.escape(text)}</span>" if tone else html.escape(text)


def card(r, b):
    f = b.FIELD_BY_ID[r["field"]]
    extra_n = len(r["also_fields"])
    meta = " · ".join(x for x in [r["name"] or r["department"], r["country"]] if x)
    rows = "".join(f"<dt>{lab}</dt><dd>{cell(k, r, b)}</dd>" for k, lab in CARD_FIELDS)
    q_text, q_url, _ = best_quote(r, b)
    quote = (f"<q>{html.escape(q_text)}</q><a class='src' href='{html.escape(q_url, quote=True)}'>Source ↗</a>" if q_text else "")
    ftag = html.escape(f["name"]) + (f" + {extra_n}" if extra_n else "")
    return (f"<div class='card' style='--gc:{GROUP_COLOR.get(f['group'], '#1f5f8b')}'>"
            f"<header><h3>{html.escape(b.short_uni(r))}</h3><span class='meta'>{html.escape(meta)}</span>"
            f"<span class='ftag'>{ftag}</span></header>"
            f"<dl>{rows}</dl>{quote}</div>")


def facts(recs, values, b):
    code = lambda r, k: r["fields"][k]["code"]
    out = []
    subj = [r for r in recs if code(r, "gre_subject") == "Required"]
    if subj:
        out.append(f"<b>The GRE Subject test is still required</b> at {len(subj):,} programs, including "
                   f"{html.escape(values['SUBJECT_REQUIRED_NAMES'])}.")
    out.append(f"<b>{values['NO_FEE_COUNT']} programs charge no application fee</b>, and {values['WAIVER_AVAILABLE_COUNT']} more "
               f"offer an international fee-waiver route.")
    if values["ENGLISH_YES_COUNT"] != "0":
        out.append(f"<b>{values['ENGLISH_YES_COUNT']} universities accept an English-medium Indian degree</b> instead of TOEFL or IELTS, "
                   f"{values['ENGLISH_CONDITIONAL_COUNT']} with conditions; {values['ENGLISH_NO_COUNT']} require a test regardless.")
    if values.get("UPCOMING_COUNT", "0") != "0":
        out.append(f"<b>{values['UPCOMING_COUNT']} dated deadlines are still ahead</b> (plus {values['ROLLING_COUNT']} rolling or per-position openings): "
                   f"{values['JAN_COUNT']} close in January, led by {values['TOP_UPCOMING_DATE']} ({values['TOP_UPCOMING_DATE_COUNT']} programs).")
    elif values["TOP_US_DATE_COUNT"] != "0":
        out.append(f"<b>{values['TOP_US_DATE']} is the most common US deadline</b> ({values['TOP_US_DATE_COUNT']} programs). "
                   f"{values['DEC_COUNT']} deadlines in the Atlas fall in December.")
    sup = [r for r in recs if code(r, "supervisor") == "Required"]
    if sup:
        out.append(f"<b>{len(sup):,} programs need a supervisor's agreement before admission</b>, mostly in Europe, Australia &amp; NZ, Canada and Asia.")
    return "".join(f"<li>{x}</li>" for x in out)


def write(recs, path, values, b):
    chosen = pick(recs, b)
    buy = ""
    if b.PAID_URL:
        link = html.escape(f"{b.PAID_URL}?utm_source=sample&utm_medium=pdf&utm_campaign=launch2026", quote=True)
        buy = f"<p>Get the full Atlas: <a href='{link}'>{html.escape(b.PAID_URL)}</a></p>"
    n_fields = len({r["field"] for r in chosen})
    n_regions = len({b.region_of(r) for r in chosen})
    body = f"""<style>{CSS}</style>
<div class="cover" style="padding-top:4mm;padding-bottom:6mm"><span class="tag">FREE SAMPLE · {values['CHECKED']}</span>
<h1>{html.escape(b.TITLE)}</h1>
<p><b>{len(chosen)} of {values['N']} programs</b> across {n_fields} of {values['N_FIELDS']} fields and all {n_regions} world regions. Every value is copied from an official university page.</p></div>
<h2>What applicants miss</h2>
<ul class="facts">{facts(recs, values, b)}</ul>
<h2>{len(chosen)} programs across {n_regions} regions</h2>
<div class="cards">{''.join(card(r, b) for r in chosen)}</div>
<h2>The full kit</h2>
<ul>
<li><b>Offline explorer (Atlas.html)</b>: all {values['N']} programs at {values['N_UNIS']} universities (US, UK, Europe, Canada, Australia &amp; NZ, Asia &amp; Middle East). Enter your situation, filter by field/country or Hide passed, switch currencies, compare up to 4 programs side by side, and save searches.</li>
<li><b>My plan</b>: deadlines in date order, total fees in your currency, a checklist per program, <b>Add to calendar (.ics)</b>, and <b>Backup / Restore</b>.</li>
<li><b>Planner workbook</b> and <b>Playbook</b>: 2027-entry timeline, English tests for Indian degrees, GRE, how each field admits, all 6 regional systems, supervisor emails, SOP, letters and fee waivers.</li>
<li>Free updates for the 2027 cycle. 14-day refund.</li>
</ul>
<p><b>{html.escape(SAMPLE_PRICE_LINE)}</b></p>
{buy}
<p class="note">Confirm every value on the official page before you pay or submit. Not affiliated with any university. Not immigration, visa or legal advice.</p>
"""
    b.to_pdf(b.html_doc(f"{b.TITLE}: Free Sample", body), path, "sample")
    return chosen
