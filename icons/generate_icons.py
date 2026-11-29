#!/usr/bin/env python3
"""PrintPack のアイコン (16/32/48/128) を再生成する。

デザイン: 青い角丸正方形に、白いプリンター (本体と紙)。
4倍解像度で描いてから縮小し、アンチエイリアスを効かせる。
使い方: python3 icons/generate_icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

BLUE = (37, 84, 200, 255)
WHITE = (255, 255, 255, 255)
DARK = (30, 58, 138, 255)
SS = 4  # supersampling


def draw(size: int) -> Image.Image:
    s = size * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 角丸の背景
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.18), fill=BLUE)
    # 上から出る紙
    px0, py0, px1, py1 = int(s * 0.30), int(s * 0.14), int(s * 0.70), int(s * 0.42)
    d.rectangle([px0, py0, px1, py1], fill=WHITE)
    lw = max(2, int(s * 0.03))
    for i, yy in enumerate((0.22, 0.30)):
        y = int(s * yy)
        d.line([(int(s * 0.37), y), (int(s * 0.63), y)], fill=DARK, width=lw)
    # プリンター本体
    bx0, by0, bx1, by1 = int(s * 0.18), int(s * 0.38), int(s * 0.82), int(s * 0.66)
    d.rounded_rectangle([bx0, by0, bx1, by1], radius=int(s * 0.05), fill=WHITE)
    # 下から出る印刷済みの紙
    qx0, qy0, qx1, qy1 = int(s * 0.30), int(s * 0.58), int(s * 0.70), int(s * 0.88)
    d.rectangle([qx0, qy0, qx1, qy1], fill=WHITE)
    for yy in (0.66, 0.74, 0.82):
        y = int(s * yy)
        d.line([(int(s * 0.37), y), (int(s * 0.63), y)], fill=DARK, width=lw)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    out = Path(__file__).resolve().parent
    for size in (16, 32, 48, 128):
        path = out / f"icon{size}.png"
        draw(size).save(path)
        print("wrote", path)


if __name__ == "__main__":
    main()
