import { useEffect, useRef } from "react";
import type { DeckOf, HtmlEngine } from "../../engines/html/HtmlEngine.ts";

export interface HtmlSourceProps {
  engine: HtmlEngine;
  url: string;
  /** the zoom the room paints at here; the page undoes it to draw at the browser's own scale */
  scale: number;
  /** given, the page is read a part at a time */
  deck?: PageDeck | null;
}

/** A deck's `hold` is handed the page's steps, until the stop it returns is called. */
export interface PageDeck extends DeckOf { hold(page: { step(by: number): void }): () => void }

// A live page: it draws itself, notes and all, in its sandbox; the reader around it only holds the frame.
export default function HtmlSource({ engine, url, scale, deck = null }: HtmlSourceProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (hostRef.current) engine.open(hostRef.current, url);
  }, [url]);
  const on = useRef(deck);
  on.current = deck;
  // after open, so it reaches the page it is for and never the one being replaced
  useEffect(() => {
    engine.deck(deck && { at: deck.at, end: deck.end, onPart: (n) => on.current?.onPart(n), onEnd: () => on.current?.onEnd() });
  }, [url, !!deck, deck?.end]);
  useEffect(() => on.current?.hold(engine), [!!deck]);
  useEffect(() => () => engine.close(), []);
  return (
    <div className="htmlsrc">
      <div className="htmlsrc-body">
        <div className="htmlsrc-host" ref={hostRef} style={scale !== 1 ? { zoom: String(1 / scale) } : undefined} />
      </div>
    </div>
  );
}
