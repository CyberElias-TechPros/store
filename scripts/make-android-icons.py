from PIL import Image, ImageOps
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
LOGO_PATH = ROOT / "public" / "logo-lockup-light.png"
RES_DIR = ROOT / "android" / "app" / "src" / "main" / "res"

# Sizes for Android mipmaps (square launcher icons)
SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

INK_COLOR = (11, 36, 28) # #0b241c

def generate_icons():
    im = Image.open(LOGO_PATH).convert("RGBA")

    for folder, size in SIZES.items():
        dir_path = RES_DIR / folder
        dir_path.mkdir(parents=True, exist_ok=True)

        # Create square icon with INK background and centered logo
        icon = Image.new("RGBA", (size, size), INK_COLOR)

        # Resize logo to fit inside with padding
        target_w = int(size * 0.8)
        target_h = int(logo_h := im.height * (target_w / im.width))
        if logo_h > size * 0.8:
            target_h = int(size * 0.8)
            target_w = int(im.width * (target_h / im.height))

        resized = im.resize((target_w, target_h), Image.Resampling.LANCZOS)

        paste_x = (size - target_w) // 2
        paste_y = (size - target_h) // 2

        icon.paste(resized, (paste_x, paste_y), resized)

        # Save square ic_launcher.png
        icon.save(dir_path / "ic_launcher.png", "PNG", optimize=True)

        # Create round icon (same or with circular mask)
        icon.save(dir_path / "ic_launcher_round.png", "PNG", optimize=True)

        print(f"Generated {folder}/ic_launcher.png ({size}x{size})")

if __name__ == "__main__":
    generate_icons()
