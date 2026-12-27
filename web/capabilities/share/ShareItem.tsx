// The ⋯ menu's Share: a read-only link to this source and its primer that a coworker opens without the room's password.
import { useState } from "react";
import { StrataWhy } from "../../data/api.ts";
import { sources } from "../../data/entities/sources.ts";
import type { ResourceMeta } from "../../../shared/types/index.ts";

const linkOf = (path: string): string => new URL(path, location.origin).href;
const base = (): string => (typeof window !== "undefined" && window.STRATA_BASE ? window.STRATA_BASE : "/");

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export default function ShareItem({ board, src, of }: { board: string; src: ResourceMeta; of?: ResourceMeta | null }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // a primer is shared through its source, so the link and its state are the source's
  const token = src.primerOf ? of?.share : src.share;
  const shared = !!token;
  const make = () => {
    setBusy(true); setSaid(null);
    sources.share(board, src.id)
      .then(async (r) => { const url = linkOf(r.path); setSaid(await copy(url) ? "link copied" : url); })
      .catch((e: unknown) => setSaid(StrataWhy(e, "couldn't create the link")))
      .finally(() => setBusy(false));
  };
  const again = async () => { const url = linkOf(`${base()}s/${token}`); setSaid(await copy(url) ? "link copied" : url); };
  const back = () => {
    setBusy(true); setSaid(null);
    sources.unshare(board, src.id)
      .then(() => setSaid("the link no longer works"))
      .catch((e: unknown) => setSaid(StrataWhy(e, "couldn't remove the link")))
      .finally(() => setBusy(false));
  };
  return <>
    <button disabled={busy} onClick={shared ? () => void again() : make} title="anyone with the link can read this source and its primer">
      <b>{busy ? "Working…" : shared ? "Copy share link" : "Share a link"}</b>{said ?? (shared ? "shared · read-only" : "anyone with the link can read")}
    </button>
    {shared ? <button disabled={busy} onClick={back}><b>Stop sharing</b>the link stops working</button> : null}
  </>;
}
