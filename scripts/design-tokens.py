#!/usr/bin/env python3
"""Market OS token checks: one source of truth, asserted not assumed.

Called from `scripts/launch-bash.sh` §20. Every mode prints `PASS  <label>` or
`FAIL  <label> (detail)` so the shell can keep its own tally, and exits 0 even
on failures — the gate's exit code belongs to the caller.

Why this exists: the palette is written exactly twice (Tailwind's `@theme`
block in `app/app.css` and the MUI constants in `src/ui/theme.ts`) because a
runtime bridge would cost more bundle than it saves. Duplication that nothing
checks is duplication that drifts, and a drifted token is the kind of bug that
ships: the storefront and the dashboard slowly stop being the same product.

Nothing here contains an expected hex value. The pairs are *names*; the values
are read from the files under test, so repainting the whole brand is a change to
two files and this script still tells the truth.

    design-tokens.py pair <css-var> <ts-const>       # the two files agree
    design-tokens.py stitch                     # web/Compose parity and light/dark AA
    design-tokens.py theme-color                     # SEO constant == ink token
    design-tokens.py css <built.css> <var> [<var>…]  # the build emitted them
    design-tokens.py contrast <fg> <bg> <label>      # WCAG 2.2 AA, 4.5:1
    design-tokens.py rail <html> <slug> <cap>        # rail count == shelf count
    design-tokens.py stray                           # no pasted hexes in theme.ts
    design-tokens.py forbid <css-var>                # a token MUI must not use
    design-tokens.py shelf <html> <cap>              # claimed count == rendered
    design-tokens.py rail-total <html>               # rail counts == hero claim
    design-tokens.py sweep <dir>…                    # every bg/text pair is AA
    design-tokens.py manifest <path>                 # installed-app chrome
    design-tokens.py over <fg> <pct> <text> <under> <label>  # an alpha blend
"""

from __future__ import annotations

import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
CSS = ROOT / "app" / "app.css"
THEME = ROOT / "src" / "ui" / "theme.ts"
SEO = ROOT / "src" / "modules" / "seo" / "constants.ts"

# The brand is a constant in src/lib/brand.ts; read it rather than typing it, so
# renaming the product does not silently invalidate the manifest check.
BRAND_NAME = re.search(
    r'export const BRAND_NAME = "([^"]+)"', (ROOT / "src" / "lib" / "brand.ts").read_text()
).group(1)

# The MUI half names its constants after the Tailwind tokens. This map is the
# whole contract; a new token that is used on both sides belongs here.
TS_NAMES = {
    "--color-ink": "INK",
    "--color-ink-2": "INK_2",
    "--color-ink-muted": "INK_MUTED",
    "--color-paper": "PAPER",
    "--color-line": "LINE",
    "--color-green": "GREEN",
    "--color-green-deep": "GREEN_DEEP",
    "--color-green-soft": "GREEN_SOFT",
    "--color-clay-deep": "CLAY_DEEP",
    "--color-clay-soft": "CLAY_SOFT",
    "--color-amber-note": "AMBER_NOTE",
    "--color-amber-soft": "AMBER_SOFT",
}

# The dashboard's ink rail is an inverse surface, so its colours live in
# `inkPanel` rather than in a palette entry.
PANEL_NAMES = {
    "bg": "--color-ink",
    "text": "--color-paper",
    "chat": "--color-wa",
}


def out(ok: bool, label: str, detail: str = "") -> None:
    print(f"{'PASS' if ok else 'FAIL'}  {label}" + ("" if ok else f" ({detail})"))


def css_tokens() -> dict[str, str]:
    block = CSS.read_text()
    start = block.index("@theme {")
    body = block[start : block.index("\n}", start)]
    return {m.group(1): m.group(2).strip().lower() for m in re.finditer(r"(--color-[\w-]+):\s*(#[0-9a-fA-F]{6})", body)}


def ts_tokens() -> dict[str, str]:
    body = THEME.read_text()
    consts = {m.group(1): m.group(2).lower() for m in re.finditer(r'^const ([A-Z_0-9]+) = "(#[0-9a-fA-F]{6})";', body, re.M)}
    panel = {}
    m = re.search(r"export const inkPanel = \{(.*?)\} as const;", body, re.S)
    if m:
        panel = {
            k: (hexv.lower() if hexv else ident)
            for k, hexv, ident in re.findall(
                r'(\w+):\s*(?:"(#[0-9a-fA-F]{6,8})"|([A-Z_0-9]+))', m.group(1)
            )
        }
    return {"const": consts, "panel": panel}


