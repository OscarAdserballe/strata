import { useEffect, useRef, useState, type CSSProperties } from "react";
import { StrataPath, StrataShared } from "../../data/api.ts";
import { PdfEngine } from "../../engines/pdf/PdfEngine.ts";
import { HtmlEngine } from "../../engines/html/HtmlEngine.ts";
import { mdRender } from "../../engines/prose/render.ts";
import { drawDiagrams } from "../../engines/prose/diagrams.ts";
import HtmlSource from "../../capabilities/live/HtmlSource.tsx";
import { ROOM } from "../../engines/zoom/zoom.ts";
import type { SharedMeta } from "../../../shared/types/index.ts";

type View = "primer" | "paper";
const viewOf = (meta: SharedMeta | null): View =>
  meta?.primer && new URLSearchParams(location.search).get("view") !== "paper" ? "primer" : "paper";

// a shared page reads, and keeps nothing: what it would save stays on the coworker's screen
const readOnly = (): HtmlEngine => new HtmlEngine({
  onSelect() {}, onMark() {}, onPress() {},
  onLoad: async () => null,
  onSave: () => Promise.reject(new Error("a shared page is read-only")),
});

function Pdf({ meta }: { meta: SharedMeta }) {
  const pageRef = useRef<HTMLDivElement | null>(null), hostRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const engine = new PdfEngine({
      scroller: () => pageRef.current, pageZoom: () => 1, readerShown: () => true,
      landOnPage: () => null, landed() {}, pendingScroll: () => null,
      onLaid() {}, onPageDrawn() {}, onPageText() {},
    });
    if (hostRef.current) void engine.open(hostRef.current, { key: "share", rid: "share", filename: meta.filename, url: StrataPath("source") });
    return () => engine.forget();
  }, []);
  return <div className="page" ref={pageRef}><div ref={hostRef} /></div>;
}

function Prose({ meta }: { meta: SharedMeta }) {
  const colRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let dead = false;
    StrataShared.text().then((t) => {
      const col = colRef.current;
      if (dead || !col) return;
      col.innerHTML = mdRender(t, false, { fences: true, base: meta.originUrl }).html;
      drawDiagrams(col);
    }, () => { if (!dead) setFailed(true); });
    return () => { dead = true; };
  }, []);
  return <div className="page">{failed ? <p className="share-says">This source couldn’t be opened.</p> : <div className="page-col prose" ref={colRef} />}</div>;
}

function Live({ url }: { url: string }) {
  const engine = useRef<HtmlEngine | null>(null);
  engine.current ??= readOnly();
  useEffect(() => () => engine.current?.dispose(), []);
  return <div className="page"><HtmlSource engine={engine.current} url={url} scale={ROOM} /></div>;
}

export default function Share() {
  const [meta, setMeta] = useState<SharedMeta | null>(null);
  const [gone, setGone] = useState(false);
  const [view, setView] = useState<View>("paper");
  useEffect(() => {
    StrataShared.meta().then((m) => {
      setMeta(m); setView(viewOf(m)); document.title = m.title;
    }, () => setGone(true));
  }, []);
  useEffect(() => {
    const back = () => setView(viewOf(meta));
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [meta]);
  const pick = (v: View) => {
    if (v === view) return;
    history.pushState(null, "", v === "paper" ? "?view=paper" : location.pathname);
    setView(v);
  };
  if (gone) return <p className="share-says">This link was taken back, or never was.</p>;
  if (!meta) return null;
  return (
    <div className="share" style={{ zoom: String(ROOM), "--room": String(ROOM) } as CSSProperties}>
      <header className="share-bar">
        <h1>{meta.title}</h1>
        {meta.primer
          ? <nav className="share-views">
              {(["primer", "paper"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => pick(v)}>{v}</button>)}
            </nav>
          : null}
        <span className="share-by">shared from Strata · read-only</span>
      </header>
      {view === "primer" ? <Live key="primer" url={StrataPath("primer")} />
        : meta.kind === "pdf" ? <Pdf meta={meta} />
        : meta.kind === "html" ? <Live key="paper" url={StrataPath("source")} />
        : <Prose meta={meta} />}
    </div>
  );
}
