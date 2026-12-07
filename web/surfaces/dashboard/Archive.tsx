import { useEffect, useState } from "react";
import { StrataWhy } from "../../data/api.ts";
import { dash, useArchive, useDispatch, type ArchivedTask } from "../../data/entities/dashboard.ts";
import { toast } from "../../shell/layers.ts";
import LivePage from "../../capabilities/live/LivePage.tsx";
import PickModes from "../../capabilities/annotate/PickModes.tsx";
import { NOTES_ONLY_MODES, notesOnlyMode } from "../../capabilities/annotate/mode.ts";
import History, { RunLink } from "./History.tsx";
import { NotesSwitch } from "./Dispatch.tsx";

const DAY = 86_400_000, OPEN_WEEKS = 4;
const dm = (at: number): string => new Date(at).toLocaleDateString([], { day: "numeric", month: "short" });
const weekday = (at: number): string => new Date(at).toLocaleDateString([], { weekday: "short", day: "numeric" });
const mondayOf = (at: number): number => { const d = new Date(at); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
const when = (t: ArchivedTask): number => t.clearedAt ?? t.updatedAt;

interface Week { start: number; tasks: ArchivedTask[] }
function weeks(list: ArchivedTask[]): Week[] {
  const by = new Map<number, ArchivedTask[]>();
  for (const t of list) { const k = mondayOf(when(t)); by.set(k, [...(by.get(k) ?? []), t]); }
  return [...by].sort((a, b) => b[0] - a[0]).map(([start, tasks]) => ({ start, tasks: tasks.sort((a, b) => when(b) - when(a)) }));
}
function weekName(start: number): string {
  const now = mondayOf(Date.now()), range = `${dm(start)} – ${dm(start + 6 * DAY)}`;
  return start === now ? `This week · ${range}` : start === mondayOf(now - DAY) ? `Last week · ${range}` : range;
}

/** Archive: Dispatch's finished threads as cards, a row per week, newest first; a card opens the last page Claude posted. */
export default function Archive() {
  const list = (useArchive(true) ?? null)?.filter((t) => t.dispatched) ?? null;
  const board = useDispatch()?.board ?? null;
  const [older, setOlder] = useState(false);
  const [open, setOpen] = useState<ArchivedTask | null>(null);
  const all = list ? weeks(list) : [];
  const shown = older ? all : all.slice(0, OPEN_WEEKS);
  const hidden = all.slice(OPEN_WEEKS).reduce((n, w) => n + w.tasks.length, 0);
  return <div className="arc">
    {!list ? <p className="arc-none">Loading…</p> : !list.length ? <p className="arc-none">Nothing archived yet. Threads you archive or drop come here, by week.</p> : null}
    {shown.map((w) => <WeekRow key={w.start} w={w} onOpen={setOpen} />)}
    {hidden && !older ? <button className="arc-older" onClick={() => setOlder(true)}>Older weeks · {hidden} {hidden === 1 ? "thread" : "threads"}</button> : null}
    {open ? <Opened t={open} board={board} onClose={() => setOpen(null)} /> : null}
  </div>;
}

function WeekRow({ w, onOpen }: { w: Week; onOpen(t: ArchivedTask): void }) {
  const done = w.tasks.filter((t) => t.stage !== "dropped").length, dropped = w.tasks.length - done;
  return <section className="arc-week" aria-label={weekName(w.start)}>
    <header className="arc-head"><h2>{weekName(w.start)}</h2>
      <span className="sub">{[done ? `${done} done` : "", dropped ? `${dropped} dropped` : ""].filter(Boolean).join(" · ")}</span></header>
    <div className="arc-grid">
      {w.tasks.map((t) => <button key={t.id} className={"arc-card" + (t.stage === "dropped" ? " dropped" : "")}
        title={t.lastPage ? "Open its history and last page" : "Open its history"} onClick={() => onOpen(t)}>
        <b>{t.title}</b>
        {t.createdFrom?.quote ? <q>{t.createdFrom.quote}</q> : null}
        <span className="meta"><i className={t.stage === "dropped" ? "out drop" : "out"}>{t.stage === "dropped" ? "dropped" : "done"}</i>
          {t.createdFrom?.source ?? "You"} · {weekday(when(t))}{t.pages ? ` · ${t.pages} ${t.pages === 1 ? "page" : "pages"}` : ""}</span>
        {t.lastRun ? <span className="meta last-run">Last: <RunLink run={{ ...t.lastRun, sessionUrl: null }} /></span> : null}
      </button>)}
    </div>
  </section>;
}

/** A finished thread: its history beside the last page, so every page traces back to the run that wrote it. Reopen sends it back to Claude with the notes written on that page, as Reopen in Finish does. */
function Opened({ t, board, onClose }: { t: ArchivedTask; board: string | null; onClose(): void }) {
  const [reopening, setReopening] = useState(false);
  const reopen = () => {
    onClose();
    toast("Reopened. Claude reads your notes and picks what comes next.");
    dash.press(t.id).catch((e) => toast(StrataWhy(e, "Reopen didn't reach Claude"), 4200));
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return <div className="arc-open" role="dialog" aria-label={t.title} onClick={onClose}>
    <div className="arc-sheet" onClick={(e) => e.stopPropagation()}>
      <header><b>{t.title}</b><span>{t.lastPage ? `Last page · v${t.pages} · ` : ""}{t.stage === "dropped" ? "dropped" : "done"} {weekday(when(t))}</span>
        <div className="arc-acts">
        {t.lastPage ? <div className="ws-tools"><NotesSwitch /><PickModes modes={NOTES_ONLY_MODES} here={notesOnlyMode} /></div> : null}
        {reopening ? <>
          <span className="arc-hint">{t.lastPage ? "Write what's wrong as a note on the page, then Send." : "Send it back to Claude."}</span>
          <button className="btn dark" onClick={reopen}>Send</button>
          <button className="btn quiet" onClick={() => setReopening(false)}>Cancel</button>
        </> : <button className="btn quiet" onClick={() => setReopening(true)}>Reopen</button>}
        <button className="btn quiet" onClick={onClose}>Close</button>
        </div></header>
      <div className="arc-body">
        <aside className="arc-hist"><h3>History</h3><History id={t.id} /></aside>
        {t.lastPage && board ? <div className="ws-sheet"><LivePage key={t.lastPage} board={board} resource={t.lastPage} /></div> : <div className="ws-sheet arc-nopage"><p>No page was posted.</p></div>}
      </div>
    </div>
  </div>;
}
