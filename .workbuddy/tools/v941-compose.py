from PIL import Image, ImageDraw, ImageFont

FONT = "/System/Library/Fonts/Hiragino Sans GB.ttc"
def font(sz, idx=1):
    try: return ImageFont.truetype(FONT, sz, index=idx)
    except Exception: return ImageFont.load_default()

BASE = "/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/"
OUT = "/Users/zhangjunfeng/Documents/laozhangai-product/docs/design-review/2026-11-16-悬停整行同色条/29-点格子与勾选同色.png"
# 表头 + 前 ~9 行，包含第 3 行（当前格整行亮）与第 6 行（勾选整行选中）
CROP = (400, 875, 2900, 1160)
SCALE = 0.82

la = Image.open(BASE + "v941-light.png").convert("RGB").crop(CROP)
da = Image.open(BASE + "v941-dark.png").convert("RGB").crop(CROP)
w, h = int(la.width * SCALE), int(la.height * SCALE)
la = la.resize((w, h), Image.LANCZOS)
da = da.resize((w, h), Image.LANCZOS)

PAD, TITLE, LEG, GAP, FOOT = 28, 112, 66, 62, 34
W = w + PAD * 2
H = TITLE + LEG + h + GAP + h + FOOT + 20
im = Image.new("RGB", (W, H), "#ffffff")
d = ImageDraw.Draw(im)

d.text((PAD, 14), "点格子与勾选：同一个色（用户拍板）", font=font(28), fill="#1d1d1f")
d.text((PAD, 56), "取消原独立档 --row-focus，直接复用 --row-selected —— 两处永远同步，以后改选中色不会漏掉点格子那一行。", font=font(17), fill="#6a6a70")
d.text((PAD, 80), "两处都在同一屏：第 3 行 = 点格子后的当前行；第 6 行 = 勾选的选中行（带行首竖条）。列指示仍只在表头。", font=font(17), fill="#6a6a70")

def swatch(x, y, color, label):
    d.rectangle([x, y, x + 34, y + 22], fill=color, outline="#c9c9cc")
    d.text((x + 42, y + 1), label, font=font(16), fill="#1d1d1f")

y = TITLE - 6
swatch(PAD, y, "#ffffff", "普通行")
swatch(PAD + 190, y, "#d3e2df", "悬浮 Δ34（最轻）")
swatch(PAD + 440, y, "#bad7d5", "点格子 = 勾选 Δ49（同一个色）")

def band(img, y0, title, note):
    d.text((PAD, y0), title, font=font(19), fill="#0F766E")
    d.text((PAD + 500, y0 + 3), note, font=font(15), fill="#6a6a70")
    im.paste(img, (PAD, y0 + 30))
    d.rectangle([PAD - 6, y0 + 24, W - PAD + 6, y0 + 30 + h + 6], outline="#e3e3e6", width=1)

y = TITLE + LEG
band(la, y, "浅色", "第 3 行点格 = 第 6 行勾选 = rgb(186,215,213)")
y += 30 + h + GAP
band(da, y, "深色", "第 3 行点格 = 第 6 行勾选 = rgb(66,96,95)")

im.save(OUT)
print(OUT, im.size)
