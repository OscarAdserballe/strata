// A Dispatch thread's history, so every page and line from Claude traces back to the run that wrote it.
import { useHistory, type HistoryEvent, type RunView } from "../../data/entities/dashboard.ts";
import { hm } from "./parts.tsx";

const day = (at: number): string => new Date(at).toLocaleDateString([], { day: "numeric", month: "short" });

/** A run, named by when it first showed up; linked when it said which session it is. */
export function RunLink({ run }: { run: RunView | null | undefined }) {
  if (!run) return <span className="run none" title="Posted before Strata kept runs">an earlier run</span>;
  const name = `Run ${day(run.at)} ${hm(run.at)} · ${run.tag}`;
  return run.sessionUrl
    ? <a className="run" href={run.sessionUrl} target="_blank" rel="noopener" title="Open this run's Claude session">{name} ↗</a>
    : <span className="run" title="This run didn't say which Claude session it is">{name}</span>;
}

export default function History({ id }: { id: string }) {
  const h = useHistory(id);
  if (!h) return <p className="hist-none">Loading…</p>;
  if (!h.events.length) return <p className="hist-none">Nothing has happened on this thread yet.</p>;
  return <ol className="hist" aria-label="History">{h.events.map((e, i) => <Event key={i} e={e} />)}</ol>;
}

function Event({ e }: { e: HistoryEvent }) {
  return <li className={e.who === "claude" ? "claude" : "you"}>
    <i aria-hidden="true" />
    <div>
      <span className="who">{e.who === "claude" ? <RunLink run={e.run} /> : <b>You</b>}<span className="at">{day(e.at)} {hm(e.at)}</span></span>
      <span className="what">{e.text}</span>
    </div>
  </li>;
}
