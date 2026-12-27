import { useCallback, useEffect, useRef, useState } from "react";
import { lake, textKept, useLake } from "../../data/entities/lake.ts";
import { mutator } from "../../data/mutate.ts";
import { Draft } from "./draft.ts";

const PAUSE_MS = 600;

/** A text saved as it is written. What isn't saved yet is also kept on the device, so closing the tab loses nothing. */
export function useWriting(key: string, onSaved?: (text: string) => void): { text: string; type(v: string): void; save(): void } {
  const held = useLake()?.texts[key]?.text ?? "";
  const heard = useRef(onSaved); heard.current = onSaved;
  const [draft] = useState(() => new Draft(held, (text) => lake.text(key, text), textKept(key), (now, saved) => { show(now); if (saved !== undefined && now === null) heard.current?.(saved); }));
  const [now, show] = useState(draft.now);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const save = useCallback(() => { clearTimeout(timer.current); void draft.save(); }, [draft]);
  const type = useCallback((v: string) => { draft.type(v); clearTimeout(timer.current); timer.current = setTimeout(save, PAUSE_MS); }, [draft, save]);
  useEffect(() => {
    save();
    const off = mutator.onLeave(save);
    return () => { off(); save(); };
  }, [save]);
  return { text: now ?? held, type, save };
}
