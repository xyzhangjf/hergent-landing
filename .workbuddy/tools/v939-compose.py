from PIL import Image, ImageDraw, ImageFont

FONT = "/System/Library/Fonts/Hiragino Sans GB.ttc"
def font(sz, idx=1):
    try: return ImageFont.truetype(FONT, sz, index=idx)
    except Exception: return ImageFont.load_default()

BASE = "/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/"
OUT = "/Users/zhangjunfeng/Documents/laozhangai-product/docs/design-review/2026-11-16-悬停整行同色条/27-选中行-斑马行与编辑态-已修复.png"
a = Image.open(BASE + "v939-view-crop.png").convert("RGB")
b = Image.open(BASE + "v939-rowsel-crop.png").convert("RGB")
W = 1600
def fit(im):
    h = int(im.height * W / im.width)
    return im.resize((W, h), Image.LANCZOS)
a, b = fit(a), fit(b)

PAD, TOP, CAP, GAP = 26, 98, 34, 18
H = TOP + CAP + a.height + GAP + CAP + b.height + 26
im = Image.new("RGB", (W + PAD * 2, H), "#ffffff")
d = ImageDraw.Draw(im)
d.text((PAD, 14), "选中行：斑马行与编辑态都不再掉色", font=font(28), fill="#1d1d1f")
d.text((PAD, 54), "均为鼠标移开后截图；整行同色、无竖条切断。", font=font(17), fill="#6a6a70")

def band(img, y, title, sub):
    d.text((PAD, y), title, font=font(20), fill="#0F766E")
    d.text((PAD + d.textlength(title, font=font(20)) + 16, y + 3), sub, font=font(16), fill="#6a6a70")
    im.paste(img, (PAD, y + CAP))
    d.rectangle([PAD - 5, y + CAP - 4, W + PAD + 5, y + CAP + img.height + 4], outline="#e3e3e6", width=1)

y = TOP
band(a, y, "① 查看态 · 斑马行（深色行）", "点选中、移开鼠标后仍是整行 #bad7d5")
y += CAP + a.height + GAP
band(b, y, "② 编辑态 · 勾选行", "勾行首复选框后整行同色，左侧保留 3px 品牌竖条")

im.save(OUT)
print(OUT, im.size)
