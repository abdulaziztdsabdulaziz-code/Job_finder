#!/usr/bin/env python3
"""Делает из брендовых SVG «спокойные» версии (*.static.svg): убирает бесконечные циклы.
Нужно, потому что SVG внутри <img> не видит data-motion, а правило «один цикл на экран» одно для всех.
  python scripts/make_static_svgs.py miniapp/brand"""
import pathlib
import re
import sys

folder = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "miniapp/brand")
for f in folder.glob("*.svg"):
    if f.name.endswith(".static.svg"):
        continue
    s = f.read_text(encoding="utf8")
    s = re.sub(r"(animation:[^;}]*?)\binfinite\b", r"\1 1", s)          # infinite -> один проход
    out = f.with_name(f.stem + ".static.svg")
    out.write_text(s, encoding="utf8")
    print(out, "loops left:", len(re.findall(r"\binfinite\b", s)))
