import type { Worn } from './analyst';
import { clamp } from './mouth';
import { CELL, type TeethSheet } from './teeth';
import { placeOf } from './track';

// Draws the camera's frame with the design over the teeth, cut off by the lips.

const CORNERS = `attribute vec2 place;attribute vec4 tooth;uniform vec4 view;varying vec2 at;varying vec4 on;
void main(){at=place;on=tooth;gl_Position=vec4(place.x*view.x+view.z,-(place.y*view.y+view.w),0.,1.);}`;
const FRAME = `precision highp float;uniform sampler2D picture;uniform vec2 size;varying vec2 at;varying vec4 on;
void main(){gl_FragColor=vec4(texture2D(picture,at/size).rgb,1.);}`;
// on: across the tooth's picture, down it, its column, and which tooth it is.
const TEETH = `precision highp float;uniform sampler2D picture;uniform vec2 lips[20];uniform float mouth,open,light,iced,time,yaw,shade;uniform vec3 tint;varying vec2 at;varying vec4 on;
float inLips(vec2 p){float d=1e9;float s=-1.;for(int i=0;i<20;i++){vec2 a=lips[i];vec2 b=(i==19)?lips[0]:lips[i+1>19?19:i+1];vec2 e=b-a,w=p-a;vec2 r=w-e*clamp(dot(w,e)/max(dot(e,e),1e-4),0.,1.);d=min(d,dot(r,r));if(((a.y>p.y)!=(b.y>p.y))&&(p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x))s=-s;}return s*sqrt(d);}
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
 vec2 uv=vec2((on.z*${CELL.w}.+${CELL.pad}.+on.x*${CELL.w - 2 * CELL.pad}.)/${CELL.w * 6}.,(${CELL.pad}.+on.y*${CELL.h - 2 * CELL.pad}.)/${CELL.h}.);
 vec4 cap=texture2D(picture,uv);
 float depth=inLips(at)/mouth;float seen=smoothstep(-.012,.012,depth)*open;
 if(on.x<0.||on.x>1.||on.y<0.||on.y>1.)cap=vec4(0.);
 if(shade>0.){gl_FragColor=vec4(0.,0.,0.,cap.a*seen*shade);return;}
 vec3 c=cap.rgb*tint*light;c=(c-.5)*1.1+.49;
 float grey=dot(cap.rgb,vec3(.33));
 float sweep=exp(-pow((on.x-.5+(on.w-2.5)*.28-yaw*2.6)/.17,2.));
 c+=(1.-iced)*sweep*.16*cap.rgb*light;
 vec2 cell=floor(on.xy*vec2(9.,10.))+on.w*13.;float r=hash(cell);float twinkle=pow(max(0.,sin(r*40.+yaw*38.+time*(.5+r))),24.);
 vec2 f=fract(on.xy*vec2(9.,10.))-.5;float star=max(0.,1.-9.*abs(f.x*f.y)*8.-length(f)*1.9);
 c+=iced*twinkle*star*1.1*smoothstep(.55,.85,grey)*light;
 c*=clamp(.5+depth*7.,.5,1.);
 float a=cap.a*seen;gl_FragColor=vec4(clamp(c,0.,1.)*a,a);}`;

/** Side teeth first, so the front ones lie over them as a set does. */
const ORDER = [0, 5, 1, 4, 2, 3];

export class Mirror {
  readonly canvas = document.createElement('canvas');
  private gl: WebGLRenderingContext;
  private frameProgram: WebGLProgram;
  private teethProgram: WebGLProgram;
  private corners: WebGLBuffer;
  private frames: { texture: WebGLTexture; width: number; height: number }[];
  private sheetTexture: WebGLTexture;
  private sheet: TeethSheet | null = null;
  private places = new Map<string, WebGLUniformLocation | null>();

