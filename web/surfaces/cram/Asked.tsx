/** @jsxRuntime classic */
/** @jsx React.createElement */
/** @jsxFrag React.Fragment */
// Asked: every thread and note on the board in one place, a list beside the one being read.
import type ReactNS from "react";
import type { AskedKind, AskedThread } from "../../../shared/types/index.ts";
import type { mdBlocks as MdBlocks } from "../../engines/prose/blocks.tsx";
import type { useAsked as UseAsked, refreshAsked as RefreshAsked } from "../../data/entities/asked.ts";

export interface AskedHost { React: typeof ReactNS; mdBlocks: typeof MdBlocks; useAsked: typeof UseAsked; refreshAsked: typeof RefreshAsked }
let React: typeof ReactNS, mdBlocks: typeof MdBlocks, useAsked: typeof UseAsked, refreshAsked: typeof RefreshAsked;
let useState: typeof ReactNS.useState, useEffect: typeof ReactNS.useEffect, useMemo: typeof ReactNS.useMemo, useRef: typeof ReactNS.useRef;
export function bindAsked(host: AskedHost) {
  ({ React, mdBlocks, useAsked, refreshAsked } = host);
  ({ useState, useEffect, useMemo, useRef } = React);
}

type Show = "all" | "asked" | "notes" | "kept";
const KIND: Record<AskedKind, string> = { card: "card", words: "at words", source: "source chat", board: "board chat", note: "note" };
const DAY = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const plain = (s: string, n: number) => {
  const t = s.replace(/\$\$?([^$]*)\$\$?/g, "$1").replace(/[*`#>]+/g, "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};
/** A card thread is titled by its card; any other by the first thing the reader said in it. */
const titleOf = (t: AskedThread): string => (t.card ? t.card.front : t.turns.find((x) => x.who === "you")?.text ?? "");
const asks = (t: AskedThread) => t.turns.filter((x) => x.who === "you").length;
const passes = (t: AskedThread, show: Show, q: string) =>
  (show === "all" || (show === "notes" ? t.kind === "note" : show === "kept" ? t.kept : t.kind !== "note")) &&
  (!q || [titleOf(t), t.quote, t.from, ...t.turns.map((x) => x.text)].join("\n").toLowerCase().includes(q));

/** What the cram's key handler hands on while this screen is up; true when the key was used. */
export type AskedKeys = { current: ((k: string) => boolean) | null };

export interface AskedProps {
  boardId: string;
  keys: AskedKeys;
  onJumpCard: (card: { id: string; course: string }) => void;
  onOpenSource: (resource: string) => void;
}

export default function Asked({ boardId, keys, onJumpCard, onOpenSource }: AskedProps) {
  const data = useAsked(boardId);
  useEffect(() => { refreshAsked(boardId); }, [boardId]);
  const all = data?.threads ?? null;
  const [show, setShow] = useState<Show>("all");
  const [q, setQ] = useState("");
  const [at, setAt] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const search = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const read = useRef<HTMLDivElement | null>(null);

  const shown = useMemo(() => (all ?? []).filter((t) => passes(t, show, q.trim().toLowerCase())), [all, show, q]);
  // groups in order of their newest thread; the server already sorts newest first
  const groups = useMemo(() => {
    const by = new Map<string, AskedThread[]>();
    for (const t of shown) { const g = by.get(t.from) ?? []; g.push(t); by.set(t.from, g); }
    return Array.from(by, ([from, threads]) => ({ from, threads }));
  }, [shown]);
  const order = useMemo(() => groups.flatMap((g) => g.threads), [groups]);
  const cur = order.find((t) => t.id === at) ?? order[0] ?? null;
  const counts = useMemo(() => {
    const ts = all ?? [];
    return { all: ts.length, asked: ts.filter((t) => t.kind !== "note").length, notes: ts.filter((t) => t.kind === "note").length, kept: ts.filter((t) => t.kept).length };
  }, [all]);

  const step = (d: number) => {
    const i = cur ? order.indexOf(cur) : -1;
    const n = order[Math.min(order.length - 1, Math.max(0, i + d))];
    if (n) setAt(n.id);
  };
  keys.current = (k) => {
    if (k === "j" || k === "arrowdown") { step(1); return true; }
    if (k === "k" || k === "arrowup") { step(-1); return true; }
    if (k === "/") { search.current?.focus(); return true; }
    return false;
  };
  useEffect(() => () => { keys.current = null; }, []);

  const curId = cur ? cur.id : "";
  useEffect(() => {
    if (read.current) read.current.scrollTop = 0;
    const el = list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(curId)}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [curId]);

  if (!all) return <div className="cram-choose"><p className="cram-quiet">Gathering what you asked…</p></div>;

  const chip = (s: Show, label: string, n: number) =>
    <button className={"ak-chip" + (show === s ? " on" : "")} onClick={() => setShow(s)}>{label}<i>{n}</i></button>;
  const open = (t: AskedThread) => { setAt(t.id); setReading(true); };
  const body = cur ? (cur.card ? cur.turns : cur.turns.slice(cur.turns.findIndex((x) => x.who === "you") + 1)) : [];

  return (
    <div className={"ak" + (reading ? " reading" : "")}>
      <div className="ak-bar">
        <input ref={search} className="ak-search" type="search" placeholder="search what you asked…" value={q}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); (e.target as HTMLInputElement).blur(); } }} />
        {chip("all", "everything", counts.all)}{chip("asked", "asked", counts.asked)}{chip("notes", "notes", counts.notes)}{chip("kept", "★ kept", counts.kept)}
      </div>
      {!all.length ? <p className="cram-quiet ak-empty">Nothing asked on this board yet. Questions you ask on a card, at words on a page, and the notes you write all gather here.</p>
      : <div className="ak-panes">
        <div className="ak-list" ref={list}>
          {groups.map((g) => (
            <div key={g.from}>
              <div className="ak-gh"><span>{g.from}</span><span>{g.threads.length}</span></div>
              {g.threads.map((t) => (
                <button key={t.id} data-id={t.id} className={"ak-li" + (cur && t.id === cur.id ? " on" : "")} onClick={() => open(t)}>
                  <span className="ak-q">{plain(titleOf(t), 160)}</span>
                  <span className="ak-m">
                    <span className="ak-kind" data-kind={t.kind}>{KIND[t.kind]}</span>
                    {t.kept ? <span className="ak-star">★</span> : null}
                    {t.kind !== "note" ? <span>{asks(t)} asked</span> : t.turns.length > 1 ? <span>{t.turns.length - 1} repl{t.turns.length === 2 ? "y" : "ies"}</span> : null}
                    <span>{DAY.format(t.at)}</span>
                  </span>
                </button>
              ))}
            </div>
          ))}
          {!order.length ? <p className="cram-quiet ak-none">Nothing matches.</p> : null}
        </div>
        <div className="ak-read" ref={read}>
          {cur ? (<>
            <div className="ak-hd">
              <button className="cram-link ak-back" onClick={() => setReading(false)}>← all threads</button>
              <span className="ak-where">{KIND[cur.kind]} · {cur.from} · {DAY.format(cur.at)}</span>
              <span className="grow" />
              {cur.card ? <button className="ak-act" onClick={() => onJumpCard(cur.card!)}>go to card ↗</button>
                : cur.resource ? <button className="ak-act" onClick={() => onOpenSource(cur.resource!)}>open source ↗</button> : null}
            </div>
            {cur.card ? (
              <div className="ak-card">
                <div className="ak-face">{cur.kept ? <span className="ak-star">★ </span> : null}{mdBlocks(cur.card.front)}</div>
                {cur.card.back ? <div className="ak-back-face">{mdBlocks(cur.card.back)}</div> : null}
              </div>
            ) : <div className="ak-title">{mdBlocks(titleOf(cur))}</div>}
            {cur.quote ? <div className="ak-quote" data-kind={cur.kind}>“{cur.quote}”</div> : null}
            {body.map((x, i) => (
              <div key={i} className={"ak-turn " + x.who}>
                <div className="ak-who">{x.who === "you" ? "you" : "claude"}</div>
                {mdBlocks(x.text)}
              </div>
            ))}
            <div className="ak-hint"><kbd>j</kbd><kbd>k</kbd> next · previous <kbd>/</kbd> search <kbd>esc</kbd> back to cram</div>
          </>) : null}
        </div>
      </div>}
    </div>
  );
}
