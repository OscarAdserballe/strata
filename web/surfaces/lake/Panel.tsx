import { useEffect, useRef, useState } from "react";
import type { LakeItem, LakePeriod, LakeState } from "../../../shared/types/lake.ts";
import { LAKE_PERIODS } from "../../../shared/types/lake.ts";
import { lake } from "../../data/entities/lake.ts";
import { DayText, Hours } from "./Now.tsx";
import { LISTS, linkOf, nextDay } from "./state.ts";
import { daysBetween, ago, fourthFriday, say } from "./when.ts";
import { useWriting } from "./writing.ts";

const STAGES = ["Idea", "Draft", "Out"];
const ASK: Record<string, string> = { book: "Which one, and where are you?", film: "Which one?", blog: "What’s the next line?", moved: "What moved?", weak: "What are they right now?", kind: "Done or received" };
const often = (i: LakeItem, day: string): string => i.id === "friends" ? `Every fourth Friday. Next, ${say(fourthFriday(day), { day: "numeric", month: "long" })}` : `Every ${i.period}`;

const Periods = ({ at, set }: { at: LakePeriod; set(p: LakePeriod): void }) =>
  <div className="lk-ch">{LAKE_PERIODS.map((p) => <button key={p} aria-pressed={at === p} onClick={() => set(p)}>Every {p}</button>)}</div>;

function List({ id, place }: { id: string; place: string }) {
  const w = useWriting(id);
  return <textarea className="tall" value={w.text} placeholder={place} aria-label={place} onChange={(e) => w.type(e.target.value)} onBlur={w.save} />;
}

/** A line of a goal, saved when it is left; Escape puts it back. */
function Field({ value, label, place, max, big, save }: { value: string; label: string; place?: string; max: number; big?: boolean; save(v: string): void }) {
  const [v, set] = useState<string | null>(null);
  const done = () => { const t = v?.trim(); set(null); if (t !== undefined && t !== value) save(t); };
  return <input className={big ? "lk-name" : "lk-line"} aria-label={label} title="Click to change it" maxLength={max} placeholder={place} value={v ?? value} onChange={(e) => set(e.target.value)} onBlur={done}
    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape" && v !== null) { e.stopPropagation(); set(null); } }} />;
}

function Goal({ s, it, day, today, onGone }: { s: LakeState; it: LakeItem; day: string; today: string; onGone(it: LakeItem): void }) {
  const [text, set] = useState("");
  const log = s.entries.filter((e) => e.item === it.id), href = linkOf(s, it.id);
  const put = () => { void lake.light(it.id, day, text.trim()).catch(() => {}); set(""); };
  const when = (d: string) => { const n = daysBetween(d, today); return n < 7 ? ago(n) : say(d, { day: "numeric", month: "short" }); };
  return <>
    <Field big value={it.name} label="Name" max={60} save={(name) => { if (name) void lake.item(it, { name }).catch(() => {}); }} />
    <Field value={it.line} label="One line about it" place="One line, so you remember what to do" max={120} save={(line) => void lake.item(it, { line }).catch(() => {})} />
    <p className="soft">{often(it, today)}{day === today ? "" : `. Showing ${say(day, { weekday: "long", day: "numeric", month: "long" })}`}</p>
    {href ? <a className="lk-bt sm" href={href} onClick={() => { if (it.id === "digest") void lake.opened(it.id, today).catch(() => {}); }}>{it.id === "cards" ? "Open in Strata" : "Open the digest"}</a>
      : it.id === "deep" ? <Hours s={s} day={day} label={day === today ? "hours today" : "hours that day"} />
      : it.id === "tom" ? <DayText tall s={s} day={nextDay(today)} today={today} place="As much as you like" />
      : <>
        {it.id === "blog" ? <div className="lk-ch">{STAGES.map((g) => <button key={g} aria-pressed={it.stage === g} onClick={() => { void lake.item(it, { stage: g }).catch(() => {}); void lake.light(it.id, day, g === "Out" ? "It’s out" : `Now at: ${g.toLowerCase()}`).catch(() => {}); }}>{g}</button>)}</div> : null}
        <textarea value={text} placeholder={ASK[it.id] ?? "What happened? You can leave this empty"} aria-label="What happened?" onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); put(); } }} />
        <button className="lk-bt sm" onClick={put}>{day === today ? "Light it" : "Light it for that day"}</button></>}
    {it.id === "cards" ? <p className="soft">This lights by itself when you review a card.</p> : null}
    {log.length ? <ul className="lk-log">{log.map((e) => <li key={e.id}><span><small>{when(e.day)}</small>{e.text}</span><button aria-label="Take this one back" title="Take this one back" onClick={() => void lake.unlight(e.id).catch(() => {})}>Undo</button></li>)}</ul> : null}
    <div className="lk-foot"><Periods at={it.period} set={(period) => { if (period !== it.period) void lake.item(it, { period }).catch(() => {}); }} />
      <button className="lk-lk" onClick={() => onGone(it)}>Take it off the lake</button></div>
  </>;
}

function Add({ s, period, onDone }: { s: LakeState; period: LakePeriod; onDone(): void }) {
  const [at, setAt] = useState(period), [name, setName] = useState(""), [line, setLine] = useState("");
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const put = () => {
    if (!name.trim()) { first.current?.focus(); return; }
    void lake.add(name.trim(), line.trim(), at, Math.max(0, ...s.items.filter((i) => i.period === at).map((i) => i.ord)) + 10).catch(() => {});
    onDone();
  };
  const enter = (e: { key: string; preventDefault(): void }) => { if (e.key === "Enter") { e.preventDefault(); put(); } };
  return <><h2>One more</h2><p className="soft">It gets a cabin on the lake.</p>
    <input ref={first} className="lk-line" maxLength={60} value={name} placeholder="Such as: Call home" aria-label="Name" onChange={(e) => setName(e.target.value)} onKeyDown={enter} />
    <input className="lk-line" maxLength={120} value={line} placeholder="One line, so you remember what to do" aria-label="One line about it" onChange={(e) => setLine(e.target.value)} onKeyDown={enter} />
    <Periods at={at} set={setAt} /><button className="lk-bt sm" onClick={put}>Add it</button></>;
}

export type Opened = { kind: "goal"; id: string } | { kind: "add"; period: LakePeriod };
export default function Panel({ s, open, day, today, onClose, onGone }: { s: LakeState; open: Opened; day: string; today: string; onClose(): void; onGone(it: LakeItem): void }) {
  const box = useRef<HTMLElement>(null);
  const list = open.kind === "goal" ? LISTS.find((l) => l[0] === open.id) : undefined, it = open.kind === "goal" ? s.items.find((i) => i.id === open.id) : undefined;
  if (open.kind === "goal" && !list && !it && open.id !== "today") return null;
  return <section className="lk-panel" ref={box} aria-label="Details"><button className="x" onClick={onClose}>Close</button>
    {open.kind === "add" ? <Add key={open.period} s={s} period={open.period} onDone={onClose} />
      : list ? <><h2>{list[1]}</h2><p className="soft">Kept until you clear it</p><List key={list[0]} id={list[0]} place={list[2]} /></>
      : it ? <Goal key={it.id} s={s} it={it} day={day} today={today} onGone={onGone} />
      : <><h2>First today</h2><DayText tall s={s} day={today} today={today} place="A line is enough" /></>}
  </section>;
}
