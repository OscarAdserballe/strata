import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StrataWhy } from "../../data/api.ts";
import { dash, useDashBoard, useDispatch, type DispatchThread, type DispatchVersion } from "../../data/entities/dashboard.ts";
import { toast } from "../../shell/layers.ts";
import LivePage from "../../capabilities/live/LivePage.tsx";
import PickModes from "../../capabilities/annotate/PickModes.tsx";
import { NOTES_ONLY_MODES, notesOnlyMode } from "../../capabilities/annotate/mode.ts";
import { archiveLinked, go } from "./nav.ts";
import { age, hm, NotesSwitch } from "./parts.tsx";
import NewThread from "./NewThread.tsx";
import History, { RunLink } from "./History.tsx";
import Archive from "./Archive.tsx";
import { grouped, moved, topicOf, UNSORTED, type Group } from "./order.ts";

type Act = "send" | "todo" | "thinking" | "drop" | "archive";

const latest = (t: DispatchThread): DispatchVersion | null => t.versions[t.versions.length - 1] ?? null;
const label = (v: DispatchVersion): string => `v${v.n}${v.landed === "review" ? " · built" : v.landed === "finish" || v.landed === "done" ? " · finish" : ""}`;
const star = (t: DispatchThread): void => { dash.star(t.id, !t.starredAt).catch((e) => toast(StrataWhy(e, "not starred"), 4200)); };
const notes = (n: number): string => (n ? `${n} note${n === 1 ? "" : "s"}` : "no notes");
const withClaude = (t: DispatchThread): boolean => t.stage === "implementing";
const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])");
const bare = (e: KeyboardEvent) => !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target);

/** What a key may do to a thread where it stands. */
const ALLOWED: Record<string, Act[]> = { decide: ["send", "todo", "thinking", "drop"], review: ["send", "todo", "thinking", "drop"], finish: ["archive", "todo", "thinking", "drop"] };
const may = (t: DispatchThread, a: Act): boolean => (ALLOWED[t.stage] ?? []).includes(a);

/** The line above the sheet: whose page, which version, and what it answers. */
export function caption(t: DispatchThread, v: DispatchVersion): string {
  const prev = t.versions.find((x) => x.n === v.n - 1);
  const why = prev ? ` · after you sent v${prev.n}` : "";
  return `Claude's page · ${label(v)} · ${hm(v.at)}${why}${latest(t)?.n !== v.n ? " · an older version" : ""}`;
}

/** Acts on threads at once; the toast counts what moved and what the key can't do where it stands. */
function act(threads: DispatchThread[], a: Act): void {
  const ok = threads.filter((t) => may(t, a)), skipped = threads.length - ok.length;
  if (!ok.length) { toast(skipped ? `Nothing to ${a === "todo" ? "move" : a} there` : "Nothing selected"); return; }
  const fail = (what: string) => (e: unknown) => toast(StrataWhy(e, what), 4200);
  for (const t of ok) {
    if (a === "send") dash.press(t.id).catch(fail("Send didn't reach Claude"));
    else if (a === "drop") dash.end(t.id).catch(fail("not dropped"));
    else if (a === "archive") dash.end(t.id, "done").catch(fail("not archived"));
    else dash.aside(t.id, a).catch(fail("not moved"));
  }
  const n = ok.length > 1 ? ` ${ok.length}` : "";
  const said = a === "send" ? `Sent${n} to Claude` : a === "drop" ? `Dropped${n}` : a === "archive" ? `Archived${n}` : a === "todo" ? `${n ? `${ok.length} in` : "In"} to-do` : `${n ? `${ok.length} in` : "In"} Thinking`;
  toast(skipped ? `${said} · ${skipped} skipped` : said);
}

