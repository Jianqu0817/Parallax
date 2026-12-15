export type Bounds = { left: number; top: number; right: number; bottom: number };
export type Pose = { x: number; y: number; angle: number };
export type Clip = { frame: Bounds; x: boolean; y: boolean };

export function findBoardTarget(board: ParentNode, targetId: string): Element | undefined {
  // Sanitized SVGs namespace their DOM id but preserve the original pointer id.
  const target = Array.from(board.querySelectorAll("[data-board-id]")).find(node => node.getAttribute("data-board-id") === targetId);
  return target ?? Array.from(board.querySelectorAll("svg [id]")).find(node => node.getAttribute("id") === targetId);
}

export function clipPointerBounds(rect: Bounds, viewport: Bounds, clips: Clip[]): Bounds | null {
  if (rect.left === rect.right && rect.top === rect.bottom) return null;
  let left = Math.max(rect.left, viewport.left);
  let top = Math.max(rect.top, viewport.top);
  // Vertical and horizontal SVG strokes may have zero width or height.
  let right = Math.min(rect.right + (rect.left === rect.right ? 1 : 0), viewport.right);
  let bottom = Math.min(rect.bottom + (rect.top === rect.bottom ? 1 : 0), viewport.bottom);
  for (const { frame, x, y } of clips) {
    if (x) {
      left = Math.max(left, frame.left);
      right = Math.min(right, frame.right);
    }
    if (y) {
      top = Math.max(top, frame.top);
      bottom = Math.min(bottom, frame.bottom);
    }
  }
  const round = (value: number) => Math.round(value * 4) / 4;
  const result = { left: round(left), top: round(top), right: round(right), bottom: round(bottom) };
  return result.right > result.left && result.bottom > result.top ? result : null;
}

export function pointerRestPose(bounds: Bounds, viewport: Bounds): Pose {
  const x = bounds.right - Math.min(12, (bounds.right - bounds.left) * 0.15);
  const y = bounds.top + (bounds.bottom - bounds.top) * 0.53;
  const dx = viewport.right - x > 105 ? 92 : -92;
  const dy = viewport.bottom - y > 69 ? 51 : -51;
  return { x, y, angle: Math.atan2(dy, dx) * 180 / Math.PI };
}

export function pointerGlide(from: Pose, to: Pose, time: number): Pose {
  const progress = time * time * (3 - 2 * time);
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const lift = Math.min(36, distance * 0.18) * 4 * progress * (1 - progress);
  const angleDelta = ((to.angle - from.angle + 540) % 360) - 180;
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress - lift,
    angle: from.angle + angleDelta * progress,
  };
}
