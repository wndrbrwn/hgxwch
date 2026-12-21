import numpy as np, cv2
from PIL import Image
rng = np.random.default_rng(1999)
W,H = 640,480
out = "assets/vhs/"

def save(a, name):
    Image.fromarray(a).save(out+name)

# 1) pure tape noise frames (static), 8 variants
for i in range(8):
    n = rng.normal(128, 55, (H,W)).astype(np.float32)
    # horizontal smear like analog noise
    n = cv2.GaussianBlur(n, (0,0), sigmaX=2.2, sigmaY=0.6)
    # rolling bands
    y = np.arange(H)[:,None]
    n += 18*np.sin(y/9.0 + i*1.7)
    # tracking tear near a random row
    r = rng.integers(60,H-60)
    for dy in range(-6,7):
        n[r+dy] = np.roll(n[r+dy], int(rng.integers(-60,60)))
    n = np.clip(n,0,255).astype(np.uint8)
    rgb = np.dstack([n,n,n]).astype(np.int16)
    # slight chroma offset
    rgb[...,0] = np.roll(rgb[...,0], 2, axis=1)
    rgb[...,2] = np.roll(rgb[...,2], -2, axis=1)
    save(np.clip(rgb,0,255).astype(np.uint8), f"noise_{i:02d}.png")

# 2) tracking-error frame: dark blue-ish base with bright distortion band at bottom
base = np.full((H,W,3), (12,14,30), np.uint8)
base = (base.astype(np.int16) + rng.normal(0,10,(H,W,1))).clip(0,255).astype(np.uint8)
y0 = 400
for y in range(y0,H):
    sh = int(rng.normal(0, 28)*((y-y0)/(H-y0)+0.3))
    base[y] = np.roll(base[y], sh, axis=0)
    base[y] = np.clip(base[y].astype(np.int16)+rng.integers(40,120), 0,255)
save(base, "tracking_error.png")

# 3) transparent overlay: scanlines + vignette (for CSS/canvas on top of any screen)
ov = np.zeros((H,W,4), np.uint8)
ov[::2,:,3] = 46          # dark scanlines
yy,xx = np.mgrid[0:H,0:W]
d = np.sqrt(((xx-W/2)/(W/2))**2+((yy-H/2)/(H/2))**2)
vig = np.clip((d-0.55)/0.8,0,1)**1.6*170
ov[...,3] = np.clip(ov[...,3].astype(np.float32)+vig,0,255).astype(np.uint8)
Image.fromarray(ov,"RGBA").save(out+"overlay_scanlines_vignette.png")

# 4) color-bleed lookup demo: a CRT-ish "blank" phosphor green PC-communication screen
scr = np.zeros((H,W,3), np.uint8)
scr[...] = (0,18,6)
glow = cv2.GaussianBlur(scr,(0,0),6)
save(np.clip(scr.astype(np.int16)+glow+rng.normal(0,3,(H,W,1)),0,255).astype(np.uint8),"crt_blank.png")

# 5) CSS overlay snippet
open(out+"vhs_overlay.css","w").write("""/* VHS degradation overlay: put <div class="vhs"></div> over any screen */
.vhs{position:absolute;inset:0;pointer-events:none;
  background:url(overlay_scanlines_vignette.png) center/100% 100%;
  mix-blend-mode:multiply;animation:vhs-jitter .18s steps(2) infinite}
.vhs::after{content:"";position:absolute;inset:0;
  background:url(noise_00.png) center/100% 100%;opacity:.07;
  animation:vhs-noise .4s steps(1) infinite}
@keyframes vhs-jitter{0%{transform:translateX(0)}50%{transform:translateX(.6px)}100%{transform:translateX(-.4px)}}
@keyframes vhs-noise{0%{background-image:url(noise_00.png)}12%{background-image:url(noise_01.png)}25%{background-image:url(noise_02.png)}37%{background-image:url(noise_03.png)}50%{background-image:url(noise_04.png)}62%{background-image:url(noise_05.png)}75%{background-image:url(noise_06.png)}87%{background-image:url(noise_07.png)}}
""")
print("ok")
