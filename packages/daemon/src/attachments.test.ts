import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { attachmentBlocks, readAttachment, saveAttachments } from "./attachments.js";

const caps = { image: true, embeddedContext: true };

describe("attachments", () => {
  test("the same bytes are stored once, under their hash, whatever name the page gave", async () => {
    const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "maalem-att-")), "s1");
    const data = Buffer.from("hello").toString("base64");
    const [a, b] = await saveAttachments(dir, [{ name: "../../etc/passwd", mime: "text/plain", data }, { name: "b.txt", mime: "", data }], caps);
    expect(a!.id).toBe(b!.id);
    expect(a!.id).toMatch(/^[0-9a-f]{64}$/);
    expect(readdirSync(dir)).toEqual([a!.id]);
    expect(a!.name).toBe("../../etc/passwd"); // only shown, never a path
    expect(b!.mime).toBe("text/plain");
    expect((await readAttachment(dir, a!.id))?.toString()).toBe("hello");
  });
  test("an id that is not a hash reads nothing", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "maalem-att-"));
    expect(await readAttachment(dir, "../../etc/passwd")).toBeUndefined();
    expect(await readAttachment(dir, "a".repeat(64))).toBeUndefined();
  });
  test("a picture or a PDF must have the bytes its type says", async () => {
    const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "maalem-att-")), "s1");
    const b64 = (b: number[] | string) => Buffer.from(b as never).toString("base64");
    const ok = [
      { name: "a.png", mime: "image/png", data: b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]) },
      { name: "a.jpg", mime: "image/jpeg", data: b64([0xff, 0xd8, 0xff, 0xe0]) },
      { name: "a.gif", mime: "image/gif", data: b64("GIF89a..") },
      { name: "a.webp", mime: "image/webp", data: b64("RIFF\0\0\0\0WEBPVP8 ") },
      { name: "a.pdf", mime: "application/pdf", data: b64("%PDF-1.7\n") },
    ];
    expect((await saveAttachments(dir, ok, caps)).map((r) => r.kind)).toEqual(["image", "image", "image", "image", "pdf"]);
    await expect(saveAttachments(dir, [{ name: "evil.png", mime: "image/png", data: b64("<html><script>") }], caps)).rejects.toThrow("not what its type (image/png) says");
    await expect(saveAttachments(dir, [{ name: "a.pdf", mime: "application/pdf", data: b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) }], caps)).rejects.toThrow("application/pdf");
    await expect(saveAttachments(dir, [{ name: "a.gif", mime: "image/gif", data: b64([0xff, 0xd8, 0xff]) }], caps)).rejects.toThrow("image/gif");
  });
  test("only the base type is kept and sent to the agent", async () => {
    const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "maalem-att-")), "s1");
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]).toString("base64");
    const refs = await saveAttachments(dir, [
      { name: "a.png", mime: "Image/PNG; foo=bar", data: png },
      { name: "a.md", mime: "text/markdown; charset=utf-8", data: Buffer.from("# x").toString("base64") },
    ], caps);
    expect(refs.map((r) => r.mime)).toEqual(["image/png", "text/markdown"]);
    const blocks = await attachmentBlocks(dir, [{ ...refs[0]!, mime: "image/png;x=1" }, refs[1]!]);
    expect(blocks.map((b) => (b.type === "image" ? b.mimeType : b.type === "resource" ? b.resource.mimeType : ""))).toEqual(["image/png", "text/markdown"]);
  });
  test("a session keeps a bounded amount of attachments; what is already there does not count twice", async () => {
    const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "maalem-att-")), "s1");
    const file = (s: string) => ({ name: `${s}.txt`, mime: "text/plain", data: Buffer.from(s.repeat(40)).toString("base64") });
    await saveAttachments(dir, [file("a")], caps, { maxStored: 100 });
    await saveAttachments(dir, [file("a")], caps, { maxStored: 100 }); // the same bytes: stored once
    await saveAttachments(dir, [file("b")], caps, { maxStored: 100 });
    await expect(saveAttachments(dir, [file("c")], caps, { maxStored: 100 })).rejects.toThrow("keeps at most");
    expect(readdirSync(dir)).toHaveLength(2);
  });
  test("nothing is written for a session that is gone, and its folder is not made again", async () => {
    const dir = path.join(mkdtempSync(path.join(os.tmpdir(), "maalem-att-")), "s1");
    await expect(saveAttachments(dir, [{ name: "a.txt", mime: "text/plain", data: Buffer.from("x").toString("base64") }], caps, { gone: () => true })).rejects.toThrow("removed");
    expect(existsSync(dir)).toBe(false);
  });
  test("a text file that is not UTF-8 is refused", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "maalem-att-"));
    await expect(saveAttachments(dir, [{ name: "x.txt", mime: "text/plain", data: Buffer.from([0xff, 0xfe, 0xfd]).toString("base64") }], caps)).rejects.toThrow("only pictures");
  });
});
