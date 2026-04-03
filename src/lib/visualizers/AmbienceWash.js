import { COLORS } from '../utils/constants.js';

export class AmbienceWash {
  constructor(canvas, audioEngine) {
    this.canvas = canvas;
    this.engine = audioEngine;
    this.gl = null;
    this.program = null;
    this.animationId = null;
    this.running = false;
    this.startTime = performance.now();
    this.fftTexture = null;
    this._init();
  }

  _init() {
    this.gl = this.canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      premultipliedAlpha: false,
    });
    if (!this.gl) {
      console.error('WebGL2 not available');
      return;
    }

    const gl = this.gl;

    const vsSource = `#version 300 es
      in vec4 aPosition;
      void main() {
        gl_Position = aPosition;
      }
    `;

    const fsSource = `#version 300 es
      precision highp float;
      uniform float uTime;
      uniform vec2 uResolution;
      uniform sampler2D uFFT;
      out vec4 fragColor;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p *= 2.0;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = gl_FragCoord.xy / uResolution;
        float t = uTime * 0.3;

        // Sample FFT at different frequency bands
        float bass = texture(uFFT, vec2(0.05, 0.0)).r;
        float mid = texture(uFFT, vec2(0.3, 0.0)).r;
        float high = texture(uFFT, vec2(0.7, 0.0)).r;

        // Animated noise field
        vec2 p = uv * 3.0 + vec2(t * 0.5, t * 0.3);
        float n1 = fbm(p + vec2(bass * 2.0, mid));
        float n2 = fbm(p * 1.5 + vec2(mid, high * 2.0) + t * 0.2);

        // Color from frequency data
        float hue1 = bass * 0.8 + t * 0.1;
        float hue2 = mid * 0.6 + 0.5 + t * 0.05;

        // HSL-like color generation
        vec3 col1 = 0.5 + 0.5 * cos(6.2831 * (hue1 + vec3(0.0, 0.33, 0.67)));
        vec3 col2 = 0.5 + 0.5 * cos(6.2831 * (hue2 + vec3(0.0, 0.33, 0.67)));

        vec3 color = mix(col1, col2, n1);
        color = mix(color, vec3(high * 0.5 + 0.1), n2 * 0.3);

        // Overall intensity from audio energy
        float energy = (bass + mid + high) / 3.0;
        color *= 0.3 + energy * 0.8;

        // Vignette
        float vig = 1.0 - length((uv - 0.5) * 1.5);
        vig = smoothstep(0.0, 0.7, vig);
        color *= vig;

        fragColor = vec4(color, 1.0);
      }
    `;

    const vs = this._compileShader(gl.VERTEX_SHADER, vsSource);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return;

    this.program = gl.createProgram();
    gl.attachShader(this.program, vs);
    gl.attachShader(this.program, fs);
    gl.linkProgram(this.program);

    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      console.error('Shader link error:', gl.getProgramInfoLog(this.program));
      return;
    }

    // Fullscreen quad
    const positions = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(this.program, 'aPosition');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    // FFT texture (1D, 1024 wide)
    this.fftTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fftTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  _compileShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('Shader error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  start() {
    this.running = true;
    this.startTime = performance.now();
    this._render();
  }

  stop() {
    this.running = false;
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.displayWidth = rect.width;
    this.displayHeight = rect.height;
  }

  _render() {
    if (!this.running || !this.gl || !this.program) return;
    this.animationId = requestAnimationFrame(() => this._render());

    const gl = this.gl;
    const frequencyData = this.engine.getFrequencyData();

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);

    // Update FFT texture
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fftTexture);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.LUMINANCE,
      frequencyData.length, 1, 0,
      gl.LUMINANCE, gl.UNSIGNED_BYTE, frequencyData
    );

    // Set uniforms
    const time = (performance.now() - this.startTime) / 1000;
    gl.uniform1f(gl.getUniformLocation(this.program, 'uTime'), time);
    gl.uniform2f(gl.getUniformLocation(this.program, 'uResolution'), this.canvas.width, this.canvas.height);
    gl.uniform1i(gl.getUniformLocation(this.program, 'uFFT'), 0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  destroy() {
    this.stop();
    if (this.gl && this.fftTexture) {
      this.gl.deleteTexture(this.fftTexture);
    }
    // Don't lose the context — other visualizers may use the canvas
  }
}
