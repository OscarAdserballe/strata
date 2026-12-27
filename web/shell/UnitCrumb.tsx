import type { BoardPlan } from "../../shared/types/index.ts";
import { planKey } from "../data/entities/boards.ts";
import { useEntity } from "../data/store.ts";
import { unitOf } from "../capabilities/today/projects.ts";
import { boardPage } from "../surfaces/board/summon.ts";

/** The unit a source sits in, between its board and its name in the reader's path. A primer sits in its source's. */
export default function UnitCrumb({ board, source, onHome }: { board: string; source: string; onHome(): void }) {
  const unit = unitOf(useEntity<BoardPlan>(planKey(board)), source);
  if (!unit) return null;
  return <><span className="rbar-slash">/</span>
    <button className="rbar-board rbar-unit" title={unit.name} onClick={() => { boardPage.openUnit(unit.id); onHome(); }}>{unit.name}</button></>;
}
