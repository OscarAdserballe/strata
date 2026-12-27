export interface Board { id: string; title: string; type: string }

export interface Message { role: string; text: string; idx: number; resourceId: string | null; /** the words it was asked at, when it was */ ask?: string | null }
/** Words a question was asked at; its turns are the source thread's messages that name it. */
export interface Ask { id: string; resourceId: string; page: number | null; start: number; end: number; quote: string; rects: number[][]; box?: string | null; createdAt: number }

export interface ResourceMeta {
  id: string;
  filename: string;
  mime: string;
  /** pdf → bytes + pdf.js, anchored by page · text → markdown prose · transcript → markdown by timestamp */
  kind: string;
  tokens: number;
  included: boolean;
  originUrl: string | null;
  read: "unread" | "opened" | "read";
  readPct: number;
  readMs: number;
  createdAt: number;
  lastReadAt: number | null;
  doneAt: number | null;
  /** bumped each time the source is revised in place; part of its URLs so no cache serves the old bytes */
  generation?: number;
  /** this source's primer: the HTML source drawn for it, or when one was asked for and not yet drawn */
  primer?: { id: string | null; askedAt: number | null; plan?: PrimerPlan };
  /** set on a primer: the source it is the primer of */
  primerOf?: string;
  /** the live share link's token: anyone holding /s/<token> reads this source and its primer */
  share?: string;
}

/** what a share link's reader opens with, from /s/<token>/meta */
export interface SharedMeta { title: string; filename: string; kind: string; primer: boolean; originUrl: string | null }

/** what a primer was drawn from: the routine writes it first, then the page */
export interface PrimerPlan {
  question: string;
  threads: { name: string; gist: string; where?: string }[];
  results: { claim: string; where?: string }[];
  watch: string[];
}

export interface Budget { usedTokens: number; targetTokens: number; over: boolean }

export interface Pair {
  id: string;
  label: string;
  resourceId: string | null;
  deck: string | null;
  ord: number;
  sectionId: string | null;
}

/** An author-given division inside a source (a book's chapter). lastPage 0 = to the end. */
export interface Section {
  id: string;
  resourceId: string;
  ord: number;
  label: string;
  firstPage: number;
  lastPage: number;
  /** work | apparatus — whether it gets a tree and a deck, or only stays readable */
  kind: string;
  tokens: number;
}

export interface TreeStatus {
  status: string;
  cards: number;
  error: string | null;
  at: number;
}

/** Offsets are a hint and the quote is the authority; rects are fractions of the page. */
/** Said under a note: by you, or by an agent answering it. */
export interface MarkReply { id: string; author: "you" | "agent"; text: string; at: number }

export interface Mark {
  id: string;
  resourceId: string;
  page: number | null;
  start: number;
  end: number;
  quote: string;
  note: string | null;
  rects: number[][];
  /** a note on a page's labelled box (data-strata-id) rather than on words */
  box?: string | null;
  createdAt: number;
  replies?: MarkReply[];
}

export interface Minted {
  id: string;
  pairId: string | null;
  variant: string;
  state: string;
  front: string;
  back: string | null;
  source: string;
  deck: string | null;
  meta: Record<string, unknown>;
  opensAt: number;
  createdAt: number;
  cardId: string | null;
  /** the row's revision stamp: the If-Match base of the next edit */
  rev?: number;
}

export interface MintedEverywhere extends Minted { boardId: string; boardTitle: string }

export type Touched = Record<string, { seen: number; done: number; last?: string }>;

export interface CardsSeen { seen: string[]; done: string[] }

/* `places` is sparse: a missing key means ungrouped and unpinned, never an error. */
/** `byDate` is the reader's YYYY-MM-DD, or "" for none. */
export interface PlanGroup { id: string; name: string; ord: number; byDate: string }
/** `due` is free text ("before the exam"), not a date; `doneAt` null = not reached. */
export interface PlanMilestone { id: string; name: string; due: string; note: string; doneAt: number | null; ord: number }
/** `ord` is the item's position inside its group; null = never placed (sorts last). */
export interface PlanPlace { group: string | null; milestone: string | null; pinned: boolean; ord: number | null }
/** `endsAt` is the reader's YYYY-MM-DD, or "" for no end; `archivedAt` null = active. */
export interface BoardPlan { purpose: string; endsAt: string; archivedAt: number | null; starredAt?: number | null; groups: PlanGroup[]; milestones: PlanMilestone[]; places: Record<string, PlanPlace>; rev?: number }

/* Revs are stamps from one room counter: of two answers about one scope, the higher rev is newer. */
export interface NotesSaved { rev: number; notesRev: number }
export interface BoardStatus { rev?: number; busy: boolean; version: string }
export interface PlanAnswer { plan: BoardPlan; rev?: number }
export interface MarkAnswer { id?: string; mark: Mark; rev?: number }
export interface MarkRemoved { ok: boolean; id: string; rev?: number }
export interface ThreadPage { messages: Message[]; before: number | null; rev?: number }
export interface DeckRead { deck: { slug: string; title: string }; cards: Card[]; rev?: number }
export interface DeckIgnored { cards: Card[]; rev?: number }
export interface CardEditAnswer { ok: boolean; card: Card; rev?: number }
export interface TreeSaved { ok: boolean; cards: number; state: BoardState; treeRev?: number }
/** 409 from a stale If-Match: the document as it stands and its rev; nothing was written. */
export interface ConflictAnswer<T = unknown> { error: "changed elsewhere"; conflict: { rev: number; value: T } }

