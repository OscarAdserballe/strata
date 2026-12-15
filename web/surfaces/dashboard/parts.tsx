import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Markdown from "markdown-to-jsx";
import type { DashFrom, DashTask } from "../../data/entities/dashboard.ts";
import { imagesInMarkdown } from "../../engines/prose/images.tsx";
import { switches } from "../../capabilities/fold/switches.ts";

export const hm = (at: number): string => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function age(at: number): string {
  const m = Math.max(1, Math.round((Date.now() - at) / 60000));
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : m < 1440 * 14 ? `${Math.round(m / 1440)} d` : `${Math.round(m / 10080)} w`;
}
/** Work or Personal, as last picked on this device. */
export function useArea(): [string, (a: string) => void] {
  const [area, setArea] = useState(() => { try { return localStorage.getItem("dashboard-area") === "personal" ? "personal" : "work"; } catch { return "work"; } });
  return [area, (a) => { setArea(a); try { localStorage.setItem("dashboard-area", a); } catch { /* private mode: the choice lasts the visit */ } }];
}

/** getRandomValues, not randomUUID: the room is also reached over plain http. */
export { newThreadId } from "../../data/entities/dashboard.ts";

const kindOf = (src: string): string => /linear|TRY-|RCP-|GD-/i.test(src) ? "linear" : /slack|#/i.test(src) ? "slack"
  : /github|PR\b/i.test(src) ? "github" : /notion/i.test(src) ? "notion" : /^you$/i.test(src) ? "you" : /agent|routine|claude/i.test(src) ? "agent" : "";
/** Where a thing came from: a coloured square by kind, then its name, linked when it has a place. */
/** What an agent last did to a thread, and why: the newest update from Claude, if the thread has one. */
export function ByClaude({ t }: { t: DashTask }) {
  const u = [...t.updates].reverse().find((x) => x.from?.source === "Claude");
  return u ? <span className="by-claude" title={`${u.text} · ${age(u.at)}`}>{u.text}</span> : null;
}

export function Src({ from }: { from: DashFrom | null | undefined }) {
  const s = from?.source || "You";
  const inner = <><i />{s}</>;
  return from?.url ? <a className={`src ${kindOf(s)}`} href={from.url} target="_blank" rel="noopener">{inner}</a> : <span className={`src ${kindOf(s)}`}>{inner}</span>;
}

/** A thread's notes as Markdown, links opening elsewhere and the room's images drawn. */
export function Notes({ text }: { text: string }) {
  return <div className="md"><Markdown options={{ forceBlock: true, disableParsingRawHTML: true,
    overrides: { a: { props: { target: "_blank", rel: "noopener" } }, img: { props: { className: "strata-img", loading: "lazy", referrerPolicy: "no-referrer" } } } }}>{imagesInMarkdown(text)}</Markdown></div>;
}

/**
 * Text you type that saves itself: shown as typed, sent a pause after the last key, and taken from the server only
 * while the field is not focused, so a save's answer never rewrites what is being typed.
 */
export function useTyped(value: string, save: (v: string) => void, wait = 700): [string, (v: string) => void, () => void, { onFocus(): void; onBlur(): void }] {
  const [typed, setTyped] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const timer = useRef(0);
  const pending = useRef<string | null>(null);
  const flush = () => { clearTimeout(timer.current); if (pending.current !== null) { save(pending.current); pending.current = null; } };
  const set = (v: string) => { setTyped(v); pending.current = v; clearTimeout(timer.current); timer.current = window.setTimeout(flush, wait); };
  // out of the field and caught up: hand it back to the server, which may hold another device's edit
  useEffect(() => { if (!focused && typed !== null && pending.current === null && value === typed) setTyped(null); }, [value, typed, focused]);
  useEffect(() => () => flush(), []);
  const held = { onFocus: () => setFocused(true), onBlur: () => { flush(); setFocused(false); } };
  return [typed ?? value, set, flush, held];
}

/** A textarea as tall as what it holds. */
export function Grow(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    // collapsing to measure shortens the page under the scroller, which clamps its scroll and jumps the caret away
    const kept: [Element, number][] = [];
    for (let p = t.parentElement; p; p = p.parentElement) if (p.scrollTop) kept.push([p, p.scrollTop]);
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
    for (const [p, top] of kept) p.scrollTop = top;
  }, [props.value]);
  return <textarea ref={ref} rows={1} {...props} />;
}

/** Strata's own notes layer: its count and its switch. */
export function NotesSwitch() {
  const sw = useSyncExternalStore(switches.subscribe, switches.getSnapshot);
  return <button className={"notes-switch" + (sw.on.notes ? "" : " off")} aria-pressed={sw.on.notes} title={`${sw.on.notes ? "hide" : "show"} notes`}
    onClick={() => switches.flip("notes")}>{sw.count.notes ? <><i /><b>{sw.count.notes}</b> {sw.count.notes === 1 ? "note" : "notes"}</> : "No notes yet"}</button>;
}
