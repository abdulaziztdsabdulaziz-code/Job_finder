#!/usr/bin/env python3
"""Export JobFinder brand SVGs into Telegram-ready PNG assets in docs/brand-export/."""
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
BRAND_DIR = ROOT / "miniapp" / "brand"
OUT_DIR = ROOT / "docs" / "brand-export"
OUT_DIR.mkdir(parents=True, exist_ok=True)

TARGETS = [
    (BRAND_DIR / "logo-square.static.svg", OUT_DIR / "logo-square-640.png", 640, 640),
    (BRAND_DIR / "banner-wide-ru.static.svg", OUT_DIR / "bot-description-picture-640x360.png", 640, 360),
    (BRAND_DIR / "banner-wide-ru.static.svg", OUT_DIR / "banner-wide-ru.png", 1280, 720),
    (BRAND_DIR / "banner-wide-uz.static.svg", OUT_DIR / "banner-wide-uz.png", 1280, 720),
]


def render_svg(src: Path, dst: Path, width: int, height: int) -> None:
    if shutil.which("rsvg-convert"):
        subprocess.run(
            ["rsvg-convert", "-w", str(width), "-h", str(height), str(src), "-o", str(dst)],
            check=True,
        )
        return
    resvg_pkg = ROOT / "node_modules" / "@resvg" / "resvg-js"
    if shutil.which("node") and resvg_pkg.exists():
        js = (
            "import fs from 'node:fs';"
            "import { Resvg } from '@resvg/resvg-js';"
            "const [src, dst, w] = process.argv.slice(1);"
            "let svg = fs.readFileSync(src, 'utf8');"
            "svg = svg.replaceAll('Manrope,Inter,system-ui,sans-serif', 'Noto Sans,DejaVu Sans,sans-serif');"
            "const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: Number(w) }, font: { loadSystemFonts: true, defaultFontFamily: 'Noto Sans' } });"
            "fs.writeFileSync(dst, resvg.render().asPng());"
        )
        subprocess.run(
            ["node", "--input-type=module", "-e", js, str(src), str(dst), str(width), str(height)],
            cwd=str(ROOT),
            check=True,
        )
        return
    if shutil.which("convert"):
        subprocess.run(
            ["convert", "-background", "#020F4A", str(src), "-resize", f"{width}x{height}!", str(dst)],
            check=True,
        )
        return
    raise RuntimeError("No SVG rasterizer found (need rsvg-convert, @resvg/resvg-js, or ImageMagick convert).")


def main() -> int:
    for src, dst, w, h in TARGETS:
        if not src.exists():
            print(f"Missing source SVG: {src}", file=sys.stderr)
            return 1
        render_svg(src, dst, w, h)
        print(f"Exported {dst.relative_to(ROOT)} ({w}x{h})")

    readme = OUT_DIR / "README.md"
    readme.write_text(
        "# JobFinder Brand Export for Telegram\n\n"
        "// VERIFY: Telegram Bot API does not provide methods to upload the bot avatar or description picture.\n"
        "Upload these exported PNGs manually via **@BotFather**:\n\n"
        "1. `/setuserpic` -> select your bot -> send `logo-square-640.png` (640x640).\n"
        "2. `/setdescriptionpicture` -> select your bot -> send `bot-description-picture-640x360.png` (640x360).\n",
        encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
