import { test } from "node:test";
import assert from "node:assert/strict";
import { pageOrder } from "./page-order.ts";

const q = (id: string, ord: number, quote: string, page?: number) => ({ id, ord, source: `${page ? `p. ${page} · ` : ""}quote: ${JSON.stringify(quote)}` });
const ids = (cs: { id: string }[]) => cs.map((c) => c.id).join(" ");
const page1 = "First words of all come here. Then a second line follows them. A third line closes the page.";
const page2 = "The next page opens with this. It ends with these few words.";

test("cards come in the order their words do: by page, then down it", () => {
  const cards = [q("end", 1, "ends with these few words", 2), q("third", 2, "A third line closes the page", 1),
    q("first", 3, "First words of all come here", 1), q("next", 4, "page opens with this", 2)];
  assert.equal(ids(pageOrder(cards, { pages: [page1, page2] })), "first third next end");
});

test("without the page's text they keep the deck's order inside a page", () => {
  const cards = [q("b", 2, "ends with these few words", 2), q("a", 1, "page opens with this", 2), q("z", 3, "First words of all come here", 1)];
  assert.equal(ids(pageOrder(cards, null)), "z a b");
});

test("a source with no pages goes by its whole text, and a card with no place goes last", () => {
  const cards = [{ id: "none", ord: 0 }, q("later", 1, "A third line closes the page"), q("sooner", 2, "Then a second line follows")];
  assert.equal(ids(pageOrder(cards, { text: page1 })), "sooner later none");
});
