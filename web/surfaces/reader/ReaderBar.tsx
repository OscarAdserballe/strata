import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ImportsStatus } from "../../capabilities/sources/ImportsPanel.tsx";
import { loadCapture } from "../../capabilities/sources/AddSource.tsx";
import Suggest from "../../capabilities/feedback/Suggest.tsx";
import { openKeysSheet } from "../../capabilities/keys/registry.ts";
import { toggleFullscreen } from "../../platform/fullscreen.ts";
import { type Layer, switches } from "../../capabilities/fold/switches.ts";
import { barSlot } from "./barSlot.ts";
import { useBarAway } from "./useBarAway.ts";
import { PICK_MODES } from "../../capabilities/annotate/mode.ts";
import PickModes from "../../capabilities/annotate/PickModes.tsx";
import { addedExact, addedLabel, bareName } from "../../shell/added.ts";

export interface ReaderBarProps {
  board: string;
  file: string;
  /** the unit the source sits in, between board and file */
  unit?: ReactNode;
  /** when the source was added */
  added: number;
  /** the source's primer door, beside its name */
  primer?: ReactNode;
  /** "Make a primer", in the ⋯ menu while none is asked for */
  primerAsk?: ReactNode;
  /** Share a link to this source, in the ⋯ menu */
  share?: ReactNode;
  onBoards(): void;
  onHome(): void;
  onAdd(kind: "file" | "link", study?: boolean): void;
  imports: boolean;
  onImport(board: string, resource?: string): void;
  follow: boolean | null;
  onFollow(): void;
  onNewCard(): void;
  adminPath: string | null;
  onSignOut(): void;
  /** deletes the open source (after an armed second click whose words deleteAsk gives) */
  onDelete?: () => void;
  deleteAsk?: () => string;
}

const LAYERS: [Layer, string][] = [["notes", "notes"], ["cards", "cards"], ["ask", "ask"]];

// While a source is open the bar is one row: where you are, and which layers are on. Under a mouse it leaves the page alone until the top edge is hovered.
export default function ReaderBar(p: ReaderBarProps) {
  const sw = useSyncExternalStore(switches.subscribe, switches.getSnapshot);
  const [menu, setMenu] = useState(false);
  const [study, setStudy] = useState(true);
  const [armDel, setArmDel] = useState<string | null>(null);
  useEffect(() => {
    if (!menu) { setArmDel(null); return; }
    const shut = () => setMenu(false);
    document.addEventListener("click", shut);
    document.addEventListener("keydown", shut, true);
    return () => { document.removeEventListener("click", shut); document.removeEventListener("keydown", shut, true); };
  }, [menu]);
  const { away, ...edge } = useBarAway(p.file);
  const add = (kind: "file" | "link") => { setMenu(false); p.onAdd(kind, study); };
  return (
    <div className={"rbar-top" + (away ? " away" : "")} {...edge}>
      <div className="rbar">
        <button className="rbar-home" onClick={p.onBoards} title="home (b)" aria-label="Home">
          <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><path d="M2.5 7.5 8 3l5.5 4.5" /><path d="M4 7v6h8V7" /></svg>
        </button>
        <button className="rbar-board" onClick={p.onHome} title="project page">{p.board}</button>
        {p.unit}
        <span className="rbar-slash">/</span>
        <span className="rbar-file" title={p.file}>{bareName(p.file)}</span>
        {p.added ? <span className="rbar-added" title={addedExact(p.added)}>· added {addedLabel(p.added)}</span> : null}
        {p.primer}
        <span className="rbar-grow" />
        {p.imports ? <ImportsStatus onOpen={p.onImport} className="rbar-imports" /> : null}
        <span className="rbar-slot" ref={barSlot.set} />
        <PickModes modes={PICK_MODES} />
        {LAYERS.filter(([l]) => sw.count[l] > 0).map(([l, label]) =>
          <button key={l} className={"rbar-chip " + (l === "ask" ? "asks" : l) + (sw.on[l] ? "" : " off")} aria-pressed={sw.on[l]}
            title={`${sw.on[l] ? "hide" : "show"} ${label}`} onClick={() => switches.flip(l)}>
            <i />{label}<b>{sw.count[l]}</b>
          </button>)}
        <span className="rbar-more">
          <button className="rbar-dots" aria-haspopup="menu" aria-expanded={menu} title="more"
            onClick={(e) => { e.stopPropagation(); if (!menu) setStudy(true); setMenu(!menu); }}>⋯</button>
          {/* kept mounted while shut: a dialog opened from it (Suggest) lives on after the menu closes */}
          <span className={"rbar-menu" + (menu ? " open" : "")} role="menu" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => add("file")}><b>Add a file</b>PDF, Markdown, text, HTML</button>
            <button className="rbar-study" aria-pressed={study} onClick={() => setStudy((v) => !v)}>Make flashcards: {study ? "on" : "off"}</button>
            <button onPointerDown={() => void loadCapture().catch(() => {})} onClick={() => add("link")}><b>Add from a link</b>YouTube or article</button>
            <button onClick={() => { setMenu(false); p.onNewCard(); }}><b>New card</b>c</button>
            {p.primerAsk}
            {p.share}
            {p.follow !== null ? <button aria-pressed={p.follow} onClick={p.onFollow}><b>Follow chapters</b>{p.follow ? "on" : "off"}</button> : null}
            {p.onDelete ? <button className={"rbar-del" + (armDel ? " arm" : "")}
              onClick={() => { if (armDel) { setMenu(false); p.onDelete!(); } else setArmDel(p.deleteAsk ? p.deleteAsk() : "delete this source?"); }}>
              <b>{armDel ?? "Delete this source"}</b></button> : null}
            {document.fullscreenEnabled ? <button onClick={() => { setMenu(false); toggleFullscreen(); }}><b>Full screen</b>f</button> : null}
            <button onClick={() => { setMenu(false); openKeysSheet(); }}><b>Shortcuts</b>?</button>
            <Suggest />
            {p.adminPath ? <button onClick={() => location.assign(p.adminPath!)}><b>Admin</b></button> : null}
            <button onClick={p.onSignOut}><b>Log out</b></button>
          </span>
        </span>
      </div>
    </div>
  );
}
