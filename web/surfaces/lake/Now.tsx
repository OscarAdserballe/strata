import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LakeState } from "../../../shared/types/lake.ts";
import { lake } from "../../data/entities/lake.ts";
import { ago, parts, say, shift, startOf, type Phase } from "./when.ts";
import { cardsUrl, checkInDue, digestUrl, keyFor, nextDay, nudges, quarter, running, seenFrom, snooze, type Seen } from "./state.ts";
import { useWriting } from "./writing.ts";

interface Shown { s: LakeState; seen: Seen; day: string }
export function Text({ text }: { text: string }) {
  const p = parts(text);
  if (!p) return null;
  return <><h2 className={p.head.length > 46 ? "long" : ""}>{p.head}</h2>
    {p.rest.length ? <div className="lk-rest" tabIndex={0}>{p.rest.map((line, i) => <p key={i}>{line}</p>)}</div> : null}</>;
}

/** Hours are saved as they are typed; an empty box is left alone until it is a number. */
export function Hours({ s, day, label = "hours of deep work" }: { s: LakeState; day: string; label?: string }) {
  const held = s.hours[day] ?? 0;
  const [typed, set] = useState<string | null>(null);
  const put = (v: string) => {
    set(v);
    const n = Number(v.replace(",", "."));
    if (v.trim() && Number.isFinite(n) && n >= 0 && n <= 24) void lake.hours(day, n).catch(() => {});
  };
  return <label className="lk-hours"><input inputMode="decimal" value={typed ?? String(held)} onFocus={(e) => e.target.select()} onChange={(e) => put(e.target.value)} onBlur={() => set(null)} /> {label}</label>;
}

/** Writing for a day; the fire is lit the first time something is left for tomorrow. */
export function DayText({ s, day, today, place, tall, focus, onDone }: { s: LakeState; day: string; today: string; place: string; tall?: boolean; focus?: boolean; onDone?(): void }) {
  const lit = s.entries.some((e) => e.item === "tom" && e.day === today);
  const w = useWriting(keyFor(day), (text) => { if (day > today && text.trim() && !lit) void lake.light("tom", today).catch(() => {}); });
  return <textarea className={tall ? "tall" : ""} autoFocus={focus} value={w.text} placeholder={place} aria-label={day > today ? "Write to tomorrow" : "What’s first today?"}
    onChange={(e) => w.type(e.target.value)} onBlur={w.save}
    onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); w.save(); onDone?.(); } }} />;
}

const Go = ({ href, item, day, big, children }: { href: string; item: string; day: string; big?: boolean; children: ReactNode }) =>
  <a className={big ? "lk-bt" : "lk-lk"} href={href} onClick={() => void lake.opened(item, day).catch(() => {})}>{children}</a>;

