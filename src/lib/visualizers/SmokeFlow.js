export class SmokeFlow {
  constructor(canvas, audioEngine) {
    this.canvas = canvas;
    this.engine = audioEngine;
    this.gl = null;
    this.programs = {};
    this.animationId = null;
    this.running = false;
    this.startTime = performance.now();
    this.smoothBass = 0;
    this.smoothMid = 0;
    this.smoothHigh = 0;
    this.smoothEnergy = 0;
    this.frame = 0;

    // Beat detection
    this.prevBassEnergy = 0;
    this.beatCooldown = 0;
    this.isBeat = false;

    this.SIM_W = 512;
    this.SIM_H = 512;

    // Cluster center — brownian motion
    this.cx = 0.5;
    this.cy = 0.5;
    this.cvx = 0;
    this.cvy = 0;

    // Small number of fixed origin points, close together
    // They move as a group via brownian motion of (cx, cy)
    this.origins = [
      { ox:  0.00, oy:  0.00, hue: 0.0 },   // center
      { ox: -0.04, oy: -0.03, hue: 0.2 },   // slightly left-up
      { ox:  0.05, oy: -0.02, hue: 0.45 },  // slightly right-up
      { ox: -0.02, oy:  0.04, hue: 0.65 },  // slightly left-down
      { ox:  0.03, oy:  0.03, hue: 0.85 },  // slightly right-down
    ];

    this._init();
  }

  _init() {
    this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false });
    if (!this.gl) return;
    this.gl.getExtension('EXT_color_buffer_float');

    const gl = this.gl;
    const q = new Float32Array([-1,-1, 1,-1, -1,1, 1,1]);
    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, q, gl.STATIC_DRAW);

    this.vertSrc = `#version 300 es
      in vec2 a;out vec2 v;
      void main(){v=a*.5+.5;gl_Position=vec4(a,0,1);}`;

    this.programs.advect = this._build(`#version 300 es
      precision highp float;in vec2 v;
      uniform sampler2D uV,uS;uniform float uDt,uD;
      out vec4 o;
      void main(){vec2 vel=texture(uV,v).xy;o=texture(uS,v-vel*uDt)*uD;}`);

    this.programs.splat = this._build(`#version 300 es
      precision highp float;in vec2 v;
      uniform sampler2D uT;uniform vec2 uP;uniform float uR;uniform vec4 uVal;
      out vec4 o;
      void main(){o=texture(uT,v)+uVal*exp(-dot(v-uP,v-uP)/(uR*uR));}`);

    this.programs.curl = this._build(`#version 300 es
      precision highp float;in vec2 v;
      uniform sampler2D uV;uniform vec2 uPx;out vec4 o;
      void main(){
        float L=texture(uV,v-vec2(uPx.x,0)).y,R=texture(uV,v+vec2(uPx.x,0)).y;
        float B=texture(uV,v-vec2(0,uPx.y)).x,T=texture(uV,v+vec2(0,uPx.y)).x;
        o=vec4((R-L-T+B)*.5,0,0,1);}`);

    this.programs.vort = this._build(`#version 300 es
      precision highp float;in vec2 v;
      uniform sampler2D uV,uC;uniform vec2 uPx;uniform float uS;out vec4 o;
      void main(){
        float cL=abs(texture(uC,v-vec2(uPx.x,0)).x),cR=abs(texture(uC,v+vec2(uPx.x,0)).x);
        float cB=abs(texture(uC,v-vec2(0,uPx.y)).x),cT=abs(texture(uC,v+vec2(0,uPx.y)).x);
        float cC=texture(uC,v).x;
        vec2 f=vec2(cT-cB,cR-cL);float l=max(length(f),1e-5);
        f=(f/l)*cC*uS;
        o=vec4(texture(uV,v).xy+f*uPx,0,1);}`);

    // Divergence — compute how much velocity is "compressing" at each cell
    this.programs.divergence = this._build(`#version 300 es
      precision highp float;in vec2 v;
      uniform sampler2D uV;uniform vec2 uPx;out vec4 o;
      void main(){
        float L=texture(uV,v-vec2(uPx.x,0)).x;
        float R=texture(uV,v+vec2(uPx.x,0)).x;
        float B=texture(uV,v-vec2(0,uPx.y)).y;
        float T=texture(uV,v+vec2(0,uPx.y)).y;
        o=vec4((R-L+T-B)*0.5,0,0,1);}`);

    // Pressure solve — Jacobi iteration (makes fluid incompressible)
    this.programs.pressure = this._build(`#version 300 es
      precision highp float;in vec2 v;
      uniform sampler2D uP,uDiv;uniform vec2 uPx;out vec4 o;
      void main(){
        float L=texture(uP,v-vec2(uPx.x,0)).x;
        float R=texture(uP,v+vec2(uPx.x,0)).x;
        float B=texture(uP,v-vec2(0,uPx.y)).x;
        float T=texture(uP,v+vec2(0,uPx.y)).x;
        float div=texture(uDiv,v).x;
        o=vec4((L+R+B+T-div)*0.25,0,0,1);}`);

    // Gradient subtract — remove pressure gradient from velocity
    this.programs.gradSub = this._build(`#version 300 es
      precision highp float;in vec2 v;
      uniform sampler2D uV,uP;uniform vec2 uPx;out vec4 o;
      void main(){
        float L=texture(uP,v-vec2(uPx.x,0)).x;
        float R=texture(uP,v+vec2(uPx.x,0)).x;
        float B=texture(uP,v-vec2(0,uPx.y)).x;
        float T=texture(uP,v+vec2(0,uPx.y)).x;
        vec2 vel=texture(uV,v).xy-vec2(R-L,T-B)*0.5;
        o=vec4(vel,0,1);}`);

    // Ventilator — selectively extract thin/diffuse smoke
    // uThreshold: density below this gets extra dissipation
    // uExtract: how aggressively to remove thin smoke (0-1)
    this.programs.ventilator = this._build(`#version 300 es
      precision highp float;in vec2 v;
      uniform sampler2D uD;uniform float uThreshold;uniform float uExtract;
      out vec4 o;
      void main(){
        vec4 d=texture(uD,v);
        float lum=dot(d.rgb,vec3(0.33,0.34,0.33));
        // Thin smoke (below threshold) gets extracted more aggressively
        float fade=lum<uThreshold ? (1.0-uExtract*(1.0-lum/max(uThreshold,0.001))) : 1.0;
        o=d*max(fade,0.0);}`);

    this.programs.render = this._build(`#version 300 es
      precision highp float;in vec2 v;
      uniform sampler2D uD,uVap;uniform float uB;out vec4 o;
      void main(){
        vec2 fv=vec2(v.x,1.0-v.y);
        vec3 smoke=texture(uD,fv).rgb;
        vec3 vap=texture(uVap,fv).rgb;
        // Smoke: full color
        vec3 c=smoke*uB;
        c+=c*c*0.5;
        c=c/(0.6+c);
        // Vapour: faint, desaturated, additive on top
        float vapLum=dot(vap,vec3(0.33,0.34,0.33));
        vec3 vapColor=mix(vec3(vapLum), vap, 0.25) * uB * 0.4;
        vapColor=vapColor/(0.8+vapColor);
        c+=vapColor;
        o=vec4(c,1);}`);

    this.fb = {
      vel: this._dbl(this.SIM_W, this.SIM_H),
      den: this._dbl(this.SIM_W, this.SIM_H),
      vapour: this._dbl(this.SIM_W, this.SIM_H), // faint rising vapour layer
      curl: this._single(this.SIM_W, this.SIM_H),
      div: this._single(this.SIM_W, this.SIM_H),
      pressure: this._dbl(this.SIM_W, this.SIM_H),
    };
  }

  _dbl(w,h){return{read:this._single(w,h),write:this._single(w,h),swap(){[this.read,this.write]=[this.write,this.read]}}}
  _single(w,h){
    const gl=this.gl,t=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,w,h,0,gl.RGBA,gl.FLOAT,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
    return{fbo:f,tex:t,w,h};
  }

  _build(fs){
    const gl=this.gl,vs=gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vs,this.vertSrc);gl.compileShader(vs);
    if(!gl.getShaderParameter(vs,gl.COMPILE_STATUS))console.error(gl.getShaderInfoLog(vs));
    const f=gl.createShader(gl.FRAGMENT_SHADER);gl.shaderSource(f,fs);gl.compileShader(f);
    if(!gl.getShaderParameter(f,gl.COMPILE_STATUS))console.error(gl.getShaderInfoLog(f));
    const p=gl.createProgram();gl.attachShader(p,vs);gl.attachShader(p,f);gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))console.error(gl.getProgramInfoLog(p));
    p._u={};const n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);
    for(let i=0;i<n;i++){const info=gl.getActiveUniform(p,i);p._u[info.name]=gl.getUniformLocation(p,info.name);}
    p._a=gl.getAttribLocation(p,'a');return p;
  }

  _use(p){const gl=this.gl;gl.useProgram(p);gl.bindBuffer(gl.ARRAY_BUFFER,this.quadBuf);gl.enableVertexAttribArray(p._a);gl.vertexAttribPointer(p._a,2,gl.FLOAT,false,0,0);}
  _u1(p,n,v){const l=p._u[n];if(l!=null)this.gl.uniform1f(l,v);}
  _u2(p,n,a,b){const l=p._u[n];if(l!=null)this.gl.uniform2f(l,a,b);}
  _u4(p,n,a,b,c,d){const l=p._u[n];if(l!=null)this.gl.uniform4f(l,a,b,c,d);}
  _tx(p,n,t,u){const gl=this.gl;gl.activeTexture(gl.TEXTURE0+u);gl.bindTexture(gl.TEXTURE_2D,t);const l=p._u[n];if(l!=null)gl.uniform1i(l,u);}
  _draw(fb){const gl=this.gl;if(fb){gl.bindFramebuffer(gl.FRAMEBUFFER,fb.fbo);gl.viewport(0,0,fb.w,fb.h);}else{gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,this.canvas.width,this.canvas.height);}gl.drawArrays(gl.TRIANGLE_STRIP,0,4);}

  _splat(target, px, py, r, vr, vg, vb) {
    const p = this.programs.splat;
    this._use(p);
    this._tx(p, 'uT', target.read.tex, 0);
    this._u2(p, 'uP', px, py);
    this._u1(p, 'uR', r);
    this._u4(p, 'uVal', vr, vg, vb, 0);
    this._draw(target.write);
    target.swap();
  }

  _hsl(h, s, l) {
    h = ((h % 1) + 1) % 1;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs((h * 6) % 2 - 1));
    const m = l - c / 2;
    let r, g, b;
    if (h < 1/6) { r=c;g=x;b=0; } else if (h < 2/6) { r=x;g=c;b=0; }
    else if (h < 3/6) { r=0;g=c;b=x; } else if (h < 4/6) { r=0;g=x;b=c; }
    else if (h < 5/6) { r=x;g=0;b=c; } else { r=c;g=0;b=x; }
    return [r+m, g+m, b+m];
  }

  _getAudioData() {
    const f = this.engine.getFrequencyData();
    if (!f || !f.length) return;
    const n = f.length, third = Math.floor(n / 3);

    let b = 0, m = 0, h = 0;
    for (let i = 0; i < third; i++) b += f[i];
    for (let i = third; i < third * 2; i++) m += f[i];
    for (let i = third * 2; i < n; i++) h += f[i];
    b /= third * 255; m /= third * 255; h /= (n - third * 2) * 255;

    // Frequency richness: count how many bins have any signal at all
    // Even quiet complex sounds (soft piano chord, whisper) have many active bins
    // A single loud tone has few. This drives wisp count.
    const activityThreshold = 15; // very low — picks up quiet sounds
    let activeBins = 0;
    for (let i = 0; i < n; i++) {
      if (f[i] > activityThreshold) activeBins++;
    }
    // Normalize: 0 = silence, 1 = every bin has signal
    const freqRichness = activeBins / n;

    // Spectral spread: how spread out is the energy across frequencies?
    // High spread = complex sound with many frequencies
    let totalE = 0, weightedSum = 0;
    for (let i = 0; i < n; i++) { totalE += f[i]; weightedSum += f[i] * i; }
    const centroid = totalE > 0 ? weightedSum / totalE / n : 0;
    let spread = 0;
    for (let i = 0; i < n; i++) {
      const d = (i / n) - centroid;
      spread += f[i] * d * d;
    }
    spread = totalE > 0 ? Math.sqrt(spread / totalE) : 0;
    // Normalize spread to 0-1 range
    const spectralSpread = Math.min(1, spread * 4);

    const s = 0.15;
    this.smoothBass += (b - this.smoothBass) * s;
    this.smoothMid += (m - this.smoothMid) * s;
    this.smoothHigh += (h - this.smoothHigh) * s;
    this.smoothEnergy = (this.smoothBass + this.smoothMid + this.smoothHigh) / 3;

    // Frequency-driven activity: combines richness + spread
    // This is high even for quiet but complex sounds
    this.smoothActivity = this.smoothActivity || 0;
    const rawActivity = Math.max(freqRichness, spectralSpread, this.smoothEnergy * 0.5);
    this.smoothActivity += (rawActivity - this.smoothActivity) * s;

    // hasSound: true if there's any signal at all (even very quiet)
    this.hasSound = activeBins > n * 0.02;

    // Beat detection: bass energy spike relative to recent average
    this.isBeat = false;
    if (this.beatCooldown > 0) {
      this.beatCooldown--;
    } else {
      const bassRise = b - this.prevBassEnergy;
      // A beat is a sharp rise in bass energy
      if (bassRise > 0.04 && b > 0.1) {
        this.isBeat = true;
        this.beatCooldown = 8; // minimum ~8 frames between beats (~130ms)
      }
    }
    this.prevBassEnergy = b;
  }

  start() {
    this.running = true;
    this.startTime = performance.now();
    this.frame = 0;
    this.cx = 0.35 + Math.random() * 0.3;
    this.cy = 0.35 + Math.random() * 0.3;
    this.cvx = 0; this.cvy = 0;
    this.smoothActivity = 0;
    this.hasSound = false;
    this.prevBassEnergy = 0;
    this.beatCooldown = 0;
    this.isBeat = false;
    this._render();
  }

  stop() {
    this.running = false;
    if (this.animationId) { cancelAnimationFrame(this.animationId); this.animationId = null; }
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.floor(r.width);
    this.canvas.height = Math.floor(r.height);
  }

  _render() {
    if (!this.running || !this.gl) return;
    this.animationId = requestAnimationFrame(() => this._render());
    this._getAudioData();
    this.frame++;

    const t = (performance.now() - this.startTime) / 1000;
    const dt = 0.016;
    const px = [1/this.SIM_W, 1/this.SIM_H];
    const energy = this.smoothEnergy;
    const activity = this.smoothActivity || 0;
    const bass = this.smoothBass;
    const mid = this.smoothMid;
    const high = this.smoothHigh;
    const snd = this.hasSound ? 1 : 0;

    // activity drives wisp count (frequency richness), energy drives intensity/force

    // === Near-static drift — smoke stays roughly in place ===
    this.cvx += (Math.random() - 0.5) * 0.00008;
    this.cvy += (Math.random() - 0.5) * 0.00008;
    this.cvx *= 0.998;
    this.cvy *= 0.998;
    this.cvx += (0.5 - this.cx) * 0.00005;
    this.cvy += (0.5 - this.cy) * 0.00005;
    this.cx = Math.max(0.2, Math.min(0.8, this.cx + this.cvx));
    this.cy = Math.max(0.2, Math.min(0.8, this.cy + this.cvy));

    // === Emit smoke from fixed origin points ===
    // Each origin is a constant point that billows smoke upward
    // All origins move together as the group drifts
    for (const orig of this.origins) {
      const ox = this.cx + orig.ox;
      const oy = this.cy + orig.oy;

      if (ox < 0.02 || ox > 0.98 || oy < 0.02 || oy > 0.98) continue;

      // Very gentle: tiny upward drift + whisper of random motion
      const turbScale = 0.002 + activity * 0.008;
      const rvx = (Math.random() - 0.5) * turbScale;
      const rvy = -0.004 - activity * 0.006 + (Math.random() - 0.5) * turbScale * 0.3;

      this._splat(this.fb.vel, ox, oy, 0.012 + activity * 0.006,
        rvx, rvy, 0);

      // Rainbow density — each origin has its own hue
      const hue = orig.hue + t * 0.015 + bass * 0.1;
      const sat = 0.5 + high * 0.35;
      const lit = 0.4 + mid * 0.2;
      const [cr, cg, cb] = this._hsl(hue, sat, lit);

      const intensity = snd * 0.1 + activity * 1.2 + energy * 0.8;
      this._splat(this.fb.den, ox, oy, 0.008 + activity * 0.006,
        cr * intensity, cg * intensity, cb * intensity);
    }

    // === Gentle gravity toward cluster center ===
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2;
      const gx = this.cx + Math.cos(angle) * 0.2;
      const gy = this.cy + Math.sin(angle) * 0.2;
      this._splat(this.fb.vel, gx, gy, 0.15,
        (this.cx - gx) * 0.005, (this.cy - gy) * 0.005, 0);
    }

    // === Vapour layer: faint rising mist that disperses off existing smoke on beats ===
    if (this.isBeat) {
      // On each beat, emit vapour at several points around the current smoke area
      // Vapour rises upward and disperses — fainter than main smoke
      const vapCount = 3 + Math.floor(energy * 5);
      for (let i = 0; i < vapCount; i++) {
        // Emit from slightly above/around the origins
        const orig = this.origins[i % this.origins.length];
        const vx = this.cx + orig.ox + (Math.random() - 0.5) * 0.08;
        const vy = this.cy + orig.oy + (Math.random() - 0.5) * 0.08;

        // Gentle rising — calm upward drift
        const riseSpeed = -0.01 - energy * 0.015;
        const drift = (Math.random() - 0.5) * 0.006;
        this._splat(this.fb.vel, vx, vy, 0.025 + energy * 0.01,
          drift, riseSpeed, 0);

        // Faint vapour density — desaturated, pale
        const vh = Math.random();
        const [vr, vg, vb] = this._hsl(vh, 0.25, 0.55);
        const vi = 0.3 + energy * 0.8;
        this._splat(this.fb.vapour, vx, vy, 0.02 + energy * 0.015,
          vr * vi, vg * vi, vb * vi);
      }
    }

    // Advect vapour with the same velocity field but faster dissipation
    {
      const p = this.programs.advect;
      this._use(p); this._tx(p,'uV',this.fb.vel.read.tex,0);
      this._tx(p,'uS',this.fb.vapour.read.tex,1);
      this._u1(p,'uDt',dt);
      // Vapour fades faster than smoke — ephemeral mist
      this._u1(p,'uD', 0.955);
      this._draw(this.fb.vapour.write); this.fb.vapour.swap();
    }

    // === Curl ===
    {
      const p = this.programs.curl;
      this._use(p); this._tx(p,'uV',this.fb.vel.read.tex,0);
      this._u2(p,'uPx',px[0],px[1]); this._draw(this.fb.curl);
    }

    // === Vorticity — VERY high: turbulent swirling, not laminar streams ===
    {
      const p = this.programs.vort;
      this._use(p); this._tx(p,'uV',this.fb.vel.read.tex,0);
      this._tx(p,'uC',this.fb.curl.tex,1);
      this._u2(p,'uPx',px[0],px[1]);
      // Calm swirling — gentle curls, not chaotic
      this._u1(p,'uS', 15 + activity * 40 + energy * 25);
      this._draw(this.fb.vel.write); this.fb.vel.swap();
    }

    // === Divergence ===
    {
      const p = this.programs.divergence;
      this._use(p); this._tx(p,'uV',this.fb.vel.read.tex,0);
      this._u2(p,'uPx',px[0],px[1]);
      this._draw(this.fb.div);
    }

    // === Pressure solve — more iterations = more diffusion spreading ===
    for (let i = 0; i < 30; i++) {
      const p = this.programs.pressure;
      this._use(p);
      this._tx(p,'uP',this.fb.pressure.read.tex,0);
      this._tx(p,'uDiv',this.fb.div.tex,1);
      this._u2(p,'uPx',px[0],px[1]);
      this._draw(this.fb.pressure.write);
      this.fb.pressure.swap();
    }

    // === Gradient subtract ===
    {
      const p = this.programs.gradSub;
      this._use(p);
      this._tx(p,'uV',this.fb.vel.read.tex,0);
      this._tx(p,'uP',this.fb.pressure.read.tex,1);
      this._u2(p,'uPx',px[0],px[1]);
      this._draw(this.fb.vel.write); this.fb.vel.swap();
    }

    // === Advect velocity ===
    // Velocity persists — smoke drifts calmly, holds its shape
    {
      const p = this.programs.advect;
      this._use(p); this._tx(p,'uV',this.fb.vel.read.tex,0);
      this._tx(p,'uS',this.fb.vel.read.tex,1);
      this._u1(p,'uDt',dt);
      this._u1(p,'uD', 0.99); // high persistence = calm floating motion
      this._draw(this.fb.vel.write); this.fb.vel.swap();
    }

    // === Advect density ===
    // Sound = MORE dissipation (smoke dissipates faster, more transient)
    // Silence = slower dissipation (lingering wisps)
    {
      const p = this.programs.advect;
      this._use(p); this._tx(p,'uV',this.fb.vel.read.tex,0);
      this._tx(p,'uS',this.fb.den.read.tex,1);
      this._u1(p,'uDt',dt);
      // Quiet: 0.985 (slow fade). Loud: 0.965 (faster dissipation — smoke is more transient)
      this._u1(p,'uD', 0.985 - activity * 0.015 - energy * 0.005);
      this._draw(this.fb.den.write); this.fb.den.swap();
    }

    // === Ventilator — cap at ~62% coverage ===
    {
      const p = this.programs.ventilator;
      this._use(p);
      this._tx(p, 'uD', this.fb.den.read.tex, 0);
      const coverageEstimate = Math.min(1, activity * 0.7 + energy * 0.4);
      const overFull = Math.max(0, coverageEstimate - 0.62) / 0.38;
      this._u1(p, 'uThreshold', 0.04 + overFull * 0.25);
      this._u1(p, 'uExtract', 0.02 + overFull * 0.2);
      this._draw(this.fb.den.write); this.fb.den.swap();
    }

    // === Render: composite smoke + vapour ===
    {
      const p = this.programs.render;
      this._use(p);
      this._tx(p,'uD',this.fb.den.read.tex,0);
      this._tx(p,'uVap',this.fb.vapour.read.tex,1);
      this._u1(p,'uB', 5.0 + activity * 3.0 + energy * 2.0);
      this._draw(null);
    }
  }

  destroy() { this.stop(); }
}
