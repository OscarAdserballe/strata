// The primer beside its paper: a source like any other, with its own notes, asks and cards on its own words.
import { useEffect, useMemo, useRef } from "react";
import type { Card, ResourceMeta } from "../../../shared/types/index.ts";
import { quoteOfAnchor } from "../../../shared/reading/compile-quote.ts";
import { useBoardView } from "../../data/entities/boards.ts";
import { refreshDeck, useDeck } from "../../data/entities/decks.ts";
import { drillGradeRequest, grades } from "../../data/entities/grades.ts";
import { StrataWhy } from "../../data/api.ts";
import { toast } from "../../shell/layers.ts";
import { subscribeComposer } from "../card/composing.ts";
import { byStage, cardPrompt } from "../card/drill-order.ts";
import { answered } from "../fold/answered.ts";
import { answerText, askFolds, draftFolds, followAsks } from "../fold/studyFolds.ts";
import { switches } from "../fold/switches.ts";
import { turned } from "../fold/turned.ts";
import { parts } from "./parts.ts";
import LivePage, { type LiveStudy } from "../live/LivePage.tsx";

const PANE = "beside";
const NO_CARDS: Card[] = [];

/** scale: the zoom the room paints at; the page undoes it to draw at the browser's own scale */
export default function PrimerBeside({ board, primer, width, scale, covered = false, cards: source, onChoose }: { board: string; primer: ResourceMeta; width: number; scale: number; covered?: boolean;
  /** the paper's own cards, which the last part leads to */
  cards: { total: number; chosen: boolean } | null; onChoose: () => void }) {
  const view = useBoardView(board);
  const slug = view?.pairs.find((p) => p.resourceId === primer.id && p.deck)?.deck ?? null;
  const read = useDeck(slug);
  const cards = useMemo(() => (read?.cards ?? NO_CARDS).slice().sort(byStage), [read]);
  // a card made or removed on the board, or the pane going away, leaves the deck to be read again
  const made = slug ? (view?.minted ?? []).filter((m) => String(m.cardId ?? "").startsWith(slug + "/")).map((m) => m.id).join() : "";
  useEffect(() => (slug ? () => refreshDeck(slug) : undefined), [slug, made]);

  // the one section a page has; the server reads the whole page when it has more
  const sections = (view?.sections ?? []).filter((s) => s.resourceId === primer.id);
  const now = useRef({ slug, cards, section: null as string | null });
  now.current = { slug, cards, section: sections.length === 1 ? sections[0].id : null };
  const repaint = useRef(() => {});
  useEffect(() => { switches.count("cards", cards.length, PANE); repaint.current(); }, [cards, slug]);
  useEffect(() => () => switches.leave(PANE), []);

  const study = useRef<LiveStudy | null>(null);
  study.current ??= {
    pane: PANE,
    ...askFolds(() => ({ bid: board, src: primer }), () => ({ surface: "reader", board, source: primer.id, section: now.current.section, page: null, card: null })),
    ...draftFolds(() => primer.id),
    cards: () => {
      const { slug: deck, cards: all } = now.current;
      return all.map((c) => {
        const got = answered.of(deck, c.id);
        return { id: c.id, q: String(cardPrompt(c) ?? ""), where: "", at: quoteOfAnchor(c.source as string), face: false, held: false, a: answerText(c),
          state: got !== null ? "done" as const : turned.has(deck, c.id) ? "revealed" as const : "asking" as const, got, mcq: c.type === "mcq" };
      });
    },
    show: (id) => turned.add(now.current.slug, id),
    later: () => {},
    grade: (id, got) => {
      const { slug: deck, cards: all } = now.current, pos = all.findIndex((c) => c.id === id);
      if (pos < 0) return;
      answered.set(deck, id, got);
      turned.drop(deck, id);
      const request = drillGradeRequest(all[pos], got, { board, pos });
      if (request) grades.grade(request, (e) => toast(StrataWhy(e, "a grade wasn't saved"), 4200));
      repaint.current();
    },
    again: (id) => { answered.forget(now.current.slug, id); turned.drop(now.current.slug, id); repaint.current(); },
    follow: (paint) => {
      repaint.current = paint;
      const offs = [followAsks(board, primer.id, paint), subscribeComposer(paint), turned.subscribe(paint)];
      return () => { repaint.current = () => {}; offs.forEach((off) => off()); };
    },
  };

  return <aside className="primer-beside" style={{ width, minWidth: Math.min(380, width), visibility: covered ? "hidden" : undefined }} aria-label="primer">
    <LivePage board={board} resource={primer.id} scale={scale} study={study.current} deck={parts.deck(primer.id, source, onChoose)} />
  </aside>;
}
