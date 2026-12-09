# Builds launcher icons from the AI artwork in assets-src/icon-ai.png:
#   - legacy square/round PNGs for every density
#   - adaptive layers (transparent card foreground, gradient background, monochrome)
#
#   D:\Downloads\ComfyUI_windows_portable\python_embeded\python.exe tools\icons\gen-appicon.py
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / "app" / "src" / "main" / "res"
SRC = ROOT / "assets-src"
AI = SRC / "icon-ai.png"

# Share of the 108dp adaptive layer occupied by the card (safe zone is 66/108 ≈ 0.61).
CARD_FIT = 0.45

ADAPTIVE_XML = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
"""


def load_art():
    img = Image.open(AI).convert("RGB")
    a = np.asarray(img).astype(np.float32)
    lum = a.mean(axis=2)
    mask = lum > 140.0
    mask = ndimage.binary_opening(mask, np.ones((5, 5), bool))
    mask = ndimage.binary_fill_holes(mask)
    labels, count = ndimage.label(mask)
    if count > 1:
        sizes = ndimage.sum(mask, labels, range(1, count + 1))
        mask = labels == (1 + int(np.argmax(sizes)))
    ys, xs = np.where(mask)
    box = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    alpha = ndimage.gaussian_filter(mask.astype(np.float32), 1.2)
    return img, a, lum, alpha, box


def background_master(size=1024):
    img = Image.open(AI).convert("RGB")
    a = np.asarray(img).astype(np.float32)
    lum = a.mean(axis=2)
    card = lum > 140.0
    card = ndimage.binary_dilation(card, iterations=40)
    bg_pixels = a[~card]
    top = bg_pixels[: len(bg_pixels) // 4].mean(axis=0)
    bottom = bg_pixels[-len(bg_pixels) // 4:].mean(axis=0)
    top = tuple(int(v) for v in top)
    bottom = tuple(int(v) for v in bottom)

    column = np.zeros((size, 3), dtype=np.float32)
    for i in range(3):
        column[:, i] = np.linspace(top[i], bottom[i], size)
    arr = np.repeat(column[:, None, :], size, axis=1)

    yy, xx = np.mgrid[0:size, 0:size]
    d = np.sqrt((xx - size * 0.5) ** 2 + (yy - size * 0.62) ** 2) / (size * 0.75)
    glow = np.clip(1.0 - d, 0, 1)[:, :, None] ** 2
    arr = arr + glow * np.array([70.0, 90.0, 150.0]) * 0.16
    arr = np.clip(arr, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB").convert("RGBA")


def foreground_master(size=1024):
    art, _, _, alpha, box = load_art()
    card = art.crop(box)
    card_alpha = Image.fromarray((alpha[box[1]:box[3], box[0]:box[2]] * 255).astype(np.uint8), "L")

    target = int(size * CARD_FIT)
    scale = target / max(card.width, card.height)
    w = max(1, round(card.width * scale))
    h = max(1, round(card.height * scale))
    card = card.resize((w, h), Image.LANCZOS)
    card_alpha = card_alpha.resize((w, h), Image.LANCZOS)

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(card, ((size - w) // 2, (size - h) // 2), card_alpha)
    return canvas


def monochrome_master(size=1024):
    art, a, lum, alpha, box = load_art()
    mask = alpha > 0.5
    glyph = (lum < 95.0) & mask
    glyph = ndimage.binary_opening(glyph, np.ones((4, 4), bool))
    glyph = ndimage.binary_dilation(glyph, iterations=2)

    rgb = art.crop(box)
    card_alpha = Image.fromarray((alpha[box[1]:box[3], box[0]:box[2]] * 255).astype(np.uint8), "L")
    glyph_alpha = Image.fromarray((glyph[box[1]:box[3], box[0]:box[2]] * 255).astype(np.uint8), "L")

    target = int(size * CARD_FIT)
    scale = target / max(rgb.width, rgb.height)
    w = max(1, round(rgb.width * scale))
    h = max(1, round(rgb.height * scale))
    card_alpha = card_alpha.resize((w, h), Image.LANCZOS)
    glyph_alpha = glyph_alpha.resize((w, h), Image.LANCZOS)

    solid = Image.new("L", (w, h), 255)
    solid.paste(0, (0, 0), glyph_alpha)
    # keep only the card silhouette
    solid = Image.composite(solid, Image.new("L", (w, h), 0), card_alpha)

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    white = Image.new("RGBA", (w, h), (255, 255, 255, 255))
    canvas.paste(white, ((size - w) // 2, (size - h) // 2), solid)
    return canvas


def legacy(size, round_icon=False):
    art = Image.open(AI).convert("RGB")
    img = art.resize((size, size), Image.LANCZOS).convert("RGBA")
    if round_icon:
        mask = Image.new("L", (size, size), 0)
        ImageDraw = __import__("PIL.ImageDraw", fromlist=["ImageDraw"]).Draw(mask)
        ImageDraw.ellipse((0, 0, size - 1, size - 1), fill=255)
        img.putalpha(mask)
    return img


def preview(fg_master, bg_master, size=640):
    fg = fg_master.resize((size, size), Image.LANCZOS)
    bg = bg_master.resize((size, size), Image.LANCZOS)
    canvas = Image.alpha_composite(bg, fg)
    diameter = int(size * 72 / 108)
    off = (size - diameter) // 2
    mask = Image.new("L", (size, size), 0)
    d = __import__("PIL.ImageDraw", fromlist=["ImageDraw"]).Draw(mask)
    d.ellipse((off, off, off + diameter, off + diameter), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(canvas, (0, 0), mask)
    return out


def save(img, folder, name):
    out = RES / folder
    out.mkdir(parents=True, exist_ok=True)
    img.save(out / name)


def main():
    if not AI.exists():
        raise SystemExit(f"missing artwork: {AI}")

    fg = foreground_master()
    bg = background_master()
    mono = monochrome_master()

    fg.save(SRC / "icon-adaptive-fg.png")
    bg.save(SRC / "icon-adaptive-bg.png")
    preview(fg, bg).save(SRC / "icon-preview.png")

    legacy(1024).save(SRC / "icon-legacy-preview.png")
    legacy(1024, round_icon=True).save(SRC / "icon-round-preview.png")

    legacy_sizes = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    for dpi, px in legacy_sizes.items():
        save(legacy(px), f"mipmap-{dpi}", "ic_launcher.png")
        save(legacy(px, True), f"mipmap-{dpi}", "ic_launcher_round.png")

    adaptive_sizes = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}
    for dpi, px in adaptive_sizes.items():
        save(fg.resize((px, px), Image.LANCZOS), f"mipmap-{dpi}", "ic_launcher_foreground.png")
        save(bg.resize((px, px), Image.LANCZOS), f"mipmap-{dpi}", "ic_launcher_background.png")
        save(mono.resize((px, px), Image.LANCZOS), f"mipmap-{dpi}", "ic_launcher_monochrome.png")

    anydpi = RES / "mipmap-anydpi-v26"
    anydpi.mkdir(parents=True, exist_ok=True)
    for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
        (anydpi / name).write_text(ADAPTIVE_XML, encoding="utf-8")

    print("icons written")


if __name__ == "__main__":
    main()
