import type { Layout } from '../music/keyboard'
import type { Pose } from './motion'

export function scene(
  canvas: HTMLCanvasElement,
  badges: HTMLElement[],
): {
  draw(layout: Layout, poses: Pose[], numbers: boolean): void
  dispose(): void
}
