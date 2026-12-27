import { useCallback, useEffect, useRef, useState } from "react";
import { lake, useLake } from "../../data/entities/lake.ts";
import { mutator } from "../../data/mutate.ts";
import { mergePad } from "../../data/entities/pad.ts";

const DRAFT = "strata.lake.draft.";
const stash = {
  get: (k: string): string | null => { try { return localStorage.getItem(DRAFT + k); } catch { return null; } },
  set: (k: string, v: string | null): void => { try { if (v === null) localStorage.removeItem(DRAFT + k); else localStorage.setItem(DRAFT + k, v); } catch { /* storage refused: the save path still has it */ } },
};
const PAUSE_MS = 600;

/** A text saved as it is written. What isn't saved yet is also kept on the device, so closing the tab loses nothing. */
export function useWriting(key: string, onSaved?: (text: string) => void): { text: string; type(v: string): void; save(): void; owed: boolean } {
  const held = useLake()?.texts[key]?.text ?? "";
  const [draft, setDraft] = useState<string | null>(() => { const left = stash.get(key); return left === null || left === held ? null : mergePad(left, held); });
  const now = useRef(draft), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), saved = useRef(onSaved);
  saved.current = onSaved;
  const save = useCallback(() => {
    clearTimeout(timer.current);
    const text = now.current;
    if (text === null) return;
    lake.text(key, text).then(() => {
      if (now.current !== text) return;
      now.current = null; stash.set(key, null); setDraft(null);
      saved.current?.(text);
    }, () => { /* the draft stays on the device, and Unsaved offers the retry */ });
  }, [key]);
  const type = useCallback((v: string) => {
    now.current = v; stash.set(key, v); setDraft(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(save, PAUSE_MS);
  }, [key, save]);
  useEffect(() => {
    if (now.current === null) stash.set(key, null); else save();
    const off = mutator.onLeave(save);
    return () => { off(); if (timer.current) save(); };
  }, [key, save]);
  return { text: draft ?? held, type, save, owed: draft !== null };
}
