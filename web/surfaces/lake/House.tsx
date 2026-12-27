import { memo, useLayoutEffect, useRef, type CSSProperties } from "react";
import type { LakeItem, LakePeriod, LakeState } from "../../../shared/types/lake.ts";
import { lake } from "../../data/entities/lake.ts";
import { LISTS, linkOf, type Seen } from "./state.ts";

export const FLOORS: [LakePeriod, string][] = [["month", "This month"], ["week", "This week"], ["day", "Today"]];
interface Props { s: LakeState; seen: Seen; day: string; today: string; open: string | null; over: string | null; onOpen(id: string): void; onAdd(p: LakePeriod): void; onOver(id: string | null): void }
/** One house with a floor each for the month, the week and today. Every goal is a window, and its light runs down with its time. */
export default memo(function House({ s, seen, day, today, open, over, onOpen, onAdd, onOver }: Props) {
  const box = useRef<HTMLElement>(null), house = useRef<HTMLDivElement>(null);
  // everything stays in view on a shorter screen: the house draws smaller before it scrolls
  useLayoutEffect(() => {
    const fit = () => {
      const b = box.current, h = house.current;
      if (!b || !h) return;
      h.style.zoom = "1";
      const k = b.clientHeight / h.scrollHeight;
      if (k < 1) h.style.zoom = String(Math.max(.78, k - .004));
    };
    fit();
    window.addEventListener("resize", fit);
    void document.fonts?.ready.then(fit);
    return () => window.removeEventListener("resize", fit);
  }, [s.items]);
  const row = (it: LakeItem) => {
    const href = day === today ? linkOf(s, it.id) : null;
    return <div key={it.id} className={"lk-win" + (open === it.id || over === it.id ? " on" : "")} onMouseEnter={() => onOver(it.id)} onMouseLeave={() => onOver(null)}>
      <button onClick={() => onOpen(it.id)} aria-expanded={open === it.id}>
        <i style={{ "--b": seen.light.get(it.id) ?? 0 } as CSSProperties} /><span><b>{it.name}</b>{it.line ? <small>{it.line}</small> : null}</span></button>
      {href ? <a href={href} aria-label={`Open ${it.name}`} onClick={() => { if (it.id === "digest") void lake.opened(it.id, today).catch(() => {}); }}>Open</a> : null}
    </div>;
  };
  return <nav className="lk-side" ref={box} aria-label="Everything on the lake">
    <div ref={house}>
      <svg className="lk-roof" viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true"><path className="ch" d="M212 48V6h24v42z" /><path className="rf" d="M0 60L52 16H248L300 60Z" /></svg>
      <div className="lk-house">
        {FLOORS.map(([p, name]) => <section key={p} className={"lk-floor " + p}>
          <h3>{name}<button aria-label={`Add something for ${p === "day" ? "every day" : `the ${p}`}`} title="Add one more" onClick={() => onAdd(p)}>+</button></h3>
          <div>{s.items.filter((i) => i.period === p).map(row)}</div>
        </section>)}
        <div className="lk-lists">{LISTS.map(([id, name]) => <button key={id} aria-expanded={open === id} onClick={() => onOpen(id)}>{name}</button>)}</div>
      </div>
    </div>
  </nav>;
});
