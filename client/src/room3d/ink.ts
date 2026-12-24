// 펜화 패스. 그림자를 어둡게 두는 대신 펜 빗금으로 메우고, 윤곽을 떨리는 잉크 선으로 긋는다.
// 빗금은 화면이 아니라 물건의 면에 붙어 있다(카메라가 움직여도 선이 흐르지 않는다). 멀면 성긴 단으로 바꿔 굵기가 일정하다.
// 스스로 빛나는 것(모니터, 형광등)에는 잉크를 묻히지 않는다. amount가 오르면 빗금이 밝은 곳까지 천천히 번진다.
// 부르는 쪽(engine.ts 마지막 패스)이 미리 선언하는 것: uDepth(깊이), uGeo(rgb 세상 법선*.5+.5, a 스스로 빛남), uPx(1/해상도), vec3 worldAt(vec2 uv).
// 깊이 6번, 법선 5번 읽는다.

/** 밤마다의 기본 잉크. 02:22에는 INK_222만큼 INK_RISE_SEC에 걸쳐 더해진다 (갑자기 바뀌지 않는다) */
export const INK_NIGHT: Readonly<Record<string, number>> = { n1: 0.3, n2: 0.42, n3: 0.55, n4: 0.7, n5: 0.62 };
export const INK_222 = 0.25;
export const INK_RISE_SEC = 24;

/** GLSL ES 3.00 조각. 부르는 쪽 셰이더의 함수 밖에 붙이고 `inkPass(색, 화면uv, amount)`를 부른다 */
export const INK_GLSL = `
#define PEN_MARK .47
float ih(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float in2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(ih(i),ih(i+vec2(1,0)),f.x),mix(ih(i+vec2(0,1)),ih(i+vec2(1,1)),f.x),f.y);}
// 한 방향 빗금. 손으로 그어서 휘고, 굵기가 다르고, 군데군데 끊긴다
float iStroke(vec2 p,float a,float w,float px){
  float c=cos(a),s=sin(a);vec2 q=vec2(c*p.x+s*p.y,-s*p.x+c*p.y);
  q.y+=(in2(q*vec2(.35,.5))-.5)*.9;
  float id=floor(q.y),f=abs(fract(q.y)-.5);
  float len=in2(vec2(q.x*.42+id*7.3,id*3.1));
  float ww=w*(.55+.9*in2(vec2(q.x*.8,id*1.7)))*smoothstep(.12,.42,len+w*.55);
  float aa=max(px,.02);
  return 1.-smoothstep(ww*.5-aa,ww*.5+aa,f);
}
float iHatch(vec2 p,float tone,float px){
  float k=0.;
  k=max(k,iStroke(p,.72,clamp((.62-tone)*1.25,0.,.62),px)*step(tone,.62));
  k=max(k,iStroke(p*1.07+3.7,-.62,clamp((.38-tone)*1.7,0.,.62),px)*step(tone,.38));
  k=max(k,iStroke(p*.94+9.1,1.52,clamp((.19-tone)*3.2,0.,.72),px)*step(tone,.19));
  return k;
}
vec3 inkPass(vec3 col,vec2 uv,float amount){
  vec4 nn=texture(uGeo,uv);
  float raw=texture(uDepth,uv).r;
  if(raw>=.99999)return col;
  vec3 n=normalize(nn.xyz*2.-1.);vec3 w=worldAt(uv);
  vec2 t=uPx;
  // 이 자리에서 화면 한 점이 덮는 길이(m) → 선 간격이 화면에서 늘 비슷하게
  float m=max(length(worldAt(uv+vec2(t.x,0.))-w),length(worldAt(uv+vec2(0.,t.y))-w));
  m=clamp(m,1e-4,.08);
  vec3 a=abs(n);
  vec2 p=a.y>a.x&&a.y>a.z?w.xz:a.x>a.z?w.zy:w.xy;
  float lum=dot(col,vec3(.3,.56,.14));
  float tone=pow(clamp(lum,0.,1.),.62)+.17-amount*.36;
  float lv=log2(m*3.7),lo=floor(lv),fr=smoothstep(.25,.75,fract(lv));
  float s0=exp2(-lo),s1=exp2(-lo-1.);
  float h=mix(iHatch(p*s0,tone,m*s0),iHatch(p*s1,tone,m*s1),fr);
  // 윤곽: 깊이가 꺾이거나 면이 꺾이는 곳. 자리마다 굵기가 다르다
  float wob=in2(uv/uPx*.045);
  vec2 e=t*(.55+1.05*wob);
  float d0=raw;
  float dx=texture(uDepth,uv+vec2(e.x,0.)).r+texture(uDepth,uv-vec2(e.x,0.)).r-2.*d0;
  float dy=texture(uDepth,uv+vec2(0.,e.y)).r+texture(uDepth,uv-vec2(0.,e.y)).r-2.*d0;
  float dl=1.-d0+1e-5;
  float ed=smoothstep(.035,.12,(abs(dx)+abs(dy))/dl);
  vec3 nx=texture(uGeo,uv+vec2(e.x,0.)).xyz-texture(uGeo,uv-vec2(e.x,0.)).xyz;
  vec3 ny=texture(uGeo,uv+vec2(0.,e.y)).xyz-texture(uGeo,uv-vec2(0.,e.y)).xyz;
  float en=smoothstep(.28,.6,length(nx)+length(ny))*.85;
  float edge=max(ed,en)*(.6+.4*wob);
  // 사람은 제 선이 이미 그어져 있다 (PEN_GLSL). 빗금은 빼고 윤곽만 굵게
  float drawn=1.-smoothstep(.012,.03,abs(nn.a-PEN_MARK));
  float glow=nn.a*(1.-drawn);h*=1.-drawn;edge=min(1.,edge*(1.+drawn*.5));
  // 빗금으로 옮긴 어둠만큼 바탕은 들어 올리고 색은 조금 가라앉힌다 (잉크가 그림자를 대신한다)
  vec3 grey=vec3(lum);
  vec3 base=mix(grey,col,.72);
  base=mix(base,base*.72+vec3(.052,.055,.062)+base*.55*(1.-lum),.55);
  vec3 inkc=vec3(.018,.016,.03);
  float k=max(h*.9,edge)*(1.-glow);
  return mix(mix(base,col,max(glow,drawn)),inkc,clamp(k,0.,.96));
}
`;

