# Prepares the in-app illustration (empty state / about) from the AI artwork:
# crops the rounded dark tile, applies a rounded alpha mask, exports 512px wide.
#
#   D:\Downloads\ComfyUI_windows_portable\python_embeded\python.exe tools\icons\gen-illustration.py
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "assets-src" / "empty-state-ai.png"
OUT = ROOT / "app" / "src" / "main" / "res" / "drawable-nodpi" / "empty_state.png"
PREVIEW_LIGHT = ROOT / "assets-src" / "empty-state-light.png"
PREVIEW_DARK = ROOT / "assets-src" / "empty-state-dark.png"


def find_tile(img, threshold=12.0):
    a = np.asarray(img.convert("RGB")).astype(np.float32)
    h, w, _ = a.shape
    s = min(h, w) // 30
    corners = np.concatenate(
        [a[:s, :s].reshape(-1, 3), a[:s, -s:].reshape(-1, 3), a[-s:, :s].reshape(-1, 3), a[-s:, -s:].reshape(-1, 3)]
    )
    bg = np.median(corners, axis=0)
    dist = np.sqrt(((a - bg) ** 2).sum(axis=2))
    mask = dist > threshold
    ys, xs = np.where(mask)
    pad = int(min(w, h) * 0.004)
    return (
        max(0, int(xs.min()) - pad),
        max(0, int(ys.min()) - pad),
        min(w, int(xs.max()) + pad),
        min(h, int(ys.max()) + pad),
    )


def rounded_mask(size, radius_ratio=0.14):
    mask = Image.new("L", size, 0)
    draw = ImageDraw.Draw(mask)
    radius = int(size[0] * radius_ratio)
    draw.rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return mask.filter(ImageFilter.GaussianBlur(1.0))


def main():
    if not SRC.exists():
        raise SystemExit(f"missing artwork: {SRC}")

    img = Image.open(SRC).convert("RGB")
    box = find_tile(img)
    tile = img.crop(box)

    width = 512
    height = round(tile.height * width / tile.width)
    tile = tile.resize((width, height), Image.LANCZOS)
    tile.putalpha(rounded_mask(tile.size))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    tile.save(OUT, optimize=True)

    for bg_color, path in (((247, 248, 250, 255), PREVIEW_LIGHT), ((18, 18, 22, 255), PREVIEW_DARK)):
        canvas = Image.new("RGBA", (width + 128, height + 128), bg_color)
        canvas.alpha_composite(tile, (64, 64))
        canvas.convert("RGB").save(path, optimize=True)

    print("illustration written:", OUT, tile.size, "tile box:", box)


if __name__ == "__main__":
    main()