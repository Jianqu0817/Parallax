import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BeatPlayer } from "../src/components/classroom/BeatPlayer.ts";

const script = JSON.parse(readFileSync(new URL("../src/app/paperLesson.json", import.meta.url), "utf8"));

test("BeatPlayer keeps explicit action beats together and splits uncued prose at semantic boundaries", () => {
  const beats = [];
  const player = new BeatPlayer(beat => beats.push(beat));

  for (const event of script) {
    if (event.type === "text_message_content") {
      // Chunk edges are transport details, not performance cues.
      for (const part of event.payload.delta.match(/[\s\S]{1,7}/g)) {
        player.feed({ ...event, payload: { ...event.payload, delta: part } });
      }
    } else {
      player.feed(event);
    }
  }

  assert.equal(beats.length, 8);
  assert.deepEqual(beats.map(beat => beat.index), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(beats[0].cues.find(cue => cue.type === "whiteboard_patch").payload.block.element_id, "attention-flow");
  assert.equal(beats[1].cues.find(cue => cue.type === "stage_directive").payload.pointer.target_id, "score-product");
  assert.equal(beats[2].cues.find(cue => cue.type === "stage_directive").payload.pointer.target_id, "score-scale");
  assert.match(beats[3].text, /两行里都是同一个词排第一。别只看名次/);
  assert.match(beats[5].text, /Softmax/);
  assert.equal(beats[6].role, "user");
  assert.equal(beats[7].cues.find(cue => cue.type === "stage_directive").payload.beat_index, 5);

  const prose = "First, the original scores are compared. Then each score is divided by the same factor. The ranking stays the same, but the gaps shrink. Finally, these gaps become softmax weights.";
  const live = [];
  const livePlayer = new BeatPlayer(beat => live.push(beat));
  livePlayer.feed({ type: "text_message_content", payload: { delta: prose }, turn_id: "live" });
  livePlayer.feed({ type: "run_finished", payload: {}, turn_id: "live" });
  assert.ok(live.length >= 2 && live.length <= 4);
  assert.equal(live.map(beat => beat.text).join(" "), prose);
});

test("BeatPlayer keeps a formula together across sentence boundaries and streamed chunks", () => {
  const beats = [];
  const player = new BeatPlayer(beat => beats.push(beat));
  const feed = delta => player.feed({ type: "text_message_content", payload: { delta }, turn_id: "live" });
  feed("这是一段足够长的课堂推导，我们先逐步比较下面的两个量，使用这个公式：\\");
  feed("[x=\\text{成立！}");
  assert.equal(beats.length, 0);
  feed("+1\\]。再把结果代回题目。");
  player.feed({ type: "run_finished", payload: {}, turn_id: "live" });
  assert.ok(beats[0].text.includes("\\[x=\\text{成立！}+1\\]"));
});
