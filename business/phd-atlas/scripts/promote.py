"""Promote reviewed drafts from data/staging/ into data/.

Usage: python3 scripts/promote.py UID [UID ...]   (moves the university record and all its programs)
Each draft set is validated with quote checks first; nothing moves if any error is found.
"""

import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import validate_data  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
STAGE, DATA = ROOT / "data" / "staging", ROOT / "data"
UID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")


def _matches_uid(err, uid):
    return (
        f"/{uid}.json" in err
        or f"/{uid}--" in err
        or err.startswith(f"{uid}.json:")
        or err.startswith(f"{uid}--")
    )


def main(uids, stage=STAGE, data=DATA):
    if not uids:
        raise SystemExit("usage: python3 scripts/promote.py UID [UID ...]")
    bad = [u for u in uids if not UID_RE.match(u)]
    if bad:
        raise SystemExit(f"invalid uid(s): {', '.join(bad)}")
    stage, data = Path(stage), Path(data)
    staged_by_uid = {}
    missing = []
    for uid in uids:
        uni = stage / "universities" / f"{uid}.json"
        files = ([uni] if uni.exists() else []) + sorted((stage / "programs").glob(f"{uid}--*.json"))
        if not files:
            missing.append(uid)
        else:
            staged_by_uid[uid] = files
    if missing:
        raise SystemExit(f"nothing staged for: {', '.join(missing)}")
    errors, warnings, nu, npr = validate_data.validate(True, stage)
    mine = [e for e in errors if any(_matches_uid(e, u) for u in uids)]
    if mine:
        print("\n".join(mine))
        raise SystemExit("not promoted: fix the errors above")
    moved = 0
    for uid in uids:
        for f in staged_by_uid[uid]:
            dest = data / f.parent.name / f.name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(f), dest)
            moved += 1
    print(f"promoted {moved} files")


if __name__ == "__main__":
    main(sys.argv[1:])
