import { useEffect } from "react";
import { tabTitle } from "./tab-title.ts";
import { useScreens } from "./screens.ts";

/** Names the browser tab. Its own component, so a change of screen never re-renders the room. */
export default function TabTitle({ board, source }: { board: string | null; source: string | null }) {
  const title = tabTitle(useScreens(), board, source);
  useEffect(() => { document.title = title; }, [title]);
  return null;
}
