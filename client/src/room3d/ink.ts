// 펜화 패스. 그림자를 어둡게 두는 대신 펜 빗금으로 메우고, 윤곽을 떨리는 잉크 선으로 긋는다.
// 빗금은 화면이 아니라 물건의 면에 붙어 있다(카메라가 움직여도 선이 흐르지 않는다). 멀면 성긴 단으로 바꿔 굵기가 일정하다.
// 스스로 빛나는 것(모니터, 형광등)에는 잉크를 묻히지 않는다. amount가 오르면 빗금이 밝은 곳까지 천천히 번진다.
// 필요한 텍스처: uColor(빛까지 계산한 색), uDepth(깊이), uNormal(rgb 세상 법선*.5+.5, a 스스로 빛남). 행렬 uInvVP(화면 → 세상).

/** 밤마다의 기본 잉크. 02:22에는 INK_222만큼 INK_RISE_SEC에 걸쳐 더해진다 (갑자기 바뀌지 않는다) */
export const INK_NIGHT: Readonly<Record<string, number>> = { n1: 0.3, n2: 0.42, n3: 0.55, n4: 0.7, n5: 0.62 };
export const INK_222 = 0.25;
export const INK_RISE_SEC = 24;

/** GLSL ES 3.00 조각. 부르는 쪽 셰이더의 함수 밖에 붙이고 `inkPass(색, 화면uv, amount)`를 부른다 */
export const INK_GLSL = `
uniform sampler2D uDepth;uniform sampler2D uNormal;uniform mat4 uInvVP;uniform vec2 uInkRes;
float ih(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float in2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(ih(i),ih(i+vec2(1,0)),f.x),mix(ih(i+vec2(0,1)),ih(i+vec2(1,1)),f.x),f.y);}
vec3 iWorld(vec2 uv){float d=texture(uDepth,uv).r;vec4 p=uInvVP*vec4(vec3(uv,d)*2.-1.,1.);return p.xyz/p.w;}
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
  vec4 nn=texture(uNormal,uv);
  float raw=texture(uDepth,uv).r;
  if(raw>=.99999)return col;
  vec3 n=normalize(nn.xyz*2.-1.);vec3 w=iWorld(uv);
  vec2 t=1./uInkRes;
  // 이 자리에서 화면 한 점이 덮는 길이(m) → 선 간격이 화면에서 늘 비슷하게
  float m=max(length(iWorld(uv+vec2(t.x,0.))-w),length(iWorld(uv+vec2(0.,t.y))-w));
  m=clamp(m,1e-4,.08);
  vec3 a=abs(n);
  vec2 p=a.y>a.x&&a.y>a.z?w.xz:a.x>a.z?w.zy:w.xy;
  float lum=dot(col,vec3(.3,.56,.14));
  float tone=pow(clamp(lum,0.,1.),.62)+.17-amount*.36;
  float lv=log2(m*3.7),lo=floor(lv),fr=smoothstep(.25,.75,fract(lv));
  float s0=exp2(-lo),s1=exp2(-lo-1.);
  float h=mix(iHatch(p*s0,tone,m*s0),iHatch(p*s1,tone,m*s1),fr);
  // 윤곽: 깊이가 꺾이거나 면이 꺾이는 곳. 자리마다 굵기가 다르다
  float wob=in2(uv*uInkRes*.045);
  vec2 e=t*(.55+1.05*wob);
  float d0=raw;
  float dx=texture(uDepth,uv+vec2(e.x,0.)).r+texture(uDepth,uv-vec2(e.x,0.)).r-2.*d0;
  float dy=texture(uDepth,uv+vec2(0.,e.y)).r+texture(uDepth,uv-vec2(0.,e.y)).r-2.*d0;
  float dl=1.-d0+1e-5;
  float ed=smoothstep(.035,.12,(abs(dx)+abs(dy))/dl);
  vec3 nx=texture(uNormal,uv+vec2(e.x,0.)).xyz-texture(uNormal,uv-vec2(e.x,0.)).xyz;
  vec3 ny=texture(uNormal,uv+vec2(0.,e.y)).xyz-texture(uNormal,uv-vec2(0.,e.y)).xyz;
  float en=smoothstep(.28,.6,length(nx)+length(ny))*.85;
  float edge=max(ed,en)*(.6+.4*wob);
  float glow=nn.a;
  // 빗금으로 옮긴 어둠만큼 바탕은 들어 올리고 색은 조금 가라앉힌다 (잉크가 그림자를 대신한다)
  vec3 grey=vec3(lum);
  vec3 base=mix(grey,col,.72);
  base=mix(base,base*.72+vec3(.052,.055,.062)+base*.55*(1.-lum),.55);
  vec3 inkc=vec3(.018,.016,.03);
  float k=max(h*.9,edge)*(1.-glow);
  return mix(mix(base,col,glow),inkc,clamp(k,0.,.96));
}
`;
