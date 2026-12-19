"""Numbers and lists quoted in the Playbook, START-HERE and the free sample.

Everything is computed from the effective records at build time, so the text
stays true as research waves add programs.
"""

import collections
import json
import re
import statistics
from datetime import date


# Fallback short names for verbose institutions not yet listed in build.SHORT.
EXTRA_SHORT = {
    "afit": "AFIT",
    "cityuhk": "CityUHK",
    "cuanschutz": "CU Denver / Anschutz",
    "cuhk": "CUHK",
    "cunygc": "CUNY Graduate Center",
    "famu": "Florida A&M",
    "hkust": "HKUST",
    "kaist": "KAIST",
    "kfupm": "KFUPM",
    "ntusg": "NTU Singapore",
    "polyu": "PolyU (Hong Kong)",
    "sunyesf": "SUNY ESF",
    "uccs": "CU Colorado Springs",
    "uthealth": "UTHealth Houston",
    "uthsc": "UT Health Science Center",
    "uthscsa": "UT Health San Antonio",
    "utsw": "UT Southwestern",
}


def fmt_n(n):
    return f"{int(n):,}"


def uni_name(r, b):
    """Short university display label, falling back cleanly for verbose names."""
    if r["uni"] in b.SHORT:
        return b.SHORT[r["uni"]]
    if r["uni"] in EXTRA_SHORT:
        return EXTRA_SHORT[r["uni"]]
    name = b.short_uni(r)
    if len(name) > 36:
        name = re.sub(r"\s+Graduate School\b.*$", "", name)
    return name


def date_of(text):
    from datetime import datetime
    return datetime.strptime(text, "%b %d, %Y").date()


def deadline_groups(upcoming, b):
    """One row per university and date, so a graduate school's shared deadline doesn't fill the table."""
    rows, at = [], {}
    for r in upcoming:
        key = (r["fields"]["deadline"]["code"], r["uni"])
        if key not in at:
            at[key] = len(rows)
            rows.append([b.deadline_text(r), uni_name(r, b), [], []])
        row = rows[at[key]]
        row[2].append(b.FIELD_BY_ID[r["field"]]["name"])
        for note in filter(None, b.flags_text(r["fields"]["deadline"]).split("; ")):
            if note not in row[3]:
                row[3].append(note)

    def progs(f):
        return ", ".join(f) if len(f) <= 3 else f"{', '.join(f[:2])} and {len(f) - 2} more"

    def notes(n):
        acts = sorted({x for x in n if x.startswith("act by ")}, key=lambda x: date_of(x[7:]))
        rest = [x for x in n if not x.startswith("act by ")]
        if acts:
            rest.append(acts[0] if len(acts) == 1 else f"{acts[0]} (earliest)")
        return "; ".join(rest)
    return [[d, u, progs(f), notes(n)] for d, u, f, n in rows]


def load_unis(recs, b):
    """Load true university-level records from data/universities/*.json for active universities.

    Avoids taking an arbitrary department's override when counting university-wide policies
    such as English-test waivers.
    """
    active = {r["uni"] for r in recs}
    unis_by_id = {}
    uni_dir = b.DATA / "universities"
    if uni_dir.exists():
        for p in sorted(uni_dir.glob("*.json")):
            if p.stem in active:
                u = json.loads(p.read_text(encoding="utf-8"))
                unis_by_id[p.stem] = {
                    "uni": p.stem,
                    "institution": u["institution"],
                    "country": u["country"],
                    "region": u["region"],
                    "fields": u["fields"],
                }
    for r in recs:
        if r["uni"] not in unis_by_id:
            unis_by_id[r["uni"]] = r
    return list(unis_by_id.values())


