// The primer beside its source: the plan's threads and results on the paper's own pages, each a jump away.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { PrimerPlan, ResourceMeta } from "../../../shared/types/index.ts";
import { HtmlEngine } from "../../engines/html/HtmlEngine.ts";
import { liveEngine, liveUrlOf } from "../live/live.ts";
import { closeBeside, setBesideFace, useBeside } from "./beside.ts";
import { holds, labelOf, lanesOf, pagesOf, type PageSpan } from "./where.ts";

export interface PrimerBesideProps {
  board: string;
  plan: PrimerPlan;
  /** the primer's own page, for its second face */
  primer: ResourceMeta | null;
  /** the page of the source in view */
  atPage: number;
  /** how many pages the source has, once it is laid out */
  pages: () => number;
  onJump(page: number): void;
  onOpenPrimer(): void;
  width: number;
  /** the zoom the room paints at; the primer's page undoes it to draw at the browser's own scale */
  scale: number;
}

// one hue per thread, kept quiet so the paper stays the loudest thing on screen
const HUES = [248, 160, 75, 25, 300, 200, 120, 340, 50, 270, 0, 180];
const hue = (i: number): CSSProperties => ({ "--th": String(HUES[i % HUES.length]) } as CSSProperties);

interface Thread { name: string; gist: string; where?: string; span: PageSpan | null; results: Result[] }
interface Result { claim: string; where?: string; span: PageSpan | null }

/** Each result under the first thread whose pages hold it; the rest under "elsewhere". */
export function threadResults(plan: PrimerPlan): { threads: Thread[]; elsewhere: Result[] } {
  const threads: Thread[] = plan.threads.map((t) => ({ ...t, span: pagesOf(t.where), results: [] }));
  const elsewhere: Result[] = [];
  for (const r of plan.results) {
    const span = pagesOf(r.where), res = { ...r, span };
    const home = span ? threads.find((t) => holds(t.span, span.from)) : undefined;
    (home ? home.results : elsewhere).push(res);
  }
  return { threads, elsewhere };
}

function PageChip({ where, onJump }: { where?: string; onJump(p: number): void }) {
  const s = pagesOf(where);
  if (!s) return where ? <span className="pb-chip off">{where}</span> : null;
  const label = labelOf(where);
  return <button className="pb-chip" title={`go to p. ${s.from} in the paper`} onClick={(e) => { e.stopPropagation(); onJump(s.from); }}>
    {s.to > s.from ? `pp. ${s.from}–${s.to}` : `p. ${s.from}`}{label ? <i>{label}</i> : null}</button>;
}

function Rail({ threads, n, atPage, onJump }: { threads: Thread[]; n: number; atPage: number; onJump(p: number): void }) {
  const x = (p: number) => `${((p - 1) / Math.max(1, n)) * 100}%`;
  const w = (s: PageSpan) => `${((s.to - s.from + 1) / Math.max(1, n)) * 100}%`;
  const lanes = lanesOf(threads.map((t) => t.span));
  const deep = Math.max(1, ...lanes.map((l) => l + 1));
  return <div className="pb-rail" aria-label="where each thread sits in the paper">
    <div className="pb-rail-track" style={{ height: 6 + deep * 9 }} onClick={(e) => {
      const r = e.currentTarget.getBoundingClientRect();
      onJump(Math.max(1, Math.min(n, Math.floor(((e.clientX - r.left) / r.width) * n) + 1)));
    }}>
      {threads.map((t, i) => t.span ? <span key={i} className={"pb-seg" + (holds(t.span, atPage) ? " here" : "")}
        style={{ ...hue(i), left: x(t.span.from), width: w(t.span), top: 4 + lanes[i] * 9 }} title={`${i + 1}. ${t.name}`}>{i + 1}</span> : null)}
      {atPage ? <span className="pb-at" style={{ left: `calc(${x(atPage)} + ${50 / Math.max(1, n)}%)` }} /> : null}
    </div>
    <div className="pb-rail-ends"><span>p. 1</span>{atPage ? <b style={{ left: x(atPage) }}>you are on p. {atPage}</b> : null}<span>p. {n}</span></div>
  </div>;
}