def srgb(channel: float) -> float:
    return channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4


def luminance(hex6: str) -> float:
    hex6 = hex6.lstrip("#")
    r, g, b = (int(hex6[i : i + 2], 16) / 255 for i in (0, 2, 4))
    return 0.2126 * srgb(r) + 0.7152 * srgb(g) + 0.0722 * srgb(b)


def ratio(fg: str, bg: str) -> float:
    a, b = luminance(fg), luminance(bg)
    lighter, darker = max(a, b), min(a, b)
    return (lighter + 0.05) / (darker + 0.05)


def over(fg: str, alpha: float, bg: str) -> str:
    """Composite `fg` at `alpha` onto `bg` — the colour a browser actually paints."""
    f, b = fg.lstrip("#"), bg.lstrip("#")
    return "#" + "".join(
        f"{round(int(f[i:i+2], 16) * alpha + int(b[i:i+2], 16) * (1 - alpha)):02x}" for i in (0, 2, 4)
    )


def cmd_pair() -> int:
    """`pair <css-var> <ts-name>` — the two files declare the same colour.

    `<ts-name>` is either a palette constant (`INK`) or an explicit member of
    the dashboard's inverse block (`inkPanel.bg`).
    """
    css_var, ts_const = sys.argv[2], sys.argv[3]
    css = css_tokens()
    ts = ts_tokens()
    if css_var not in css:
        out(False, f"token parity {css_var}", "not declared in app/app.css @theme")
        return 1
    if ts_const.startswith("inkPanel."):
        key = ts_const.split(".", 1)[1]
        value = ts["panel"].get(key)
        where = f"inkPanel.{key}"
        # `bg: INK` is the good case — the rail names a palette constant rather
        # than retyping its hex, so resolve the identifier before comparing.
        if value is not None and not value.startswith("#"):
            where = f"inkPanel.{key} -> const {value}"
            value = ts["const"].get(value)
        if value is None:
            out(False, f"token parity {css_var}", f"inkPanel has no {key}")
            return 1
    else:
        wanted = TS_NAMES.get(css_var, ts_const)
        value = ts["const"].get(wanted)
        where = f"const {wanted}"
        if value is None:
            out(False, f"token parity {css_var}", f"no {wanted} in src/ui/theme.ts")
            return 1
    out(
        css[css_var] == value,
        f"design tokens agree: {css_var} == theme.ts {where}",
        f"app.css {css[css_var]} vs theme.ts {value}",
    )
    return 0


def cmd_theme_color() -> int:
    css = css_tokens()
    m = re.search(r'export const SITE_THEME_COLOR = "(#[0-9a-fA-F]{6})";', SEO.read_text())
    if not m:
        out(False, "theme-color matches the ink token", "SITE_THEME_COLOR not found")
        return 1
    out(
        m.group(1).lower() == css["--color-ink"],
        "theme-color matches the ink token",
        f"{m.group(1)} vs {css['--color-ink']}",
    )
    return 0


def cmd_css() -> int:
    path, names = pathlib.Path(sys.argv[2]), sys.argv[3:]
    if not path.exists():
        out(False, f"built CSS carries {', '.join(names)}", f"{path} does not exist — run npm run build")
        return 1
    body = path.read_text()
    css = css_tokens()
    for name in names:
        value = css.get(name)
        if value is None:
            out(False, f"built CSS carries {name}", "token is not declared in app/app.css")
            continue
        out(
            value in body,
            f"the built stylesheet carries {name} = {value}",
            "the token did not reach the bundle",
        )
    return 0


def cmd_contrast() -> int:
    fg, bg, label = sys.argv[2], sys.argv[3], sys.argv[4]
    css = css_tokens()
    fg_hex = css.get(fg, fg)
    bg_hex = css.get(bg, bg if bg.startswith("#") else css["--color-paper"])
    # An 8-digit hex is a Tailwind/Emotion alpha: composite it before measuring,
    # because the ratio of the *painted* colour is the only one a person sees.
    if len(fg_hex.lstrip("#")) == 8:
        raw = fg_hex.lstrip("#")
        fg_hex = over("#" + raw[:6], int(raw[6:], 16) / 255, bg_hex)
    value = ratio(fg_hex, bg_hex)
    out(
        value >= 4.5,
        f"AA contrast {label}: {value:.2f}:1",
        f"{fg_hex} on {bg_hex} is {value:.2f}:1, below the 4.5:1 AA threshold for text",
    )
    return 0