def compute(recs, b):
    code = lambda r, k: r["fields"][k]["code"]
    unis = load_unis(recs, b)
    region = b.region_of
    us = [r for r in recs if r["country"] == "USA"]
    uk = [r for r in recs if r["country"] == "United Kingdom"]
    ca = [r for r in recs if r["country"] == "Canada"]
    au = [r for r in recs if region(r) == "Australia & NZ"]
    eu = [r for r in recs if region(r) == "Europe"]
    asia = [r for r in recs if region(r) == "Asia & Middle East"]

    dated = sorted((r for r in recs if b.deadline_date(r)), key=lambda r: (r["fields"]["deadline"]["code"], b.label(r)))
    today_date = date.today()
    today = today_date.isoformat()
    upcoming = [r for r in dated if r["fields"]["deadline"]["code"] >= today]
    passed = [r for r in dated if r["fields"]["deadline"]["code"] < today]
    rolling = [r for r in recs if code(r, "deadline") in ("Rolling", "Per position")]

    month = lambda m: fmt_n(sum(1 for r in dated if r["fields"]["deadline"]["code"][:7] == m))
    us_dates = collections.Counter(r["fields"]["deadline"]["code"] for r in us if b.deadline_date(r))
    top_us = us_dates.most_common(1)[0] if us_dates else ("2026-12-15", 0)
    up_dates = collections.Counter(r["fields"]["deadline"]["code"] for r in upcoming)
    top_up = up_dates.most_common(1)[0] if up_dates else (top_us[0], 0)

    no_fee = lambda r: code(r, "app_fee").startswith("0") or code(r, "fee_waiver") == "No fee"

    def median_paid_fee(cur):
        vals = []
        for r in recs:
            if no_fee(r):
                continue
            amt, c = b.fee_parts(code(r, "app_fee"))
            if c == cur and amt is not None and amt > 0:
                vals.append(amt)
        return statistics.median(vals) if vals else None

    def money(cur):
        m = median_paid_fee(cur)
        return (f"{m:,.0f}", b.fmt_inr(b.convert(m, cur, "INR"))) if m else ("n/a", "n/a")

    usd, gbp, cad = money("USD"), money("GBP"), money("CAD")
    uk_free = [r for r in uk if no_fee(r)]
    uk_paid = [r for r in uk if not no_fee(r) and (b.fee_parts(code(r, "app_fee"))[0] or 0) > 0]
    uk_all_vals = [0.0] * len(uk_free) + [b.fee_parts(code(r, "app_fee"))[0] for r in uk_paid]
    uk_all_median = f"{statistics.median(uk_all_vals):.0f}" if uk_all_vals else "n/a"
    asia_paid_inr = [b.fee_inr(r) for r in asia if not no_fee(r) and b.fee_inr(r)]
    asia_median_inr = b.fmt_inr(statistics.median(asia_paid_inr)) if asia_paid_inr else "n/a"

    stated = lambda rs, k: [r for r in rs if code(r, k) != "Not stated"]

    def share(rs, k, ok):
        s = stated(rs, k)
        return f"{round(100 * sum(1 for r in s if code(r, k) in ok) / len(s))}%" if s else "n/a"

    rows = []
    gre_rows = []
    for f in b.TAXONOMY["fields"]:
        fr = [r for r in recs if f["id"] == r["field"] or f["id"] in r["also_fields"]]
        if not fr:
            continue
        fus = [r for r in fr if r["country"] == "USA"]
        dates = collections.Counter(r["fields"]["deadline"]["code"] for r in fus if b.deadline_date(r))
        rows.append([f["name"], fmt_n(len(fr)), share(fr, "entry_route", {"Direct from bachelor's", "Either"}),
                     share(fr, "gre_subject", {"Required"}) if f["subject_gre"] else "no test",
                     share(fr, "funding", {"Guaranteed"}), share(fr, "supervisor", {"Required"}),
                     b.nice_date(date.fromisoformat(dates.most_common(1)[0][0])) if dates else "—"])
        if fus:
            # Mutually exclusive columns partitioning 100% of stated US GRE General rules.
            gre_rows.append([
                f["name"], fmt_n(len(fus)),
                share(fus, "gre_general", {"Required"}),
                share(fus, "gre_general", {"Recommended"}),
                share(fus, "gre_general", {"Optional", "Not required"}),
                share(fus, "gre_general", {"Not considered"}),
            ])

    eng = lambda c: [r for r in unis if code(r, "english_waiver") in c]
    uk_unis = [r for r in unis if r["country"] == "United Kingdom"]
    asia_unis = [r for r in unis if region(r) == "Asia & Middle East"]

    def names_u(rs, limit=14):
        chosen = sorted({uni_name(r, b) for r in rs})
        if not chosen:
            return "none in this edition"
        more = len(chosen) - limit
        return ", ".join(chosen[:limit]) + (f" and {more:,} more" if more > 0 else "")

    subj_req = [r for r in recs if code(r, "gre_subject") == "Required"]
    subj_by_field = collections.defaultdict(list)
    for r in subj_req:
        subj_by_field[r["field_name"]].append(uni_name(r, b))
    subj_text = "\n".join(f"- **{fn}:** {', '.join(sorted(set(v)))}" for fn, v in sorted(subj_by_field.items())) or "- None in this edition."

    # Group international fee waivers by unique university so one uni never monopolizes examples.
    waiver_av = [r for r in recs if code(r, "fee_waiver") == "Available" and not no_fee(r)]
    waiver_counts = collections.Counter(r["uni"] for r in waiver_av)
    waiver_rep = {}
    for r in waiver_av:
        waiver_rep.setdefault(r["uni"], r)
    waiver_unis_ranked = sorted(waiver_rep.values(), key=lambda r: (-waiver_counts[r["uni"]], uni_name(r, b)))
    waiver_top = [uni_name(r, b) for r in waiver_unis_ranked[:10]]
    waiver_more = len(waiver_unis_ranked) - len(waiver_top)
    waiver_list = (
        ", ".join(waiver_top) + (f" and {waiver_more:,} more" if waiver_more > 0 else "")
        if waiver_top else "none in this edition"
    )

    pos = lambda r: code(r, "deadline") in ("Per position", "Rolling") or code(r, "supervisor") == "Required"
    fx = b.FX
    usd_med = median_paid_fee("USD")

    values = {
        "VERSION": b.VERSION,
        "CHECKED": date.fromisoformat(max(r["checked"] for r in recs)).strftime("%B %d, %Y").replace(" 0", " "),
        "BUILD_DATE": today_date.strftime("%B %d, %Y").replace(" 0", " "),
        "N": fmt_n(len(recs)),
        "N_FIELDS": fmt_n(len({x for r in recs for x in [r["field"]] + r["also_fields"]})),
        "N_UNIS": fmt_n(len(unis)),
        "N_US": fmt_n(len(us)),
        "N_UK": fmt_n(len(uk)),
        "N_CA": fmt_n(len(ca)),
        "N_AU": fmt_n(len(au)),
        "N_EU": fmt_n(len(eu)),
        "N_ASIA": fmt_n(len(asia)),
        "EU_COUNTRIES": ", ".join(sorted({r["country"] for r in eu})) or "none",
        "AU_COUNTRIES": " and ".join(sorted({r["country"] for r in au})) or "none in this edition",
        "ASIA_COUNTRIES": ", ".join(sorted({r["country"] for r in asia})) or "none",
        "ASIA_UNIS": fmt_n(len(asia_unis)),
        "NOV_COUNT": month("2026-11"),
        "DEC_COUNT": month("2026-12"),
        "DEC_UPCOMING_COUNT": fmt_n(sum(1 for r in upcoming if r["fields"]["deadline"]["code"][:7] == "2026-12")),
        "JAN_COUNT": month("2027-01"),
        "FEB_COUNT": month("2027-02"),
        "LATER_COUNT": fmt_n(sum(1 for r in dated if r["fields"]["deadline"]["code"][:7] >= "2027-03")),
        "UPCOMING_COUNT": fmt_n(len(upcoming)),
        "PASSED_COUNT": fmt_n(len(passed)),
        "ROLLING_COUNT": fmt_n(len(rolling)),
        "TOP_UPCOMING_DATE": b.nice_date(date.fromisoformat(top_up[0])),
        "TOP_UPCOMING_DATE_COUNT": fmt_n(top_up[1]),
        "TOP_US_DATE": b.nice_date(date.fromisoformat(top_us[0])),
        "TOP_US_DATE_COUNT": fmt_n(top_us[1]),
        "US_DATED_COUNT": fmt_n(sum(us_dates.values())),
        "N_DATED": fmt_n(len(dated)),
        "DEADLINE_TABLE": b.md_table(["Deadline", "University", "Programs", "Note"], deadline_groups(upcoming, b)[:15]),
        "MEDIAN_USD": usd[0], "MEDIAN_USD_INR": usd[1],
        "MEDIAN_GBP": gbp[0], "MEDIAN_GBP_INR": gbp[1],
        "MEDIAN_CAD": cad[0], "MEDIAN_CAD_INR": cad[1],
        "UK_ALL_MEDIAN_GBP": uk_all_median,
        "UK_PAID_COUNT": fmt_n(len(uk_paid)),
        "UK_STATED_FEE_COUNT": fmt_n(len(uk_free) + len(uk_paid)),
        "ASIA_MEDIAN_INR": asia_median_inr,
        "TEN_US_INR": b.fmt_inr(10 * b.convert(usd_med, "USD", "INR")) if usd_med else "n/a",
        "NO_FEE_COUNT": fmt_n(sum(1 for r in recs if no_fee(r))),
        "WAIVER_ROUTE_COUNT": fmt_n(sum(1 for r in recs if not no_fee(r) and code(r, "fee_waiver") in ("Available", "Limited"))),
        "FX_SOURCE": fx["source"], "FX_DATE": date.fromisoformat(fx["date"]).strftime("%B %d, %Y").replace(" 0", " "),
        "USD_INR": f"{fx['cad_per_unit']['USD'] / fx['cad_per_unit']['INR']:.1f}",
        "ENGLISH_YES_COUNT": fmt_n(len(eng({"Yes"}))), "ENGLISH_YES_LIST": names_u(eng({"Yes"})),
        "ENGLISH_CONDITIONAL_COUNT": fmt_n(len(eng({"Conditional", "Check tool"}))), "ENGLISH_CONDITIONAL_LIST": names_u(eng({"Conditional", "Check tool"})),
        "ENGLISH_NO_COUNT": fmt_n(len(eng({"No"}))), "ENGLISH_NO_LIST": names_u(eng({"No"})),
        "GRE_REQUIRED_COUNT": fmt_n(sum(1 for r in recs if code(r, "gre_general") == "Required")),
        "GRE_RECOMMENDED_COUNT": fmt_n(sum(1 for r in recs if code(r, "gre_general") == "Recommended")),
        "GRE_OPTIONAL_COUNT": fmt_n(sum(1 for r in recs if code(r, "gre_general") in ("Optional", "Not required"))),
        "GRE_NOT_CONSIDERED_COUNT": fmt_n(sum(1 for r in recs if code(r, "gre_general") == "Not considered")),
        "GRE_FIELD_TABLE": b.md_table(["Field (US programs)", "Programs", "Required", "Recommended", "Optional / not req.", "Not considered"], gre_rows),
        "SUBJECT_REQUIRED_LIST": subj_text,
        "SUBJECT_REQUIRED_COUNT": fmt_n(len(subj_req)),
        "SUBJECT_REQUIRED_NAMES": names_u(subj_req, 6),
        "FIELD_NAMES": ", ".join(f["name"] for f in b.TAXONOMY["fields"] if any(r["field"] == f["id"] for r in recs)),
        "NO_FEE_NAMES": names_u([r for r in recs if no_fee(r)], 8),
        "ENGLISH_YES_NAMES": names_u(eng({"Yes"}), 8),
        "SUPERVISOR_REQUIRED_COUNT": fmt_n(sum(1 for r in recs if code(r, "supervisor") == "Required")),
        "GUARANTEED_COUNT": fmt_n(sum(1 for r in recs if code(r, "funding") == "Guaranteed")),
        "FIELD_TABLE": b.md_table(["Field", "Programs", "Bachelor's OK", "Subject GRE required", "Funding guaranteed", "Supervisor first", "Most common US deadline"], rows),
        "UK_NO_FEE_COUNT": fmt_n(len(uk_free)),
        "UK_ENGLISH_NO_LIST": names_u([r for r in uk_unis if code(r, "english_waiver") == "No"]),
        "UK_ENGLISH_ROUTE_LIST": names_u([r for r in uk_unis if code(r, "english_waiver") in ("Yes", "Conditional")]),
        "EU_POSITION_COUNT": fmt_n(sum(1 for r in eu if pos(r))),
        "EU_NO_FEE_COUNT": fmt_n(sum(1 for r in eu if no_fee(r))),
        "EU_MASTERS_PCT": share(eu, "entry_route", {"Master's usually required"}),
        "AU_SUP_PCT": share(au, "supervisor", {"Required"}),
        "AU_NO_FEE_COUNT": fmt_n(sum(1 for r in au if no_fee(r))),
        "CA_SUP_PCT": share(ca, "supervisor", {"Required", "Recommended"}),
        "CA_MASTERS_PCT": share(ca, "entry_route", {"Master's usually required"}),
        "ASIA_SUP_PCT": share(asia, "supervisor", {"Required", "Recommended"}),
        "ASIA_SUP_REQ_PCT": share(asia, "supervisor", {"Required"}),
        "ASIA_MASTERS_PCT": share(asia, "entry_route", {"Master's usually required"}),
        "ASIA_BACHELORS_PCT": share(asia, "entry_route", {"Direct from bachelor's", "Either"}),
        "ASIA_NO_FEE_COUNT": fmt_n(sum(1 for r in asia if no_fee(r))),
        "ASIA_COMPETITIVE_PCT": share(asia, "funding", {"Competitive"}),
        "ASIA_ENGLISH_CONDITIONAL_COUNT": fmt_n(len([r for r in asia_unis if code(r, "english_waiver") in ("Yes", "Conditional", "Check tool")])),
        "ASIA_UPCOMING_COUNT": fmt_n(sum(1 for r in upcoming if region(r) == "Asia & Middle East")),
        "WAIVER_AVAILABLE_COUNT": fmt_n(len(waiver_av)),
        "WAIVER_AVAILABLE_UNI_COUNT": fmt_n(len(waiver_unis_ranked)),
        "WAIVER_AVAILABLE_LIST": waiver_list,
        "WAIVER_LIMITED_COUNT": fmt_n(sum(1 for r in recs if code(r, "fee_waiver") == "Limited" and not no_fee(r))),
        "WAIVER_NONE_COUNT": fmt_n(sum(1 for r in recs if code(r, "fee_waiver") in ("Domestic only", "None"))),
        "NOT_STATED_PCT": f"{round(100 * b.not_stated_share(recs))}%",
    }
    return values
