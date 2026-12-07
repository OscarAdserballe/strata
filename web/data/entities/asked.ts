import type { AskedResponse } from "../../../shared/types/index.ts";
import { fetched } from "../api.ts";
import { store, useQuery } from "../store.ts";

export const askedKey = (board: string): string => `asked:${board}`;

/** Everything asked and noted on a board; asked anew each time the screen opens, since a turn streams past the save path. */
export function useAsked(board: string): AskedResponse | undefined {
  const key = askedKey(board);
  return useQuery<AskedResponse>(key, () => fetched<AskedResponse>(`/api/boards/${board}/asked`), { tags: [key] });
}
export const refreshAsked = (board: string): void => store.invalidate([askedKey(board)]);