def cmd_panel() -> int:
    """The dashboard rail's soft text colours are alpha values over ink; check
    the composited result, and fail if `inkPanel` stops naming them."""
    css = css_tokens()
    ts = ts_tokens()
    ink = css["--color-ink"]
    for key in ("textSoft", "textFaint"):
        value = ts["panel"].get(key)
        if not value:
            out(False, f"inkPanel.{key} is declared", "missing from src/ui/theme.ts")
            continue
        raw = value.lstrip("#")
        if len(raw) != 8:
            painted = "#" + raw[:6]
        else:
            painted = over("#" + raw[:6], int(raw[6:], 16) / 255, ink)
        value_ratio = ratio(painted, ink)
        out(
            value_ratio >= 4.5,
            f"AA contrast on the dashboard rail: inkPanel.{key} = {value_ratio:.2f}:1",
            f"{painted} over {ink} is {value_ratio:.2f}:1",
        )
    return 0


def cmd_rail() -> int:
    """The browse rail's count for the category you are standing on must equal
    that page's own shelf count — read from one response, so a gate that mutates
    the database between two fetches cannot make this lie.

    `rail <html-file> <category-slug> <shelf-cap>`
    """
    path, slug, cap = pathlib.Path(sys.argv[2]), sys.argv[3], int(sys.argv[4])
    body = path.read_text()
    chips = re.findall(
        r'<a[^>]*aria-current="page"[^>]*href="/category/' + re.escape(slug) + r'"[^>]*>(.*?)</a>',
        body,
        re.S,
    )
    if not chips:
        out(False, f"the browse rail marks /category/{slug} as current", "no aria-current chip for it")
        return 1
    counts = []
    for chip in chips:
        text = " ".join(re.sub(r"<[^>]+>", " ", chip).split())
        found = re.findall(r"\d+", text)
        counts.append(int(found[-1]) if found else -1)
    # "12 products listed", "1 vehicle listed", "3 properties listed", "2 jobs
    # listed" — the noun follows the category's kind (src/modules/listings/kinds.ts).
    shelf = re.search(
        r"(\d+) (?:products?|items?|vehicles?|propert(?:y|ies)|services?|jobs?|listings?) (?:listed|available)",
        body,
    )
    if not shelf:
        out(False, f"the shelf on /category/{slug} reports its own count", "no 'N <noun> listed' copy")
        return 1
    shelf_count = int(shelf.group(1))
    if shelf_count < cap:
        ok = all(c == shelf_count for c in counts)
        detail = f"rail says {counts}, the shelf holds {shelf_count}"
        label = f"the rail's count for /category/{slug} equals the shelf it opens ({shelf_count})"
    else:
        ok = all(c >= cap for c in counts)
        detail = f"rail says {counts}, the shelf is capped at {cap}"
        label = f"the rail's count for /category/{slug} is the true total above the {cap}-item shelf cap"
    out(ok, label, detail)
    return 0


def cmd_stray() -> int:
    """Every colour literal in the MUI theme is either a named palette constant
    or a member of `inkPanel`. Anything else is a hex somebody pasted, and a
    pasted hex is a colour no gate, no doc and no future repaint can find."""
    body = THEME.read_text()
    code = re.sub(r"/\*.*?\*/", "", body, flags=re.S)
    code = re.sub(r"^\s*\*.*$", "", code, flags=re.M)
    code = re.sub(r"//.*$", "", code, flags=re.M)
    declared = set(re.findall(r'^const [A-Z_0-9]+ = "(#[0-9a-fA-F]{6,8})";', code, re.M))
    m = re.search(r"export const inkPanel = \{(.*?)\} as const;", code, re.S)
    panel = set(re.findall(r'"(#[0-9a-fA-F]{6,8})"', m.group(1))) if m else set()
    stray = sorted(set(re.findall(r"#[0-9a-fA-F]{6,8}", code)) - declared - panel)
    out(
        not stray,
        "every colour in the MUI theme is a named token",
        f"undeclared hex literals: {', '.join(stray)}",
    )
    return 0


