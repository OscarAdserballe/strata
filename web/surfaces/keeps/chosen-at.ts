// Where choosing a deck's keeps had got to, on this device: the server holds what was kept, not what was passed over.
export interface ChosenAt { at: string | null; left: string[] }
const keyOf = (slug: string): string => "strata.choose." + slug;

export const chosenAt = {
  read(slug: string): ChosenAt {
    try {
      const v = JSON.parse(localStorage.getItem(keyOf(slug)) || "{}");
      return { at: typeof v.at === "string" ? v.at : null, left: Array.isArray(v.left) ? v.left.filter((x: unknown) => typeof x === "string") : [] };
    } catch { return { at: null, left: [] }; }
  },
  write(slug: string, v: ChosenAt): void {
    try { localStorage.setItem(keyOf(slug), JSON.stringify(v)); } catch { /* private mode, quota */ }
  },
};
