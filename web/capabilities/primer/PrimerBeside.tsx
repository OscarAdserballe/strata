// What stands beside a source with a primer: its concept tree, each claim on the paper's own words, or the primer's page.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Mark, ResourceMeta, TreeNode } from "../../../shared/types/index.ts";
import { HtmlEngine } from "../../engines/html/HtmlEngine.ts";
import { claimAt, claimOn, flatClaims, notesByClaim, type ClaimAt } from "../../engines/tree/claims.ts";
import { liftSynthesis } from "../../engines/tree/tree.ts";
import { TreeNodeRow, type TreeState } from "../../engines/tree/TreeView.tsx";
import { marksKey } from "../../data/entities/boards.ts";
import { useEntity } from "../../data/store.ts";
import { liveEngine, liveUrlOf } from "../live/live.ts";
import { closeBeside, setBesideFace, useBeside } from "./beside.ts";

interface BesideCard { id: string; node?: unknown }
export interface PrimerBesideProps<C extends BesideCard> {
  board: string;
  src: ResourceMeta;
  /** the open section's concept tree, as the reader loads it; null until it is */
  tree: TreeState | null | undefined;
  /** the board says this section has a tree, so one not here yet is on its way */
  treeReady: boolean;
  cards: C[];
  /** the primer's own page, for the second face */
  primer: ResourceMeta | null;
  /** the page of the source in view */
  atPage: number;
  /** goes to a claim's words in the source, and on "note" writes a note on them */
  onClaim(at: ClaimAt, then?: "note"): void;
  onOpenNote(id: string): void;
  onCards(card: C): void;
  onOpenPrimer(): void;
  width: number;
  /** the zoom the room paints at; the primer's page undoes it to draw at the browser's own scale */
  scale: number;
}

const NO_NODES: TreeNode[] = [];

function BesideTree<C extends BesideCard>({ board, src, tree, cards, atPage, onClaim, onOpenNote, onCards }: Omit<PrimerBesideProps<C>, "primer" | "treeReady" | "onOpenPrimer" | "width" | "scale">) {
  const nodes = tree?.data?.tree?.nodes ?? NO_NODES;
  const flat = useMemo(() => flatClaims(nodes), [nodes]);
  const marks = useEntity<Mark[]>(marksKey(board));
  const notes = useMemo(() => notesByClaim(flat, (marks ?? []).filter((m) => m.resourceId === src.id)), [flat, marks, src.id]);
  const byNode = useMemo(() => {
    const m = new Map<unknown, C[]>();
    for (const c of cards) if (c.node) m.set(c.node, [...(m.get(c.node) ?? []), c]);
    return m;
  }, [cards]);
  const { root, pillars } = liftSynthesis(nodes);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (id: string) => setOpen((m) => ({ ...m, [id]: !m[id] }));
  const here = claimOn(flat, atPage);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  // keep the claim being read in view as the paper scrolls past it
  useEffect(() => { bodyRef.current?.querySelector(".tnode.here > .trow")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [here]);
  const row = (n: TreeNode) => <TreeNodeRow key={n.id} node={n} cardsByNode={byNode} open={open} onToggle={toggle} onCards={onCards}
    onAnchor={(_, node) => onClaim(claimAt(node))} beside={{ here, notes, onNote: (node) => onClaim(claimAt(node), "note"), onOpenNote }} />;
  return <div className="pb-body" ref={bodyRef}>
    {root ? <div className="tsynth"><div className="tsynth-l">the whole</div><ul className="ttree">{row({ ...root, children: [] })}</ul></div> : null}
    <ul className="ttree">{pillars.map(row)}</ul>
  </div>;
}

// the primer's own page in a sandbox of its own, so the source's page beside it keeps its frame
function PrimerPage({ board, primer, scale }: { board: string; primer: ResourceMeta; scale: number }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const at = useRef({ bid: board, src: primer });
  at.current = { bid: board, src: primer };
  const engine = useRef<HtmlEngine | null>(null);
  engine.current ??= liveEngine(() => at.current, () => null);
  const url = liveUrlOf(at.current);
  useEffect(() => { if (hostRef.current && url) engine.current!.open(hostRef.current, url); }, [url]);
  useEffect(() => () => engine.current!.dispose(), []);
  return <div className="pb-page htmlsrc"><div className="htmlsrc-body"><div className="htmlsrc-host" ref={hostRef} style={scale !== 1 ? { zoom: String(1 / scale) } : undefined} /></div></div>;
}

export default function PrimerBeside<C extends BesideCard>(p: PrimerBesideProps<C>) {
  const { face } = useBeside();
  const treed = !!p.tree?.data?.tree?.nodes?.length;
  // a source nobody has made cards from has no tree: its primer's page stands there instead
  const showPage = !!p.primer && (face === "page" || (!treed && !p.treeReady));
  const question = p.tree?.data?.question;
  return <aside className="deck primer-beside" style={{ width: p.width, minWidth: Math.min(380, p.width) }} aria-label="the tree or the primer, beside the paper">
    <header className="pb-top">
      <div className="pb-bar">
        <span className="pb-faces" role="tablist">
          {treed ? <button role="tab" aria-selected={!showPage} onClick={() => setBesideFace("tree")}>tree</button> : null}
          {p.primer ? <button role="tab" aria-selected={showPage} onClick={() => setBesideFace("page")}>primer</button> : null}
        </span>
        <span className="pb-grow" />
        {p.primer ? <button className="pb-ico" title="open the primer full width" onClick={p.onOpenPrimer}>↗</button> : null}
        <button className="pb-ico" title="put this away (g)" onClick={closeBeside}>✕</button>
      </div>
      {!showPage && question ? <h2 className="pb-q">{question}</h2> : null}
    </header>
    {showPage ? <PrimerPage board={p.board} primer={p.primer!} scale={p.scale} /> : <BesideTree key={`${p.src.id}:${p.tree?.data && "deck" in p.tree.data ? p.tree.data.deck : ""}`} {...p} />}
  </aside>;
}