def cmd_forbid() -> int:
    """`forbid <css-var>` — this token must not reach the MUI theme at all.

    Some colours are correct on the storefront and unusable as a MUI palette
    entry, because MUI paints white text on palette `main` values: white on raw
    amber is 1.9:1 and white on raw clay is 3.1:1. The dashboard uses the
    readable variants (`amberNote`, `clayDeep`) instead, and this asserts that
    the sticker colours stayed out.
    """
    css_var = sys.argv[2]
    css = css_tokens()
    if css_var not in css:
        out(False, f"{css_var} is kept out of the MUI theme", "token is not declared in app/app.css")
        return 1
    body = THEME.read_text()
    code = re.sub(r"/\*.*?\*/", "", body, flags=re.S)
    code = re.sub(r"^\s*\*.*$", "", code, flags=re.M)
    code = re.sub(r"//.*$", "", code, flags=re.M)
    found = css[css_var] in code
    out(
        not found,
        f"{css_var} is kept out of the MUI palette (white text could not read on it)",
        f"{css[css_var]} appears in src/ui/theme.ts",
    )
    return 0


def cmd_rail_total() -> int:
    """`rail-total <html-file>` — the browse rail's counts must add up to the
    inventory the page advertises.

    Both numbers come from ONE response: the sum of the counts inside
    `<nav aria-label="Browse categories">`, and the hero's "N items live right
    now". Scoping to the nav matters — the homepage renders a second row of
    category chips with the same counts, and summing both would double the rail
    and hide exactly the drift this is here to catch.
    """
    body = pathlib.Path(sys.argv[2]).read_text()
    # The homepage lays the market out by section (`Browse the market`): one
    # tile per group, each carrying its own live total as `data-count`. A tile
    # shows at most five category chips and folds the rest into "+N more", so
    # the chips cannot be summed — the group totals are the number to add up.
    # Older markup (a flat `Browse categories` rail of chips) is still accepted.
    start = body.find('<nav aria-label="Browse the market"')
    if start >= 0:
        nav = body[start : body.index("</nav>", start)]
        counts = [int(n) for n in re.findall(r'data-count="(\d+)"', nav)]
    else:
        start = body.find('<nav aria-label="Browse categories"')
        if start < 0:
            out(False, "the page renders a browse rail", "no nav[aria-label=Browse the market] (or Browse categories)")
            return 1
        nav = body[start : body.index("</nav>", start)]
        counts = [int(n) for n in re.findall(r'href="/category/[a-z0-9-]+"[^>]*>.*?<span[^>]*>(\d+)</span>', nav, re.S)]
    claim = re.search(r"([\d,]+) items live right now", body)
    if not counts:
        out(False, "the browse rail reports counts", "no section or category chip in the rail carries one")
        return 1
    if not claim:
        out(False, "the page states its live inventory", "no 'N items live right now' copy")
        return 1
    claimed = int(claim.group(1).replace(",", ""))
    total = sum(counts)
    out(
        total == claimed,
        f"the market sections add up to the advertised inventory ({counts} = {total}, the page claims {claimed})",
        f"the sections sum to {total} but the page advertises {claimed}",
    )
    return 0


def cmd_shelf() -> int:
    """`shelf <html-file> <cap>` — the number a page claims to hold must equal
    the number of listings it actually renders, unless the shelf is at its cap.

    Reads the claim out of the page's own "N live listings" copy and counts the
    product links, so neither side is typed into the gate.
    """
    path, cap = pathlib.Path(sys.argv[2]), int(sys.argv[3])
    body = path.read_text()
    claim = re.search(r"(\d[\d,]*)\s+live listings?", body)
    if not claim:
        out(False, "the shelf states how many live listings it holds", "no 'N live listings' copy")
        return 1
    claimed = int(claim.group(1).replace(",", ""))
    rendered = len(set(re.findall(r'href="(/product/[a-z0-9-]+)"', body)))
    if rendered < cap:
        out(
            claimed == rendered,
            f"the shelf's claim ({claimed} live listings) equals the listings it renders ({rendered})",
            f"claims {claimed}, renders {rendered}",
        )
    else:
        out(
            claimed >= rendered,
            f"the shelf's claim ({claimed}) covers the {rendered} listings it renders at its {cap}-item cap",
            f"claims {claimed}, renders {rendered}",
        )
    return 0


