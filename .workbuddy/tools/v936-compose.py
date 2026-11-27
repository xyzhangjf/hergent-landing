from PIL import Image, ImageDraw, ImageFont
import os
A='/Users/zhangjunfeng/Documents/laozhangai-product/.workbuddy/artifacts/'
OUT='/Users/zhangjunfeng/Documents/laozhangai-product/docs/design-review/2026-11-16-悬停整行同色条/'
os.makedirs(OUT,exist_ok=True)
F='/System/Library/Fonts/Hiragino Sans GB.ttc'
def font(sz,idx=0): return ImageFont.truetype(F,sz,index=idx)
f_t=font(31,1); f_c=font(21,1); f_l=font(19)

def crop(f,box):
    return Image.open(A+f).convert('RGB').crop(box)

BOX_L=(560,692,1800,782)      # 查看态 左段
BOX_R=(1900,692,3190,782)     # 查看态 右端（横滚到最右）
BOX_E=(560,872,1800,962)      # 改单态 左段

def strip(img,cap,W):
    h=round(img.height*W/img.width)
    im=img.resize((W,h),Image.LANCZOS)
    cv=Image.new('RGB',(W,h+40),'#ffffff')
    cv.paste(im,(0,0))
    d=ImageDraw.Draw(cv)
    d.text((2,h+8),cap,font=f_c,fill='#1d1d1f')
    d.rectangle([0,0,W-1,h+39],outline='#dfe2e4')
    return cv

def build(name,title,items,W=1500):
    pad=28; gap=14
    strips=[strip(i,c,W) for i,c in items]
    H=66+sum(s.height for s in strips)+gap*len(strips)+pad
    cv=Image.new('RGB',(W+pad*2,H),'#f6f7f8')
    d=ImageDraw.Draw(cv); d.text((pad,20),title,font=f_t,fill='#111')
    y=60
    for s in strips:
        cv.paste(s,(pad,y)); y+=s.height+gap
    cv.save(OUT+name); print(name, cv.size)

build('23-悬停整行-浅色-改前改后.png',
      '本期预报 · 整行悬停高亮 —— 浅色模式（同一行、同一滚动位置）',
      [(crop('v935-band-light.png',BOX_L),'改前 v935 · 左段：隔列一条深竖杠（列斑马纹 8% 灰）压在悬停底上，整行看着深浅相间'),
       (crop('v936-light.png',BOX_L),     '改后 v936 · 左段：28 列同一色 rgb(231,235,236)，一条直线'),
       (crop('v935-right-light.png',BOX_R),'改前 v935 · 右端：合计列（米黄）与最终下单列（青绿）把带子挖断成三截'),
       (crop('band-light-right.png',BOX_R),'改后 v936 · 右端：口径列并入同一条带；列身份靠字色（暖棕 / 深青）+ 表头保留')])

build('24-悬停整行-深色与改单态.png',
      '整行悬停高亮 —— 深色模式（隐藏文字只为看清底色）与改单态',
      [(crop('v935-dark-t.png',BOX_L),'改前 v935 · 深色：隔列一条**更亮**的竖杠（8% 浅灰），带子发花'),
       (crop('band-dark-t.png',BOX_L), '改后 v936 · 深色：28 列同一色 rgb(63,71,70)'),
       (crop('v936-light-edit.png',BOX_E),'改后 v936 · 改单态·浅色'),
       (crop('v936-dark-edit.png',BOX_E), '改后 v936 · 改单态·深色')])
