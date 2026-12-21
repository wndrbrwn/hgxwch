import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
rng = np.random.default_rng(7)
TITLE = "HGXWCH"      # <- 실제 제목으로 바꿔서 다시 실행
SUB   = "1999 / 행운의 편지"
CJK = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"
out = "assets/logo/"

def text_layer(size, txt, font_size, color, pos):
    im = Image.new("RGBA", size, (0,0,0,0))
    d = ImageDraw.Draw(im)
    f = ImageFont.truetype(CJK, font_size)
    d.text(pos, txt, font=f, fill=color)
    return np.array(im)

# ---- title logo 1280x480, transparent bg, chromatic split + glitch slices
W,H = 1280,480
def layer(color, dx):
    l = text_layer((W,H), TITLE, 230, color, (130+dx, 70))
    return l
r = layer((255,40,60,255), -6)
b = layer((40,120,255,255), 6)
w = layer((240,240,230,255), 0)
canvas = np.zeros((H,W,4), np.float32)
def over(dst, src):
    a = src[...,3:4]/255.0
    dst[...,:3] = dst[...,:3]*(1-a) + src[...,:3]*a
    dst[...,3:4] = np.clip(dst[...,3:4] + src[...,3:4],0,255)
for L in (r,b,w): over(canvas, L.astype(np.float32))
logo = canvas.astype(np.uint8)
# glitch row shifts
for _ in range(5):
    y = int(rng.integers(90,290)); h = int(rng.integers(3,8)); s = int(rng.integers(-18,18))
    logo[y:y+h] = np.roll(logo[y:y+h], s, axis=1)
# sub title
sub = text_layer((W,H), SUB, 56, (230,230,220,255), (136, 340))
a = sub[...,3:4]/255.0
logo[...,:3] = (logo[...,:3]*(1-a)+sub[...,:3]*a).astype(np.uint8)
logo[...,3] = np.maximum(logo[...,3], sub[...,3])
Image.fromarray(logo,"RGBA").save(out+"title_logo.png")

# ---- VHS tape label 1000x320 (white label, red stripe, worn)
LW,LH = 1000,320
lab = Image.new("RGB",(LW,LH),(226,222,208))
d = ImageDraw.Draw(lab)
d.rectangle([0,0,LW,48],fill=(160,28,34))
f1 = ImageFont.truetype(CJK,30); f2 = ImageFont.truetype(CJK,64); f3 = ImageFont.truetype(CJK,34)
d.text((24,6),"VHS  HiFi  T-120",font=f1,fill=(240,230,220))
d.text((LW-250,6),"1999.12.31",font=f1,fill=(240,230,220))
for y in (136,206,276): d.line([(24,y),(LW-24,y)],fill=(150,150,170),width=2)
d.text((36,56),"222",font=f2,fill=(20,20,60))
d.text((36,148),"녹화 금지 / 돌려보지 말 것",font=f3,fill=(30,30,80))
d.text((36,218),"NO.  ___  /  ___",font=f3,fill=(30,30,80))
lab = np.array(lab).astype(np.float32)
# paper grain, stains, edge wear
lab += rng.normal(0,6,(LH,LW,1))
yy,xx = np.mgrid[0:LH,0:LW]
for _ in range(6):
    cx,cy,rad = rng.integers(0,LW),rng.integers(0,LH),rng.integers(40,120)
    m = np.exp(-(((xx-cx)**2+(yy-cy)**2)/(2*rad**2)))
    lab *= (1-0.18*m[...,None]*np.array([0.2,0.35,0.6]))
Image.fromarray(np.clip(lab,0,255).astype(np.uint8)).save(out+"tape_label.png")

# ---- simple SVG logo (vector, font-dependent)
open(out+"title_logo.svg","w").write(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 480">
<g font-family="'Noto Sans CJK KR','Malgun Gothic',sans-serif" font-weight="700">
<text x="124" y="270" font-size="230" fill="#ff283c">{TITLE}</text>
<text x="136" y="270" font-size="230" fill="#2878ff">{TITLE}</text>
<text x="130" y="270" font-size="230" fill="#f0f0e6">{TITLE}</text>
<text x="136" y="390" font-size="56" fill="#e6e6dc">{SUB}</text></g></svg>''')
print("ok")
