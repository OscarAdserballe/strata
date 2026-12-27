// One push of a wheel or trackpad is one step: a trackpad goes on sending its glide for a second after the fingers lift.

export interface Glide { sum: number; last: number; size: number; since: number }
export const HELD: Glide = { sum: 0, last: 0, size: 0, since: 0 };

const PAUSE = 160, REST = 650, PUSH = 30;

/** What a wheel event by `by` at time `now` does: a step up or down, or nothing yet. */
export function glide(h: Glide, by: number, now: number): { held: Glide; step: -1 | 0 | 1 } {
  const size = Math.abs(by), fresh = now - h.last > PAUSE;
  let sum = fresh ? 0 : h.sum, since = fresh ? 0 : h.since;
  // a new push inside the last one's glide comes as a sudden rise; the glide itself only fades
  if (since && !(size > h.size * 1.6 + 6 && now - since > REST)) return { held: { sum: 0, last: now, size, since }, step: 0 };
  sum += by;
  if (Math.abs(sum) < PUSH) return { held: { sum, last: now, size, since: 0 }, step: 0 };
  since = now;
  return { held: { sum: 0, last: now, size, since }, step: sum > 0 ? 1 : -1 };
}
