// The primer's own page beside its paper, in a sandbox of its own, so the source keeps its frame.
import { useEffect, useRef } from "react";
import type { ResourceMeta } from "../../../shared/types/index.ts";
import type { HtmlEngine } from "../../engines/html/HtmlEngine.ts";
import { liveEngine, liveUrlOf } from "../live/live.ts";

/** scale: the zoom the room paints at; the page undoes it to draw at the browser's own scale */
export default function PrimerBeside({ board, primer, width, scale }: { board: string; primer: ResourceMeta; width: number; scale: number }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const at = useRef({ bid: board, src: primer });
  at.current = { bid: board, src: primer };
  const engine = useRef<HtmlEngine | null>(null);
  engine.current ??= liveEngine(() => at.current, () => null);
  const url = liveUrlOf(at.current);
  useEffect(() => { if (hostRef.current && url) engine.current!.open(hostRef.current, url); }, [url]);
  useEffect(() => () => engine.current!.dispose(), []);
  return <aside className="primer-beside htmlsrc" style={{ width, minWidth: Math.min(380, width) }} aria-label="the primer, beside the paper">
    <div className="htmlsrc-body"><div className="htmlsrc-host" ref={hostRef} style={scale !== 1 ? { zoom: String(1 / scale) } : undefined} /></div>
  </aside>;
}
