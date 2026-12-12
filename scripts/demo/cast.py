#!/usr/bin/env python3
# Copyright 2026 Zyvor AI Labs · https://zyvor.dev
# SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
"""Record a command's real output with its real timing, and render it as a terminal GIF/MP4/WebM.

  cast.py record OUT.cast.jsonl -- CMD [ARGS...]     run CMD, keep each output line with its time
  cast.py render IN.cast.jsonl OUT_BASE --cmd "TEXT" [--title T] [--max-gap 1.4]

`record` stores what the command printed and when. `render` types TEXT at a prompt, replays the
stored output at the stored pace (long gaps are capped by --max-gap, never stretched), and writes
OUT_BASE.gif / .mp4 / .webm. Nothing is invented: a scripted (illustrative) cast is just a
command whose script prints fixed text, and it must say so on screen.

Needs Pillow and ffmpeg. Used by scripts/record-demos.sh.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# macOS Terminal look: Apple system colours on a near-black window.
WIN = (22, 22, 26)
BAR_TOP, BAR_BOT = (58, 58, 64), (42, 42, 47)
FG = (236, 236, 241)
DIM = (142, 142, 152)
RED, ORANGE, YELLOW, GREEN = (255, 69, 58), (255, 159, 10), (255, 214, 10), (48, 209, 88)
MINT, TEAL, CYAN, BLUE = (99, 230, 226), (64, 200, 224), (100, 210, 255), (10, 132, 255)
INDIGO, PURPLE, PINK = (125, 122, 255), (191, 90, 242), (255, 55, 95)
ANSI = {
    30: (28, 28, 30), 31: RED, 32: GREEN, 33: YELLOW, 34: BLUE, 35: PURPLE, 36: CYAN, 37: FG,
    90: DIM, 91: (255, 105, 97), 92: (102, 212, 120), 93: (255, 224, 102), 94: (102, 178, 255),
    95: (218, 143, 255), 96: (140, 224, 255), 97: (255, 255, 255),
}
# Render-time colour for state words (the cast keeps what the command printed; these only tint it).
_B = r"(?:\b|(?<=\[1m)|(?<=\[0m))"  # a word boundary, or right after an SGR escape
TINTS = [
    (re.compile(_B + r"pending\b"), ORANGE), (re.compile(_B + r"approved\b"), GREEN),
    (re.compile(_B + r"(denies|Rejected|denied)\b"), RED), (re.compile(_B + r"would (add|delete)\b"), MINT),
]
FONT_CANDIDATES = [("/System/Library/Fonts/SFNSMono.ttf", None), ("/System/Library/Fonts/Menlo.ttc", 0)]
SGR = re.compile(r"\x1b\[([0-9;]*)m")


def load_fonts(size: int):
    """SF Mono when present (regular and bold), else Menlo."""
    for path, idx in FONT_CANDIDATES:
        try:
            if idx is None:
                reg, bold = ImageFont.truetype(path, size), ImageFont.truetype(path, size)
                reg.set_variation_by_name("Regular"); bold.set_variation_by_name("Bold")
            else:
                reg, bold = ImageFont.truetype(path, size, index=0), ImageFont.truetype(path, size, index=1)
            return reg, bold
        except Exception:
            continue
    raise SystemExit("no monospace font found")



def record(out: Path, cmd: list[str]) -> int:
    start = time.monotonic()
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
    assert proc.stdout is not None
    with out.open("w") as fh:
        for line in proc.stdout:
            fh.write(json.dumps({"t": round(time.monotonic() - start, 3), "s": line}) + "\n")
    return proc.wait()


class Term:
    """A tiny terminal: SGR colours, bold, dim and newlines. Enough for these demos."""

    def __init__(self, cols: int, rows: int) -> None:
        self.cols, self.rows = cols, rows
        self.lines: list[list[tuple[str, tuple, bool, bool]]] = [[]]
        self.fg, self.bold, self.dim = FG, False, False

    def feed(self, text: str) -> None:
        pos = 0
        for m in SGR.finditer(text):
            self._text(text[pos:m.start()])
            self._sgr(m.group(1))
            pos = m.end()
        self._text(text[pos:])

    def _sgr(self, params: str) -> None:
        nums = [int(x) if x else 0 for x in params.split(";")] or [0]
        i = 0
        while i < len(nums):
            p = nums[i]
            if p == 0:
                self.fg, self.bold, self.dim = FG, False, False
            elif p == 1:
                self.bold = True
            elif p == 2:
                self.dim = True
            elif p == 22:
                self.bold = self.dim = False
            elif p == 39:
                self.fg = FG
            elif p == 38 and i + 4 < len(nums) + 0 and nums[i + 1] == 2:
                self.fg = (nums[i + 2], nums[i + 3], nums[i + 4]); i += 4
            elif p in ANSI:
                self.fg = ANSI[p]
            i += 1

    def _text(self, text: str) -> None:
        for ch in text:
            if ch == "\n":
                self.lines.append([])
            elif ch == "\r":
                continue
            else:
                if len(self.lines[-1]) >= self.cols:
                    self.lines.append([])
                self.lines[-1].append((ch, DIM if self.dim else self.fg, self.bold, self.dim))
        del self.lines[: max(0, len(self.lines) - self.rows)]


def tint(text: str) -> str:
    """Wrap state words in 24-bit colour. Display only: the cast is never changed."""
    for rx, (r, g, b) in TINTS:
        text = rx.sub(lambda m, r=r, g=g, b=b: f"\x1b[38;2;{r};{g};{b}m{m.group(0)}\x1b[39m", text)
    return text


def render(src: Path, base: Path, cmd_text: str, title: str, max_gap: float, cols: int, rows: int, fps_cap: int,
           relabel: list[tuple[str, str]], gutter: bool) -> None:
    events = [json.loads(line) for line in src.read_text().splitlines() if line.strip()]
    reg, bold = load_fonts(20)
    cw = int(reg.getlength("M"))
    lh = 29
    gut = 10 if gutter else 0  # columns of "  123.4s  " before each line
    pad, bar, margin, radius = 26, 44, 56, 16
    win_w, win_h = (cols + gut) * cw + 2 * pad, rows * lh + 2 * pad + bar
    width, height = win_w + 2 * margin, win_h + 2 * margin + 8

    # Desktop backdrop (built once): a soft indigo to magenta wash, so the window shadow reads.
    def backdrop() -> Image.Image:
        bg = Image.new("RGB", (width, height))
        px = bg.load()
        for y in range(height):
            for x in range(width):
                t = (x / width * 0.55 + y / height * 0.45)
                px[x, y] = (int(34 + 58 * t), int(24 + 14 * t), int(78 + 36 * (1 - abs(t - 0.5) * 2)))
        return bg
    base_bg = backdrop()
    shadow = Image.new("L", (width, height), 0)
    ImageDraw.Draw(shadow).rounded_rectangle([margin, margin + 14, margin + win_w, margin + win_h + 14], radius, fill=150)
    from PIL import ImageFilter
    shadow = shadow.filter(ImageFilter.GaussianBlur(22))
    base_bg.paste((6, 4, 20), (0, 0), shadow)

    mask = Image.new("L", (win_w, win_h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, win_w - 1, win_h - 1], radius, fill=255)
    chrome = Image.new("RGB", (win_w, win_h), WIN)
    cd = ImageDraw.Draw(chrome)
    for y in range(bar):  # title bar gradient
        k = y / bar
        cd.line([(0, y), (win_w, y)], fill=tuple(int(BAR_TOP[i] + (BAR_BOT[i] - BAR_TOP[i]) * k) for i in range(3)))
    cd.line([(0, bar), (win_w, bar)], fill=(0, 0, 0))
    for i, c in enumerate([(255, 95, 87), (254, 188, 46), (40, 200, 64)]):  # macOS traffic lights
        cx, cy = 22 + i * 26, bar // 2
        cd.ellipse([cx - 8, cy - 8, cx + 8, cy + 8], fill=c, outline=tuple(int(v * 0.8) for v in c))
    cd.text((win_w // 2 - int(reg.getlength(title)) // 2, bar // 2 - 11), title, font=reg, fill=(190, 190, 198))
    window = Image.new("RGB", (win_w, win_h))
    window.paste(chrome, (0, 0))

    def draw(term: Term, cursor: bool, stamps: list[str]) -> Image.Image:
        im = base_bg.copy()
        win = chrome.copy()
        d = ImageDraw.Draw(win)
        for y, line in enumerate(term.lines):
            ty = bar + pad + y * lh
            if gutter and y < len(stamps) and stamps[y]:
                d.text((pad, ty), stamps[y], font=reg, fill=(104, 104, 116))
            for x, (ch, color, b, _) in enumerate(line):
                d.text((pad + (x + gut) * cw, ty), ch, font=bold if b else reg, fill=color)
        if cursor:
            y, x = len(term.lines) - 1, len(term.lines[-1])
            d.rectangle([pad + (x + gut) * cw, bar + pad + y * lh + 4, pad + (x + gut) * cw + cw - 2, bar + pad + y * lh + lh - 3],
                        fill=(200, 200, 208))
        im.paste(win, (margin, margin), mask)
        return im

    def prompt(term: Term) -> None:  # macOS zsh default: user@host ~ %
        g, c = GREEN, CYAN
        term.feed(f"\x1b[1m\x1b[38;2;{g[0]};{g[1]};{g[2]}mlab\x1b[0m\x1b[2m@\x1b[0m\x1b[1m\x1b[38;2;{c[0]};{c[1]};{c[2]}mhost\x1b[0m \x1b[38;2;{PINK[0]};{PINK[1]};{PINK[2]}m~\x1b[0m % ")

    frames: list[tuple[Image.Image, float]] = []
    term = Term(cols, rows)
    stamps: list[str] = [""]
    prompt(term)
    frames.append((draw(term, True, stamps), 0.5))
    for ch in cmd_text:  # typing
        term.feed(ch)
        frames.append((draw(term, True, stamps), 0.035))
    frames.append((draw(term, True, stamps), 0.5))
    term.feed("\n")
    stamps.append("")
    prev = events[0]["t"] if events else 0.0
    t0 = prev
    for ev in events:
        gap = min(max(ev["t"] - prev, 0.0), max_gap)
        if gap > 0:
            frames[-1] = (frames[-1][0], frames[-1][1] + gap)
        text = ev["s"]
        for old, new in relabel:
            text = text.replace(old, new)
        before = len(term.lines)
        term.feed(tint(text))
        # Elapsed time in the cast (the recording trims waits; this gutter does not) for each new line.
        while len(stamps) < len(term.lines):
            stamps.append("")
        for i in range(max(0, before - 1), len(term.lines)):
            if i < len(stamps) and not stamps[i] and term.lines[i]:
                stamps[i] = f"{ev['t'] - t0:7.1f}s"
        del stamps[: max(0, len(stamps) - len(term.lines))]
        frames.append((draw(term, False, stamps), 0.04))
        prev = ev["t"]
    frames[-1] = (frames[-1][0], 3.0)  # hold the last frame

    # Merge visually identical neighbours so the files stay small.
    merged: list[list] = []
    for im, dur in frames:
        if merged and merged[-1][0].tobytes() == im.tobytes():
            merged[-1][1] += dur
        else:
            merged.append([im, dur])

    # One shared 256-colour palette for every frame (no flicker), with the key colours forced in.
    key = [(255, 95, 87), (254, 188, 46), (40, 200, 64), RED, ORANGE, YELLOW, GREEN, MINT, TEAL, CYAN, BLUE, INDIGO, PURPLE, PINK, FG, DIM, WIN]
    sample = [merged[0][0], merged[len(merged) // 2][0], merged[-1][0]]
    sheet = Image.new("RGB", (width, height * len(sample) + 40 * 17))
    for i, fr in enumerate(sample):
        sheet.paste(fr, (0, i * height))
    for i, c in enumerate(key):
        sheet.paste(Image.new("RGB", (width, 40), c), (0, height * len(sample) + 40 * i))
    ref = sheet.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = [im.quantize(palette=ref, dither=Image.Dither.NONE) for im, _ in merged]
    pal[0].save(
        base.with_suffix(".gif"), save_all=True, append_images=pal[1:],
        duration=[max(20, int(d * 1000)) for _, d in merged], loop=0, optimize=True, disposal=1,
    )

    with tempfile.TemporaryDirectory() as tmp:
        lines = []
        for i, (im, dur) in enumerate(merged):
            p = Path(tmp) / f"{i:05d}.png"
            im.save(p)
            lines += [f"file '{p}'", f"duration {dur:.3f}"]
        lines.append(f"file '{Path(tmp) / f'{len(merged) - 1:05d}.png'}'")
        lst = Path(tmp) / "list.txt"
        lst.write_text("\n".join(lines) + "\n")
        vf = f"fps={fps_cap},scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p"
        for ext, codec in (("mp4", ["-c:v", "libx264", "-crf", "23"]), ("webm", ["-c:v", "libvpx-vp9", "-crf", "36", "-b:v", "0"])):
            subprocess.run(
                ["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-vf", vf, *codec,
                 str(base.with_suffix("." + ext))], check=True)
    for ext in ("gif", "mp4", "webm"):
        p = base.with_suffix("." + ext)
        print(f"{p}  {p.stat().st_size // 1024} KB")


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="mode", required=True)
    r = sub.add_parser("record")
    r.add_argument("out", type=Path)
    r.add_argument("cmd", nargs=argparse.REMAINDER)
    p = sub.add_parser("render")
    p.add_argument("src", type=Path)
    p.add_argument("base", type=Path)
    p.add_argument("--cmd", required=True)
    p.add_argument("--title", default="sentra")
    p.add_argument("--relabel", action="append", default=[], metavar="OLD=NEW",
                   help="display-only text swap while rendering (the cast is not modified)")
    p.add_argument("--gutter", action="store_true",
                   help="show each line's elapsed time in the cast; only for a real, measured run (never a scripted or stubbed one)")
    p.add_argument("--max-gap", type=float, default=1.4)
    p.add_argument("--cols", type=int, default=92)
    p.add_argument("--rows", type=int, default=20)
    p.add_argument("--fps", type=int, default=12)
    a = ap.parse_args()
    if a.mode == "record":
        cmd = a.cmd[1:] if a.cmd and a.cmd[0] == "--" else a.cmd
        return record(a.out, cmd)
    if not shutil.which("ffmpeg"):
        print("ffmpeg not found", file=sys.stderr)
        return 1
    render(a.src, a.base, a.cmd, a.title, a.max_gap, a.cols, a.rows, a.fps,
           [tuple(x.split("=", 1)) for x in a.relabel], a.gutter)
    return 0


if __name__ == "__main__":
    sys.exit(main())
