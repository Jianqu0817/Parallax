import type { ClassroomEvent, Cue } from "../../app/protocol";
import { mathSafeSpeechCut } from "../markdownMath.ts";

export type Beat = {
  role: "user" | "assistant";
  text: string;
  cues: Cue[];
  turnId: string;
  index: number;
};

const semanticBoundary = /[。！？!?](?:[”’」])?|\.(?=\s)|\n{2,}/g;
const minBeatLength = 32;
const maxBeatLength = 136;
const maxProseBeats = 4;

function proseBoundary(text: string): number {
  for (const match of text.matchAll(semanticBoundary)) {
    const end = match.index + match[0].length;
    if (end >= minBeatLength) return mathSafeSpeechCut(text, end);
  }
  if (text.length <= maxBeatLength) return 0;
  const pause = Math.max(...["，", "；", ",", ";", " "].map(mark => text.lastIndexOf(mark, maxBeatLength) + 1));
  // A hard cut suits unspaced Chinese; wait for the next gap rather than split an English word.
  if (pause >= minBeatLength) return mathSafeSpeechCut(text, pause);
  return /[\p{Script=Han}]/u.test(text.slice(0, maxBeatLength)) ? mathSafeSpeechCut(text, maxBeatLength) : 0;
}

/** Assemble SSE speech and actions into beats consumed by the classroom store. */
export class BeatPlayer {
  private buffer = "";
  private pending: Cue[] = [];
  private scheduled = new Map<number, Cue[]>();
  private speaker: Beat["role"] = "assistant";
  private turn = "";
  private index = 0;
  private proseBeats = 0;

  private readonly emit: (beat: Beat) => void;

  constructor(emit: (beat: Beat) => void) {
    this.emit = emit;
  }

  private line(text: string) {
    const cues = [...this.pending, ...(this.scheduled.get(this.index) ?? [])];
    this.pending = [];
    this.scheduled.delete(this.index);
    const index = this.index++;
    this.emit({ role: this.speaker, text: text.trim(), cues, index, turnId: this.turn });
  }

  private flushLine() {
    if (this.buffer.trim()) this.line(this.buffer);
    this.buffer = "";
  }

  finish() {
    this.flushLine();
    this.pending.push(...Array.from(this.scheduled.values()).flat());
    this.scheduled.clear();
    if (!this.pending.length) return;
    const card = this.pending.findLast(cue => cue.type === "interaction_card");
    this.line(card?.payload.prompt ?? "");
  }

  feed(event: ClassroomEvent) {
    if (event.visibility === "internal") return;
    if (event.type === "run_started" || (event.turn_id && event.turn_id !== this.turn)) {
      this.finish();
      this.turn = event.turn_id ?? "";
      this.index = 0;
      this.speaker = "assistant";
      this.proseBeats = 0;
    }

    switch (event.type) {
      case "run_finished":
      case "run_error":
        this.finish();
        break;
      case "text_message_start":
        this.flushLine();
        if (event.payload.role === "user" && this.pending.some(cue => cue.type === "interaction_card")) this.finish();
        this.speaker = event.payload.role === "user" ? "user" : "assistant";
        this.proseBeats = 0;
        break;
      case "text_message_end":
        this.flushLine();
        break;
      case "text_message_content": {
        this.buffer += this.buffer ? event.payload.delta : event.payload.delta.trimStart();
        if (this.speaker !== "assistant") break;
        while (this.proseBeats < maxProseBeats - 1) {
          // Author-supplied stage cues define a complete beat, including any natural pauses.
          if (this.pending.some(cue => cue.type === "stage_directive") || this.scheduled.has(this.index)) break;
          const cut = proseBoundary(this.buffer);
          if (!cut) break;
          const line = this.buffer.slice(0, cut);
          this.buffer = this.buffer.slice(cut).trimStart();
          this.proseBeats++;
          this.line(line);
        }
        break;
      }
      case "stage_directive": {
        this.flushLine();
        const targetBeat = event.payload.beat_index ?? this.index;
        if (targetBeat > this.index) {
          this.scheduled.set(targetBeat, [...(this.scheduled.get(targetBeat) ?? []), event]);
        } else {
          this.pending.push(event);
        }
        break;
      }
      case "whiteboard_patch":
      case "source_highlight":
      case "stage_change":
      case "interaction_card":
      case "evidence_logged":
        this.flushLine();
        this.pending.push(event);
        break;
    }
  }
}