# The character a utility can start after, inside a JSX class string, and the
# state prefixes Tailwind puts in front of it. `hover:bg-clay` is a real surface
# a shopper can paint, so the sweep measures it — ignoring variant prefixes is
# how a 3.66:1 hover state survives a clean-looking base state.
EDGE = r"""(?:^|[\s"'`])"""
STATE = r"(?:(hover|focus|focus-visible|active):)?"
SURFACES = "paper|paper-dim|card|line|ink|ink-2|ink-muted|green|green-deep|green-soft|wa|live|clay|clay-deep|clay-soft|amber|amber-ink|amber-soft|amber-note"
BG_RE = re.compile(EDGE + STATE + r"bg-(" + SURFACES + r")(?![\w/-])")
FG_RE = re.compile(EDGE + STATE + r"text-(white|" + SURFACES + r"|wa-ink|clay-ink)(?:/(\d{1,3}))?(?![\w-])")
ALPHA_BG_RE = re.compile(EDGE + STATE + r"bg-[\w-]+/\d")
# WCAG 2.2 1.4.3 exempts inactive components. A disabled control should look
# unusable, so its faintness is the design, not the bug — but the exemption has
# to be visible in the sweep's output rather than silently widening it.
EXEMPT_RE = re.compile(r"cursor-not-allowed|pointer-events-none|aria-disabled|opacity-\d")


def cmd_sweep() -> int:
    """`sweep <dir>…` — every solid surface/text pair in the source is AA.

    Reads the class strings, resolves both halves through the `@theme` block and
    measures them. This is the sweep that catches `bg-clay text-white` (4.21:1)
    sitting in a component nobody restyled: a human reviewing a diff sees a
    colour name, this sees a ratio.

    Each *string literal* is judged on its own, and base state is kept apart
    from hover state. Joining a whole `cx(...)` call instead would pair the dark
    branch's background with the light branch's text and report a contrast bug
    that no browser ever paints.

    Literals whose surface carries an alpha (`bg-wa/12`) are skipped, not
    passed: the colour they paint depends on the ancestor underneath, which a
    class string cannot know. They are counted so the gap stays visible.
    """
    css = css_tokens()

    def token(name: str) -> str:
        return "#ffffff" if name == "white" else css[f"--color-{name}"]

    def find(pattern: re.Pattern[str], text: str, state: str | None) -> re.Match[str] | None:
        """The first match painted in `state` (None = the resting state)."""
        for m in pattern.finditer(text):
            if m.group(1) == state:
                return m
        return None

    failures: list[str] = []
    skipped_alpha = 0
    exempt = 0
    checked = 0
    literal = re.compile(r""""([^"\n]*)"|'([^'\n]*)'""")
    for arg in sys.argv[2:]:
        for path in sorted(pathlib.Path(arg).rglob("*.tsx")):
            for m in literal.finditer(path.read_text()):
                text = m.group(1) or m.group(2) or ""
                if "bg-" not in text and "text-" not in text:
                    continue
                if EXEMPT_RE.search(text):
                    exempt += 1
                    continue
                base_fg = find(FG_RE, text, None)
                for state in (None, "hover", "focus", "focus-visible", "active"):
                    bg_match = find(BG_RE, text, state)
                    # A variant usually repaints the surface and keeps the text,
                    # so the resting text colour is the fallback.
                    fg_match = find(FG_RE, text, state) or base_fg
                    if bg_match is None or fg_match is None:
                        continue
                    bg, (_, name, alpha) = bg_match.group(2), fg_match.groups()
                    if ALPHA_BG_RE.search(text):
                        skipped_alpha += 1
                        continue
                    bg_hex = token(bg)
                    fg_hex = token(name)
                    if alpha:
                        fg_hex = over(fg_hex, int(alpha) / 100, bg_hex)
                    value = ratio(fg_hex, bg_hex)
                    checked += 1
                    if value < 4.5:
                        # Name the variant on the side that actually carries it:
                        # a hover surface usually keeps the resting text colour.
                        fg_prefix = f"{fg_match.group(1)}:" if fg_match.group(1) else ""
                        bg_prefix = f"{state}:" if state else ""
                        failures.append(
                            f"{path.name}: {fg_prefix}text-{name}{('/' + alpha) if alpha else ''}"
                            f" on {bg_prefix}bg-{bg} = {value:.2f}:1"
                        )
    for line in sorted(set(failures)):
        out(False, f"AA sweep {line}", "below 4.5:1")
    out(
        not failures,
        f"every solid surface/text pair in the source is AA ({checked} pairs measured, "
        f"{skipped_alpha} alpha surfaces and {exempt} disabled controls left to a human)",
        f"{len(set(failures))} pairs below 4.5:1",
    )
    return 0


