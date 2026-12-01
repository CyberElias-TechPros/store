#!/usr/bin/env python3
"""
Regenerate every brand asset from one description of the mark.

    python3 scripts/make-logo.py            # writes public/*.png + favicon.ico

Why this script exists
----------------------
The logo used to be a WhatsApp glyph. It is not ours: WhatsApp is a trademark of
WhatsApp LLC / Meta Platforms, and a marketplace whose favicon is somebody else's
logo is a takedown waiting to happen — worse, it implies an affiliation that does
not exist. The mark is now a shopping bag carrying the wordmark, drawn here.

The WhatsApp glyph still appears in the product, and deliberately so: next to
"Order on WhatsApp" it names the destination, which is nominative use, not a
brand claim. It appears nowhere in the identity — no favicon, no manifest icon,
no og image, no wordmark tile.

Assets are generated, not committed-by-hand: an image nobody can reproduce is an
image that drifts the first time somebody recolours the palette. The palette
literals below are the same values as app/app.css @theme, and §20 of
scripts/launch-bash.sh compares the built CSS against those tokens.

Dependencies: Pillow (`pip install pillow`) and the variable font the app already
ships in node_modules, converted from woff2 on the fly (fonttools + brotli).
"""

from __future__ import annotations

import pathlib
import sys

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:  # pragma: no cover - environment guard
    sys.exit("Pillow is required: python3 -m pip install --break-system-packages pillow")

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
FONT_WOFF2 = (
    ROOT
    / "node_modules/@fontsource-variable/bricolage-grotesque/files"
    / "bricolage-grotesque-latin-wght-normal.woff2"
)

# ── Palette. Mirrors app/app.css @theme; §20 gates the CSS side. ──────────
INK = "#0b241c"
INK_LIFT = "#0f4a3a"  # the og gradient's second stop
PAPER = "#f2efe6"
GREEN = "#0e6b4a"
WA = "#25d366"

WORDMARK = "Bizz"


def load_font(size: int) -> ImageFont.FreeTypeFont:
    """Bricolage Grotesque at its heaviest weight — the app's display face.

    The variable font ships as woff2, which FreeType will not read, so it is
    converted to ttf once per run and cached in a temp file next to the build.
    """
    ttf = ROOT / ".arena" / "bricolage-wght.ttf"
    if not ttf.exists():
        try:
            from fontTools.ttLib import TTFont
        except ImportError:  # pragma: no cover
            sys.exit("fonttools + brotli are required to convert the variable font")
        ttf.parent.mkdir(parents=True, exist_ok=True)
        font = TTFont(str(FONT_WOFF2))
        font.flavor = None
        font.save(str(ttf))
    loaded = ImageFont.truetype(str(ttf), size)
    # wght axis defaults to 800 (extrabold) in this file; set it explicitly so a
    # future re-export with a different default cannot quietly thin the logo.
    try:
        loaded.set_variation_by_axes([800])
    except (AttributeError, OSError):
        pass
    return loaded


def text_size(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont):
    left, top, right, bottom = draw.textbbox((0, 0), text, font=font)
    return right - left, bottom - top, left, top


def rounded_polygon(
    draw: ImageDraw.ImageDraw,
    points: list[tuple[float, float]],
    radius: float,
    fill: str,
    steps: int = 24,
) -> None:
    """A filled polygon with rounded corners.

    Pillow has `rounded_rectangle` and nothing else, but a bag tapers — a
    straight-sided rectangle reads as a box. So: walk the outline, and at every
    vertex replace the corner with an arc sampled between the two tangent
    points. The inscribed-circle centre sits on the angle bisector at
    r / sin(half-angle), which is the whole of the geometry here.
    """
    import math

    n = len(points)
    outline: list[tuple[float, float]] = []
    for i in range(n):
        v = points[i]
        p = points[i - 1]
        nx = points[(i + 1) % n]
        u = (p[0] - v[0], p[1] - v[1])
        w = (nx[0] - v[0], nx[1] - v[1])
        lu = math.hypot(*u)
        lw = math.hypot(*w)
        u = (u[0] / lu, u[1] / lu)
        w = (w[0] / lw, w[1] / lw)
        cos2 = max(-1.0, min(1.0, u[0] * w[0] + u[1] * w[1]))
        phi = math.acos(cos2) / 2
        if phi < 1e-6 or phi > math.pi / 2 - 1e-6:
            outline.append(v)
            continue
        r = min(radius, lu / 2, lw / 2)
        t1 = (v[0] + u[0] * r, v[1] + u[1] * r)
        t2 = (v[0] + w[0] * r, v[1] + w[1] * r)
        d = r / math.sin(phi)
        bx, by = u[0] + w[0], u[1] + w[1]
        lb = math.hypot(bx, by)
        c = (v[0] + bx / lb * d, v[1] + by / lb * d)
        a1 = math.atan2(t1[1] - c[1], t1[0] - c[0])
        a2 = math.atan2(t2[1] - c[1], t2[0] - c[0])
        delta = a2 - a1
        while delta > math.pi:
            delta -= 2 * math.pi
        while delta < -math.pi:
            delta += 2 * math.pi
        for s in range(steps + 1):
            a = a1 + delta * s / steps
            outline.append((c[0] + r * math.cos(a), c[1] + r * math.sin(a)))
    draw.polygon(outline, fill=fill)


