#!/usr/bin/env python3
"""Validate brand SVGs: valid XML, title/aria-label, and prefers-reduced-motion in animated SVGs."""
from __future__ import annotations

import sys
import xml.etree.ElementTree as ET
from pathlib import Path

BRAND_DIR = Path(__file__).resolve().parent.parent / "miniapp" / "brand"


def main() -> int:
    errors: list[str] = []
    count = 0
    for svg in sorted(BRAND_DIR.glob("*.svg")):
        count += 1
        raw = svg.read_text(encoding="utf-8")
        try:
            root = ET.fromstring(raw)
        except ET.ParseError as exc:
            errors.append(f"{svg.name}: invalid XML ({exc})")
            continue
        has_title = any(el.tag.endswith("title") for el in root.iter())
        if not has_title and "aria-label" not in root.attrib:
            errors.append(f"{svg.name}: missing <title> or aria-label")
        if "@keyframes" in raw and "prefers-reduced-motion" not in raw:
            errors.append(f"{svg.name}: animated SVG missing prefers-reduced-motion")
    if errors:
        for e in errors:
            print("ERROR:", e, file=sys.stderr)
        return 1
    print(f"OK: {count} brand SVGs validated.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