def cmd_over() -> int:
    """`over <fg> <percent> <bg> <over-bg> <label>` — an alpha surface, measured.

    A Tailwind opacity modifier paints a blend, and the blend is the only colour
    anybody sees. This composites it over the surface the element actually sits
    on and measures the result, which is what turns "5 alpha surfaces left to a
    human" into five assertions.
    """
    fg, percent, bg, under, label = sys.argv[2], int(sys.argv[3]), sys.argv[4], sys.argv[5], sys.argv[6]
    css = css_tokens()
    surface = over(css[fg], percent / 100, css[under])
    value = ratio(css[bg], surface)
    out(
        value >= 4.5,
        f"AA contrast {label}: {value:.2f}:1",
        f"{css[bg]} on {css[fg]} at {percent}% over {css[under]} ({surface}) is {value:.2f}:1",
    )
    return 0


def cmd_manifest() -> int:
    """`manifest <path>` — the installed app's chrome matches the tokens.

    `theme_color` paints the Android status bar and `background_color` the
    splash screen, so a stale hex there is the brand's own colours rendering
    from a file no repaint ever touched.
    """
    css = css_tokens()
    data = json.loads(pathlib.Path(sys.argv[2]).read_text())
    out(
        data.get("theme_color", "").lower() == css["--color-ink"],
        "the manifest's theme_color is the ink token",
        f"{data.get('theme_color')} vs {css['--color-ink']}",
    )
    out(
        data.get("background_color", "").lower() == css["--color-paper"],
        "the manifest's background_color is the paper token",
        f"{data.get('background_color')} vs {css['--color-paper']}",
    )
    out(
        data.get("short_name") == BRAND_NAME,
        "the manifest's short_name is the brand",
        f"{data.get('short_name')!r} vs {BRAND_NAME!r}",
    )
    return 0