def draw_bag(
    draw: ImageDraw.ImageDraw,
    box: tuple[float, float, float, float],
    body_fill: str,
    accent: str,
    word: str | None,
) -> None:
    """The mark: a shopping bag, front-on, with the wordmark on its face.

    Drawn from proportions of the box rather than absolute pixels so the same
    function serves a 16 px favicon and a 400 px og mark.
    """
    x0, y0, x1, y1 = box
    w = x1 - x0
    h = y1 - y0

    # Handle: the top half of a ring, sitting above the body.
    handle_w = w * 0.40
    handle_h = h * 0.34
    hx0 = x0 + (w - handle_w) / 2
    hy0 = y0
    stroke = max(2.0, w * 0.075)
    draw.arc(
        [hx0, hy0, hx0 + handle_w, hy0 + handle_h * 2],
        start=180,
        end=360,
        fill=body_fill,
        width=int(round(stroke)),
    )

    # Body: a tapered bag (wider at the top than the base reads as a bag, not a
    # box) with rounded corners.
    top_y = y0 + handle_h
    inset = w * 0.045
    body = [
        (x0, top_y),
        (x1, top_y),
        (x1 - inset, y1),
        (x0 + inset, y1),
    ]
    radius = w * 0.10
    rounded_polygon(draw, body, radius=radius, fill=body_fill)

    # The fold line under the rim: one detail that makes it read as paper bag.
    fold_y = top_y + h * 0.085
    draw.line(
        [(x0 + w * 0.06, fold_y), (x1 - w * 0.06, fold_y)],
        fill=accent,
        width=max(1, int(round(h * 0.018))),
    )

    if not word:
        return
    font = load_font(int(h * 0.30))
    # Fit the word inside the bag face, shrinking rather than overflowing.
    for _ in range(24):
        tw, th, ox, oy = text_size(draw, word, font)
        if tw <= w * 0.68:
            break
        font = load_font(int(font.size * 0.92))
    tw, th, ox, oy = text_size(draw, word, font)
    draw.text(
        (x0 + (w - tw) / 2 - ox, top_y + (y1 - top_y - th) / 2 - oy + h * 0.02),
        word,
        font=font,
        fill=accent,
    )


def tile(size: int, word: str | None, maskable: bool = False) -> Image.Image:
    """An icon on an ink tile. `maskable` keeps the mark inside the safe zone."""
    ss = 4  # supersample, then downscale: rounded corners and arcs stay smooth
    S = size * ss
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    radius = S * (0.28 if maskable else 0.22)
    draw.rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=INK)

    # A maskable icon is cropped to a circle by launchers, so the mark has to sit
    # inside the central 80%: pad it further than a plain icon.
    pad = 0.20 if maskable else 0.155
    span = S * (1 - 2 * pad)
    box = (
        S * pad,
        S * pad + span * 0.045,
        S * pad + span,
        S * pad + span * 0.045 + span * 0.94,
    )
    draw_bag(draw, box, body_fill=PAPER, accent=GREEN, word=word)

    return img.resize((size, size), Image.LANCZOS)


def wrap(
    draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_w: float
) -> list[str]:
    """Greedy wrap. A social card has no layout engine, and text that runs off
    the canvas is a card that ships broken."""
    lines: list[str] = []
    line = ""
    for word in text.split():
        trial = f"{line} {word}".strip()
        if text_size(draw, trial, font)[0] <= max_w or not line:
            line = trial
        else:
            lines.append(line)
            line = word
    if line:
        lines.append(line)
    return lines