function Outline({ plan, atPage, pages, onJump, head }: Pick<PrimerBesideProps, "plan" | "atPage" | "pages" | "onJump"> & { head: ReactNode }) {
  const { threads, elsewhere } = threadResults(plan);
  const [n, setN] = useState(0);
  // the source's page count shows once its pages are laid out, which the page in view changing says
  useLayoutEffect(() => { setN(pages()); }, [atPage, pages]);
  const last = Math.max(n, atPage, ...threads.map((t) => t.span?.to ?? 0), ...plan.results.map((r) => pagesOf(r.where)?.to ?? 0));
  const listRef = useRef<HTMLOListElement | null>(null);
  const here = threads.findIndex((t) => holds(t.span, atPage));
  // keep the thread you are reading in view as the paper scrolls past it
  useEffect(() => {
    const el = here >= 0 ? listRef.current?.children[here] as HTMLElement | undefined : undefined;
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [here]);
  const [watchOpen, setWatchOpen] = useState(false);
  return <>
    <header className="pb-top">
      {head}
      <h2 className="pb-q">{plan.question}</h2>
      <Rail threads={threads} n={last} atPage={atPage} onJump={onJump} />
    </header>
    <div className="pb-body">
    <ol className="pb-threads" ref={listRef}>
      {threads.map((t, i) => <li key={i} className={"pb-thread" + (i === here ? " here" : "")} style={hue(i)}>
        <div className="pb-thread-head" onClick={() => { if (t.span) onJump(t.span.from); }}>
          <span className="pb-n">{i + 1}</span><b>{t.name}</b><PageChip where={t.where} onJump={onJump} />
        </div>
        <p className="pb-gist">{t.gist}</p>
        {t.results.length ? <ul className="pb-results">{t.results.map((r, j) =>
          <li key={j} className={holds(r.span, atPage) ? "here" : ""}><span className="pb-claim">{r.claim}</span> <PageChip where={r.where} onJump={onJump} /></li>)}</ul> : null}
      </li>)}
    </ol>
    {elsewhere.length ? <div className="pb-else">
      <div className="pb-h">found elsewhere</div>
      <ul className="pb-results">{elsewhere.map((r, j) =>
        <li key={j} className={holds(r.span, atPage) ? "here" : ""}><span className="pb-claim">{r.claim}</span> <PageChip where={r.where} onJump={onJump} /></li>)}</ul>
    </div> : null}
    {plan.watch.length ? <div className="pb-watch">
      <button className="pb-h" aria-expanded={watchOpen} onClick={() => setWatchOpen((v) => !v)}>{watchOpen ? "▾" : "▸"} keep track of · {plan.watch.length}</button>
      {watchOpen ? <ul>{plan.watch.map((w, i) => <li key={i}>{w}</li>)}</ul> : null}
    </div> : null}
    </div>
  </>;
}

// the primer's own page in a sandbox of its own, so the source's page beside it keeps its frame
function PrimerPage({ board, primer, scale }: { board: string; primer: ResourceMeta; scale: number }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const at = useRef({ bid: board, src: primer });
  at.current = { bid: board, src: primer };
  const engine = useRef<HtmlEngine | null>(null);
  engine.current ??= liveEngine(() => at.current, () => null);
  const url = liveUrlOf(at.current);
  useEffect(() => { if (hostRef.current && url) engine.current!.open(hostRef.current, url); }, [url]);
  useEffect(() => () => engine.current!.dispose(), []);
  return <div className="pb-page htmlsrc"><div className="htmlsrc-body"><div className="htmlsrc-host" ref={hostRef} style={scale !== 1 ? { zoom: String(1 / scale) } : undefined} /></div></div>;
}

export default function PrimerBeside(p: PrimerBesideProps) {
  const { face } = useBeside();
  const showPage = face === "page" && !!p.primer;
  const head = <div className="pb-bar">
    <span className="pb-kicker">primer</span>
    <span className="pb-faces" role="tablist">
      <button role="tab" aria-selected={!showPage} onClick={() => setBesideFace("outline")}>outline</button>
      {p.primer ? <button role="tab" aria-selected={showPage} onClick={() => setBesideFace("page")}>page</button> : null}
    </span>
    <span className="pb-grow" />
    {p.primer ? <button className="pb-ico" title="open the primer full width" onClick={p.onOpenPrimer}>↗</button> : null}
    <button className="pb-ico" title="put the primer away (g)" onClick={closeBeside}>✕</button>
  </div>;
  return <aside className="deck primer-beside" style={{ width: p.width, minWidth: Math.min(380, p.width) }} aria-label="the primer, beside the paper">
    {showPage
      ? <><header className="pb-top">{head}</header><PrimerPage board={p.board} primer={p.primer!} scale={p.scale} /></>
      : <Outline plan={p.plan} atPage={p.atPage} pages={p.pages} onJump={p.onJump} head={head} />}
  </aside>;
}
