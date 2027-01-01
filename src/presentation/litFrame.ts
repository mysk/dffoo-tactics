import type {
  GraphicsDevice,
  GraphicsPipeline,
  GraphicsShader,
  GraphicsTarget,
  GraphicsTexture,
  PipelineSource,
  ShaderSource,
  TargetRegion,
  UniformValues,
} from "@memoriaengine/graphics";
import { inverseMatrix, type Mat4 } from "@memoriaengine/math";
import { blurShader, lightShader, plainShader } from "./frameShaders.ts";
import { sun, sunCamera } from "./sun.ts";

/** What is drawn to, the screen where no target is named, and where on it. */
export type Frame = { target?: GraphicsTarget; viewport: TargetRegion };
type Whole = { shader: GraphicsShader; pipeline: GraphicsPipeline; values: UniformValues };

/**
 * The picture before it is shown. The scene is drawn into it, and once more in depth alone from the sun. Then it is
 * lit from the two and goes to where the frame was to be drawn.
 */
export class LitFrame {
  readonly #blur;
  readonly #light;
  readonly #dim;
  readonly #shade;
  #drawn?: GraphicsTarget;
  /** A small copy of the picture, and what in it glows. Each is blurred across from the first to the second. */
  #soft: GraphicsTarget[] = [];
  #glow: GraphicsTarget[] = [];
  #shown: Frame = { viewport: [0, 0, 1, 1] };

  constructor(private readonly device: GraphicsDevice) {
    this.#blur = this.#whole(blurShader);
    this.#light = this.#whole(lightShader, { depth: { compare: "always", write: true } });
    const darken = { source: "zero", destination: "src" } as const;
    this.#dim = this.#whole(plainShader, { blend: { color: darken, alpha: darken } });
    const side = Math.min(4096, device.limits.textureSize);
    this.#shade = device.createTarget({ width: side, height: side, color: false, depth: "read" });
  }

  /**
   * Draws what throws a shadow, as the sun sees it. Answers the draws made, and the frame that everything is then
   * drawn to until `show` brings it to `shown`.
   */
  begin(shown: Frame, casters: (frame: Frame) => number): { draws: number; frame: Frame } {
    const { device } = this;
    this.#shown = shown;
    const { width, height } = shown.target ?? device.screen;
    this.#fit(width, height);
    const side = this.#shade.width;
    device.clear(this.#shade, { depth: 1 });
    const draws = casters({ target: this.#shade, viewport: [0, 0, side, side] });
    device.clear(this.#drawn, { color: [0, 0, 0, 1], depth: 1 });
    return { draws, frame: { target: this.#drawn, viewport: shown.viewport } };
  }

  /** Darkens what has been drawn so far, so that what is drawn next stands out: 0 leaves it as it is. */
  dim(by: number): number {
    const left = [1 - by, 1 - by * 0.94, 1 - by * 0.78];
    this.#over(this.#dim, { target: this.#drawn, viewport: this.#shown.viewport }, this.#dim.values.set("uColour", left));
    return 1;
  }

  /** Lights the picture and shows it. `half` is how far the board reaches from its middle, `glow` how much of its glow is seen, `mood` what its light is multiplied by. */
  show(camera: Mat4, time: number, half: number, glow: number, mood: readonly [number, number, number]): number {
    const drawn = this.#drawn!;
    const { viewport } = this.#shown;
    this.#spread(drawn, this.#soft, 0);
    this.#spread(this.#soft[1], this.#glow, 0.8);
    this.#over(
      this.#light,
      this.#shown,
      this.#light.values
        .set("uWorld", inverseMatrix(camera) ?? camera)
        .set("uSunCamera", sunCamera)
        .set("uView", viewport)
        .set("uSize", [drawn.width, drawn.height])
        .set("uSun", sun)
        .set("uMood", mood)
        .set("uTime", time)
        .set("uShadeTexel", 1 / this.#shade.width)
        .set("uHalf", half)
        .set("uGlowing", glow)
        .set("uNear", (Math.hypot(camera[1], camera[5], camera[9]) * viewport[3]) / 2),
      [drawn.color!, drawn.depth!, this.#glow[1].color!, this.#shade.depth!],
    );
    return 5;
  }

  dispose() {
    this.#drop();
    for (const { shader, pipeline } of [this.#blur, this.#light, this.#dim]) {
      pipeline.destroy();
      shader.destroy();
    }
    this.#shade.destroy();
  }

  /** What draws one triangle over the whole view. */
  #whole(source: ShaderSource, state: Partial<PipelineSource> = {}): Whole {
    const shader = this.device.createShader(source);
    const pipeline = this.device.createPipeline({ shader, vertex: [], ...state });
    return { shader, pipeline, values: shader.uniforms() };
  }

  #over({ pipeline }: Whole, { target, viewport }: Frame, uniforms: UniformValues, textures?: GraphicsTexture[]) {
    this.device.draw({ target, viewport, pipeline, vertices: [], uniforms, textures, count: 3 });
  }

  #spread(from: GraphicsTarget, [first, second]: GraphicsTarget[], floor: number) {
    const { width, height } = first;
    for (const [image, target, step] of [
      [from, first, [1 / width, 0]],
      [first, second, [0, 1 / height]],
    ] as const) {
      const values = this.#blur.values
        .set("uTexel", [1 / width, 1 / height])
        .set("uStep", step)
        .set("uFloor", image === from ? floor : 0);
      this.#over(this.#blur, { target, viewport: [0, 0, width, height] }, values, [image.color!]);
    }
  }

  #fit(width: number, height: number) {
    if (this.#drawn?.width === width && this.#drawn.height === height) return;
    this.#drop();
    this.#drawn = this.device.createTarget({ width, height, depth: "fetch", smooth: true });
    const part = (share: number) =>
      [0, 1].map(() =>
        this.device.createTarget({
          width: Math.max(1, Math.ceil(width / share)),
          height: Math.max(1, Math.ceil(height / share)),
        }),
      );
    this.#soft = part(2);
    this.#glow = part(6);
  }

  #drop() {
    for (const target of [this.#drawn, ...this.#soft, ...this.#glow]) target?.destroy();
    this.#drawn = undefined;
    this.#soft = [];
    this.#glow = [];
  }
}
