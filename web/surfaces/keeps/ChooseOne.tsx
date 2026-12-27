/** @jsxRuntime classic */
/** @jsx React.createElement */
/** @jsxFrag React.Fragment */
import type ReactNS from "react";
import type { ResourceMeta } from "../../../shared/types/index.ts";
import type { CardFaces } from "../../../shared/cards/card-tidy.ts";
import type { KeptSet } from "../../data/entities/keeps.ts";
import type { KeepCard, KeepsCommon, KeepsHost } from "./KeepsSurface.tsx";

// in the keeps' lazy chunk: types only, everything else comes through bindChoose
let React: typeof ReactNS;
let host: KeepsHost;
export function bindChoose(h: KeepsHost): void { host = h; React = h.React; }

const NO_IDS: string[] = [];
/** How long the first card waits for the page's text and the kept set, which only decide the order and where to start. */
const PLACE_MS = 400;
const soon = <T,>(p: Promise<T>): Promise<T | null> => Promise.race([p, new Promise<null>((r) => { setTimeout(() => r(null), PLACE_MS); })]);

export interface ChooseOneProps extends KeepsCommon {
  slug: string;
  board: string;
  src: ResourceMeta | null;
  composing: boolean;
  deckCards: (slug: string) => Promise<KeepCard[]>;
  /** the card asked about, for the source beside it to show; null when choosing is over */
  onPick: (card: KeepCard | null) => void;
  onList: () => void;
}

/** The card as the store has it, once a save has landed there: one can finish after its form was closed. */
function useSaved(card: KeepCard | null): KeepCard | null {
  const held = host.useEntity<KeepCard>(host.cardKey(card?.id ?? ""));
  return card && held && Number(held.rev) > Number(card.rev ?? 0) ? { ...card, ...held } : card;
}
function KeptLine({ card }: { card: KeepCard }) { const { Line, cardPrompt } = host; return <Line text={cardPrompt(useSaved(card)!)} />; }