/**
 * 사람을 긋는 펜 (엔진의 첫 패스 안에서 부른다). 부드러운 명암은 찰흙처럼 보인다. 그래서 종이색과 먹, 두 가지로만 나누고
 * 그 사이는 몸을 감아 도는 가는 선의 굵기로 메운다. 머리카락은 먹칠이고, 빛은 결을 따라 가는 선으로만 남는다.
 * 부르는 쪽이 선언하는 것: vObj(물건 좌표), vUv, vMat, vDepth
 */
export const PEN_GLSL = `
#define PEN_MARK .47
float pn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  vec4 q=fract(sin(vec4(dot(i,vec2(12.99,78.23)),dot(i+vec2(1,0),vec2(12.99,78.23)),dot(i+vec2(0,1),vec2(12.99,78.23)),dot(i+vec2(1,1),vec2(12.99,78.23))))*43758.5);
  return mix(mix(q.x,q.y,f.x),mix(q.z,q.w,f.x),f.y);}
// 선 하나하나의 굵기가 w(0~1). 멀어지면 성긴 단으로 바꿔 화면에서 간격이 비슷하다
float pLines(float x,float along,float w){
  float px=max(fwidth(x),1e-5);
  float lv=log2(px*2.7),lo=floor(lv),fr=smoothstep(.35,.65,fract(lv));
  float r=0.;
  for(int i=0;i<2;i++){float s=exp2(-lo-float(i));float y=x*s;float id=floor(y);
    float ww=w*(.65+.7*pn(vec2(along*9.,id*1.7)));
    float a=px*s*.75;float k=1.-smoothstep(ww*.5-a,ww*.5+a,abs(fract(y)-.5));
    r+=k*(i==0?1.-fr:fr);}
  return r;
}
vec3 penPerson(vec3 paper,vec3 light,vec3 n,vec3 e){
  float lum=dot(light,vec3(.3,.56,.14));
  paper=mix(vec3(dot(paper,vec3(.3,.56,.14))),paper,.62); // 물 빠진 색
  float tone=lum/(lum+.42);
  float face=clamp(dot(n,e),0.,1.);
  float dark=dot(paper,vec3(.3,.56,.14));
  vec3 tint=mix(vec3(1.),light/max(lum,.001),.45);
  vec3 ink=vec3(.012,.011,.02);
  if(vMat.x<-1.5){
    // 머리: 결을 따라 난 가는 빛. 둥글게 도는 띠에서만 빛난다
    float a=vUv.x*46.+pn(vec2(vUv.x*30.,vUv.y*2.))*1.4;
    float strand=pn(vec2(vUv.x*150.,vUv.y*3.+floor(a)));
    float band=smoothstep(.45,.95,face)*(.35+.65*pn(vec2(vUv.x*14.,vUv.y*4.)));
    float shine=pLines(vUv.x*2.6,vUv.y,.34)*smoothstep(.42,.7,strand)*band;
    return ink+paper*tint*(.35+lum*1.1)*shine*1.5+paper*lum*.10;
  }
  // 몸을 감는 선: 높이를 따라 긋되 처지고 떨린다
  float sag=(pn(vObj.xz*13.+vObj.y*3.)-.5)*.02+(pn(vObj.xy*31.)-.5)*.006;
  float x=vObj.y+sag+(vObj.x+vObj.z)*.22;
  float shade=1.-smoothstep(.10,.52,tone*(.55+.45*face));
  float w=clamp(shade*.86+(1.-smoothstep(.12,.55,face))*.4,0.,.93);
  // 선은 한 번에 다 긋지 않는다. 빛 쪽으로 갈수록 자리마다 끊긴다
  float brk=pn(vec2(vObj.x*26.+vObj.z*19.,vObj.y*38.));
  w*=mix(smoothstep(.2,.55,brk+shade*.6),1.,shade*shade);
  float k=pLines(x,vUv.x,w*.82)*smoothstep(.04,.16,w);
  // 아주 어두운 데서는 엇갈려 한 번 더
  float w2=clamp((shade-.62)*1.8,0.,.7);
  k=max(k,pLines(vObj.y*.8-(vObj.x-vObj.z)*.75+sag,vUv.y,w2)*step(.05,w2));
  vec3 lit=paper*tint*(.16+lum*.95);
  // 질감에 먹으로 그은 주름은 빛과 상관없이 검다
  float crease=1.-smoothstep(.03,.07,dark);
  return mix(lit,ink,clamp(max(k,crease),0.,1.));
}
`;
