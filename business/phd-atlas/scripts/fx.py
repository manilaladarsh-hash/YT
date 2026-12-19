"""Save official exchange rates for the fee estimates shown in the kit.

Source: Bank of Canada daily average rates (Valet API), quoted in CAD per unit,
with an automatic fallback (open.er-api.com) for schema currencies that the Bank
of Canada does not publish daily. The kit converts application fees to
approximate INR and USD with these rates and labels them as approximate, with
the date. Re-run before each release.

Usage: python3 scripts/fx.py   -> writes data/fx.json
"""

import json
import sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
SERIES = {
    "USD": "FXUSDCAD", "GBP": "FXGBPCAD", "EUR": "FXEURCAD", "CHF": "FXCHFCAD",
    "INR": "FXINRCAD", "SEK": "FXSEKCAD", "NOK": "FXNOKCAD",
    "AUD": "FXAUDCAD", "NZD": "FXNZDCAD", "SGD": "FXSGDCAD",
    "HKD": "FXHKDCAD", "JPY": "FXJPYCAD", "KRW": "FXKRWCAD",
    "TWD": "FXTWDCAD", "PLN": "FXPLNCAD",
}
EXTRA_CURRENCIES = ["DKK", "SAR", "AED", "QAR", "ILS", "CZK", "CLP", "RUB", "MOP"]
ALL_CURRENCIES = ["CAD", *SERIES.keys(), *EXTRA_CURRENCIES]
URL = "https://www.bankofcanada.ca/valet/observations/" + ",".join(SERIES.values()) + "/json?recent=1"
FALLBACK_URL = "https://open.er-api.com/v6/latest/CAD"


def fetch_rates(session=None):
    """Return an fx.json payload covering Bank of Canada series plus schema fallback currencies."""
    get = session.get if session is not None else requests.get
    resp = get(URL, timeout=30)
    resp.raise_for_status()
    obs = resp.json()["observations"][-1]
    cad_per = {"CAD": 1.0}
    for cur, series in SERIES.items():
        if series in obs and obs[series].get("v") is not None:
            cad_per[cur] = float(obs[series]["v"])
    missing = [cur for cur in ALL_CURRENCIES if cur not in cad_per]
    fallback_used = []
    if missing:
        try:
            fb = get(FALLBACK_URL, timeout=30)
            fb.raise_for_status()
            rates = fb.json().get("rates", {})
            for cur in missing:
                rate = rates.get(cur)
                if rate and float(rate) > 0:
                    cad_per[cur] = round(1.0 / float(rate), 6)
                    fallback_used.append(cur)
        except Exception as exc:
            print(f"WARN fallback FX fetch failed ({exc}); continuing with Bank of Canada rates", file=sys.stderr)
    out = {
        "date": obs["d"],
        "source": "Bank of Canada daily average exchange rates",
        "source_url": "https://www.bankofcanada.ca/rates/exchange/daily-exchange-rates/",
        "cad_per_unit": cad_per,
    }
    if fallback_used:
        out["fallback_source"] = "ExchangeRate-API open access (open.er-api.com)"
        out["fallback_currencies"] = fallback_used
    return out


def main():
    out = fetch_rates()
    path = ROOT / "data" / "fx.json"
    path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8", newline="\n")
    cad_per = out["cad_per_unit"]
    print(f"wrote {path.relative_to(ROOT)} for {out['date']} ({len(cad_per)} currencies): 1 USD = {cad_per['USD'] / cad_per['INR']:.2f} INR")


if __name__ == "__main__":
    main()
