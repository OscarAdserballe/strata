import { test } from "node:test";
import assert from "node:assert/strict";
import { fromDataUrl, imageSources } from "./attach.ts";

test("every <img> in pasted HTML is found, however its src is quoted", () => {
  const html = `<p>a</p><img alt="x" src="https://a.example/p.png?w=1&amp;h=2"><IMG src='data:image/png;base64,AAAA'><img data-src="no" src=plain.gif />`;
  assert.deepEqual(imageSources(html), ["https://a.example/p.png?w=1&h=2", "data:image/png;base64,AAAA", "plain.gif"]);
  assert.deepEqual(imageSources("<p>no pictures</p>"), []);
});

test("a picture carried as a data: URL becomes a file of its type; SVG and junk do not", async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64");
  const f = fromDataUrl(`data:image/PNG;base64,${png}`);
  assert.ok(f);
  assert.equal(f.type, "image/png");
  assert.deepEqual([...new Uint8Array(await f.arrayBuffer())], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal(fromDataUrl("data:image/svg+xml;base64,PHN2Zz4="), null);
  assert.equal(fromDataUrl("data:image/png;base64,@@@"), null);
  assert.equal(fromDataUrl("https://a.example/p.png"), null);
});