/** A deck's cards one at a time, in the order they come in the source: keep it or leave it. */
export default function ChooseOne({ slug, board, src, onBoardState, onDeckChanged, editing, setEditing, onEditSave, composing, deckCards, onPick, onList, onClose }: ChooseOneProps) {
  const { useState, useEffect, useRef } = React;
  const { StrataAPI, StrataWhy, CardFace, CardForm, facesOf, BesideToggle, keeps, chosenAt } = host;
  const [cards, setCards] = useState<KeepCard[] | null>(null);
  const [i, setI] = useState(0);
  const [left, setLeft] = useState<ReadonlySet<string>>(() => new Set(chosenAt.read(slug).left));
  const [err, setErr] = useState<string | null>(null);
  const keptIds = host.useEntity<KeptSet, string[]>(host.keepsKey(slug), (v) => (v && v.ids) || NO_IDS);
  const kept = new Set(keptIds);
  // until the kept set has been read, a card that doesn't look kept may still be
  const known = useRef(false);
  host.useProvideHere(() => ({ surface: "keeps", board, source: src?.id ?? null }));

  useEffect(() => {
    let live = true;
    const read = StrataAPI.deckKeeps(slug).then((r) => { host.holdKeeps(slug, r); known.current = true; return r.ids ?? NO_IDS; }).catch(() => null);
    void Promise.all([deckCards(slug), src ? soon(host.placesOf(board, src)) : null, soon(read)]).then(([all, text, ids]) => {
      if (!live) return;
      // your own questions are kept from the list; here only what the source's deck offers
      const ordered = host.pageOrder(all.filter((c) => !c.authored), text);
      const was = chosenAt.read(slug), decided = new Set([...was.left, ...(ids ?? NO_IDS)]);
      const at = was.at ? ordered.findIndex((c) => c.id === was.at) : -1, open = ordered.findIndex((c) => !decided.has(c.id));
      setCards(ordered);
      setI(open < 0 ? ordered.length : at >= 0 ? at : open);
      StrataAPI.log("bench_open", { deck: slug, cards: ordered.length, one: true });
    });
    return () => { live = false; };
  }, [slug]);

  const n = cards?.length ?? 0, card = useSaved(cards?.[i] ?? null);
  useEffect(() => { if (card) { onPick(card); chosenAt.write(slug, { at: card.id, left: [...left] }); } }, [card && card.id]);
  useEffect(() => () => onPick(null), []);

  function post(id: string, keep: boolean) {
    setErr(null);
    keeps.toggle(slug, id, keep).then((r) => {
      if (!r.state) return;
      onBoardState?.(r.state);
      onDeckChanged?.(slug);
    }).catch((e) => {
      setErr(StrataWhy(e, "couldn't save that choice"));
      StrataAPI.deckKeeps(slug).then((r) => host.holdKeeps(slug, r)).catch(() => {});
    });
  }
  function mark(c: KeepCard, keep: boolean) {
    const next = new Set(left);
    if (keep) next.delete(c.id); else next.add(c.id);
    setLeft(next);
    chosenAt.write(slug, { at: c.id, left: [...next] });
    if (keep !== kept.has(c.id) || !known.current) post(c.id, keep);
  }
  const go = (to: number) => { setEditing(null); setI(Math.max(0, Math.min(n, to))); };
  const choose = (keep: boolean) => { if (card) { mark(card, keep); go(i + 1); } };

  const now = useRef({ choose, go, i, card, busy: false });
  now.current = { choose, go, i, card, busy: !!editing || composing };
  useEffect(() => host.registerKeys({ screen: "keeps", over: true, onKey: (e) => {
    const s = now.current, el = e.target as HTMLElement | null, k = e.key.toLowerCase();
    if (s.busy || e.metaKey || e.ctrlKey || e.altKey) return;
    if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
    const act = k === "s" ? () => s.choose(true) : k === "x" ? () => s.choose(false)
      : k === "arrowup" || k === "k" || k === "backspace" ? () => s.go(s.i - 1)
      : k === "arrowdown" || k === "j" ? () => s.go(s.i + 1)
      : k === "e" ? () => { if (s.card) setEditing({ id: s.card.id, side: "one" }); } : null;
    // the room's drill keys would grade the card in hand behind this one
    if (!act && !/^([1-4 np]|enter)$/.test(k)) return;
    e.stopPropagation();
    if (!act) return;
    e.preventDefault();
    // a held key is one choice, not a run of them
    if (!e.repeat || k.startsWith("arrow")) act();
  } }), []);

  const keptN = (cards ?? []).filter((c) => kept.has(c.id)).length;
  const undecided = (cards ?? []).findIndex((c) => !kept.has(c.id) && !left.has(c.id));
  const press = (e: ReactNS.MouseEvent) => e.preventDefault();
  const head = <div className="ch-head">
    <span className="ch-n"><b>{keptN}</b> of {n} kept</span>
    <span className="grow" />
    <button onClick={onList} title="the whole deck as a list, with your own questions">All cards</button>
    {src ? <BesideToggle what="cards" className="ch-beside" /> : null}
    <button className="ch-done" onClick={onClose} title="back to reading (esc)">Done</button>
  </div>;

  if (!cards) return <div className="choose" />;
  if (!n) return <div className="choose">{head}<div className="ch-body"><p className="ch-quiet">This deck has no cards to choose from.</p></div></div>;
  return (
    <div className="choose">
      {head}
      <div className="ch-dashes">{cards.map((c, k) =>
        <button key={c.id} className={(kept.has(c.id) ? "kept" : left.has(c.id) ? "left" : "") + (k === i ? " cur" : "")} aria-label={`card ${k + 1} of ${n}`}
          aria-current={k === i || undefined} onMouseDown={press} onClick={() => go(k)} />)}</div>
      {err ? <div className="ch-err" role="alert">{err}</div> : null}
      <div className="ch-body">
        {card && editing && editing.id === card.id
          ? <CardForm card={card} faces={facesOf(card.type)} onCancel={() => setEditing(null)} onSave={(patch: CardFaces) =>
              onEditSave(card, patch).then((merged) => {
                if (merged) setCards((cs) => cs!.map((c) => (c.id === card.id ? { ...c, ...merged } : c)));
                setEditing(null);
              })} />
          : card
          ? <div className="ch-one" key={card.id}>
              <CardFace card={card} revealed picked={card.type === "mcq" ? card.correct ?? null : null} />
              <div className="ch-two">
                <button className={left.has(card.id) && !kept.has(card.id) ? "was" : ""} onMouseDown={press} onClick={() => choose(false)}>Leave it <kbd>x</kbd></button>
                <button className={"yes" + (kept.has(card.id) ? " was" : "")} onMouseDown={press} onClick={() => choose(true)}>Keep it <kbd>s</kbd></button>
              </div>
              <div className="ch-foot">
                <button disabled={!i} onMouseDown={press} onClick={() => go(i - 1)}>Back one</button>
                <button onMouseDown={press} onClick={() => setEditing({ id: card.id, side: "one" })}>Edit</button>
                <span className="grow" /><span>{i + 1} of {n}</span>
              </div>
            </div>
          : <div className="ch-end">
              <h3>You kept {keptN} of {n}.</h3>
              <p className="ch-quiet">Only these cards come back in Review.</p>
              {cards.filter((c) => kept.has(c.id)).map((c) => <div key={c.id} className="ch-kept">
                <button title="let this card go" aria-label="let this card go" onMouseDown={press} onClick={() => mark(c, false)}>●</button>
                <span className="ch-q"><KeptLine card={c} /></span></div>)}
              <div className="ch-foot">
                <button onMouseDown={press} onClick={() => go(n - 1)}>Back to the last card</button>
                {undecided >= 0 ? <button onMouseDown={press} onClick={() => go(undecided)}>Choose the ones you skipped</button> : null}
              </div>
            </div>}
      </div>
    </div>
  );
}
