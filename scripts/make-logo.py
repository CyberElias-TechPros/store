#!/usr/bin/env python3
"""
Derive every brand asset from the master logo raster.

    python3 scripts/make-logo.py   # writes public/*.png, public/logo-lockup*.png, favicon.ico

Why this script exists
----------------------
The logo used to be a WhatsApp glyph. It is not ours: WhatsApp is a trademark of
WhatsApp LLC / Meta Platforms, and a marketplace whose favicon is somebody else's
logo is a takedown waiting to happen — worse, it implies an affiliation that does
not exist. The mark is now the brand's own: an orange shopping bag carrying a
white B, navy handles, the "Bizz" wordmark with an orange dot, a spark and a
swoosh — supplied as one master raster in brand/bizz-logo-master.png.

The master is the source of truth and this script is the only hand that touches
the served copies. It derives, from that one file:

  * two lockups at a fixed 96 px height — navy wordmark for paper backgrounds
    (logo-lockup.png) and the same lockup with the navy recoloured to paper for
    ink backgrounds (logo-lockup-light.png). The header and footer sit on ink,
    the sign-in page on paper; one prop picks the variant.
  * five icon tiles (32/48/180/192/512, the last maskable) carrying the bag
    component alone on a paper tile — a wordmark under ~20 px cap height is a
    smudge, and the bag with its white B is the part that survives 16 px.
  * favicon.ico at 16/32/48 from the same tiles.
  * og-image.png, the 1200x630 social card: the light lockup on the ink wash,
    the approved tagline, and the wa-green "Chat to buy on WhatsApp" pill. The
    pill stays because it names where the tap goes — nominative use of a
    third-party name, not our brand colour; §22 of scripts/launch-bash.sh
    excludes the card from the chat-hue scan by name, for exactly that reason.

Recolouring rule for the light variant: a pixel is "navy" when it is dark and
blue-dominant (b > r+12, b > g+8, sum < 430). That catches the wordmark, the
handles and their antialiased edges, and leaves the orange, the white B and the
partial-alpha fringe alone.

Dependencies: Pillow (`pip install --break-system-packages pillow`) and, for the
card's type, the variable font the app ships in node_modules, converted from
woff2 on the fly (fonttools + brotli).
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
MASTER = ROOT / "brand" / "bizz-logo-master.png"
FONT_WOFF2 = (
    ROOT
    / "node_modules/@fontsource-variable/bricolage-grotesque/files"
    / "bricolage-grotesque-latin-wght-normal.woff2"
)

# ── Palette. Mirrors app/app.css @theme; §20 gates the CSS side. ──────────
INK = "#0b241c"
INK_LIFT = "#0f4a3a"  # the og gradient's second stop
PAPER = (242, 239, 230)
WA = "#25d366"

# The saved lockup height. SiteHeader.tsx hard-codes the matching intrinsic
# width/height attributes so the browser knows the aspect ratio before the
# fetch — keep the two in step (the script prints what it saved).
LOCKUP_H = 96


def load_font(size: int) -> ImageFont.FreeTypeFont:
    """Bricolage Grotesque at its heaviest weight — the app's display face.

    The variable font ships as woff2, which FreeType will not read, so it is
    converted to ttf once per run and cached next to the build.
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
    try:
        loaded.set_variation_by_axes([800])
    except (AttributeError, OSError):
        pass
    return loaded


def text_size(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont):
    left, top, right, bottom = draw.textbbox((0, 0), text, font=font)
    return right - left, bottom - top, left, top


