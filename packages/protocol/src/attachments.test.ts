import { describe, expect, test } from "bun:test";
import { ATTACHMENT_LIMITS, attachmentAllowed, attachmentKind, base64Bytes, baseMime } from "./attachments.js";
import { ClientMessage } from "./client.js";
import { foldPromptQueue } from "./queue.js";

const b64 = (bytes: number) => Buffer.alloc(bytes, 7).toString("base64");
const prompt = (extra: object) => ClientMessage.safeParse({ t: "prompt", session: "s1", text: "look", ...extra });

describe("attachments", () => {
  test("kinds come from the MIME type: accepted images, PDF, anything else is text", () => {
    expect(attachmentKind("image/png")).toBe("image");
    expect(attachmentKind("image/jpg")).toBe("image");
    expect(attachmentKind("image/svg+xml")).toBe("text");
    expect(attachmentKind("application/pdf")).toBe("pdf");
    expect(attachmentKind("")).toBe("text");
  });
  test("the base type drops parameters and case", () => {
    expect(baseMime("Image/PNG; foo=bar")).toBe("image/png");
    expect(baseMime("image/jpg")).toBe("image/jpeg");
    expect(attachmentKind("image/png;foo")).toBe("image");
  });
  test("only what the agent declared is allowed", () => {
    expect(attachmentAllowed("image", { image: true })).toBe(true);
    expect(attachmentAllowed("image", { embeddedContext: true })).toBe(false);
    expect(attachmentAllowed("text", { embeddedContext: true })).toBe(true);
    expect(attachmentAllowed("pdf", undefined)).toBe(false);
  });
  test("base64Bytes is the decoded size", () => {
    for (const n of [0, 1, 2, 3, 10, 1000]) expect(base64Bytes(b64(n))).toBe(n);
  });
  test("a prompt carries attachments; with one, the text may be empty", () => {
    expect(prompt({ attachments: [{ name: "a.png", mime: "image/png", data: b64(10) }] }).success).toBe(true);
    expect(prompt({ text: "", attachments: [{ name: "a.png", mime: "image/png", data: b64(10) }] }).success).toBe(true);
    expect(prompt({ text: "  " }).success).toBe(false);
  });
  test("sizes, count and encoding are checked", () => {
    const img = (bytes: number) => ({ name: "a.png", mime: "image/png", data: b64(bytes) });
    expect(prompt({ attachments: [img(ATTACHMENT_LIMITS.imageBytes + 1)] }).success).toBe(false);
    expect(prompt({ attachments: [{ name: "a.txt", mime: "text/plain", data: b64(ATTACHMENT_LIMITS.textBytes + 1) }] }).success).toBe(false);
    expect(prompt({ attachments: [img(3 * 1024 * 1024), img(3 * 1024 * 1024)] }).success).toBe(false); // total over 5.5 MiB
    expect(prompt({ attachments: Array.from({ length: ATTACHMENT_LIMITS.count + 1 }, () => img(10)) }).success).toBe(false);
    expect(prompt({ attachments: [{ name: "a.png", mime: "image/png", data: "not base64!" }] }).success).toBe(false);
    expect(prompt({ attachments: [{ name: " ", mime: "image/png", data: b64(3) }] }).success).toBe(false);
  });
  test("the largest accepted prompt stays under the daemon's 8 MiB socket limit", () => {
    const big = Array.from({ length: 2 }, (_, i) => ({ name: `${i}.png`, mime: "image/png", data: b64(ATTACHMENT_LIMITS.totalBytes / 2) }));
    const msg = { t: "prompt", session: "s1", text: "x".repeat(100_000), attachments: big };
    expect(ClientMessage.safeParse(msg).success).toBe(true);
    expect(JSON.stringify(msg).length).toBeLessThan(8 * 1024 * 1024);
  });
  test("create takes attachments for its first prompt", () => {
    expect(ClientMessage.safeParse({ t: "create", prompt: "hi", attachments: [{ name: "a.png", mime: "image/png", data: b64(4) }] }).success).toBe(true);
  });
  test("a queued prompt keeps its attachments", () => {
    const ref = { id: "a".repeat(64), name: "a.png", mime: "image/png", size: 4, kind: "image" };
    const [q] = foldPromptQueue([{ kind: "prompt_queued", ts: 1, data: { id: "q", text: "t", attachments: [ref] } }]);
    expect(q!.attachments).toEqual([ref as never]);
  });
});
