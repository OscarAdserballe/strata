import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useKeepsChunk, type KeepCard } from "./keeps-load.ts";
import type { CardFaces } from "../../../shared/cards/card-tidy.ts";
import { room, useHeld, useRoomHost } from "../../shell/room.ts";
import { choosesHere, closeKeeps, descendKeeps, screensNow, setKeepsEditing, useScreens } from "../../shell/screens.ts";
import { StrataAPI } from "../../data/api.ts";
import { useBoardList } from "../../data/entities/register.ts";
import Composer from "../../capabilities/card/Composer.tsx";
import { setComposer, useComposer } from "../../capabilities/card/composing.ts";
import { saveCardEdit, saveComposed } from "../../capabilities/card/doors.ts";
import { registerLadder } from "../../capabilities/keys/registry.ts";

const fromLibrary = () => { const f = screensNow().keeps; return !!(f.length && f[0].library); };
// no board prop: /api/log bumps touched_at for it, and curating must not reorder the library
const editSave = (c: KeepCard, patch: CardFaces) => saveCardEdit(c, patch).then((merged) => {
  const f = screensNow().keeps, t = f[f.length - 1];
  StrataAPI.log("card_edit", { at: (t && t.boardId) || room.activeId() || null,
    deck: c.deck || null, card: c.id, faces: Object.keys(patch).join(","), bench: true });
  return merged;
});

export default function KeepsScreen() {
  const { keeps: frames, keepsEditing: editing, review, cram } = useScreens();
  const lib = !!(frames.length && frames[0].library);
  // one card at a time where the deck's own source is open; everything else is the list, over the panes
  const one = choosesHere(frames);
  const host = useRoomHost(lib ? "bench-lib" : one ? "choose" : "panes");
  const { id: activeId, board } = useHeld();
  const boards = useBoardList();
  const composer = useComposer();
  const chunk = useKeepsChunk();
  useEffect(() => registerLadder(() => ({ "bench-lib": { open: fromLibrary, close: closeKeeps } })), []);
  const top = frames[frames.length - 1] as typeof frames[number] & { title?: string };
  if (!host || !top || !chunk) return null;
  const { default: DeckKeeps, BoardKeeps, LibraryKeeps, ChooseOne } = chunk;
  const boardTitle = (board && board.board && board.board.title) || "Strata";
  const common = {
    onBoardState: room.boardState, onDeckChanged: room.deckChanged, editing, setEditing: setKeepsEditing, onEditSave: editSave,
    onDeleteCard: room.deleteCard, onRestoreCard: room.restoreCard, onClose: closeKeeps,
  };
  const bid = top.boardId || activeId, title = top.title;
  const slug = String(top.slug).split("/")[0];
  const deckPair = !top.board && bid === activeId && board ? (board.pairs || []).find((p: any) => p.deck && String(p.deck).split("/")[0] === slug) : null;
  if (one) return createPortal(<>
    <ChooseOne key={slug} {...common} slug={slug} board={activeId!}
      src={(board?.resources || []).find((r: any) => r.id === board.pairs?.find((p: any) => p.deck && String(p.deck).split("/")[0] === slug)?.resourceId) ?? null}
      composing={!!composer} deckCards={room.deckCards} onPick={room.pickCard} onList={() => descendKeeps({ slug, title, list: true })} />
    {composer && !composer.fold && !review && !cram
      ? <div className="bench-compose"><Composer front0={composer.front} answer={composer.answer} anchor={composer.anchor}
          closing={!!composer.mintId} review onSave={saveComposed} onCancel={() => setComposer(null)} /></div> : null}
  </>, host);
  const drawn = top.library
    ? <LibraryKeeps key="lib" {...common}
        onOpenBoard={(id: string, t: string) => descendKeeps({ board: true, boardId: id, title: t })} />
    : top.board
    ? <BoardKeeps key={"bb:" + bid} {...common} boardId={bid!}
        title={title || (bid === activeId ? boardTitle : (boards.find((b) => b.id === bid) || { title: "" }).title || "")}
        onOpenDeck={(s: string, label: string) => descendKeeps({ slug: s, title: label, boardId: bid ?? undefined })} />
    : <DeckKeeps key={top.slug} {...common} slug={slug}
        title={title || (deckPair && deckPair.label) || top.slug}
        minted={bid === activeId ? ((board && board.minted) || []) : null}
        pairs={bid === activeId ? ((board && board.pairs) || []) : null}
        boardId={bid}
        composing={!!composer} />;
  const form = composer && !review && !cram
    ? <div className="bench-compose"><Composer front0={composer.front} answer={composer.answer} anchor={composer.anchor}
        closing={!!composer.mintId} review onSave={saveComposed} onCancel={() => setComposer(null)} /></div> : null;
  return createPortal(lib
    ? <div className="bench-lib">{drawn}{form}</div>
    : <div className="bench-at" onDragOver={(e) => room.panesDrag.onDragOver(e)} onDragLeave={(e) => room.panesDrag.onDragLeave(e)}
        onDrop={(e) => room.panesDrag.onDrop(e)}>{drawn}{form}</div>, host);
}
