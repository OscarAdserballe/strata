export type KeyRow = readonly [keys: string, what: string];
export type KeyGroup = readonly [title: string, rows: readonly KeyRow[]];

export const ROOM: readonly KeyGroup[] = [
  ["the deck", [
    ["space", "show the answer"],
    ["⇧space", "back"],
    ["n / p", "next / previous card"],
    ["1–4", "answer a multiple choice question"],
    ["1 / 2", "missed / got it"],
    ["↵", "open the card in its source"],
    ["e", "edit this card (⌘↵ saves · esc cancels)"],
    ["r", "choose which cards to keep"],
  ]],
  ["the page", [
    ["j / k", "scroll"],
    ["^d / ^u", "half a page"],
    ["pinch", "zoom the page (now {pz}%)"],
    ["t", "switch between the source and its concept tree"],
    ["⌘F", "find in the source (↵ next · ⇧↵ previous · esc closes)"],
    ["o", "show only cards, shuffled across the board"],
    ["x", "cram the sources you choose"],
    ["g", "show or hide the primer beside a PDF, or the source beside the cards you are choosing"],
    ["← / →", "previous / next part of the primer"],
    ["i", "show the primer's plan"],
  ]],
  ["marking", [
    ["⌥1–⌥5", "switch mode: Read · Highlight · Note · Ask · Card"],
    ["select", "highlight, note, ask or make a card, depending on the mode"],
    ["click", "open a highlight, note or card"],
    ["esc", "save and close the note"],
    ["⌘Z / ⌘Y", "undo / redo the last mark"],
    ["remove", "delete the mark, from its open note"],
  ]],
  ["moving", [
    ["h", "the project page"],
    ["esc", "back"],
    ["click a book", "open its chapters"],
    ["click a row", "open it"],
    ["b", "all boards"],
  ]],
  ["Strata", [
    ["f", "full screen (f or esc leaves)"],
    ["⌥N / Alt+N", "open the notepad (esc closes it)"],
    ["-  /  =", "smaller / larger text (now {ui}%)"],
    ["↓ / ↑", "move in the board picker (↵ picks · esc closes)"],
    ["← / →", "previous / next step in the tour"],
  ]],
];

export const REVIEW: readonly KeyGroup[] = [
  ["the review", [
    ["space", "show the answer"],
    ["1–4", "answer a multiple choice"],
    ["1 / 2", "missed / got it"],
    ["↵", "open the card in its source, once answered"],
    ["e", "edit this card (⌘↵ saves · esc cancels)"],
    ["esc", "close the editor, then end the review"],
  ]],
];

export const CRAM: readonly KeyGroup[] = [
  ["the cram", [
    ["↵ / space", "start the round"],
    ["space", "reveal"],
    ["1–4", "answer a multiple choice"],
    ["1 / 2", "missed / got it; after a round, repeat the missed cards / all cards"],
    ["d", "leave this card out of the cram"],
    ["e", "edit this card (⌘↵ saves · esc cancels)"],
    ["↵", "open the card in its source, once answered"],
    ["esc", "back one step"],
  ]],
];

export const KEEPS: readonly KeyGroup[] = [
  ["choosing one at a time", [
    ["s", "keep the card"],
    ["x", "leave it"],
    ["↑ / ↓", "back one / on one, without choosing"],
    ["e", "edit the card"],
    ["g", "with the source beside the cards, or the cards on their own"],
    ["esc", "done"],
  ]],
  ["all the cards", [
    ["↓ / ↑ · j / k", "move through the deck"],
    ["↵", "open or close the card"],
    ["s", "keep or remove the card"],
    ["e", "edit or delete the card"],
    ["click a row", "open the card"],
    ["esc", "back one level"],
  ]],
];

export const EVERYWHERE: readonly KeyGroup[] = [
  ["everywhere", [
    ["/", "ask a question"],
    ["esc", "close what’s on top"],
    ["?", "this sheet"],
  ]],
];

export const SHEETS: Readonly<Record<string, readonly KeyGroup[]>> = { board: ROOM, review: REVIEW, cram: CRAM, keeps: KEEPS };