def _png_wa_pixels(blob: bytes, wa: tuple[int, int, int]) -> int:
    """Count exact chat-hue pixels in a PNG, with nothing but the stdlib.

    Filters 0-4 are unrolled by hand; the brand rasters are 8-bit RGBA or RGB as
    Pillow writes them, and anything else raises so the mode fails loudly rather
    than reporting zero from a file it could not read.
    """
    import struct
    import zlib

    assert blob[:8] == b"\x89PNG\r\n\x1a\n", "not a PNG"
    pos = 8
    idat = b""
    width = height = bitdepth = colortype = None
    while pos < len(blob):
        (length,) = struct.unpack(">I", blob[pos : pos + 4])
        kind = blob[pos + 4 : pos + 8]
        data = blob[pos + 8 : pos + 8 + length]
        if kind == b"IHDR":
            width, height, bitdepth, colortype = struct.unpack(">IIBB", data[:10])
        elif kind == b"IDAT":
            idat += data
        pos += 12 + length
    if bitdepth != 8 or colortype not in (2, 6):
        raise SystemExit(f"assets: unsupported PNG (depth {bitdepth}, type {colortype})")
    channels = 4 if colortype == 6 else 3
    raw = zlib.decompress(idat)
    stride = width * channels
    out = bytearray()
    prev = bytearray(stride)
    i = 0
    for _ in range(height):
        f = raw[i]
        i += 1
        line = bytearray(raw[i : i + stride])
        i += stride
        if f == 1:
            for x in range(channels, stride):
                line[x] = (line[x] + line[x - channels]) & 255
        elif f == 2:
            for x in range(stride):
                line[x] = (line[x] + prev[x]) & 255
        elif f == 3:
            for x in range(stride):
                a = line[x - channels] if x >= channels else 0
                line[x] = (line[x] + (a + prev[x]) // 2) & 255
        elif f == 4:
            for x in range(stride):
                a = line[x - channels] if x >= channels else 0
                b = prev[x]
                c = prev[x - channels] if x >= channels else 0
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                pr = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                line[x] = (line[x] + pr) & 255
        elif f != 0:
            raise SystemExit(f"assets: bad filter {f}")
        out += line
        prev = line
    return sum(
        1
        for px in range(0, len(out), channels)
        if tuple(out[px : px + 3]) == wa
    )


def cmd_assets() -> None:
    """Scan every committed brand raster for the chat hue.

    The favicon set once carried wa-green (the bag handle), and before that the
    whole identity was a WhatsApp glyph — somebody else's trademark in our
    favicon, our manifest and our header. A raster cannot be checked for a glyph
    without a model, but it can be checked for a hue: if any brand asset paints
    #25d366 again, either the chat colour crept back into the identity or the old
    mark did. scripts/make-logo.py is the only thing allowed to write these
    files; this mode is why.
    """
    wa = (0x25, 0xD3, 0x66)
    # og-image.png is excluded on purpose: it is a social *card*, and a card may
    # carry the chat pill ("Chat to buy on WhatsApp") for the same reason a web
    # page may — it names the destination. The identity assets (favicon, manifest
    # icons, apple-touch) may not, and they are what this mode guards.
    files = sorted(f for f in (ROOT / "public").glob("*.png") if f.name != "og-image.png")
    if not files:
        raise SystemExit("assets: no PNGs in public/")
    total = sum(_png_wa_pixels(f.read_bytes(), wa) for f in files)
    print(f"assets wa_pixels {total} files {len(files)}")


def cmd_stitch() -> int:
    """Keep shared roles and actual text pairs in the first redesign slice aligned."""
    light = css_tokens()
    css = CSS.read_text()
    scope = re.search(r"\.market-color-mode\s*\{([^}]*)\}", css, re.S)
    if not scope:
        out(False, "Stitch dark-mode scope is present")
        return 0
    dark = light | dict(re.findall(r"(--color-[\w-]+):\s*(#[0-9a-fA-F]{6})", scope[1]))
    colors = ROOT / "android/app/src/main/java/ng/name/bizz/app/ui/theme/Color.kt"
    native = {
        name: "#" + value.lower()
        for name, value in re.findall(r"val (\w+) = Color\(0xFF([0-9A-Fa-f]{6})\)", colors.read_text())
    }
    for web, compose, palette in (
        ("paper", "BackgroundLight", light), ("ink", "OnSurfaceLight", light),
        ("green", "PrimaryLight", light), ("card", "SurfaceContainerLowestLight", light),
        ("paper", "BackgroundDark", dark), ("ink", "OnSurfaceDark", dark),
        ("green", "PrimaryDark", dark), ("green-soft", "PrimaryContainerDark", dark),
        ("card", "SurfaceContainerLowestDark", dark), ("wa", "WhatsAppGreen", light),
        ("wa-ink", "OnWhatsAppGreen", light),
    ):
        value = palette.get("--color-" + web)
        out(bool(value) and value == native.get(compose), f"Stitch web/Compose palette: {compose}")

    def check(palette: dict[str, str], fg: str, bg: str, label: str) -> None:
        if fg not in palette or bg not in palette:
            out(False, label, f"missing {fg} or {bg}")
            return
        result = ratio(palette[fg], palette[bg])
        out(result >= 4.5, label, f"{result:.2f}:1")

    for mode, palette in (("light", light), ("dark", dark)):
        for fg, bg in (("ink", "paper"), ("ink-2", "green-soft"), ("green", "green-soft"),
                       ("ink-muted", "card"), ("green", "card"), ("on-brand-accent", "brand-accent"),
                       ("on-primary", "green-deep"), ("paper", "clay-deep")):
            check(palette, "--color-" + fg, "--color-" + bg, f"Stitch web {mode}: {fg} on {bg}")
    for mode in ("Light", "Dark"):
        for fg, bg in (("OnPrimary", "Primary"), ("OnPrimaryContainer", "PrimaryContainer"),
                       ("OnSurface", "SurfaceContainerLowest"), ("OnSurfaceVariant", "SurfaceContainerLowest"),
                       ("Primary", "Background")):
            check(native, fg + mode, bg + mode, f"Stitch Compose {mode.lower()}: {fg} on {bg}")
    check(native, "OnWhatsAppGreen", "WhatsAppGreen", "Stitch Compose WhatsApp action")
    return 0


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    return {
        "pair": cmd_pair,
        "theme-color": cmd_theme_color,
        "stitch": cmd_stitch,
        "css": cmd_css,
        "contrast": cmd_contrast,
        "panel": cmd_panel,
        "rail": cmd_rail,
        "stray": cmd_stray,
        "forbid": cmd_forbid,
        "shelf": cmd_shelf,
        "rail-total": cmd_rail_total,
        "sweep": cmd_sweep,
        "manifest": cmd_manifest,
        "over": cmd_over,
        "assets": cmd_assets,
    }[sys.argv[1]]()


if __name__ == "__main__":
    sys.exit(main())
