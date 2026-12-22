// 펜화 패스 시험대: vite(5191)를 띄운 채 `node scripts/ink_bench.mjs out.png`. 엔진과 따로 장면을 그려 room3d/ink.ts만 본다.

import { chromium } from "@playwright/test";
const b=await chromium.launch({args:["--use-gl=swiftshader","--enable-unsafe-swiftshader"]}); const p=await b.newPage({viewport:{width:1940,height:1640}});
p.on("pageerror",e=>console.log("ERR",e.message)); p.on("console",m=>{if(!/Driver/.test(m.text())&&m.type()!="debug")console.log(m.text())});
await p.goto("http://localhost:5191/"); await p.waitForTimeout(800);
await p.evaluate(async ()=>{
  const E=await import("/src/room3d/engine.ts"); const {INK_GLSL}=await import("/src/room3d/ink.ts?"+Date.now()); const {pcbang,SHOTS}=await import("/src/scenes/pcbang.ts"); const {alley}=await import("/src/scenes/alley.ts"); const {brotherRoom}=await import("/src/scenes/brotherRoom.ts"); const {roomCam}=await import("/src/fx/RoomScene.tsx");
  await document.fonts.load('16px "NeoDunggeunmo"',"가");
  document.body.innerHTML='<div id=g style="position:fixed;inset:0;display:grid;grid-template-columns:repeat(2,960px);gap:4px;background:#222;z-index:99"></div>';
  const W=960,H=540;
  const inv=m=>{const M=new DOMMatrix(Array.from(m)).inverse();return new Float32Array(M.toFloat32Array());};
  const VS=`#version 300 es
in vec3 aPos;in vec3 aNrm;in vec2 aUv;in vec4 aTile;in vec4 aCol;uniform mat4 uVP,uModel;out vec3 vW,vN;out vec2 vUv;flat out vec4 vT;out vec4 vC;
void main(){vec4 w=uModel*vec4(aPos,1.);vW=w.xyz;vN=(uModel*vec4(aNrm,0.)).xyz;vUv=aUv;vT=aTile;vC=aCol;gl_Position=uVP*w;}`;
  const FS=`#version 300 es
precision highp float;in vec3 vW,vN;in vec2 vUv;flat in vec4 vT;in vec4 vC;uniform sampler2D uTex;uniform vec3 uAmb,uGlow,uFog;uniform vec2 uFr;uniform vec3 uLp[5],uLc[5];uniform float uLr[5];uniform vec3 uEye;
layout(location=0) out vec4 oC;layout(location=1) out vec4 oN;
void main(){vec4 t=texture(uTex,vT.xy+fract(vUv)*vT.zw);if(t.a<.5)discard;vec3 n=normalize(vN);vec3 l=uAmb;for(int i=0;i<5;i++){vec3 d=uLp[i]-vW;float r=length(d),k=r/uLr[i];l+=uLc[i]*(.12+.88*max(0.,dot(n,d/max(r,.01))))/(1.+3.*k*k);}
vec3 c=t.rgb*vC.rgb*mix(l,uGlow,vC.a);c=mix(c,uFog,clamp((length(uEye-vW)-uFr.x)/(uFr.y-uFr.x),0.,1.));oC=vec4(c,1.);oN=vec4(n*.5+.5,vC.a);}`;
  const PV=`#version 300 es
in vec2 p;out vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}`;
  const PF=`#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform sampler2D uColor,uDepth,uGeo;uniform mat4 uInvVP;uniform vec2 uPx;uniform float uA;
vec3 worldAt(vec2 uv){vec4 p=uInvVP*vec4(vec3(uv,texture(uDepth,uv).r)*2.-1.,1.);return p.xyz/p.w;}
${INK_GLSL}
void main(){vec3 c=texture(uColor,v).rgb;if(uA>=0.)c=inkPass(c,v,uA);o=vec4(c,1.);}`;
  function render(def,amount){
    const cv=document.createElement("canvas");cv.width=W;cv.height=H;const gl=cv.getContext("webgl2",{preserveDrawingBuffer:true});
    const prog=(v,f)=>{const P=gl.createProgram();for(const [t,s] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))console.log(gl.getShaderInfoLog(o));gl.attachShader(P,o);}gl.linkProgram(P);return P;};
    const A=prog(VS,FS),B=prog(PV,PF);const a=new E.Atlas();def.prepaint(a);
    const f=def.build(m=>{const bf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,bf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(m.data),gl.STATIC_DRAW);return{buffer:bf,count:m.data.length/16};},a);
    const {scene:s,items}=f(3,.1);
    const tex=(i,t,fm,ty)=>{const x=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,x);gl.texImage2D(gl.TEXTURE_2D,0,i,W,H,0,fm,ty,null);for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.NEAREST);return x;};
    const tc=tex(gl.RGBA8,0,gl.RGBA,gl.UNSIGNED_BYTE),tn=tex(gl.RGBA8,0,gl.RGBA,gl.UNSIGNED_BYTE),td=tex(gl.DEPTH_COMPONENT32F,0,gl.DEPTH_COMPONENT,gl.FLOAT);
    const at=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,at);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,a.canvas);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    const fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tc,0);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,tn,0);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,td,0);gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);
    gl.viewport(0,0,W,H);gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.clearColor(...s.fog.color,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.useProgram(A);const u=n=>gl.getUniformLocation(A,n);const vp=E.viewProjection(s.camera,W/H);gl.bindTexture(gl.TEXTURE_2D,at);
    gl.uniformMatrix4fv(u("uVP"),false,vp);gl.uniform3f(u("uAmb"),...s.ambient);gl.uniform3f(u("uGlow"),...(s.glow??[1,1,1]));gl.uniform3f(u("uFog"),...s.fog.color);gl.uniform2f(u("uFr"),s.fog.near,s.fog.far);gl.uniform3f(u("uEye"),...s.camera.pos);
    for(let i=0;i<5;i++){const l=s.lights[i];gl.uniform3f(u(`uLp[${i}]`),...(l?.pos??[0,0,0]));gl.uniform3f(u(`uLc[${i}]`),...(l?.color??[0,0,0]));gl.uniform1f(u(`uLr[${i}]`),l?.radius??1);}
    for(const it of items){gl.uniformMatrix4fv(u("uModel"),false,it.model??E.identity());gl.bindBuffer(gl.ARRAY_BUFFER,it.mesh.buffer);[["aPos",3,0],["aNrm",3,3],["aUv",2,6],["aTile",4,8],["aCol",4,12]].forEach(([n,c,o])=>{const l=gl.getAttribLocation(A,n);if(l<0)return;gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,c,gl.FLOAT,false,64,o*4);});gl.drawArrays(gl.TRIANGLES,0,it.mesh.count);}
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.useProgram(B);gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);for(let i=0;i<5;i++)gl.disableVertexAttribArray(i);
    const q=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,q);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);const l=gl.getAttribLocation(B,"p");gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,2,gl.FLOAT,false,0,0);
    [["uColor",tc],["uDepth",td],["uGeo",tn]].forEach(([n,t],i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t);gl.uniform1i(gl.getUniformLocation(B,n),i);});
    gl.uniformMatrix4fv(gl.getUniformLocation(B,"uInvVP"),false,inv(vp));gl.uniform2f(gl.getUniformLocation(B,"uPx"),1/W,1/H);gl.uniform1f(gl.getUniformLocation(B,"uA"),amount);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    const im=new Image();im.src=cv.toDataURL();im.width=W;g.append(im);gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  const pc=id=>pcbang({camera:()=>SHOTS[id],turn:()=>1,off:()=>0,typed:()=>13});
  render(pc("eunhasu_hands"),.3);render(pc("eunhasu_hands"),.8);render(alley(),.35);render(pc("seat_23_back"),.7);render(brotherRoom({camera:()=>roomCam(1.3),doorLight:()=>false}),.5);render(pc("britpop_back"),.5);
});
await p.waitForTimeout(800); await p.screenshot({path:process.argv[2]}); await b.close();
