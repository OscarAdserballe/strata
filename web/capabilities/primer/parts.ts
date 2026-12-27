// A primer is read a part at a time: the part each was left at, and the one the room's arrow keys step.
import type { PageDeck } from "../live/HtmlSource.tsx";

const left = new Map<string, number>();
let open: { step(by: number): void } | null = null;
const hold: PageDeck["hold"] = (page) => {
  open = page;
  return () => { if (open === page) open = null; };
};

export const parts = {
  step(by: number): boolean { open?.step(by); return !!open; },
  /** how a primer is opened as a deck, at the part it was left at; `cards` are the ones its last part leads to */
  deck(primer: string, cards: { total: number; chosen: boolean } | null, choose: () => void): PageDeck {
    return { hold, at: left.get(primer) ?? 0, onPart: (at) => { left.set(primer, at); }, onEnd: choose,
      end: !cards?.total ? null : cards.chosen ? "Look again at the cards you kept" : cards.total === 1 ? "Choose whether to keep its card" : `Choose which of the ${cards.total} cards to keep` };
  },
};
