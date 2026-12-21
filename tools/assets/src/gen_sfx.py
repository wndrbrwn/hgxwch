import numpy as np, wave
SR=44100; rng=np.random.default_rng(1999)
out="assets/sfx/"
def save(name,x,peak=0.8):
    x=x/ (np.max(np.abs(x))+1e-9)*peak
    with wave.open(out+name,"wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x*32767).astype(np.int16).tobytes())
def t(sec): return np.arange(int(SR*sec))/SR
def lp(x,k):  # simple one-pole low-pass
    a=np.exp(-2*np.pi*k/SR); y=np.zeros_like(x); s=0.0
    for i in range(len(x)):
        s=a*s+(1-a)*x[i]; y[i]=s
    return y
def hp(x,k): return x-lp(x,k)

# 1) fluorescent lamp: 120Hz hum + harmonics + irregular flicker dropouts, 8s loopable-ish
tt=t(8.0)
hum=sum(a*np.sin(2*np.pi*f*tt+rng.uniform(0,6)) for f,a in [(120,1),(240,.5),(360,.3),(600,.12),(1200,.05)])
flick=np.ones_like(tt)
for _ in range(9):
    s=int(rng.uniform(0.3,7.5)*SR); L=int(rng.uniform(.02,.12)*SR)
    flick[s:s+L]*=rng.uniform(0.0,0.4)
buzz=hp(rng.normal(0,1,len(tt)),2000)*0.05*(1+0.5*np.sin(2*np.pi*120*tt))
save("fluorescent_hum.wav",(hum*flick+buzz)*0.6)

# 2) tape hiss + wow/flutter rumble, 10s
tt=t(10.0)
hiss=hp(rng.normal(0,1,len(tt)),3000)
hiss=lp(hiss,9000)
rumble=np.sin(2*np.pi*(55+1.5*np.sin(2*np.pi*.4*tt))*tt)*0.15
drop=np.ones_like(tt)
for _ in range(5):
    s=int(rng.uniform(1,9)*SR); L=int(rng.uniform(.05,.25)*SR); drop[s:s+L]*=rng.uniform(.2,.6)
save("tape_hiss.wav",(hiss*0.5+rumble)*drop)

# 3) keyboard typing: 28 clicks with variable timing, mechanical-ish thock
def click(strong=1.0):
    n=int(.09*SR); x=rng.normal(0,1,n)*np.exp(-np.arange(n)/(.006*SR))
    body=np.sin(2*np.pi*rng.uniform(150,230)*np.arange(n)/SR)*np.exp(-np.arange(n)/(.02*SR))
    return (hp(x,1500)*.8+body*.9)*strong
y=np.zeros(int(SR*6.0)); p=0.15
for i in range(28):
    c=click(rng.uniform(.6,1)); s=int(p*SR); y[s:s+len(c)]+=c[:len(y)-s]
    p+=rng.choice([.09,.12,.15,.2,.35],p=[.2,.3,.25,.15,.1])
    if p>5.7: break
save("keyboard_typing.wav",y)

# 4) room tone: low rumble + faint refrigerator-ish tone + occasional creak, 12s
tt=t(12.0)
room=lp(rng.normal(0,1,len(tt)),220)*0.9+0.12*np.sin(2*np.pi*50*tt)
for _ in range(2):
    s=int(rng.uniform(2,10)*SR); L=int(.5*SR); fr=np.linspace(300,620,L)
    c=np.sin(2*np.pi*np.cumsum(fr)/SR)*np.hanning(L)*0.08; room[s:s+L]+=c
save("room_tone.wav",room)

# 5) PC-communication dial-up modem handshake (stylized, ~9s)
seg=[]
def tone(f,d,a=.5): tt=t(d); return a*np.sin(2*np.pi*f*tt)
def dtmf(lo,hi,d): tt=t(d); return .4*(np.sin(2*np.pi*lo*tt)+np.sin(2*np.pi*hi*tt))
seg.append(tone(350,.6,.3)+tone(440,.6,.3))                  # dial tone
for lo,hi in [(697,1209),(770,1336),(852,1477),(941,1209),(697,1336),(770,1209),(852,1336)]:
    seg.append(dtmf(lo,hi,.11)); seg.append(np.zeros(int(.07*SR)))
seg.append(np.zeros(int(.5*SR)))
seg.append(tone(2100,.8,.5))                                  # answer tone
seg.append(np.zeros(int(.2*SR)))
seg.append(tone(1300,.35,.4)+tone(1700,.35,.3))
# negotiation: chirps + noise
tt=t(3.2); f=1200+900*np.sin(2*np.pi*3*tt)*np.sin(2*np.pi*.5*tt)+300*rng.normal(0,.3,len(tt))
neg=.35*np.sin(2*np.pi*np.cumsum(f)/SR)+.25*lp(rng.normal(0,1,len(tt)),3500)
seg.append(neg*np.linspace(1,.8,len(tt)))
seg.append(.18*lp(rng.normal(0,1,int(.6*SR)),4000)*np.linspace(1,0,int(.6*SR)))
save("modem_connect.wav",np.concatenate(seg),0.7)

# 6) phone ring (Korean-style double ring), 4s
tt=t(4.0); ring=np.zeros_like(tt)
for s in (0.2,2.2):
    m=(tt>=s)&(tt<s+1.0)
    env=((tt[m]-s)%0.4<0.2).astype(float)
    ring[m]=(np.sin(2*np.pi*440*tt[m])+np.sin(2*np.pi*480*tt[m]))*env
save("phone_ring.wav",ring*0.5)
print("ok")
