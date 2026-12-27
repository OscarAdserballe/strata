import { memo } from "react";
import type { LakeItem, LakeShape } from "../../../shared/types/lake.ts";
import type { Phase } from "./when.ts";

const rnd = (n: number): number => { const x = Math.sin(n * 127.1 + 3.7) * 43758.5; return x - Math.floor(x); };

interface Palette { sky: [string, string]; far: string; near: string; foot: string; water: [string, string]; shore: string; deep: string; pine: string; sun: string; at: [number, number]; walls: string[]; roofs: string[]; ink: string }
const PALETTES: Record<Phase, Palette> = {
  am: { sky: ["#bcd7e4", "#fbe6d2"], far: "#a9c2cd", near: "#7d9fae", foot: "#5f8696", water: ["#d8e6e8", "#86a9b7"], shore: "#235152", deep: "#173a3e", pine: "#122f33", sun: "#fff4d6", at: [120, 300], walls: ["#f3ead8", "#d9dfdc", "#dfe8ea"], roofs: ["", "#8a5a50", "#476b7b"], ink: "#16303d" },
  pm: { sky: ["#8fc6e6", "#e4f2f5"], far: "#b0cfd8", near: "#7fb0b6", foot: "#4f8a88", water: ["#b9dcea", "#5c9db4"], shore: "#22624f", deep: "#17463c", pine: "#122f33", sun: "#fffbe8", at: [1100, 175], walls: ["#fbf3e2", "#edf0e6", "#eef5f4"], roofs: ["", "#a35c48", "#3d7478"], ink: "#0f3247" },
  eve: { sky: ["#262650", "#d5806f"], far: "#6a5b86", near: "#4a4270", foot: "#34335a", water: ["#b06f7a", "#2b2c55"], shore: "#1a2443", deep: "#10172e", pine: "#0b1024", sun: "#ffdca8", at: [1080, 190], walls: ["#51567c", "#4c4770", "#6a628c"], roofs: ["#8c4a52", "#3a3560", "#322f55"], ink: "#fff" },
};
const ROOFS = ["#c4523c", "#d89a3a", "#c4523c", "#3f7d8a", "#6b4a3a"];
const LIT = "#ffcb4d";

interface Paint { b: string; r: string; d: string; o: number }
const Win = ({ x, y, w, h, o }: { x: number; y: number; w: number; h: number; o: number }) => <>
  <rect x={x} y={y} width={w} height={h} fill="#0c1c2a" fillOpacity=".42" /><rect x={x} y={y} width={w} height={h} fill={LIT} opacity={o} className="lk-lit" /></>;