def og_image() -> Image.Image:
    """1200x630: the mark, the promise, the address of the chat.

    Copy is the card the launch review approved ("List once, sell
    continuously."); what changed is the mark, which is now ours. The wa-green
    pill stays, because it names where the tap goes — nominative use of a
    third-party name, not our brand colour.
    """
    W, H = 1200, 630
    ss = 2
    SW, SH = W * ss, H * ss
    img = Image.new("RGBA", (SW, SH), INK)
    draw = ImageDraw.Draw(img)

    # The green wash the previous card carried, kept so the share preview stays
    # recognisable in a chat thread while the mark changes.
    for i in range(SH):
        t = i / SH
        draw.line([(0, i), (SW, i)], fill=_mix(INK_LIFT, INK, t**0.85))

    mark = int(SH * 0.56)
    bag = Image.new("RGBA", (mark, mark), (0, 0, 0, 0))
    bdraw = ImageDraw.Draw(bag)
    draw_bag(bdraw, (0, mark * 0.04, mark, mark * 0.98), PAPER, GREEN, WORDMARK)
    img.alpha_composite(bag, (int(SW * 0.07), int((SH - mark) / 2)))

    col_x = int(SW * 0.42)
    col_w = SW * 0.51

    name_font = load_font(int(SH * 0.155))
    draw.text((col_x, int(SH * 0.13)), WORDMARK, font=name_font, fill=PAPER)
    nw = text_size(draw, WORDMARK, name_font)[0]
    # The full stop is the brand's one green accent, exactly as the header
    # draws it.
    draw.text(
        (col_x + nw + int(SW * 0.004), int(SH * 0.13)), ".", font=name_font, fill=GREEN
    )

    y = int(SH * 0.13) + int(SH * 0.19)
    tag_font = load_font(int(SH * 0.052))
    for line in wrap(draw, "List once, sell continuously.", tag_font, col_w):
        draw.text((col_x, y), line, font=tag_font, fill=PAPER)
        y += int(SH * 0.072)

    y += int(SH * 0.02)
    sub_font = load_font(int(SH * 0.033))
    for line in wrap(
        draw, "A searchable, permanent online store for WhatsApp vendors.", sub_font, col_w
    ):
        draw.text((col_x, y), line, font=sub_font, fill="#f2efe6b8")
        y += int(SH * 0.048)

    pill_font = load_font(int(SH * 0.036))
    label = "Chat to buy on WhatsApp"
    pw, ph, _, _ = text_size(draw, label, pill_font)
    pad_x, pad_y = int(SH * 0.030), int(SH * 0.018)
    py = int(SH * 0.80)
    draw.rounded_rectangle(
        [col_x, py, col_x + pw + pad_x * 2, py + ph + pad_y * 2],
        radius=(ph + pad_y * 2) / 2,
        fill=WA,
    )
    draw.text((col_x + pad_x, py + pad_y - int(ph * 0.10)), label, font=pill_font, fill=INK)

    return img.resize((W, H), Image.LANCZOS)


def _mix(a: str, b: str, t: float) -> tuple[int, int, int, int]:
    ar, ag, ab = (int(a[i : i + 2], 16) for i in (1, 3, 5))
    br, bg, bb = (int(b[i : i + 2], 16) for i in (1, 3, 5))
    return (
        int(ar + (br - ar) * t),
        int(ag + (bg - ag) * t),
        int(ab + (bb - ab) * t),
        255,
    )


def main() -> None:
    PUBLIC.mkdir(exist_ok=True)
    written: list[str] = []

    # Small sizes carry the bag alone: a wordmark under ~20 px cap height is a
    # smudge, and a smudge is worse than a clean silhouette.
    sizes = {
        "icon-32.png": (32, None, False),
        "favicon-48.png": (48, None, False),
        "apple-touch-icon.png": (180, WORDMARK, False),
        "favicon-192.png": (192, WORDMARK, False),
        "favicon-512.png": (512, WORDMARK, True),
    }
    for name, (size, word, maskable) in sizes.items():
        out = PUBLIC / name
        tile(size, word, maskable).save(out, "PNG", optimize=True)
        written.append(f"{name} {size}×{size}{' maskable' if maskable else ''}")

    og_image().save(PUBLIC / "og-image.png", "PNG", optimize=True)
    written.append("og-image.png 1200×630")

    # favicon.ico: the three sizes browsers actually ask for, in one file.
    ico = [tile(s, None).convert("RGBA") for s in (16, 32, 48)]
    ico[0].save(
        PUBLIC / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
        append_images=ico[1:],
    )
    written.append("favicon.ico 16/32/48")

    for line in written:
        print("wrote", line)


if __name__ == "__main__":
    main()
