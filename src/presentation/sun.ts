import type { Mat4, Vec3 } from "@memoriaengine/runtime";

export const unit = ([x, y, z]: Vec3): Vec3 => {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
};

/** The way to the sun: low in the west, so that everything throws a shadow across the board. */
export const sun = unit([-0.78, 0.74, 0.3]);
/** Level, and square to the sun: what a flat picture is spread along to throw its whole shadow. */
export const acrossSun = unit([sun[2], 0, -sun[0]]);

/** How far from the middle of the board shadows are drawn, and how deep the sun looks. */
const reach = 1750;
const depth = 5200;
export const sunEye = sun.map((value) => value * (depth / 2)) as Vec3;
const over: Vec3 = [
  sun[1] * acrossSun[2] - sun[2] * acrossSun[1],
  sun[2] * acrossSun[0] - sun[0] * acrossSun[2],
  sun[0] * acrossSun[1] - sun[1] * acrossSun[0],
];

/** The board as the sun sees it, from far enough that its rays are parallel. */
export const sunCamera: Mat4 = Float32Array.from([
  ...[0, 1, 2].flatMap((axis) => [acrossSun[axis] / reach, over[axis] / reach, (-2 * sun[axis]) / depth, 0]),
  ...[0, 0, 0, 1],
]);
