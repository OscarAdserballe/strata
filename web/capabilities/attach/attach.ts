import { images, type StoredImage } from "../../data/entities/images.ts";
import { imageRef, isImageFile } from "../../../shared/images/ref.ts";

export function imagesIn(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = Array.from(data.files || []).filter(isImageFile);
  if (files.length) return files;
  // some browsers put a pasted screenshot only in `items`
  return Array.from(data.items || [])
    .filter((i) => i.kind === "file" && isImageFile(i))
    .map((i) => i.getAsFile())
    .filter((f): f is File => !!f);
}

/** Images that came only inside pasted HTML (a page or doc copied with its pictures): those carried as data:
 * URLs become files; any other picture is a link to someone else's server and is counted in `linked`. */
export function imagesInHtml(data: DataTransfer | null): { files: File[]; linked: number } {
  const html = data?.getData("text/html") ?? "";
  if (!/<img\b/i.test(html)) return { files: [], linked: 0 };
  const files: File[] = [];
  let linked = 0;
  for (const src of imageSources(html)) {
    if (/\/api\/images\/[0-9a-f]{16}$|^img:/.test(src)) continue;
    const f = fromDataUrl(src);
    if (f) files.push(f); else if (/^https?:/i.test(src)) linked++;
  }
  return { files, linked };
}

/** The src of every <img> in a piece of HTML, as written. */
export function imageSources(html: string): string[] {
  return Array.from(html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi), (m) => (m[1] ?? m[2] ?? m[3]).replace(/&amp;/g, "&"));
}

export function fromDataUrl(src: string): File | null {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is.exec(src.trim());
  if (!m || !isImageFile({ type: m[1] })) return null;
  try {
    const bin = atob(m[2].replace(/\s+/g, "")), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], "pasted", { type: m[1].toLowerCase() });
  } catch { return null; }
}

// dragover cannot read the files themselves, only their types
export const dragsImages = (data: DataTransfer | null): boolean =>
  !!data && Array.from(data.items || []).some((i) => i.kind === "file" && isImageFile(i));

// the shrinking is a chunk of its own, fetched by the first paste: a session that never pastes never loads it
let shrinker: Promise<typeof import("../../engines/image/shrink.ts")> | null = null;
const loadShrink = () => (shrinker ??= import("../../engines/image/shrink.ts").catch((e) => { shrinker = null; throw e; }));

export async function uploadImage(file: Blob): Promise<StoredImage> {
  const { shrinkImage, base64Of } = await loadShrink();
  const small = await shrinkImage(file);
  return images.upload(await base64Of(small.blob));
}

export interface FaceTarget {
  // read fresh: the text may have changed while the upload was out
  value(): string;
  set(next: string): void;
  say(status: string): void;
}

export function insertRef(text: string, at: number, ref: string): string {
  const pos = Math.max(0, Math.min(at, text.length));
  const before = text.slice(0, pos), after = text.slice(pos);
  const lead = before && !before.endsWith("\n") ? "\n" : "";
  const trail = after && !after.startsWith("\n") ? "\n" : "";
  return before + lead + ref + trail + after;
}

// false when nothing was an image, so the textarea takes the paste as it always did
export function pasteIntoFace(files: File[], caret: number, face: FaceTarget): boolean {
  if (!files.length) return false;
  face.say(files.length === 1 ? "uploading image…" : `uploading ${files.length} images…`);
  void (async () => {
    let at = caret;
    for (const f of files) {
      try {
        const img = await uploadImage(f);
        const ref = imageRef(img.id);
        const next = insertRef(face.value(), at, ref);
        at = next.indexOf(ref, Math.max(0, at - 1)) + ref.length + 1;
        face.set(next);
      } catch (e) {
        face.say(`couldn't attach that image — ${(e as Error | null)?.message || "try again"}`);
        return;
      }
    }
    face.say("");
  })();
  return true;
}