function Clock({ from }: { from: number }) {
  const [now, set] = useState(Date.now);
  useEffect(() => { const h = window.setInterval(() => { if (!document.hidden) set(Date.now()); }, 1000); return () => clearInterval(h); }, []);
  const s = Math.max(0, Math.floor((now - from) / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return <span className="lk-clock">{h ? `${h}:${String(m).padStart(2, "0")}` : m}:{String(s % 60).padStart(2, "0")}</span>;
}

export interface NowProps extends Shown { phase: Phase; past: string | null; onToday(): void; onOpen(id: string): void }
/** The one thing the page says, by the hour. Everything else is always on the lake and in the house beside it. */
export default function Now(p: NowProps) {
  const [run, setRun] = useState(running.read);
  const [counted, setCounted] = useState<string | null>(null);
  useEffect(() => running.watch(() => setRun(running.read())), []);
  const start = (goal?: "write") => {
    const at = Date.now();
    running.set(at); setRun(at);
    if (goal && p.seen.ago.has(goal) && p.seen.ago.get(goal) !== 0) void lake.light(goal, p.day).catch(() => {});
  };
  const stop = () => {
    if (run === null) return;
    const more = quarter(Date.now() - run);
    running.set(null); setRun(null);
    if (!more) return;
    void lake.hours(p.day, Math.min(24, (p.s.hours[p.day] ?? 0) + more)).catch(() => {});
    setCounted(p.day);
  };
  return <section className="lk-now" data-strata-id="now" aria-live="off">{
    p.past ? <Past {...p} past={p.past} />
      : run !== null ? <><p className="k">Everything else can wait</p><Text text={p.s.texts[keyFor(p.day)]?.text || "Deep work"} /><div className="a"><button className="lk-bt" onClick={stop}>Stop</button><Clock from={run} /></div></>
      : counted === p.day ? <><p className="k">The boathouse is lit</p><h2>Well done</h2><div className="a"><Hours s={p.s} day={p.day} label="hours of deep work today" /><button className="lk-lk" onClick={() => setCounted(null)}>Back to the page</button></div></>
      : p.phase === "am" ? <Morning key={p.day} {...p} start={start} />
      : p.phase === "pm" ? <Afternoon key={p.day} {...p} start={start} />
      : <Evening key={p.day} {...p} />
  }</section>;
}

function Morning({ s, day, start }: Shown & { start(goal?: "write"): void }) {
  const text = s.texts[keyFor(day)]?.text ?? "";
  const [writing, set] = useState(!text.trim());
  const box = useRef<HTMLDivElement>(null);
  // the saved copy can open before last night's text has arrived; don't leave the question standing over it
  useEffect(() => { if (writing && text.trim() && !box.current?.contains(document.activeElement)) set(false); }, [text]);
  if (writing) return <div ref={box}><p className="k">It’s deep work time</p><h2>What’s first today?</h2>
    <DayText s={s} day={day} today={day} place="A line is enough" focus={!!text.trim()} onDone={() => set(false)} />
    <div className="a"><button className="lk-bt" onClick={() => set(false)}>That’s it</button>{text.trim() ? null : <button className="lk-lk" onClick={() => start("write")}>Just write for fifteen minutes</button>}</div></div>;
  if (!text.trim()) return <><p className="k">It’s deep work time</p><h2>Write for fifteen minutes</h2><div className="a"><button className="lk-bt" onClick={() => start("write")}>Begin</button><button className="lk-lk" onClick={() => set(true)}>Write down what’s first</button></div></>;
  const lastNight = s.entries.some((e) => e.item === "tom" && e.day === shift(day, -1));
  return <><p className="k">It’s deep work time. {lastNight ? "Last night you wrote" : "First today"}</p><Text text={text} />
    <div className="a"><button className="lk-bt" onClick={() => start()}>Begin</button><button className="lk-lk" onClick={() => set(true)}>Change it</button></div></>;
}

function Afternoon({ s, seen, day, start, onOpen }: NowProps & { start(goal?: "write"): void }) {
  const [, again] = useState(0);
  const [n, next] = useState(0);
  const has = (id: string) => s.items.some((i) => i.id === id);
  const mine = parts(s.texts[keyFor(day)]?.text ?? "");
  const plan = mine ? <p className="lk-plan">First today: <button className="lk-lk" onClick={() => onOpen("today")}>{mine.head}</button></p> : null;
  if (has("digest") && seen.ago.get("digest") !== 0) {
    const fresh = !!s.digest && s.digest.at >= startOf(day);
    return <><p className="k">The morning’s done</p><h2>{fresh ? "Read today’s digest" : "Read the latest digest"}</h2>
      <div className="a"><Go big href={digestUrl(s)} item="digest" day={day}>Open it</Go>{has("cards") && seen.ago.get("cards") !== 0 ? <a className="lk-lk" href={cardsUrl()}>Then your flashcards</a> : null}</div>{plan}</>;
  }
  if (checkInDue(s, seen, day)) return <CheckIn s={s} seen={seen} day={day} later={() => { snooze(day); again((x) => x + 1); }} />;
  if (has("cards") && seen.ago.get("cards") !== 0) return <><p className="k">A few minutes is enough</p><h2>Look at your flashcards</h2>
    <div className="a"><a className="lk-bt" href={cardsUrl()}>Open them</a></div>{plan}</>;
  const all = nudges(s, seen, day), one = all[n % Math.max(1, all.length)];
  if (!one) return <><p className="k">Nothing is waiting</p><h2>The lake is lit</h2><div className="a"><button className="lk-bt" onClick={() => start()}>Go deeper on something</button></div>{plan}</>;
  return <><p className="k">If you have a moment</p><h2>{one.item.name}</h2><p className="lk-why">{one.item.line ? `${one.item.line}. ` : ""}{one.why}.</p>
    <div className="a"><button className="lk-bt" onClick={() => onOpen(one.item.id)}>Open it</button>{all.length > 1 ? <button className="lk-lk" onClick={() => next(n + 1)}>Something else</button> : null}</div>{plan}</>;
}

function CheckIn({ s, seen, day, later }: Shown & { later(): void }) {
  const [text, set] = useState("");
  const last = s.entries.find((e) => e.item === "moved"), n = seen.ago.get("moved") ?? null;
  const box = useRef<HTMLTextAreaElement>(null);
  const put = () => { if (!text.trim()) { box.current?.focus(); return; } void lake.light("moved", day, text.trim()).catch(() => {}); };
  return <><p className="k">A quick look at the week</p><h2>What moved?</h2>
    <div className={last ? "lk-two" : ""}><textarea ref={box} value={text} onChange={(e) => set(e.target.value)} placeholder="Anything at all" aria-label="What moved this week?"
      onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); put(); } }} />
      {last && n !== null ? <div><p className="soft">Last time, {ago(n)}</p><p>{last.text}</p></div> : null}</div>
    <div className="a"><button className="lk-bt" onClick={put}>Light the mill</button><button className="lk-lk" onClick={later}>Later</button></div></>;
}

