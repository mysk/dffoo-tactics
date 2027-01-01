import { inverseMatrix, type Mat4 } from "@memoriaengine/runtime";
import { createProgram, releaseProgram } from "@memoriaengine/runtime/rendering";
import { blurFragment, lightFragment, plainFragment, wholeVertex } from "./frameShaders.ts";
import { sun, sunCamera } from "./sun.ts";

type Target = { framebuffer: WebGLFramebuffer; texture: WebGLTexture; width: number; height: number };
type View = readonly [x: number, y: number, width: number, height: number];

/**
 * The picture before it is shown. The scene is drawn into it, and once more in depth alone from the sun. Then it is
 * lit from the two and goes to whatever was being drawn to before.
 */
export class LitFrame {
  readonly #blur;
  readonly #light;
  readonly #dim;
  readonly #empty;
  readonly #shade;
  #size?: { width: number; height: number };
  #drawn?: { framebuffer: WebGLFramebuffer; colour: WebGLRenderbuffer; depth: WebGLRenderbuffer };
  #whole?: Target & { depth: WebGLTexture };
  /** A small copy of the picture, and what in it glows. Each is blurred across from the first to the second. */
  #soft: Target[] = [];
  #glow: Target[] = [];
  #view: View = [0, 0, 1, 1];
  #before: WebGLFramebuffer | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.#blur = createProgram(gl, wholeVertex, blurFragment);
    this.#light = createProgram(gl, wholeVertex, lightFragment);
    this.#dim = createProgram(gl, wholeVertex, plainFragment);
    this.#empty = gl.createVertexArray();
    const side = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
    const before = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const texture = this.#texture(gl.DEPTH_COMPONENT24, side, side, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, before);
    this.#shade = { framebuffer, texture, side };
  }

  /** Draws what throws a shadow, as the sun sees it. Then everything drawn goes into the picture until `show`. */
  begin(casters: () => number): number {
    const { gl } = this;
    this.#before = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    const [x, y, width, height] = gl.getParameter(gl.VIEWPORT) as Int32Array;
    this.#view = [x, y, width, height];
    this.#fit(gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#shade.framebuffer);
    gl.viewport(0, 0, this.#shade.side, this.#shade.side);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 3);
    const draws = casters();
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#drawn!.framebuffer);
    gl.viewport(x, y, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    return draws;
  }

  /** Darkens what has been drawn so far, so that what is drawn next stands out: 0 leaves it as it is. */
  dim(by: number): number {
    const { gl } = this;
    const left = [1 - by, 1 - by * 0.94, 1 - by * 0.78] as const;
    gl.useProgram(this.#dim);
    gl.uniform3f(gl.getUniformLocation(this.#dim, "uColour"), ...left);
    gl.bindVertexArray(this.#empty);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.bindVertexArray(null);
    return 1;
  }

  /** Lights the picture and shows it. `half` is how far the board reaches from its middle, `glow` how much of its glow is seen, `mood` what its light is multiplied by. */
  show(camera: Mat4, time: number, half: number, glow: number, mood: readonly [number, number, number]): number {
    const { gl } = this;
    const { width, height } = this.#size!;
    const whole = this.#whole!;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.#drawn!.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, whole.framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.#empty);
    this.#spread(whole, this.#soft, 0);
    this.#spread(this.#soft[1], this.#glow, 0.8);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#before);
    gl.viewport(...this.#view);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);
    const at = (name: string) => gl.getUniformLocation(this.#light, name);
    gl.useProgram(this.#light);
    const images = {
      uColour: whole.texture,
      uDepth: whole.depth,
      uGlow: this.#glow[1].texture,
      uShade: this.#shade.texture,
    };
    Object.entries(images).forEach(([name, texture], slot) => {
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(at(name), slot);
    });
    gl.uniformMatrix4fv(at("uWorld"), false, inverseMatrix(camera) ?? camera);
    gl.uniformMatrix4fv(at("uSunCamera"), false, sunCamera);
    gl.uniform4f(at("uView"), ...this.#view);
    gl.uniform2f(at("uSize"), width, height);
    gl.uniform3f(at("uSun"), ...sun);
    gl.uniform3f(at("uMood"), ...mood);
    gl.uniform1f(at("uTime"), time);
    gl.uniform1f(at("uShadeTexel"), 1 / this.#shade.side);
    gl.uniform1f(at("uHalf"), half);
    gl.uniform1f(at("uGlowing"), glow);
    gl.uniform1f(at("uNear"), (Math.hypot(camera[1], camera[5], camera[9]) * this.#view[3]) / 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthFunc(gl.LEQUAL);
    // The next frame draws into these again: a texture left bound would be read as it is written.
    for (let slot = 3; slot >= 0; slot--) {
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.bindVertexArray(null);
    return 5;
  }

  dispose() {
    const { gl } = this;
    this.#drop();
    for (const program of [this.#blur, this.#light, this.#dim]) releaseProgram(gl, program);
    gl.deleteVertexArray(this.#empty);
    gl.deleteFramebuffer(this.#shade.framebuffer);
    gl.deleteTexture(this.#shade.texture);
  }

  #spread(from: Target, [first, second]: Target[], floor: number) {
    const { gl } = this;
    const at = (name: string) => gl.getUniformLocation(this.#blur, name);
    gl.useProgram(this.#blur);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(at("uImage"), 0);
    gl.viewport(0, 0, first.width, first.height);
    gl.uniform2f(at("uTexel"), 1 / first.width, 1 / first.height);
    for (const [image, target, step] of [
      [from, first, [1 / first.width, 0]],
      [first, second, [0, 1 / first.height]],
    ] as const) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.bindTexture(gl.TEXTURE_2D, image.texture);
      gl.uniform2f(at("uStep"), step[0], step[1]);
      gl.uniform1f(at("uFloor"), image === from ? floor : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  #fit(width: number, height: number) {
    if (this.#size?.width === width && this.#size.height === height) return;
    this.#drop();
    const { gl } = this;
    this.#size = { width, height };
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    const store = (format: number, attachment: number) => {
      const buffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
      return buffer;
    };
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    this.#drawn = {
      framebuffer,
      colour: store(gl.RGBA8, gl.COLOR_ATTACHMENT0),
      depth: store(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT),
    };
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    const whole = this.#target(width, height);
    const depth = this.#texture(gl.DEPTH_COMPONENT24, width, height, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    this.#whole = { ...whole, depth };
    const part = (share: number) =>
      [0, 1].map(() => this.#target(Math.max(1, Math.ceil(width / share)), Math.max(1, Math.ceil(height / share))));
    this.#soft = part(2);
    this.#glow = part(6);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  #target(width: number, height: number): Target {
    const { gl } = this;
    const texture = this.#texture(gl.RGBA8, width, height, gl.LINEAR);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { framebuffer, texture, width, height };
  }

  #texture(format: number, width: number, height: number, filter: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  #drop() {
    const { gl } = this;
    if (this.#drawn) {
      gl.deleteFramebuffer(this.#drawn.framebuffer);
      gl.deleteRenderbuffer(this.#drawn.colour);
      gl.deleteRenderbuffer(this.#drawn.depth);
    }
    if (this.#whole) gl.deleteTexture(this.#whole.depth);
    for (const target of [this.#whole, ...this.#soft, ...this.#glow]) {
      if (!target) continue;
      gl.deleteFramebuffer(target.framebuffer);
      gl.deleteTexture(target.texture);
    }
    this.#drawn = this.#whole = this.#size = undefined;
    this.#soft = [];
    this.#glow = [];
  }
}
