import type { DeckRead } from "../../../shared/types/index.ts";
import { fetched } from "../api.ts";
import { store, useQuery, type Fetched } from "../store.ts";
import { mutator as roomMutator, type Mutator, type Op } from "../mutate.ts";

export const deckLane = (slug: string): string => `deck:${slug}`;

export const deckOps = {
  setAside(slug: string, restore: boolean): Op<{ ok: boolean; cards: number }> {
    return {
      label: restore ? "put those cards back" : "set those cards aside",
      lanes: [deckLane(slug)],
      method: "POST",
      path: `/api/decks/${slug}/${restore ? "restore" : "ignore"}`,
      invalidates: [deckLane(slug)],
    };
  },
};

export const decks = {
  /** every card of the deck to the ignored pile (`restore`: every one back) */
  setAside: (slug: string, restore: boolean, m: Mutator = roomMutator) => m.release(deckOps.setAside(slug, restore)),
};

const deckKey = (slug: string): string => `deck-read:${slug}`;
const noDeck = async (): Promise<Fetched<DeckRead | null>> => ({ value: null, rev: 0, epoch: "", origin: "wire", stamp: 0 });

/** A deck read beside the one in hand; a source with none reads nothing. */
export function useDeck(slug: string | null): DeckRead | null | undefined {
  return useQuery<DeckRead | null>(slug ? deckKey(slug) : "deck-read-none", slug ? () => fetched<DeckRead>(`/api/decks/${slug}`) : noDeck, { tags: slug ? [deckLane(slug)] : [] });
}
export const refreshDeck = (slug: string): void => store.invalidate([deckLane(slug)]);
