#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Hergent 品牌图标统一重渲 —— v801 沉稳青绿满底版
主色令牌 #0F766E 满底 + 白色 H 标记。
H 几何直接复刻「之前的真实品牌图标」（从备份 icon.png 实测）：横杠两头突出竖线外侧各 50px。
1024 坐标系（x0,y0,x1,y1,r）：
  左竖: 260,176,359,847  r49  (宽99)
  右竖: 664,176,763,847  r49  (宽99)
  横杠: 210,468,813,555  r43  (宽603, 厚87, 左右各超出竖线50)
背景: 1024x1024 圆角矩形 rx=224 填 #0F766E
生成: 桌面 App(png/icns/ico) + 小程序 Logo 全尺寸 + 移动端/PWA 图标。

版本：v800 曾是 #0e7490 深青蓝；v801 用户实看整套界面后定回青绿 #0F766E，
      H 几何与圆角一律不动，只换底色。master 另存 v9 便于与 v8 对照 / 回滚。
"""
import os
from PIL import Image, ImageDraw

ROOT = "/Users/zhangjunfeng/Documents/laozhangai-product"
TEAL = (15, 118, 110)      # #0F766E 品牌主色（v801 精确）
WHITE = (255, 255, 255)
S = 1024
R_BG = 224
BARS = [
    (260, 176, 359, 847, 49),  # 左竖  (宽99, 圆头)
    (664, 176, 763, 847, 49),  # 右竖  (宽99, 圆头)
    (210, 468, 813, 555, 43),  # 横杠  (宽603 厚87, 左右各突出竖线50px)
]


def make_master():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, S, S], radius=R_BG, fill=TEAL)
    for (x0, y0, x1, y1, r) in BARS:
        d.rounded_rectangle([x0, y0, x1, y1], radius=r, fill=WHITE)
    return img


def save_png(img, path, size):
    if size == S:
        out = img
    else:
        out = img.resize((size, size), Image.LANCZOS)
    out.save(path, "PNG")
    return path


def build_icns(master, iconset_dir, out_path):
    # 标准 Apple iconset 命名（含 @2x 与同名尺寸）
    mapping = [
        (16, "icon_16x16.png"),
        (32, "icon_16x16@2x.png"),
        (32, "icon_32x32.png"),
        (64, "icon_32x32@2x.png"),
        (128, "icon_128x128.png"),
        (256, "icon_128x128@2x.png"),
        (256, "icon_256x256.png"),
        (512, "icon_256x256@2x.png"),
        (512, "icon_512x512.png"),
        (1024, "icon_512x512@2x.png"),
    ]
    os.makedirs(iconset_dir, exist_ok=True)
    for size, name in mapping:
        save_png(master, os.path.join(iconset_dir, name), size)
    os.system(f'iconutil -c icns "{iconset_dir}" -o "{out_path}"')
    return out_path


def build_ico(master, out_path, sizes=(16, 32, 48, 64, 128, 256, 512)):
    imgs = [master.resize((s, s), Image.LANCZOS) for s in sizes]
    imgs[0].save(out_path, "ICO", sizes=[(s, s) for s in sizes])
    return out_path


def main():
    master = make_master()
    master_path = os.path.join(ROOT, ".workbuddy/artifacts/icon-v9-jade-master-1024.png")
    os.makedirs(os.path.dirname(master_path), exist_ok=True)
    master.save(master_path, "PNG")
    print("master:", master_path)

    # ---- 桌面 App ----
    d = os.path.join(ROOT, "desktop-app")
    save_png(master, os.path.join(d, "icon.png"), S)
    save_png(master, os.path.join(d, "icon-1024.png"), S)
    save_png(master, os.path.join(d, "icon-256.png"), 256)
    build_ico(master, os.path.join(d, "icon.ico"))
    iconset = os.path.join(ROOT, ".workbuddy/artifacts/jade-iconset.iconset")
    build_icns(master, iconset, os.path.join(d, "icon.icns"))
    print("desktop done")

    # ---- 小程序 Logo ----
    m = os.path.join(ROOT, "forecast-order-miniprogram-20260812T023419087Z/小程序品牌图标")
    for s in (81, 108, 144, 256, 512, 1024):
        save_png(master, os.path.join(m, f"logo-{s}.png"), s)
    print("miniprogram done")

    # ---- 移动端 / PWA ----
    mob = os.path.join(ROOT, "hergent_mobile/web/icons")
    save_png(master, os.path.join(mob, "Icon-192.png"), 192)
    save_png(master, os.path.join(mob, "Icon-512.png"), 512)
    save_png(master, os.path.join(mob, "Icon-maskable-192.png"), 192)
    save_png(master, os.path.join(mob, "Icon-maskable-512.png"), 512)
    save_png(master, os.path.join(ROOT, "hergent_mobile/web/favicon.png"), 64)
    print("mobile done")

    # ---- 像素自检 ----
    px = master.load()
    corner = px[40, 40]   # 角内（圆角内应仍是底色）
    bg = px[512, 60]      # 顶部中央（满底）
    center = px[512, 490]  # H 横杠中心（白）
    print(f"自检 corner={corner}  bg-top={bg}  H-center={center}")


if __name__ == "__main__":
    main()