  /** `held`: how many camera frames it keeps at once. */
  constructor(held: number) {
    const gl = this.canvas.getContext('webgl', { antialias: false, depth: false, stencil: false, premultipliedAlpha: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('No WebGL');
    this.gl = gl;
    this.frameProgram = this.program(FRAME);
    this.teethProgram = this.program(TEETH);
    this.corners = gl.createBuffer()!;
    this.frames = Array.from({ length: held }, () => ({ texture: this.texture(), width: 0, height: 0 }));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.sheetTexture = this.texture();
  }

  private program(fragment: string) {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, CORNERS],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return program;
  }

  private texture() {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return texture;
  }

  private uniform(program: WebGLProgram, name: string) {
    const key = `${program === this.frameProgram ? 'f' : 't'}${name}`;
    if (!this.places.has(key)) this.places.set(key, this.gl.getUniformLocation(program, name));
    return this.places.get(key)!;
  }

  wear(sheet: TeethSheet) {
    const { gl } = this;
    this.sheet = sheet;
    // A tooth is a third of its picture's size on screen: halve it first, twice as smooth as reading single pixels.
    const small = document.createElement('canvas');
    small.width = sheet.canvas.width / 2;
    small.height = sheet.canvas.height / 2;
    const context = small.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(sheet.canvas, 0, 0, small.width, small.height);
    gl.bindTexture(gl.TEXTURE_2D, this.sheetTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, small);
  }

  private quads(program: WebGLProgram, points: number[], mode: number) {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.DYNAMIC_DRAW);
    const place = gl.getAttribLocation(program, 'place');
    const tooth = gl.getAttribLocation(program, 'tooth');
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 2, gl.FLOAT, false, 24, 0);
    if (tooth >= 0) {
      gl.enableVertexAttribArray(tooth);
      gl.vertexAttribPointer(tooth, 4, gl.FLOAT, false, 24, 8);
    }
    gl.drawArrays(mode, 0, points.length / 6);
  }

  /** Keeps a frame of the camera (or a photo) to draw later. */
  hold(slot: number, source: HTMLVideoElement | HTMLCanvasElement, width: number, height: number) {
    const { gl } = this;
    const frame = this.frames[slot];
    gl.bindTexture(gl.TEXTURE_2D, frame.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    frame.width = width;
    frame.height = height;
  }

  /** A held frame, filling the canvas, with the set on it. */
  draw(slot: number, worn: Worn | null, now: number) {
    const { gl, canvas } = this;
    const { texture, width: w, height: h } = this.frames[slot];
    if (!w) return;
    const s = Math.max(canvas.width / w, canvas.height / h);
    const [x, y] = [(2 * s) / canvas.width, (2 * s) / canvas.height];
    const view = [x, y, (-x * w) / 2, (-y * h) / 2];
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(this.frameProgram);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform4fv(this.uniform(this.frameProgram, 'view'), view);
    gl.uniform2f(this.uniform(this.frameProgram, 'size'), w, h);
    this.quads(this.frameProgram, [0, 0, 0, 0, 0, 0, w, 0, 0, 0, 0, 0, 0, h, 0, 0, 0, 0, w, h, 0, 0, 0, 0], gl.TRIANGLE_STRIP);
    if (!worn || !this.sheet) return;

    const { pose, mouth, open, boxes } = worn;
    if (!open || pose.shown < 0.02) return;
    const program = this.teethProgram;
    const set = (name: string, value: number) => gl.uniform1f(this.uniform(program, name), value);
    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindTexture(gl.TEXTURE_2D, this.sheetTexture);
    gl.uniform4fv(this.uniform(program, 'view'), view);
    gl.uniform2fv(this.uniform(program, 'lips[0]'), worn.lips);
    gl.uniform3fv(this.uniform(program, 'tint'), worn.tint);
    set('mouth', mouth);
    set('open', open * pose.shown);
    set('time', now / 1000);
    set('yaw', pose.yaw);
    // A soft shadow under the set, then the set.
    for (const shade of [0.16, 0]) {
      set('shade', shade);
      for (const i of ORDER) {
        const tooth = this.sheet.teeth[i];
        if (!tooth) continue;
        set('iced', tooth.iced ? 1 : 0);
        set('light', clamp(worn.light * pose.gain * (tooth.iced ? 1.12 : 1), 0.4, 1.2));
        const b = boxes[i];
        const [bw, bh] = [b[2] - b[0], b[3] - b[1]];
        const grow = shade ? 0.035 : 0;
        const x0 = b[0] - (tooth.left + grow) * bw;
        const x1 = b[2] + (tooth.right + grow) * bw;
        const y0 = b[1] - (tooth.top + grow) * bh;
        const y1 = b[3] + (tooth.bottom + grow) * bh;
        const points: number[] = [];
        const corner = (u: number, v: number) => {
          const p = placeOf(pose, x0 + (x1 - x0) * u, y0 + (y1 - y0) * v);
          return [p[0], p[1], u, v, i, i];
        };
        for (let r = 0; r < 2; r++)
          for (let c = 0; c < 4; c++) {
            const [A, B, C, D] = [corner(c / 4, r / 2), corner((c + 1) / 4, r / 2), corner(c / 4, (r + 1) / 2), corner((c + 1) / 4, (r + 1) / 2)];
            points.push(...A, ...B, ...C, ...B, ...D, ...C);
          }
        this.quads(program, points, gl.TRIANGLES);
      }
    }
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