def load_master() -> Image.Image:
    """The master raster, cropped to its own alpha so every derived asset shares
    one coordinate frame. The master ships with transparency already; cropping
    the empty margin is what makes the tile padding arithmetic honest.

    The master also ships with a soft grey drop-shadow under the bag, drawn for
    a white page. On a paper tile it is a smudge and on an ink header it is a
    hole, so it goes. Colour alone cannot name it — the shadow is lighter than
    the navy and desaturated like the white B and the paper wordmark — but the
    lockup is a handful of disconnected shapes, and the shadow is the only
    component whose pixels are all grey. So: label the connected components of
    the alpha mask and drop every component whose mean saturation says "grey".
    The bag (orange), the spark, the swoosh, the dot and the navy wordmark all
    survive on their colour; the white B survives by being inside the bag.
    """
    if not MASTER.exists():
        sys.exit(f"missing master logo: {MASTER}")
    im = Image.open(MASTER).convert("RGBA")
    px = im.load()
    w, h = im.size
    mask = im.getchannel("A").point(lambda a: 255 if a > 8 else 0)
    label = 100
    while True:
        # getbbox would see the already-labelled components too, so look at a
        # mask of what is still unlabelled; tobytes().find() seeds in C instead
        # of a getpixel walk across the whole canvas.
        rem = mask.point(lambda v: 255 if v == 255 else 0)
        box = rem.getbbox()
        if not box:
            break
        data = rem.crop(box).tobytes()
        i = data.find(b"\xff")
        if i < 0:
            break
        stride = box[2] - box[0]
        seed = (box[0] + i % stride, box[1] + i // stride)
        ImageDraw.floodfill(mask, seed, label, thresh=0)
        comp = mask.point(lambda v, l=label: 255 if v == l else 0)
        cb = comp.getbbox()
        area = comp.crop(cb).histogram()[255]
        if area < 300:
            # Antialiasing confetti beside a real shape: too small to be a
            # design element, and harmless left in place.
            label += 1
            continue
        sat_sum = lum_sum = n = 0
        for y in range(cb[1], cb[3], 2):
            for x in range(cb[0], cb[2], 2):
                if comp.getpixel((x, y)) != 255:
                    continue
                r, g, b, a = px[x, y]
                sat_sum += max(r, g, b) - min(r, g, b)
                lum_sum += (r + g + b) / 3
                n += 1
        if n and sat_sum / n < 25 and lum_sum / n > 140:
            for y in range(cb[1], cb[3]):
                for x in range(cb[0], cb[2]):
                    if comp.getpixel((x, y)) == 255:
                        r, g, b, a = px[x, y]
                        px[x, y] = (r, g, b, 0)
            mask = im.getchannel("A").point(lambda a: 255 if a > 8 else 0)
        label += 1
        if label > 400:  # a master with four hundred shapes is not this master
            sys.exit("too many components in the master logo; shadow rule misfired")
    bbox = mask.getbbox()
    if not bbox:
        sys.exit("master logo has no opaque pixels")
    return im.crop(bbox)


def light_variant(lockup: Image.Image) -> Image.Image:
    """The same lockup for ink backgrounds: navy becomes paper.

    Done per pixel rather than by hue rotation because the lockup is exactly two
    inks — orange and navy — plus white, and "the dark ink, but paper" is a
    sentence a hue rotation cannot say.
    """
    out = lockup.copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a and b > r + 12 and b > g + 8 and r + g + b < 430:
                px[x, y] = (PAPER[0], PAPER[1], PAPER[2], a)
    return out


def bag_component(lockup: Image.Image) -> Image.Image:
    """Just the bag (handles included), for the icon tiles.

    The lockup is four disconnected shapes — bag, spark dashes, wordmark,
    swoosh — so a flood fill from one orange pixel inside the bag isolates
    exactly the component the tiles want, without any coordinate guessing that
    would break the day the master is redrawn.
    """
    w, h = lockup.size
    px = lockup.load()
    seed = None
    for y in range(h // 2, h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 200 and r > 200 and g < 170 and b < 120:
                seed = (x, y)
                break
        if seed:
            break
    if not seed:
        sys.exit("could not find the bag in the master logo")
    mask = lockup.getchannel("A").point(lambda a: 255 if a > 8 else 0)
    ImageDraw.floodfill(mask, seed, 128, thresh=0)
    comp = mask.point(lambda v: 255 if v == 128 else 0)
    out = lockup.copy()
    out.putalpha(comp)
    return out.crop(comp.getbbox())


def tile(size: int, bag: Image.Image, maskable: bool = False) -> Image.Image:
    """The bag on an opaque paper tile. Opaque because launchers (iOS, Android)
    put transparent icons on black, and a black square is not our brand."""
    img = Image.new("RGBA", (size, size), (*PAPER, 255))
    pad = 0.20 if maskable else 0.10  # maskable icons get cropped to a circle
    span = size * (1 - 2 * pad)
    ratio = min(span / bag.width, span / bag.height)
    bw, bh = max(1, round(bag.width * ratio)), max(1, round(bag.height * ratio))
    img.alpha_composite(bag.resize((bw, bh), Image.LANCZOS), ((size - bw) // 2, (size - bh) // 2))
    return img


def lockup_at(lockup: Image.Image, height: int = LOCKUP_H) -> Image.Image:
    ratio = height / lockup.height
    return lockup.resize((round(lockup.width * ratio), height), Image.LANCZOS)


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


def _mix(a: str, b: str, t: float) -> tuple[int, int, int, int]:
    ar, ag, ab = (int(a[i : i + 2], 16) for i in (1, 3, 5))
    br, bg, bb = (int(b[i : i + 2], 16) for i in (1, 3, 5))
    return (
        int(ar + (br - ar) * t),
        int(ag + (bg - ag) * t),
        int(ab + (bb - ab) * t),
        255,
    )


def og_image(lockup_light: Image.Image) -> Image.Image:
    """1200x630: the lockup on the ink wash, the promise, the address of the chat.

    Copy is the card the launch review approved ("List once, sell
    continuously."); the mark is the brand's own. Centre-stacked because the
    lockup already carries the name — a left column would set the name twice.
    """
    W, H = 1200, 630
    ss = 2
    SW, SH = W * ss, H * ss
    img = Image.new("RGBA", (SW, SH), INK)
    draw = ImageDraw.Draw(img)

    for i in range(SH):
        t = i / SH
        draw.line([(0, i), (SW, i)], fill=_mix(INK_LIFT, INK, t**0.85))

    mark_h = int(SH * 0.40)
    ratio = mark_h / lockup_light.height
    mark = lockup_light.resize((round(lockup_light.width * ratio), mark_h), Image.LANCZOS)
    mark_y = int(SH * 0.10)
    img.alpha_composite(mark, ((SW - mark.width) // 2, mark_y))

    y = mark_y + mark_h + int(SH * 0.055)
    tag_font = load_font(int(SH * 0.055))
    for line in wrap(draw, "List once, sell continuously.", tag_font, SW * 0.84):
        tw = text_size(draw, line, tag_font)[0]
        draw.text(((SW - tw) // 2, y), line, font=tag_font, fill="#f2efe6")
        y += int(SH * 0.075)

    y += int(SH * 0.012)
    sub_font = load_font(int(SH * 0.033))
    for line in wrap(
        draw, "A searchable, permanent online store for WhatsApp vendors.", sub_font, SW * 0.80
    ):
        tw = text_size(draw, line, sub_font)[0]
        draw.text(((SW - tw) // 2, y), line, font=sub_font, fill="#f2efe6b8")
        y += int(SH * 0.048)

    pill_font = load_font(int(SH * 0.036))
    label = "Chat to buy on WhatsApp"
    pw, ph, _, _ = text_size(draw, label, pill_font)
    pad_x, pad_y = int(SH * 0.030), int(SH * 0.018)
    py = int(SH * 0.84)
    px0 = (SW - (pw + pad_x * 2)) // 2
    draw.rounded_rectangle(
        [px0, py, px0 + pw + pad_x * 2, py + ph + pad_y * 2],
        radius=(ph + pad_y * 2) / 2,
        fill=WA,
    )
    draw.text((px0 + pad_x, py + pad_y - int(ph * 0.10)), label, font=pill_font, fill=INK)

    return img.resize((W, H), Image.LANCZOS)


def main() -> None:
    PUBLIC.mkdir(exist_ok=True)
    written: list[str] = []

    lockup_dark = load_master()
    lockup_light = light_variant(lockup_dark)
    bag = bag_component(lockup_dark)

    dark = lockup_at(lockup_dark)
    light = lockup_at(lockup_light)
    dark.save(PUBLIC / "logo-lockup.png", "PNG", optimize=True)
    light.save(PUBLIC / "logo-lockup-light.png", "PNG", optimize=True)
    written.append(f"logo-lockup.png {dark.width}×{dark.height} (navy, for paper)")
    written.append(f"logo-lockup-light.png {light.width}×{light.height} (paper, for ink)")
    print(f"# SiteHeader intrinsic size: width={dark.width} height={dark.height}")

    sizes = {
        "icon-32.png": (32, False),
        "favicon-48.png": (48, False),
        "apple-touch-icon.png": (180, False),
        "favicon-192.png": (192, False),
        "favicon-512.png": (512, True),
    }
    for name, (size, maskable) in sizes.items():
        tile(size, bag, maskable).save(PUBLIC / name, "PNG", optimize=True)
        written.append(f"{name} {size}×{size}{' maskable' if maskable else ''}")

    og_image(lockup_light).save(PUBLIC / "og-image.png", "PNG", optimize=True)
    written.append("og-image.png 1200×630")

    ico = [tile(s, bag) for s in (16, 32, 48)]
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
