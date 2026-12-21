import numpy as np, struct
rng=np.random.default_rng(222)
PER={ # ProTracker finetune-0 periods, octaves 1-3
 'C':[856,428,214],'C#':[808,404,202],'D':[762,381,190],'D#':[720,360,180],'E':[678,339,170],'F':[640,320,160],
 'F#':[604,302,151],'G':[570,285,143],'G#':[538,269,135],'A':[508,254,127],'A#':[480,240,120],'B':[453,226,113]}
def per(n,o): return PER[n][o-1]
# --- samples (signed 8-bit)
def s8(a): return np.clip(np.round(a*127),-128,127).astype(np.int8)
x=np.arange(32)/32
bass=s8(2*np.abs(2*((x+.25)%1)-1)-1)                       # triangle
x=np.arange(64)/64
pad=s8(.7*np.sin(2*np.pi*x)+.25*np.sin(4*np.pi*x+.6)+.12*np.sin(6*np.pi*x))
x=np.arange(32)/32
lead=s8(np.where(x<.28,.9,-.9)*.8)                          # narrow pulse
n=2400; k=np.arange(n)
kick=s8(np.sin(2*np.pi*(60*np.exp(-k/500)+35)*k/8287*8)*np.exp(-k/700)*1.0)  # thump (non-looped)
n=900; hat=s8(rng.uniform(-1,1,n)*np.exp(-np.arange(n)/120)*.8)
samples=[("bass",bass,64,True),("pad",pad,50,True),("lead",lead,40,True),("thump",kick,64,False),("tick",hat,40,False)]

def sample_header(name,data,vol,loop):
    L=len(data)//2
    return name.encode().ljust(22,b'\0')+struct.pack(">HBBHH",L,0,vol,0 if loop else 0,L if loop else 1)

# --- patterns: 64 rows x 4 ch, each cell = (sample,period,effect)
def new_pat(): return [[(0,0,0)]*4 for _ in range(64)]
def put(p,row,ch,smp,note=None,vol=None,speed=None):
    per_=per(*note) if note else 0
    eff=0
    if vol is not None: eff=0xC00|vol
    if speed is not None: eff=0xF00|speed
    p[row][ch]=(smp,per_,eff)
A,F,D,E=('A',1),('F',1),('D',1),('E',1)
def bassline(p,roots,ch=0,step=16):
    for i,(n,o) in enumerate(roots): put(p,i*step,ch,1,(n,o+0),vol=48)
def pat0():
    p=new_pat(); put(p,0,0,1,('A',1),vol=44,speed=7)
    put(p,0,1,2,('A',2),vol=24)
    put(p,32,1,2,('E',2),vol=22)
    for r in (16,48): put(p,r,3,5,('C',2),vol=14)
    return p
def pat1():
    p=new_pat(); bassline(p,[('A',1),('F',1),('D',1),('E',1)])
    chords=[('A',2),('F',2),('D',2),('E',2)]
    for i,c in enumerate(chords): put(p,i*16,1,2,c,vol=26)
    mel={4:('E',3),8:('C',3),24:('A',2),28:('C',3),40:('A',2),56:('G#',2),60:('B',2)}
    for r,nn in mel.items(): put(p,r,2,3,nn,vol=30)
    for r in range(0,64,8): put(p,r,3,5,('C',2),vol=18)
    return p
def pat2():
    p=new_pat(); bassline(p,[('A',1),('A',1),('F',1),('E',1)])
    for i,c in enumerate([('A',2),('A',2),('F',2),('E',2)]): put(p,i*16,1,2,c,vol=26)
    for r in (0,6,16,22,32,38,48,54): put(p,r,3,4,('C',2),vol=52)    # heartbeat
    mel={2:('A',3),10:('G',3),18:('F',3),26:('E',3),34:('D',3),42:('E',3),50:('F',3),58:('E',3)}
    for r,nn in mel.items(): put(p,r,2,3,nn,vol=28)
    return p
def pat3():
    p=new_pat(); put(p,0,0,1,('A',1),vol=40)
    put(p,0,1,2,('A',2),vol=20); put(p,0,2,3,('A',3),vol=24)
    put(p,16,2,3,('D#',3),vol=24)           # tritone against A
    put(p,32,1,2,('D#',2),vol=18)
    put(p,40,2,3,('A',3),vol=20)
    for r in (0,24,48): put(p,r,3,4,('C',2),vol=40)
    return p
pats=[pat0(),pat1(),pat2(),pat3()]
order=[0,1,0,2,1,2,3,3]
buf=bytearray()
buf+= b"222 - letter (1999)".ljust(20,b'\0')
for s in samples: buf+=sample_header(*s)
for _ in range(31-len(samples)): buf+=b'\0'*22+struct.pack(">HBBHH",0,0,0,0,1)
buf+=struct.pack("BB",len(order),127)
buf+=bytes(order+[0]*(128-len(order)))
buf+=b"M.K."
for p in pats:
    for row in p:
        for (smp,pr,eff) in row:
            b0=((smp&0xF0)|((pr>>8)&0x0F)); b1=pr&0xFF; b2=((smp&0x0F)<<4)|((eff>>8)&0x0F); b3=eff&0xFF
            buf+=bytes([b0,b1,b2,b3])
for _,data,_,_ in samples:
    d=data if len(data)%2==0 else np.append(data,0).astype(np.int8)
    buf+=d.tobytes()
open("assets/music/222.MOD","wb").write(buf); print(len(buf),"bytes")
