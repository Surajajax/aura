import {
  EffectsSchema,
  type Effects,
} from "../../contracts/timeline";

import { createGPURenderer } from "./webgpu";
import { createCanvasRenderer } from "./canvas";

export async function createRenderer(
  width: number,
  height: number,
  effects: Effects
) {
  const validated = EffectsSchema.parse(effects);

  try {
    return await createGPURenderer(
      width,
      height,
      validated
    );
  } catch {
    return createCanvasRenderer(
      width,
      height,
      validated
    );
  }
}