function Evening({ s, day }: Shown) {
  const next = nextDay(day), text = s.texts[keyFor(next)]?.text ?? "";
  const [shut, set] = useState(() => !!text.trim() && s.entries.some((e) => e.item === "tom" && e.day === day));
  if (shut && text.trim()) return <><p className="k">The fire is lit, and the day is closed. In the morning you’ll read</p><Text text={text} />
    <div className="a"><button className="lk-bt" onClick={() => set(false)}>Add to it</button><Hours s={s} day={day} label="hours of deep work today" /></div></>;
  return <><p className="k">Before you close the day</p><h2>Write to tomorrow</h2>
    <DayText s={s} day={next} today={day} place="As much as you like. The first line will be large in the morning." onDone={() => set(true)} />
    <div className="a"><button className="lk-bt" onClick={() => set(true)}>Leave it for the morning</button><Hours s={s} day={day} label="hours of deep work today" /></div></>;
}

function Past({ s, past, day, onToday }: NowProps & { past: string }) {
  const seen = seenFrom(s, past), text = s.texts[keyFor(past)]?.text ?? "";
  const done = s.items.filter((i) => seen.ago.get(i.id) === 0 && i.id !== "deep"), said = s.entries.filter((e) => e.day === past && e.text);
  const name = (id: string) => s.items.find((i) => i.id === id)?.name ?? "";
  return <><p className="k">{past === shift(day, -1) ? "Yesterday" : say(past, { weekday: "long", day: "numeric", month: "long" })}</p>
    {text.trim() ? <Text text={text} /> : <h2>Nothing written for this day</h2>}
    <div className="a"><Hours key={past} s={s} day={past} /></div>
    {done.length ? <p className="lk-did">Lit: {done.map((i) => i.name).join(", ")}</p> : null}
    {said.length ? <div className="lk-rest">{said.map((e) => <p key={e.id}><span className="soft">{name(e.item)}:</span> {e.text}</p>)}</div> : null}
    <div className="a"><button className="lk-bt" onClick={onToday}>Back to today</button></div></>;
}
