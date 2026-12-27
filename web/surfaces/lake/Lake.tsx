import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { LakeItem, LakePeriod } from "../../../shared/types/lake.ts";
import { LAKE_DAYS } from "../../../shared/types/lake.ts";
import { StrataPath, type ApiError } from "../../data/api.ts";
import { lake, refreshLake, resendOpened, resendTexts, useLake, useLakeError } from "../../data/entities/lake.ts";
import { discard, pending, retry, subscribePending } from "../../data/mutate.ts";
import { sinceLoad } from "../../platform/rum.ts";
import House from "./House.tsx";
import Now from "./Now.tsx";
import Panel, { type Opened } from "./Panel.tsx";
import Scene from "./Scene.tsx";
import { seenFrom, useClock } from "./state.ts";
import { say, shift, type Phase } from "./when.ts";

const SKY: Record<Phase, string> = { am: "#bcd7e4", pm: "#8fc6e6", eve: "#262650" };

export default function Lake() {
  const s = useLake(), error = useLakeError() as ApiError | undefined;
  const { day, phase } = useClock();
  const [past, setPast] = useState<string | null>(null);
  const [open, setOpen] = useState<Opened | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [gone, setGone] = useState<LakeItem | null>(null);
  const at = past && past < day ? past : day;
  const seen = useMemo(() => s && seenFrom(s, at), [s, at]);
  const show = useCallback((id: string) => setOpen((was) => was?.kind === "goal" && was.id === id ? null : { kind: "goal", id }), []);
  const add = useCallback((period: LakePeriod) => setOpen({ kind: "add", period }), []);
  useEffect(() => { document.body.style.background = SKY[phase]; }, [phase]);
  useEffect(() => { if (s) { sinceLoad("lake.open"); resendOpened(); resendTexts(s); } }, [!!s]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen((o) => { if (!o) setPast(null); return null; }); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);
  useEffect(() => { if (!gone) return; const h = setTimeout(() => setGone(null), 8000); return () => clearTimeout(h); }, [gone]);
  if (!s || !seen) return <div className={`lk ${phase}`}>{error ? <div className="lk-wait"><p>{error.status === 401 ? "You’re signed out." : "The lake can’t be reached right now."}</p>
    {error.status === 401 ? <a className="lk-bt" href={StrataPath("/")}>Sign in</a> : <button className="lk-bt" onClick={refreshLake}>Try again</button>}</div> : null}</div>;
  const takeOff = (it: LakeItem) => { void lake.item(it, { gone: true }).catch(() => {}); setOpen(null); setGone(it); };
  return <div className={`lk ${phase}`}>
    <House s={s} seen={seen} day={at} today={day} open={open?.kind === "goal" ? open.id : null} over={over} onOpen={show} onAdd={add} onOver={setOver} />
    <main className="lk-main">
      <Scene phase={phase} items={s.items} light={seen.light} over={over} onOpen={show} onOver={setOver} />
      <nav className="lk-go" aria-label="Strata"><a href={StrataPath("/")}>Strata</a><a href={StrataPath("/dashboard?view=thinking")}>Focus</a><a href={StrataPath("/dispatch")}>Dispatch</a></nav>
      <Now s={s} seen={seen} day={day} phase={phase} past={at === day ? null : at} onToday={() => setPast(null)} onOpen={show} />
      <Days hours={s.hours} day={day} at={at} onPick={(d) => { setPast(d === day ? null : d); }} />
      {open ? <Panel s={s} open={open} day={at} today={day} onClose={() => setOpen(null)} onGone={takeOff} /> : null}
      {gone ? <div className="lk-said" role="status">{gone.name} is off the lake <button onClick={() => { void lake.item(gone, { gone: false }).catch(() => {}); setGone(null); }}>Put it back</button></div> : null}
      <Unsaved />
    </main>
  </div>;
}

function Days({ hours, day, at, onPick }: { hours: Record<string, number>; day: string; at: string; onPick(day: string): void }) {
  const [back, setBack] = useState(0);
  const end = shift(day, -7 * back), last = Math.floor(LAKE_DAYS / 7) - 1;
  return <div className="lk-days" role="group" aria-label="Days" data-strata-id="days">
    <button className="ar" aria-label="A week earlier" disabled={back >= last} onClick={() => setBack(back + 1)}>‹</button>
    {[6, 5, 4, 3, 2, 1, 0].map((k) => {
      const d = shift(end, -k), h = hours[d] ?? 0, now = d === day, z = 9 + Math.min(h, 4) * 4;
      return <button key={d} className={now ? "td" : ""} aria-pressed={at === d && !now} aria-label={`${now ? "Today" : say(d, { weekday: "long", day: "numeric", month: "long" })}, ${h} hours of deep work`} title={h ? `${h} hours of deep work` : undefined} onClick={() => onPick(d)}>
        <i><b className={h ? "" : "no"} style={h ? { width: z, height: z } : undefined} /></i>{now ? "Today" : say(d, back ? { day: "numeric", month: "short" } : { weekday: "short" })}</button>;
    })}
    <button className="ar" aria-label="A week later" disabled={!back} onClick={() => setBack(back - 1)}>›</button>
  </div>;
}

const failed = () => pending().filter((o) => o.state === "failed");
const failures = () => failed().length;
function Unsaved() {
  const n = useSyncExternalStore(subscribePending, failures, failures);
  if (!n) return null;
  return <div className="lk-said" role="alert">Not saved yet <button onClick={() => { for (const o of failed()) retry(o.id); }}>Try again</button>
    <button onClick={() => { for (const o of failed()) discard(o.id); }}>Let it go</button></div>;
}
