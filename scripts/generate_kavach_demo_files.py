"""
Generate the synthetic Kavach demo documents.

    cd backend
    python ../scripts/generate_kavach_demo_files.py                 # treatment date = yesterday (IST)
    python ../scripts/generate_kavach_demo_files.py --date 2026-12-16

Regenerate before recording so "kal" (yesterday) matches the bill date.
Writes PDFs + manifest.json into docs/kavach-demo/. All people, the clinic
and the doctor are fictional.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.kavach.clock import SystemClock  # noqa: E402
from app.kavach.demo_files import build_demo_files, manifest  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--date", help="Treatment date YYYY-MM-DD (default: yesterday in Asia/Kolkata)")
    parser.add_argument("--out", default=str(ROOT / "docs" / "kavach-demo"))
    args = parser.parse_args()

    treatment = date.fromisoformat(args.date) if args.date else SystemClock().today() - timedelta(days=1)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for f in build_demo_files(treatment):
        (out / f.name).write_bytes(f.content)
        print(f"wrote {out / f.name}  — {f.purpose}")
    (out / "manifest.json").write_text(json.dumps(manifest(treatment), indent=2), encoding="utf-8")
    print(f"treatment date on all documents: {treatment:%d %b %Y}")


if __name__ == "__main__":
    main()
