import assert from "node:assert/strict";
import { test } from "node:test";
import { clipPointerBounds, findBoardTarget, pointerGlide, pointerRestPose } from "../src/theme/pointerGeometry.ts";

test("PointerOverlay resolves original nested SVG IDs and follows the clipped viewport", () => {
  const article = { getAttribute: name => name === "data-board-id" ? "figure" : null };
  const nested = { getAttribute: name => ({
    "data-board-id": "svg:root/scale",
    id: "instance-8-svg:root/scale",
  })[name] ?? null };
  const rawSvg = { getAttribute: name => name === "id" ? "unwrapped-target" : null };
  const board = { querySelectorAll: selector => selector === "[data-board-id]" ? [article, nested] : [nested, rawSvg] };

  assert.equal(findBoardTarget(board, "svg:root/scale"), nested);
  assert.equal(findBoardTarget(board, "unwrapped-target"), rawSvg);
  assert.equal(findBoardTarget(board, "missing"), undefined);

  const viewport = { left: 0, top: 0, right: 600, bottom: 480 };
  const scroller = [{ frame: { left: 40, top: 60, right: 480, bottom: 320 }, x: true, y: true }];
  const visible = clipPointerBounds({ left: 24, top: 248, right: 225, bottom: 362 }, viewport, scroller);
  assert.deepEqual(visible, { left: 40, top: 248, right: 225, bottom: 320 });
  const afterScroll = clipPointerBounds({ left: 24, top: 138, right: 225, bottom: 252 }, viewport, scroller);
  assert.ok(Math.abs(pointerRestPose(afterScroll, viewport).y - 198.42) < 1e-6);
  assert.equal(clipPointerBounds({ left: 0, top: 321, right: 250, bottom: 378 }, viewport, scroller), null);
  assert.deepEqual(clipPointerBounds({ left: 80, top: 60, right: 80, bottom: 100 }, viewport, scroller),
    { left: 80, top: 60, right: 81, bottom: 100 });
  const start = { x: 10, y: 200, angle: 170 };
  const finish = { x: 110, y: 200, angle: -170 };
  const midpoint = pointerGlide(start, finish, 0.5);
  assert.equal(midpoint.x, 60);
  assert.ok(midpoint.y < start.y);
  assert.equal(midpoint.angle, 180);
});