function shape(s: LakeShape, { b, r, d, o }: Paint) {
  const win = (x: number, y: number, w: number, h: number) => <Win x={x} y={y} w={w} h={h} o={o} />;
  switch (s) {
    case "hut": return <><path d="M-26 0V-30L0-54L26-30V0Z" fill={b} /><path d="M-33-26L0-60L33-26L27-20L0-46L-27-20Z" fill={r} /><path d="M14-46v-16h8v24z" fill={r} />{win(-9, -28, 18, 18)}</>;
    case "boat": return <><path d="M-40 0V-32H40V0Z" fill={b} /><path d="M-48-30L-30-58H30L48-30Z" fill={r} /><path d="M-16 0V-20a16 14 0 0 1 32 0V0Z" fill={d} />{win(-34, -24, 13, 13)}{win(21, -24, 13, 13)}<path d="M-70 4H70V0H-70ZM-62 4v12h4V4zM58 4v12h4V4z" fill={r} opacity=".8" /></>;
    case "mail": return <><path d="M-3 0V-30H3V0Z" fill={d} /><path d="M-22-28V-44a12 12 0 0 1 12-12H10a12 12 0 0 1 12 12V-28Z" fill={r} /><path d="M22-56h4v-14h12v9H26z" fill={b} />{win(-14, -45, 20, 9)}</>;
    case "box": return <><path d="M-4 0V-22H4V0Z" fill={d} /><path d="M-21-20V-52H21V-20Z" fill={b} /><path d="M-27-50L0-68L27-50Z" fill={r} />{win(-15, -46, 30, 20)}<path d="M-9-26v-16M-2-26v-18M5-26v-14M11-26v-17" stroke={r} strokeWidth="4" /></>;
    case "fire": return <><path d="M-26 2L4-40L9-37L-18 2ZM26 2L-4-40L-9-37L18 2Z" fill={r} /><path d="M-3 2L-3-42H3L3 2Z" fill={b} /><g opacity={o} className="lk-lit"><path d="M-14-8C-20-26-4-30-4-46C10-38 18-24 13-8Z" fill="#ff9d3d" /><path d="M-6-8C-9-18 0-22 1-30C8-24 9-16 6-8Z" fill="#ffe08a" /></g></>;
    case "mill": return <><path d="M-17 0L-11-56H11L17 0Z" fill={b} /><path d="M-14-54L0-72L14-54Z" fill={r} /><g transform="translate(0 -52)">{[20, 110, 200, 290].map((a) => <path key={a} transform={`rotate(${a})`} d="M-2 0V-42H11V-10H2V0Z" fill={r} stroke={b} strokeWidth="1.5" />)}</g>{win(-6, -28, 12, 16)}</>;
    case "chapel": return <><path d="M-30 0V-26H14V0Z" fill={b} /><path d="M-36-24L-24-44H12L18-24Z" fill={r} /><path d="M10 0V-52H30V0Z" fill={b} /><path d="M6-50L20-82L34-50Z" fill={r} />{win(-22, -18, 9, 12)}{win(-6, -18, 9, 12)}{win(15, -42, 10, 16)}</>;
    case "tower": return <><path d="M-14 0L-9-46H9L14 0H8L0-22L-8 0Z" fill={d} /><path d="M-19-44V-66H19V-44Z" fill={b} /><path d="M-25-64L0-82L25-64Z" fill={r} />{win(-13, -61, 26, 12)}</>;
    case "dome": return <><path d="M-26 0V-24H26V0Z" fill={b} /><path d="M-28-24A28 28 0 0 1 28-24Z" fill={r} /><path d="M-2-50L22-70L28-62L8-40Z" fill={b} />{win(-17, -18, 34, 11)}</>;
    case "works": return <><path d="M-34 0V-24H34V0Z" fill={b} /><path d="M-34-24V-42L-12-24V-42L10-24V-42L34-24Z" fill={r} /><path d="M22-28V-62h9v36z" fill={r} />{win(-27, -17, 54, 10)}</>;
    case "hall": return <><path d="M-36 0V-6H36V0ZM-32-30H32V-36H-32Z" fill={b} /><path d="M-36-36L0-60L36-36Z" fill={r} />{win(-28, -30, 56, 24)}<path d="M-28-30h7v24h-7zM-11-30h7v24h-7zM5-30h7v24H5zM21-30h7v24h-7z" fill={b} /></>;
    case "mast": return <><path d="M-20 0V-22H16V0Z" fill={b} /><path d="M-26-20L-2-38L22-20Z" fill={r} /><path d="M18 0L26-74L34 0" fill="none" stroke={r} strokeWidth="4" /><path d="M20-28h12M22-48h8" stroke={r} strokeWidth="3" /><circle className="lk-lit" opacity={o} cx="26" cy="-78" r="7" fill={LIT} />{win(-9, -16, 14, 11)}</>;
    case "lib": return <><path d="M-19 0V-62H19V0Z" fill={b} /><path d="M-23-60H23V-70H-23Z" fill={r} />{win(-13, -53, 26, 10)}{win(-13, -36, 26, 10)}{win(-13, -19, 26, 10)}</>;
    case "screen": return <><path d="M-26 0V-20H-20V0ZM20 0V-20H26V0Z" fill={r} /><path d="M-36-18V-58H36V-18Z" fill={r} />{win(-31, -53, 62, 30)}</>;
    case "lodge": return <><path d="M-38 0L0-64L38 0Z" fill={r} /><path d="M-22 0L0-40L22 0Z" fill={b} />{win(-9, -21, 18, 21)}</>;
    case "cairn": return <><ellipse cy="-7" rx="25" ry="8" fill={r} /><ellipse cx="2" cy="-20" rx="18" ry="7" fill={b} /><ellipse cx="-2" cy="-31" rx="12" ry="6" fill={r} /><circle className="lk-lit" opacity={o} cy="-45" r="9" fill={LIT} /></>;
    case "barn": return <><path d="M-32 0V-32L0-52L32-32V0Z" fill={r} /><path d="M-37-30L0-58L37-30L33-25L0-49L-33-25Z" fill={b} />{win(-13, -23, 26, 23)}</>;
    case "camp": return <><path d="M-34 0L0-44L34 0Z" fill={b} /><path d="M0-44L34 0H12Z" fill={r} /><path d="M0-44V-66L22-59L0-52" fill={r} />{win(-9, -15, 14, 15)}</>;
    default: return <><path d="M-24 0V-28H24V0Z" fill={b} /><path d="M-31-26L0-50L31-26Z" fill={r} />{win(-8, -21, 16, 14)}</>;
  }
}

