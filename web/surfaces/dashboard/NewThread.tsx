import { useEffect, useRef, useState } from "react";
import { StrataWhy } from "../../data/api.ts";
import { dash } from "../../data/entities/dashboard.ts";
import { toast } from "../../shell/layers.ts";
import Writer from "../../capabilities/write/Writer.tsx";
import { newThreadId, useArea } from "./parts.tsx";

type Draft = { title: string; body: string };
const EMPTY: Draft = { title: "", body: "" };
// outlives the form, so Esc or a tab change never loses what was typed
let held: Draft = EMPTY;
const said = (e: unknown, what: string) => toast(StrataWhy(e, what), 4200);
const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])");

/** The foot of Dispatch's sidebar: a thread written here goes to to-do, or straight to Claude, and the page you read stays open. */
export default function NewThread() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(held);
  const [area, setArea] = useArea();
  const [uploading, setUploading] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const put = (d: Draft) => { held = d; setDraft(d); };

  useEffect(() => {
    if (open) { titleRef.current?.focus(); return; }
    const key = (e: KeyboardEvent) => {
      if (e.key !== "n" && e.key !== "N") return;
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      e.preventDefault();
      setOpen(true);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [open]);

  function make(send: boolean): void {
    // held, not draft: the Writer hands over its last words on the blur this click caused
    const was = held, title = was.title.trim();
    if (!title) { titleRef.current?.focus(); return; }
    if (uploading) { toast("Wait for the image to finish uploading"); return; }
    const id = newThreadId();
    put(EMPTY);
    setOpen(false);
    dash.create({ id, title, body: was.body.trim(), area }).catch((e) => said(e, "not added"));
    if (send) { toast("Sent to Dispatch"); dash.send(id).catch((e) => said(e, "not sent")); return; }
    toast("Kept in to-do", 5000, { label: "Undo", run: () => { put(was); setOpen(true); dash.end(id).catch((e) => said(e, "not undone")); } });
  }

  if (!open) return <div className="ws-new">
    <button className="ws-new-row" onClick={() => setOpen(true)}><b>+</b> New thread<kbd>N</kbd></button>
  </div>;
  return <div className="ws-new">
    <form className="ws-new-form" aria-label="New thread" onSubmit={(e) => { e.preventDefault(); make(false); }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); } }}>
      <input ref={titleRef} value={draft.title} placeholder="Title" aria-label="Title" autoComplete="off"
        onChange={(e) => put({ ...held, title: e.target.value })}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.currentTarget.form?.querySelector(".nt-body") as HTMLElement | null)?.focus(); } }} />
      <Writer className="nt-body" label="Context" value={draft.body} placeholder="Context… paste or drop screenshots here"
        onChange={(body) => put({ ...held, body })} onBusy={setUploading} />
      <span className="tr-area small" role="tablist" aria-label="Work or personal">
        {["work", "personal"].map((a) => <button key={a} type="button" role="tab" aria-selected={area === a} onClick={() => setArea(a)}>{a === "work" ? "Work" : "Personal"}</button>)}
      </span>
      <div className="acts">
        <button className="btn dark" type="submit" disabled={uploading}>Keep in to-do</button>
        <button className="btn" type="button" disabled={uploading} onClick={() => make(true)}>Send to Dispatch</button>
      </div>
    </form>
  </div>;
}
