from PIL import Image, ImageDraw, ImageFont

FONT = "/System/Library/Fonts/Hiragino Sans GB.ttc"
def font(sz, idx=1):
    try: return ImageFont.truetype(FONT, sz, index=idx)
    except Exception: return ImageFont.load_default()

BASE = "/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/"
OUT = "/Users/zhangjunfeng/Documents/laozhangai-product/docs/design-review/2026-11-16-悬停整行同色条/26-选中与悬浮-借鉴舟谱层级换我们色相.png"
CROP = (520, 675, 2460, 930)
SCALE = 0.85

la = Image.open(BASE + "v938-three-light.png").convert("RGB").crop(CROP)
da = Image.open(BASE + "v938-three-dark.png").convert("RGB").crop(CROP)
w, h = int(la.width * SCALE), int(la.height * SCALE)
la = la.resize((w, h), Image.LANCZOS)
da = da.resize((w, h), Image.LANCZOS)

PAD, TITLE, LEG, GAP, FOOT = 28, 108, 74, 56, 30
W = w + PAD * 2
H = TITLE + LEG + h + GAP + h + FOOT + 20
im = Image.new("RGB", (W, H), "#ffffff")
d = ImageDraw.Draw(im)

d.text((PAD, 14), "选中 / 悬浮：借鉴舟谱的层级，换成我们的青绿", font=font(28), fill="#1d1d1f")
d.text((PAD, 56), "舟谱：选中淡蓝差 17%，悬浮浅绿差 5% —— 选中明显重、悬浮轻，这个层级值得借鉴。", font=font(17), fill="#6a6a70")
d.text((PAD, 79), "蓝色不建议照搬：我们是青绿品牌，按钮 / 选中格 / 图表都青绿，再引一套蓝会让表格像两个系统拼的。", font=font(17), fill="#6a6a70")

# 图例
def swatch(x, y, color, label, textcolor="#1d1d1f"):
    d.rectangle([x, y, x + 34, y + 22], fill=color, outline="#c9c9cc")
    d.text((x + 42, y + 1), label, font=font(16), fill=textcolor)

y = TITLE - 8
swatch(PAD, y, "#ffffff", "普通行")
swatch(PAD + 200, y, "#d3e2df", "悬浮行 Δ34")
swatch(PAD + 400, y, "#bad7d5", "选中行 Δ49")
swatch(PAD + 620, y, "#afd1ce", "选中 + 悬停 Δ57")
swatch(PAD + 880, y, "#bfd4f3", "舟谱选中蓝（不采用）")
swatch(PAD + 1180, y, "#eaf5f1", "舟谱悬浮绿（参考）")

def band(img, y0, title, color):
    d.text((PAD, y0), title, font=font(19), fill=color)
    im.paste(img, (PAD, y0 + 28))
    d.rectangle([PAD - 6, y0 + 22, W - PAD + 6, y0 + 28 + h + 6], outline="#e3e3e6", width=1)

y = TITLE + LEG
band(la, y, "浅色：第 2 行选中（移开鼠标后仍整行同色） / 第 5 行悬浮", "#0F766E")
y += 28 + h + GAP
band(da, y, "深色：选中比悬停更亮，同样整行同色", "#0F766E")

im.save(OUT)
print(OUT, im.size)