type Pt = [number, number];
const [BACK, FRONT]: [Pt[], Pt[]] = (() => {
  const a: Pt[] = [], b: Pt[] = [];
  for (let i = 0; i <= 16; i++) {
    a.push([i * 75, 540 - (i % 2 ? 100 + rnd(i + 2) * 70 : 38 + rnd(i + 8) * 24)]);
    b.push([i * 75, 540 - (i % 2 ? 66 + rnd(i + 31) * 52 : 24 + rnd(i + 44) * 18)]);
  }
  return [a, b];
})();
const line = (p: Pt[]) => p.map((q) => q.join(" ")).join("L");
const faces = (p: Pt[]) => p.map((q, i) => (i % 2 ? `M${q[0]} ${q[1]}L${p[i + 1][0]} ${p[i + 1][1]}V540L${q[0] + 18} 540L${q[0] - 6} ${q[1] + 34}Z` : "")).join("");
const slope = (x: number): number => { const i = Math.min(15, Math.floor(x / 75)), f = (x - FRONT[i][0]) / 75; return FRONT[i][1] + (FRONT[i + 1][1] - FRONT[i][1]) * f; };
const PINES: [number, number, number][] = [[22, 668, .95], [60, 700, 1.2], [-4, 712, 1.3], [222, 664, .6], [1178, 664, 1], [1142, 700, 1.1], [1204, 712, 1.35], [905, 672, .5]];
const STARS = Array.from({ length: 46 }, (_, i): [number, number, number] => [rnd(i) * 1200, rnd(i + 50) * 330, i]).filter(([x, y]) => x < 200 || x > 1000 || y < 50);
const TOPS: Partial<Record<LakeShape, number>> = { lib: 46, mast: 52, chapel: 50, screen: 40, cairn: 38 };
const HOMES: Record<string, Pt> = { write: [138, 664], deep: [312, 676], digest: [846, 680], cards: [958, 664], tom: [1066, 652], moved: [378, 545], kind: [600, 545], weak: [822, 545] };
// where a goal the reader adds is put, in the gaps the first ones leave
const SPARE: Record<"day" | "week", Pt[]> = { day: [[424, 700], [752, 704], [502, 716], [668, 716], [586, 720]], week: [[489, 545], [711, 545], [266, 545], [934, 545], [155, 545], [1045, 545]] };
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export interface SceneProps { phase: Phase; items: LakeItem[]; light: Map<string, number>; over: string | null; onOpen(id: string): void; onOver(id: string | null): void }
/** Day goals stand on the near shore, week goals across the water, month goals in the mountains. */
export default memo(function Scene({ phase, items, light, over, onOpen, onOver }: SceneProps) {
  const c = PALETTES[phase], eve = phase === "eve";
  const day = items.filter((i) => i.period === "day"), week = items.filter((i) => i.period === "week"), month = items.filter((i) => i.period === "month");
  const place = (list: LakeItem[], spare: Pt[]): [LakeItem, Pt][] => { let n = 0; return list.map((i) => [i, HOMES[i.id] && (i.period === "day") === (HOMES[i.id][1] > 600) ? HOMES[i.id] : spare[n++ % spare.length]]); };
  const goal = (it: LakeItem, [x, y]: Pt, k: number, z: 0 | 1 | 2, at: number, n = 0) => {
    const o = light.get(it.id) ?? 0, roof = z === 0 && !eve ? ROOFS[n % ROOFS.length] : c.roofs[z];
    return <g key={it.id} className={"lk-goal" + (over === it.id ? " over" : "")} role="button" tabIndex={0} aria-label={`${it.name}, ${o > 0 ? "lit" : "dark"}`}
      onClick={() => onOpen(it.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(it.id); } }}
      onMouseEnter={() => onOver(it.id)} onMouseLeave={() => onOver(null)}>
      <circle className="lk-ring" cx={x} cy={y - 28 * k} r={52 * k} fill="#fff" />
      <rect x={x - 48 * k} y={y - 84 * k} width={96 * k} height={96 * k} fill="transparent" />
      <circle className="lk-lit" cx={x} cy={y - 26 * k} r={50 * k} fill={LIT} opacity={o * (eve ? .3 : .2)} />
      <g transform={`translate(${x} ${y}) scale(${k})`}>{shape(it.shape, { b: c.walls[z], r: roof, d: c.deep, o })}</g>
      <text x={x} y={at} fill={z === 0 ? "#fff" : c.ink} className={`z${z}`}>{cut(it.name, z === 2 ? (month.length > 10 ? 12 : 15) : 18)}</text>
    </g>;
  };
  const step = 1000 / Math.max(1, month.length - 1);
  return <svg className="lk-scene" viewBox="0 0 1200 780" preserveAspectRatio="xMidYMax slice">
    <defs>
      <linearGradient id="lk-sky" x2="0" y2="1"><stop stopColor={c.sky[0]} /><stop offset="1" stopColor={c.sky[1]} /></linearGradient>
      <linearGradient id="lk-water" x2="0" y2="1"><stop stopColor={c.water[0]} /><stop offset="1" stopColor={c.water[1]} /></linearGradient>
    </defs>
    <rect y="-900" width="1200" height="901" fill={c.sky[0]} /><rect width="1200" height="560" fill="url(#lk-sky)" />
    {eve ? STARS.map(([x, y, i]) => <circle key={i} cx={x} cy={y} r={.8 + rnd(i + 9) * 1.2} fill="#fff" opacity=".7" />) : null}
    <circle cx={c.at[0]} cy={c.at[1]} r="40" fill={c.sun} />
    <path d={`M0 540L${line(BACK)}L1200 560H0Z`} fill={c.far} /><path d={faces(BACK)} fill={c.near} opacity=".35" />
    <path d={`M0 540L${line(FRONT)}L1200 560H0Z`} fill={c.near} /><path d={faces(FRONT)} fill={c.foot} opacity=".45" />
    {month.map((it, i) => {
      const x = month.length === 1 ? 600 : 100 + i * step, y = slope(x) + 7;
      return <g key={it.id}><ellipse cx={x} cy={y + 3} rx="24" ry="7" fill={c.foot} />{goal(it, [x, y], .56, 2, y - (TOPS[it.shape] ?? 44))}</g>;
    })}
    <path d="M0 534C160 524 320 542 600 534S1000 524 1200 532V556H0Z" fill={c.foot} /><rect y="549" width="1200" height="240" fill="url(#lk-water)" />
    {place(week, SPARE.week).map(([it, [x, y]]) => {
      const o = light.get(it.id) ?? 0;
      return <g key={it.id}>{goal(it, [x, y], .8, 1, y + 25)}<path className="lk-lit" d={`M${x - 6} 580h12M${x - 9} 590h18M${x - 5} 600h10`} stroke={LIT} strokeWidth="3" opacity={o * .7} /></g>;
    })}
    <path d="M440 606H560M690 596H800" stroke="#fff" strokeWidth="2" opacity=".3" />
    <path d="M0 646C140 634 270 654 400 690S660 716 800 694 1040 640 1200 640V790H0Z" fill={c.shore} />
    {PINES.map(([x, y, k]) => <g key={`${x}`} transform={`translate(${x} ${y}) scale(${k})`}><path d="M-3 2h6v-14h-6zM0-96L22-52H12L30-24H16L36-6H-36L-16-24H-30L-12-52H-22Z" fill={c.deep} /><path d="M0-96L22-52H12L30-24H16L36-6H4Z" fill={c.pine} opacity=".5" /></g>)}
    {place(day, SPARE.day).map(([it, at], i) => goal(it, at, .98, 0, at[1] + 24, i))}
  </svg>;
});
