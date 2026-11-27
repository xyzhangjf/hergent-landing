from PIL import Image, ImageDraw, ImageFont

FONT = "/System/Library/Fonts/Hiragino Sans GB.ttc"
def font(sz, idx=1):
    try: return ImageFont.truetype(FONT, sz, index=idx)
    except Exception: return ImageFont.load_default()

A = "/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v936-light.png"
B = "/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/v937-light.png"
OUT = "/Users/zhangjunfeng/Documents/laozhangai-product/docs/design-review/2026-11-16-悬停整行同色条/25-悬停强度-改前改后.png"

CROP = (560, 660, 2460, 850)   # 2x 设备像素
SCALE = 0.86

ia, ib = Image.open(A).convert("RGB"), Image.open(B).convert("RGB")
ca, cb = ia.crop(CROP), ib.crop(CROP)
w = int(ca.width * SCALE); h = int(ca.height * SCALE)
ca = ca.resize((w, h), Image.LANCZOS)
cb = cb.resize((w, h), Image.LANCZOS)

PAD = 26
BAR = 62          # 每段标题条高
TOP = 108          # 总标题
W = w + PAD * 2
H = TOP + (BAR + h) * 2 + PAD * 2 + 10

im = Image.new("RGB", (W, H), "#ffffff")
d = ImageDraw.Draw(im)

d.text((PAD, 16), "悬停整行高亮：强度不够 → 加深一档", font=font(28), fill="#1d1d1f")
d.text((PAD, 62), "同一行、同一位置；上=改前 下=改后", font=font(18), fill="#6a6a70")

def block(img, y0, title, sub, accent):
    d.rectangle([PAD - 8, y0 - 6, W - PAD + 8, y0 + BAR + h + 6], outline="#e3e3e6", width=1)
    d.rectangle([PAD - 8, y0 - 6, PAD - 8 + 5, y0 + BAR + h + 6], fill=accent)
    d.text((PAD + 12, y0 + 2), title, font=font(23), fill="#1d1d1f")
    d.text((PAD + 12 + d.textlength(title, font=font(23)) + 18, y0 + 7), sub, font=font(18), fill=accent)
    im.paste(img, (PAD, y0 + BAR))

y = TOP
block(ca, y, "改前 #e7ebec", "对白行差 24（9.4%），对斑马行只差 14（5.7%）—— 扫两眼就适应，像“没有”", "#b0392e")
y += BAR + h + 18
block(cb, y, "改后 #d9e0e1", "对白行差 33（12.9%），对斑马行差 23（9.4%）；行内次要数字同时提亮", "#0F766E")

im.save(OUT)
print(OUT, im.size)
