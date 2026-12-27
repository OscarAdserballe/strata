import type { LakeText } from "../../../shared/types/lake.ts";
import { mergeText } from "../../data/entities/lake.ts";

export interface Stash { get(): string | null; set(v: string | null): void }
const lines = (t: string): string[] => t.split("\n").map((l) => l.trimEnd());
/** The lines the saved answer holds and the text sent didn't: another tab's. */
export const theirsIn = (saved: string, sent: string): string => { const mine = new Set(lines(sent)); return lines(saved).filter((l) => l && !mine.has(l)).join("\n"); };

/** One text being written. One save is out at a time: a second one queued behind a merge would send words that never saw it. */
export class Draft {
  now: string | null;
  private out = false;
  private again = false;
  private readonly send: (text: string) => Promise<LakeText>;
  private readonly stash: Stash;
  private readonly changed: (now: string | null, saved?: string) => void;
  constructor(held: string, send: (text: string) => Promise<LakeText>, stash: Stash, changed: (now: string | null, saved?: string) => void) {
    this.send = send; this.stash = stash; this.changed = changed;
    const left = stash.get();
    this.now = left === null || left === held ? null : mergeText(left, held);
  }
  type(v: string): void { this.now = v; this.stash.set(v); this.changed(v); }
  /** Asked again while a save is out, the newer words go when it lands; until then they are on the device. */
  async save(): Promise<void> {
    if (this.now === null) { this.stash.set(null); return; }
    if (this.out) { this.again = true; return; }
    const sent = this.now;
    this.out = true; this.again = false;
    try {
      const saved = await this.send(sent), more = theirsIn(saved.text, sent);
      if (this.now === sent) { this.now = null; this.stash.set(null); }
      else if (more) this.type(mergeText(this.now, more));
      this.changed(this.now, sent);
    } catch { /* the draft stays on the device, and Unsaved offers the retry */ }
    finally { this.out = false; }
    if (this.again && this.now !== null) void this.save();
  }
}
