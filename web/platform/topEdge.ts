// The pointer coming near the window's top inside a page's frame, whose moves the room can't hear.
type Near = (y: number) => void;
const heard = new Set<Near>();

export const topEdge = {
  subscribe(cb: Near): () => void { heard.add(cb); return () => { heard.delete(cb); }; },
  near(y: number): void { for (const cb of [...heard]) cb(y); },
};