export interface BoardState {
  board: Board;
  messages: Message[];
  resources: ResourceMeta[];
  budget: Budget;
  deck: string | null;
  pairs: Pair[];
  notes: string;
  trees: Record<string, TreeStatus>;
  sections: Section[];
  marks: Mark[];
  asks?: Ask[];
  minted: Minted[];
  mintedEverywhere: MintedEverywhere[];
  /** per thread ("" = the board's own): the idx of the oldest message still in the model's context */
  windowFrom: Record<string, number>;
  touched: Touched;
  plan: BoardPlan;
  rev?: number;
  notesRev?: number;
}

export interface BoardListEntry extends Board {
  resources: { id: string; filename: string; kind: string }[];
  msgCount: number;
  touchedAt: number | null;
  lastRead?: { resourceId: string; filename: string; deepest: number } | null;
}

export interface DeckSummary {
  slug: string; title: string; meta: unknown; total: number; ignored: number;
  kept: number;
  benched: boolean;
}

export interface Card extends Record<string, unknown> {
  id: string;
  deck: string;
  type: string;
  ord: number;
  rev?: number;
}

export interface ReviewCard extends Card {
  course: string;
  courseTitle: string;
  rung: number;
  dueAt: number;
  /** where the card sits: its board, its source, and its claim's depth and words in that source's tree */
  project?: string;
  source?: string;
  level?: string;
  claim?: string;
}

/** Only kept cards enrol; unkeptDue counts due cards outside the kept set. */
export interface ReviewState {
  cards: ReviewCard[];
  total: number;
  nextDueAt: number | null;
  unkeptDue: number;
  /** due times of kept cards arriving in the next eight days */
  ahead?: number[];
  /** kept cards per rung, bottom first, and each rung's interval in days */
  rungs?: number[];
  ladder?: number[];
}

export interface CardHistory {
  addedAt: number | null;
  sourceAddedAt: number | null;
  keptAt: number | null;
  reviews: { at: number; got: boolean }[];
}

export interface DeckKeepsResponse {
  ids: string[];
  rev?: number;
  state?: BoardState;
}

export interface DeckKeepMintedResponse {
  ids: string[];
  rev?: number;
  card: Card;
  state: BoardState;
}

export interface CollectionGroup {
  deck: string;
  label: string;
  total: number;
  kept: number;
  /** claims covered by kept cards / the tree's claim count; null when the deck has no usable tree */
  ideasKept: number | null;
  ideasTotal: number | null;
  lastKeepAt: number | null;
  benched: boolean;
  cards: Card[];
}
export interface BoardCollectionResponse { board: string; groups: CollectionGroup[] }

export interface LibraryBoard {
  id: string;
  title: string;
  kept: number;
  total: number;
  decksBenched: number;
  decksTotal: number;
  lastKeepAt: number | null;
  benched: boolean;
  groups: CollectionGroup[];
}
export interface LibraryCollectionResponse {
  boards: LibraryBoard[];
  unfiled: CollectionGroup[];
}

/** `missed`: missed at least once today; `got`: the final verdict */
export interface SessionMet {
  card: string;
  front: string;
  type: string;
  got: boolean;
  missed: boolean;
}

/** `met` empty: the claim is part of the shape but was not visited today */
export interface SessionClaim {
  id: string;
  label: string;
  depth: number;
  kind?: string | null;
  met: SessionMet[];
}

export interface SessionTopic {
  course: string;
  courseTitle: string;
  label: string | null;
  board: string | null;
  boardTitle: string | null;
  section: string | null;
  resource: string | null;
  met: number;
  got: number;
  missed: number;
  deckTotal: number;
  dueLeft: number;
  tree: { title: string; question: string; claims: SessionClaim[] } | null;
  loose: SessionMet[];
}

export interface ReviewTreeResponse {
  course: string;
  courseTitle: string;
  label: string | null;
  board: string | null;
  pair: string | null;
  section: string | null;
  resource: string | null;
  tree: { title: string; question: string; claims: SessionClaim[] } | null;
}

export interface SessionMapResponse {
  since: number;
  cards: number;
  got: number;
  missed: number;
  sittings: number;
  minutes: number;
  dueLeft: number;
  topics: SessionTopic[];
}

export interface HealthResponse {
  ok: boolean;
  gemini: boolean;
  chat: string;
  chatThinking: number | string;
  distil: string;
  capture: boolean;
  tavily: boolean;
  firecrawl: boolean;
}

export type CaptureResponse =
  | { kind: "youtube"; url: string; title: string; author: string | null; why?: string | null; ytDlpCommand: string; ytDlpCommands: { macos: string; windows: string } }
  | { kind: "article" | "transcript"; resourceId: string; pairId: string; title: string; state: BoardState };

