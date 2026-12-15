"use strict";

const canvas = document.querySelector("#water");
const status = document.querySelector("#status");
const pause = document.querySelector("#pause");
const reset = document.querySelector("#reset");
const full = document.querySelector("#full");
function showError(message) {
  status.textContent = message;
  status.hidden = false;
}

try {
  run();
} catch (error) {
  console.error(error);
  showError("Графический движок недоступен. Для запуска нужен браузер с WebGL 2 и поддержкой текстур с плавающей точкой.");
}

function run() {
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false });
  if (!gl || !gl.getExtension("EXT_color_buffer_float")) throw new Error("Missing WebGL2 float render targets");
  const vertexArray = gl.createVertexArray();
  gl.bindVertexArray(vertexArray);
  const vertex = shader(gl.VERTEX_SHADER, `#version 300 es
    out vec2 uv;
    void main() {
      uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      gl_Position = vec4(uv * 2.0 - 1.0, 0, 1);
    }`);
  const common = `#version 300 es
    precision highp float;
    in vec2 uv;
    out vec4 pixel;
    uniform sampler2D a,b,c;
    uniform vec2 texel, pointer, motion;
    uniform vec3 brushColor;
    uniform vec3 paletteShift[6];
    uniform float t, pointerDown;
    const float aspect = 1.7777778;
    float touch(vec2 p) {
      return pointerDown*(1.0-smoothstep(.04,.205,length((p-pointer)*vec2(aspect,1))));
    }
    vec4 readLinear(sampler2D source, vec2 p) {
      vec2 size=vec2(textureSize(source,0)), pos=clamp(p*size-.5,vec2(0),size-1.0);
      ivec2 lo=ivec2(pos), hi=min(lo+1,ivec2(size)-1);
      vec2 f=fract(pos);
      return mix(mix(texelFetch(source,lo,0),texelFetch(source,ivec2(hi.x,lo.y),0),f.x),
                 mix(texelFetch(source,ivec2(lo.x,hi.y),0),texelFetch(source,hi,0),f.x),f.y);
    }
    vec4 neighbors(sampler2D source, int channel) {
      return vec4(texture(source,uv+vec2(texel.x,0))[channel],texture(source,uv-vec2(texel.x,0))[channel],
                  texture(source,uv+vec2(0,texel.y))[channel],texture(source,uv-vec2(0,texel.y))[channel]);
    }
    float curlAt(vec2 p) {
      return .5*(texture(a,p+vec2(texel.x,0)).g-texture(a,p-vec2(texel.x,0)).g
                -texture(a,p+vec2(0,texel.y)).r+texture(a,p-vec2(0,texel.y)).r);
    }`;
  const programs = {
    seed: program(`
      vec2 eddy(vec2 p,vec2 center,float r,float spin){
        vec2 d=p-center; float a=spin*exp(-dot(d,d)/(r*r));
        return center+mat2(cos(a),sin(a),-sin(a),cos(a))*d;
      }
      void main(){
        vec2 q=uv*vec2(aspect,1);
        for(int i=0;i<42;i++){
          float fi=float(i);
          vec2 pos=vec2(fract(sin(fi*28.361+5.0)*2131.4)*aspect,fract(sin(fi*9.237+1.6)*6341.5));
          float r=.035+.09*fract(fi*.618);
          q=eddy(q,pos,r,mod(fi,2.)<.5?2.5:-2.3);
        }
        float w=sin(21.*q.x+12.*q.y+1.6*sin(14.*q.y));
        float n=sin(57.*q.x-34.*q.y+2.6*w);
        float low=.26-.18*q.x+.07*sin(8.*q.x)+.05*w;
        float high=.84+.08*sin(5.*q.x)+.06*w-.035*n;
        float edge=max(low-q.y,q.y-high);
        float bands=sin(101.*edge+4.*w+2.*n);
        vec3 ice=vec3(.69,.85,.90)+(.046*w+.022*n);
        ice=mix(ice,vec3(.32,.54,.64),exp(-abs(edge)*12.)*(.25+.17*bands));
        vec3 ink=mix(vec3(.045,.024,.021),vec3(.72,.42,.245),smoothstep(-.85,.9,.67*bands+.33*w));
        ink=mix(ink,vec3(.045,.075,.105)+.11*(w+.7),smoothstep(.67,.97,q.y)*smoothstep(.25,1.52,q.x));
        pixel=vec4(mix(ice,ink,smoothstep(-.019,.026,edge)),1.);
      }`),
    memory: program(`void main(){pixel=vec4(max(texture(a,uv).r*.968,touch(uv)),0,0,1);}`),
    velocity: program(`
      float stream(vec2 p){
        vec2 q=p*vec2(aspect,1);
        return sin(11.*q.x+5.*q.y+t*.17)*cos(8.*q.y-3.*q.x-t*.12)
            +.27*sin(27.*q.x-14.*q.y)*cos(21.*q.y+t*.15);
      }
      void main(){
        vec2 v=texture(a,uv).xy;
        float speed=mix(.15,1.,texture(c,uv).r);
        v=readLinear(a,uv-v*texel*speed).xy*.982;
        float dx=(stream(uv+vec2(.003,0))-stream(uv-vec2(.003,0)))/.006;
        float dy=(stream(uv+vec2(0,.003))-stream(uv-vec2(0,.003)))/.006;
        float l=exp(-dot((uv-vec2(.032,.09))*vec2(10.,7.),(uv-vec2(.032,.09))*vec2(10.,7.)));
        float r=exp(-dot((uv-vec2(.932,.029))*vec2(10.,7.),(uv-vec2(.932,.029))*vec2(10.,7.)));
        vec2 grad=vec2(abs(curlAt(uv+vec2(texel.x,0)))-abs(curlAt(uv-vec2(texel.x,0))),
                       abs(curlAt(uv+vec2(0,texel.y)))-abs(curlAt(uv-vec2(0,texel.y))));
        v+=vec2(dy,-dx)*.004+vec2(.17,.067)*l+vec2(-.11,.20)*r;
        v+=vec2(grad.y,-grad.x)/(length(grad)+.1)*curlAt(uv)*.12;
        v+=touch(uv)*motion*.65;
        pixel=vec4(clamp(v,vec2(-15.),vec2(15.)),0,1);
      }`),
    divergence: program(`void main(){vec4 u=neighbors(a,0),v=neighbors(a,1);pixel=vec4(.5*(u.x-u.y+v.z-v.w),0,0,1);}`),
    pressure: program(`void main(){pixel=vec4(.25*(dot(neighbors(a,0),vec4(1))-texture(b,uv).r),0,0,1);}`),
    project: program(`void main(){vec4 p=neighbors(b,0);pixel=vec4(texture(a,uv).xy-.5*vec2(p.x-p.y,p.z-p.w),0,1);}`),
    dye: program(`
      void main(){
        float influence=readLinear(c,uv).r;
        vec2 v=readLinear(b,uv).xy;
        vec3 ink=readLinear(a,uv-v*texel*mix(.24,1.,influence)).rgb;
        if(uv.x<.012 && uv.y<.175){
          float w=sin(92.*uv.y+1.8*sin(37.*uv.y-t*.48));
          ink=mix(vec3(.054,.027,.02),vec3(.61,.32,.153),smoothstep(.23,.44,w));
        }
        if(uv.y<.017 && uv.x>.84){
          float x=uv.x+.008*sin(56.*uv.x-t*.34);
          float w=cos(360.*x+1.7*sin(71.*x+t*.29));
          float thickness=.42+.36*sin(58.*x);
          ink=mix(vec3(.56,.85,.92),vec3(.028,.102,.15),smoothstep(thickness-.065,thickness+.065,w));
        }
        ink=mix(ink,brushColor,.105*touch(uv));
        pixel=vec4(ink,1);
      }`),
    display: program(`
      void main(){
        vec3 color=readLinear(a,(uv-.5)*.945+.5).rgb;
        const vec3 keys[6]=vec3[6](
          vec3(.56,.85,.92), vec3(.74,.87,.91), vec3(.028,.102,.15),
          vec3(.61,.32,.153), vec3(.054,.027,.02), vec3(.647,.416,.831)
        );
        vec3 weighted=vec3(0);
        float total=0.;
        for(int i=0;i<6;i++){
          vec3 diff=color-keys[i];
          float d=dot(diff,diff);
          float weight=1./pow(d+.002,2.4);
          weighted+=paletteShift[i]*weight;
          total+=weight;
        }
        pixel=vec4(clamp(color+weighted/total,0.,1.),1.);
      }`)
  };

  const mobile = matchMedia("(max-width: 720px)").matches;
  const w = mobile ? 216 : 320;
  const h = Math.round(w / (16 / 9));
  const dw = mobile ? 768 : 960;
  const dh = Math.round(dw / (16 / 9));
  const pair = (width, height) => [buffer(width,height),buffer(width,height)];
  const vel = pair(w,h), paint = pair(dw,dh), pressure = pair(w,h), memory = pair(w,h);
  const div = buffer(w,h);
  const point = [0.5, 0.5], delta = [0,0];
  const swatches = [...document.querySelectorAll(".swatch")];
  const brushColor = new Float32Array(3);
  const colorEditor = document.querySelector("#custom-color");
  let selectedSwatch;
  const originalColors = swatches.map(button => button.dataset.color);
  const pigmentKeys = [
    [.56,.85,.92], [.74,.87,.91], [.028,.102,.15],
    [.61,.32,.153], [.054,.027,.02], [.647,.416,.831]
  ];
  const paletteShift = new Float32Array(swatches.length * 3);
  const component = (hex, index) => parseInt(hex.slice(1+index*2,3+index*2),16)/255;
  function chooseColor(button) {
    selectedSwatch = button;
    colorEditor.value = button.dataset.color;
    brushColor.set(pigmentKeys[swatches.indexOf(button)]);
    for (const swatch of swatches) swatch.setAttribute("aria-pressed",String(swatch===button));
  }
  for (const swatch of swatches) {
    swatch.addEventListener("click", () => {
      chooseColor(swatch);
      colorEditor.style.top = (swatch.offsetTop + swatch.offsetHeight) + "px";
      if (typeof colorEditor.showPicker === "function") {
        try {
          colorEditor.showPicker();
          return;
        } catch {
          // Older implementations can still open the picker through click().
        }
      }
      colorEditor.click();
    });
  }
  chooseColor(swatches[0]);
  colorEditor.addEventListener("input", () => {
    const color = colorEditor.value;
    selectedSwatch.dataset.color = color;
    selectedSwatch.style.setProperty("--swatch", color);
    selectedSwatch.title = color.toUpperCase();
    selectedSwatch.setAttribute("aria-label", "Цвет " + color.toUpperCase());
    const index = swatches.indexOf(selectedSwatch);
    for(let i=0;i<3;i++) paletteShift[index*3+i] = component(color,i) - component(originalColors[index],i);
    draw("display",null,[paint[0]]);
    chooseColor(selectedSwatch);
  });
  let pressed = false, pointerId = null, isPaused = false, keyboard = false, start = performance.now();

  function shader(kind, code) {
    const sh=gl.createShader(kind);
    gl.shaderSource(sh,code);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }
  function program(code) {
    const p=gl.createProgram();
    const frag=shader(gl.FRAGMENT_SHADER,common+code);
    gl.attachShader(p,vertex);
    gl.attachShader(p,frag);
    gl.linkProgram(p);
    gl.deleteShader(frag);
    if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const names=["a","b","c","texel","pointer","motion","t","pointerDown","brushColor","paletteShift[0]"];
    return {p, u:Object.fromEntries(names.map(name=>[name,gl.getUniformLocation(p,name)]))};
  }
  function buffer(width,height) {
    const texture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA16F,width,height);
    for(const [key,value] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],
                             [gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D,key,value);
    const fb=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw new Error("Incomplete half float framebuffer");
    return {fb,texture,width,height};
  }
  function draw(name,target,inputs=[],time=0) {
    const {p,u}=programs[name];
    gl.bindFramebuffer(gl.FRAMEBUFFER,target?.fb??null);
    gl.viewport(0,0,target?.width??canvas.width,target?.height??canvas.height);
    gl.useProgram(p);
    inputs.forEach(({texture},i)=>{
      gl.activeTexture(gl.TEXTURE0+i);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.uniform1i(u[["a","b","c"][i]],i);
    });
    gl.uniform2f(u.texel,1/w,1/h);
    gl.uniform2fv(u.pointer,point);
    gl.uniform2fv(u.motion,delta);
    gl.uniform3fv(u.brushColor,brushColor);
    gl.uniform3fv(u["paletteShift[0]"],paletteShift);
    gl.uniform1f(u.t,time);
    gl.uniform1f(u.pointerDown,Number(pressed||keyboard));
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  const swap = buffers => buffers.reverse();
  function restart() {
    for(const item of [...vel,...pressure,...memory]){
      gl.bindFramebuffer(gl.FRAMEBUFFER,item.fb);
      gl.clearBufferfv(gl.COLOR,0,new Float32Array(4));
    }
    draw("seed",paint[0]);
    draw("display",null,[paint[0]]);
    start=performance.now();
  }
  function step(now) {
    const time=(now-start)/1000;
    draw("memory",memory[1],[memory[0]],time); swap(memory);
    draw("velocity",vel[1],[vel[0],div,memory[0]],time); swap(vel);
    draw("divergence",div,[vel[0]],time);
    for(let i=0;i<(mobile?8:12);i++){
      draw("pressure",pressure[1],[pressure[0],div],time); swap(pressure);
    }
    draw("project",vel[1],[vel[0],pressure[0]],time); swap(vel);
    draw("dye",paint[1],[paint[0],vel[0],memory[0]],time); swap(paint);
    draw("display",null,[paint[0]]);
    delta[0]*=.52;
    delta[1]*=.52;
  }

  function pointerPosition(event, moving) {
    const rect=canvas.getBoundingClientRect();
    const fitWidth=Math.min(rect.width,rect.height*16/9), fitHeight=fitWidth*9/16;
    const x=(event.clientX-rect.left-(rect.width-fitWidth)/2)/fitWidth;
    const y=1-(event.clientY-rect.top-(rect.height-fitHeight)/2)/fitHeight;
    if(moving){
      delta[0]=Math.max(-8,Math.min(8,(x-point[0])*w*.55));
      delta[1]=Math.max(-8,Math.min(8,(y-point[1])*h*.55));
    }
    point[0]=x;
    point[1]=y;
  }
  canvas.addEventListener("pointerdown",event=>{
    if(event.button!==0||pointerId!==null) return;
    pointerPosition(event,false);
    pressed=true;
    pointerId=event.pointerId;
    canvas.setPointerCapture(pointerId);
  });
  canvas.addEventListener("pointermove",event=>{
    if(event.pointerId===pointerId) pointerPosition(event,true);
  });
  for(const name of ["pointerup","pointercancel","lostpointercapture"]){
    canvas.addEventListener(name,event=>{
      if(event.pointerId===pointerId){pressed=false;pointerId=null;}
    });
  }
  const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]};
  canvas.addEventListener("keydown",event=>{
    const d=directions[event.key];
    if(!d&&event.code!=="Space")return;
    event.preventDefault();
    if(d){
      point[0]=Math.max(.05,Math.min(.95,point[0]+d[0]*.026));
      point[1]=Math.max(.05,Math.min(.95,point[1]+d[1]*.026));
      delta[0]=4*d[0];delta[1]=4*d[1];
    }else keyboard=true;
  });
  canvas.addEventListener("keyup",event=>{if(event.code==="Space")keyboard=false;});
  canvas.addEventListener("blur",()=>{keyboard=false;});
  pause.onclick=()=>{
    isPaused=!isPaused;
    pause.textContent=isPaused?"Продолжить":"Пауза";
    pause.setAttribute("aria-pressed",String(isPaused));
  };
  reset.onclick=restart;
  full.onclick=async ()=>{
    try {
      if(document.fullscreenElement) await document.exitFullscreen();
      else await document.querySelector("#stage").requestFullscreen();
    } catch { showError("Полноэкранный режим недоступен в этом окне."); }
  };
  document.addEventListener("fullscreenchange",()=>{
    full.textContent=document.fullscreenElement?"Выйти из полноэкранного режима":"На весь экран";
  });
  if (!document.fullscreenEnabled) full.hidden=true;
  canvas.addEventListener("webglcontextlost",event=>{
    event.preventDefault();
    isPaused=true;
    showError("Графический контекст потерян. Перезагрузите страницу для нового запуска.");
  });
  restart();
  let last=0;
  function tick(now) {
    if(!isPaused&&!document.hidden&&now-last>=1000/60-1){
      step(now);
      last=now;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}