/** Dispatch: every open thread as a card on one board, grouped; a card opens its page full-size, and keys act on it or on the ones you marked. */
export default function Dispatch() {
  const pane = useDispatch();
  const todo = (useDashBoard()?.tasks ?? []).filter((t) => t.stage === "todo").length;
  const [open, setOpen] = useState<string | null>(null);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [archive, setArchive] = useState(archiveLinked);
  const grid = useRef<HTMLDivElement>(null);
  const threads = pane?.threads ?? [];
  const order = pane?.order?.topics;
  const groups = useMemo(() => grouped(threads, order), [threads, order]);
  const topics = useMemo(() => [...new Set(threads.map((t) => t.topic?.trim()).filter((x): x is string => !!x))], [threads]);
  const [drag, setDrag] = useState<string | null>(null);
  const flat = useMemo(() => groups.flatMap((g) => g.threads), [groups]);
  const sel = flat.filter((t) => marked.has(t.id));
  const forYou = threads.filter((t) => !withClaude(t)).length;
  const opened = flat.find((t) => t.id === open) ?? null;
  const group = opened ? groups.find((g) => g.threads.includes(opened)) ?? null : null;

  const toggle = (id: string) => setMarked((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const focusCard = (id: string | undefined) => { if (id) grid.current?.querySelector<HTMLElement>(`[data-card="${id}"] .db-open`)?.focus(); };
  const reorder = (key: string, by: number) => {
    const next = moved(groups, key, by);
    if (next) dash.order(next).catch((e) => toast(StrataWhy(e, "groups not reordered"), 4200));
    return !!next;
  };
  const dropOn = (key: string) => {
    const ts = groups.filter((g) => g.topic), from = ts.findIndex((g) => g.key === drag), to = ts.findIndex((g) => g.key === key);
    setDrag(null);
    if (from >= 0 && to >= 0 && from !== to) reorder(ts[from].key, to - from);
  };

  useEffect(() => {
    if (open) return;
    const key = (e: KeyboardEvent) => {
      if (!bare(e)) return;
      const here = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-card]")?.dataset.card;
      const at = flat.findIndex((t) => t.id === here);
      const k = e.key;
      if (k === "Escape" && marked.size) { e.preventDefault(); setMarked(new Set()); return; }
      if (["j", "k", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(k)) {
        if (!flat.length) return;
        e.preventDefault();
        const cols = Math.max(1, getComputedStyle(grid.current?.querySelector(".db-grid") ?? document.body).gridTemplateColumns.split(" ").length);
        const step = k === "ArrowDown" ? cols : k === "ArrowUp" ? -cols : k === "j" || k === "ArrowRight" ? 1 : -1;
        focusCard(flat[at < 0 ? 0 : Math.min(flat.length - 1, Math.max(0, at + step))]?.id);
        return;
      }
      if (k === "x" && at >= 0) { e.preventDefault(); toggle(flat[at].id); return; }
      if (k === "*" && at >= 0) { e.preventDefault(); star(flat[at]); return; }
      const a: Act | null = k === "s" ? "send" : k === "l" ? "todo" : k === "t" ? "thinking" : k === "d" ? "drop" : k === "a" ? "archive" : null;
      if (!a) return;
      const on = sel.length ? sel : at >= 0 ? [flat[at]] : [];
      if (!on.length) return;
      e.preventDefault();
      act(on, a);
      setMarked(new Set());
      if (!sel.length) focusCard(flat[at + 1]?.id ?? flat[at - 1]?.id);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [open, flat, marked, sel]);

  // back on the board, the card you had open keeps the focus
  const was = useRef<string | null>(null);
  useEffect(() => { if (!open && was.current) focusCard(was.current); was.current = open; }, [open]);

  if (opened && group) return <Opened t={opened} group={group} topics={topics} onClose={() => setOpen(null)} onPick={setOpen} />;

  return (
    <div className="db" ref={grid}>
      <div className="db-bar">
        <span className="db-count">{pane ? `${forYou} for you${threads.length - forYou ? ` · ${threads.length - forYou} with Claude` : ""}` : "Loading…"}</span>
        <span className="grow" />
        <span className="db-keys"><kbd>x</kbd> mark · <kbd>*</kbd> star · <kbd>Enter</kbd> open · <kbd>s</kbd> send · <kbd>d</kbd> drop</span>
        <div className="db-new"><NewThread /></div>
      </div>
      {pane && !threads.length ? <p className="db-none">Nothing in Dispatch. Send a thread from to-do, or write one with <kbd>n</kbd>.</p> : null}
      {groups.map((g) => <section key={g.key} className={"db-group" + (g.topic ? "" : g.name === UNSORTED ? " unsorted" : " stars") + (drag === g.key ? " dragging" : "")} aria-label={g.name}
        onDragOver={g.topic && drag ? (e) => e.preventDefault() : undefined} onDrop={g.topic && drag ? (e) => { e.preventDefault(); dropOn(g.key); } : undefined}>
        <header>
          {g.topic ? <button className="db-grip" draggable aria-label={`Move ${g.name}`} title="Drag, or Alt+↑/↓, to move this group"
            onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", g.name); setDrag(g.key); }} onDragEnd={() => setDrag(null)}
            onKeyDown={(e) => {
              if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
              e.preventDefault();
              const key = g.key;
              if (reorder(key, e.key === "ArrowUp" ? -1 : 1)) requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-group="${CSS.escape(key)}"]`)?.focus());
            }} data-group={g.key}>⋮⋮</button> : null}
          <h2>{g.name}</h2><span>{g.threads.length} {g.threads.length === 1 ? "thread" : "threads"}</span>
        </header>
        <div className="db-grid">
          {g.threads.map((t) => <Card key={t.id} t={t} home={g.topic || g.name === UNSORTED ? null : topicOf(t)} on={marked.has(t.id)} onOpen={() => setOpen(t.id)} onMark={() => toggle(t.id)} />)}
        </div>
      </section>)}
      <div className="db-folds">
        <button className="db-fold" onClick={() => go({ view: "triage", sub: "todo" })}>▸ To-do <i>{todo || ""}</i></button>
        <button className="db-fold" aria-expanded={archive} onClick={() => setArchive((v) => !v)}>{archive ? "▾" : "▸"} Archive <i>done and dropped</i></button>
      </div>
      {archive ? <Archive /> : null}
      {sel.length ? <div className="db-sel" role="toolbar" aria-label="Marked threads">
        <b>{sel.length} marked</b>
        <button onClick={() => { act(sel, "drop"); setMarked(new Set()); }}><kbd>d</kbd> drop</button>
        <button onClick={() => { act(sel, "todo"); setMarked(new Set()); }}><kbd>l</kbd> later</button>
        <button onClick={() => { act(sel, "thinking"); setMarked(new Set()); }}><kbd>t</kbd> thinking</button>
        <button onClick={() => { act(sel, "send"); setMarked(new Set()); }}><kbd>s</kbd> send each</button>
        <button onClick={() => setMarked(new Set())}><kbd>Esc</kbd> clear</button>
      </div> : null}
    </div>
  );
}

function Card({ t, home, on, onOpen, onMark }: { t: DispatchThread; home: string | null; on: boolean; onOpen(): void; onMark(): void }) {
  const v = latest(t), claude = withClaude(t);
  const chip = claude ? "With Claude" : t.stage === "review" ? "Built" : t.stage === "finish" ? "Finished" : "To decide";
  const pressed = !t.press ? "" : t.press.stage === "finish" ? "reopened" : "sent";
  const meta = claude ? `${pressed ? `${pressed} ${age(t.press!.at)} ago` : "waiting"}${t.run ? " · a run has it" : ""}` : v ? `${age(v.at)} ago` : "";
  return <div className={"db-card " + t.stage + (on ? " marked" : "") + (t.starredAt ? " starred" : "")} data-card={t.id}>
    <button className="db-open" onClick={(e) => (e.shiftKey ? onMark() : onOpen())} title={claude ? "With Claude: open to read, the keys wait until it posts" : "Open"}>
      <span className="db-m">{chip ? <i className={"db-chip " + t.stage}>{chip}</i> : null}{meta}</span>
      <span className="db-t">{t.title}</span>
      {v?.heard ? <span className="db-h">{v.heard}</span> : null}
      <span className="db-f">{home ? <span className="db-home">{home}</span> : null}{t.tags?.length ? <span className="db-tags">{t.tags.map((x) => <i key={x}>{x}</i>)}</span> : null}{v ? `${label(v)} · ${notes(v.notes)}` : "first page coming"}</span>
    </button>
    <button className="db-star" aria-pressed={!!t.starredAt} aria-label={t.starredAt ? "Unstar" : "Star"} title="Star (*)" onClick={() => star(t)}>{t.starredAt ? "★" : "☆"}</button>
    {claude ? null : <button className="db-tick" aria-pressed={on} aria-label={on ? "Unmark" : "Mark"} title="Mark (x)" onClick={onMark} />}
  </div>;
}

type Fold = "heard" | "v" | "more" | "topic" | null;

/** One thread full-size: one bar of title and keys on top, the page under it, a thin strip below walks its group. */
function Opened({ t, group, topics, onClose, onPick }: { t: DispatchThread; group: Group; topics: string[]; onClose(): void; onPick(id: string | null): void }) {
  const pane = useDispatch();
  const [n, setN] = useState<number | null>(null);
  const [reopening, setReopening] = useState(false);
  const [fold, setFold] = useState<Fold>(null);
  const bar = useRef<HTMLElement | null>(null);
  const v = t.versions.find((x) => x.n === n) ?? latest(t);
  const i = group.threads.indexOf(t);
  useEffect(() => { setN(null); setReopening(false); setFold(null); }, [t.id]);
  useEffect(() => {
    if (!fold) return;
    const out = (e: PointerEvent) => { if (!bar.current?.contains(e.target as Node)) setFold(null); };
    addEventListener("pointerdown", out);
    return () => removeEventListener("pointerdown", out);
  }, [fold]);
  const flip = (f: Fold) => setFold((x) => (x === f ? null : f));

  const step = (d: number) => { const x = group.threads[i + d]; if (x) onPick(x.id); };
  const after = () => {
    const rest = group.threads.filter((x) => x.id !== t.id);
    const next = rest.slice(i).find((x) => !withClaude(x)) ?? rest.slice(0, i).reverse().find((x) => !withClaude(x));
    onPick(next?.id ?? null);
  };
  const run = (a: Act) => {
    if (reopening && a === "send") { setReopening(false); toast("Reopened. Claude reads your notes and picks what comes next."); dash.press(t.id).catch((e) => toast(StrataWhy(e, "Reopen didn't reach Claude"), 4200)); after(); return; }
    if (!may(t, a)) return;
    act([t], a);
    after();
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!bare(e)) return;
      const k = e.key;
      if (k === "Escape") { e.preventDefault(); if (fold) setFold(null); else if (reopening) setReopening(false); else onClose(); return; }
      if (k === "h" && v?.ask && v.heard) { e.preventDefault(); flip("heard"); return; }
      if (k === "g") { e.preventDefault(); flip("topic"); return; }
      if (k === "j" || k === "ArrowRight") { e.preventDefault(); step(1); return; }
      if (k === "k" || k === "ArrowLeft") { e.preventDefault(); step(-1); return; }
      if (k === "*") { e.preventDefault(); star(t); return; }
      if (k === "r" && t.stage === "finish") { e.preventDefault(); setReopening(true); return; }
      const a: Act | null = k === "s" ? "send" : k === "l" ? "todo" : k === "t" ? "thinking" : k === "d" ? "drop" : k === "a" ? "archive" : null;
      if (a && (may(t, a) || (reopening && a === "send"))) { e.preventDefault(); run(a); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const btn = (a: Act, name: string, k: string, dark = false) => <button className={"btn " + (dark ? "dark" : "quiet") + (a === "drop" ? " danger" : "")} onClick={() => run(a)}>{name} <kbd>{k}</kbd></button>;
  const acts = withClaude(t)
    ? <span className="db-with">{t.run ? <>With Claude · <RunLink run={t.run} /></> : "With Claude · waiting for a run to take it"}</span>
    : t.stage === "finish" && reopening ? <>
        <span className="db-hint">Write what's wrong as a note on the page, then Send.</span>
        {btn("send", "Send", "s", true)}
        <button className="btn quiet" onClick={() => setReopening(false)}>Cancel <kbd>Esc</kbd></button>
      </>
    : t.stage === "finish" ? <>
        {btn("archive", "Archive", "a", true)}
        <button className="btn quiet" onClick={() => setReopening(true)}>Reopen <kbd>r</kbd></button>
      </>
    : <>{btn("send", "Send", "s", true)}{btn("todo", "Later", "l")}{btn("thinking", "Thinking", "t")}{btn("drop", "Drop", "d")}</>;
  const trigger = (f: Exclude<Fold, null>, body: ReactNode, title: string) =>
    <button className="db-fold-btn" aria-expanded={fold === f} title={title} onClick={() => flip(f)}>{body}<i aria-hidden>▾</i></button>;

  return <div className={"db-page " + t.stage}>
    <header className="db-top" ref={bar}>
      <button className="db-back" onClick={onClose}><kbd>Esc</kbd><span>Dispatch</span></button>
      <button className="db-star" aria-pressed={!!t.starredAt} aria-label={t.starredAt ? "Unstar" : "Star"} title="Star (*)" onClick={() => star(t)}>{t.starredAt ? "★" : "☆"}</button>
      <b className="db-title" title={t.title}>{t.title}</b>
      <div className="db-pop">
        {trigger("topic", <>{topicOf(t)}</>, "Move to another group (g)")}
        {fold === "topic" ? <TopicPicker t={t} topics={topics} onDone={() => setFold(null)} /> : null}
      </div>
      {v?.ask && v.heard ? <div className="db-pop">
        {trigger("heard", <>Heard</>, "Your ask and how Claude read it (h)")}
        <div className="db-panel ws-ask" aria-label="The ask" hidden={fold !== "heard"}>
          <div><span className="lab">Your ask</span><p>{v.ask}</p></div>
          <div className="heard"><span className="lab">Claude heard · v{v.n}</span><p>{v.heard}</p></div>
        </div>
      </div> : null}
      {v ? <div className="db-pop">
        {trigger("v", <>v{v.n}</>, "Versions")}
        <div className="db-panel db-vlist" hidden={fold !== "v"}>
          {[...t.versions].reverse().map((x) => <button key={x.n} aria-current={v.n === x.n ? "true" : undefined} onClick={() => { setN(x.n); setFold(null); }}>
            <b>v{x.n}</b><span>{caption(t, x)}</span></button>)}
          <span className="m wrote">v{v.n} by <RunLink run={v.run} /></span>
        </div>
      </div> : null}
      <div className="db-pop">
        <button className="db-fold-btn db-more" aria-expanded={fold === "more"} aria-label="More" title="Notes, modes and history" onClick={() => flip("more")}>⋯</button>
        <div className="db-panel db-morelist" hidden={fold !== "more"}>
          {v ? <div className="ws-tools"><NotesSwitch /><PickModes modes={NOTES_ONLY_MODES} here={notesOnlyMode} /></div> : null}
          <div className="db-hist"><History id={t.id} /></div>
        </div>
      </div>
      <span className="grow" />
      <div className="db-acts">{acts}</div>
    </header>
    <div className="ws-sheet">
      {v && pane?.board ? <LivePage key={v.resourceId} board={pane.board} resource={v.resourceId} />
        : <div className="ws-blank"><p>{pane ? "Claude is preparing the first page." : "Loading…"}</p></div>}
    </div>
    <nav className="db-strip" aria-label={group.name}>
      <span className="db-step"><kbd>k</kbd><kbd>j</kbd> {group.name} · {i + 1} of {group.threads.length}</span>
      {group.threads.map((x) => <button key={x.id} className={withClaude(x) ? "claude" : undefined} aria-current={x.id === t.id ? "true" : undefined} title={x.title} onClick={() => onPick(x.id)}>{x.title}</button>)}
    </nav>
  </div>;
}

/** Moves a thread to a group by name: pick one the board has, or type a new one; empty is Unsorted. */
function TopicPicker({ t, topics, onDone }: { t: DispatchThread; topics: string[]; onDone(): void }) {
  const [v, setV] = useState(t.topic ?? "");
  const save = (name: string) => {
    onDone();
    if ((name.trim() || null) === (t.topic?.trim() || null)) return;
    dash.topic(t.id, name).catch((e) => toast(StrataWhy(e, "not moved"), 4200));
  };
  return <form className="db-panel db-topic" onSubmit={(e) => { e.preventDefault(); save(v); }}>
    <input autoFocus value={v} maxLength={40} placeholder="Group, e.g. Christmas gifts" aria-label="Group"
      onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onDone(); } }} />
    <div className="db-topic-list">{topics.filter((x) => x !== t.topic).map((x) => <button type="button" key={x} onClick={() => save(x)}>{x}</button>)}</div>
  </form>;
}