export interface CaptureFinishResponse {
  kind: "transcript";
  resourceId: string;
  pairId: string;
  cues: number;
  state: BoardState;
}

/** `onHome` is an older client's word for the board page, still honoured */
export interface Here {
  surface?: string | null;
  sectionId?: string | null;
  page?: number | null;
  card?: { prompt?: string; revealed?: boolean; shownMs?: number | null; role?: "subject" | "scenery" } | null;
  onHome?: boolean;
  onBoard?: boolean;
  thread?: string | null;
}

export interface TreeNode {
  id: string;
  label: string;
  kind?: string;
  anchor?: string;
  excerpt?: string;
  questions?: string[];
  children?: TreeNode[];
}

export interface TreeResponse {
  status: string;
  error: string | null;
  cards: number;
  title: string;
  question: string;
  ascii: string | null;
  tree: { title?: string; question?: string; nodes: TreeNode[] } | null;
  deck?: string;
  sections?: { id: string; label: string; firstPage: number; lastPage: number; status: string; cards: number; deck: string }[];
  rev?: number;
}

export interface RegisterEntry {
  resourceId: string;
  pairId: string | null;
  boardId: string;
  boardTitle: string;
  unfiled: boolean;
  filename: string;
  kind: string;
  originUrl: string | null;
  createdAt: number;
  /** fresh · reading · distilling · failed · to-review · kept · done */
  status: RegisterStatus;
  readPct: number;
  kept: number;
  cards: number;
  waiting: boolean;
  /** last read or opened; 0 = never */
  lastAt: number;
}

export type RegisterStatus =
  | "fresh" | "reading" | "distilling" | "failed" | "to-review" | "kept" | "done";

export interface RegisterOverview {
  sources: number;
  waiting: number;
  unfiled: number;
  landed: number;
  through: number;
  kept: number;
  keptTotal: number;
}

export interface KeptAt { boardId: string | null; at: number }

export interface RegisterResponse {
  entries: RegisterEntry[];
  overview: RegisterOverview;
  keptRecent: KeptAt[];
  projects: ProjectEntry[];
  /** the last six months' hours with reading or reviewing in them, oldest first: only the client knows the reader's midnight */
  hours: ActivityHours;
  /** active days before those hours, counted in UTC days */
  daysBefore: number;
  /** the page a daily digest is pushed to, when this room has one */
  digest: { boardId: string; resourceId: string } | null;
  /** the reader has set up their lake, so Dashboard opens it */
  lake: boolean;
}

/** A board as a project: its plan without milestones, for Today and the projects list. */
export interface ProjectEntry {
  id: string; title: string; purpose: string; endsAt: string; archivedAt: number | null;
  /** starred projects sort first on Today and Projects; null = not starred */
  starredAt?: number | null;
  touchedAt: number | null;
  groups: PlanGroup[];
  places: Record<string, { group: string | null; ord: number | null; pinned: boolean }>;
}
/** Flat triples, since there can be thousands: hours since the last one (the first since the epoch), minutes read, cards graded. */
export type ActivityHours = number[];

// ---------- distil: a project's marks folded into fewer cards ----------

/** k: a kept card, n: a highlight's note, q: an open question. */
export type DistilMarkKind = "kept" | "note" | "ask";
export interface DistilMark { ref: string; kind: DistilMarkKind; text: string; said: string; from: string; deck: string | null }
export interface DistilFace { front: string; back: string }
export type DistilSuggestionKind = "merge" | "tighten" | "answer" | "conflict" | "split";
export interface DistilSuggestion {
  id: string; kind: DistilSuggestionKind; text: string;
  /** tighten / answer: the draft it proposes; split: the cards it proposes */
  draft?: DistilFace; cards?: DistilFace[];
  /** merge: the other idea's id */
  with?: string;
}
export interface DistilIdea { id: string; title: string; why: string; marks: string[]; deck: string; draft: DistilFace; suggestions: DistilSuggestion[] }
export interface DistilMap { ideas: DistilIdea[]; loose: string[]; marks: DistilMark[]; drafted: boolean }
/** what a distilled card's minted row carries in meta.distil */
export interface DistilMeta { idea: string; title: string; from: string[]; retired: { id: string; course: string; deck: string }[]; drafted: "agent" | "edited" | "you" }

/** Where a thread lives: a card's own thread, words asked at on a source, a source's or the board's chat, or a note on a mark. */
export type AskedKind = "card" | "words" | "source" | "board" | "note";
export interface AskedTurn { who: "you" | "claude"; text: string }
export interface AskedThread {
  id: string;
  kind: AskedKind;
  /** the source it was asked on, or the card's source; null for the board's chat */
  resource: string | null;
  /** the source's name, for grouping */
  from: string;
  /** the card a card thread is on, to jump back to it */
  card: { id: string; course: string; front: string; back: string } | null;
  /** the words asked at, or the words a note is on */
  quote: string;
  turns: AskedTurn[];
  /** the last turn's time */
  at: number;
  kept: boolean;
}
export interface AskedResponse { board: string; threads: AskedThread[] }
