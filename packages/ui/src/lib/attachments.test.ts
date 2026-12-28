import { describe, expect, test } from "vitest";
import { boundedCache, fileMime, isText, offered, pastedName, promptCapsOf, refusal, sizeLabel, toBase64 } from "./attachments";

const MB = 1024 * 1024;

describe("composer attachments", () => {
  test("the agent's capabilities come from its last initialize; unknown before it starts", () => {
    expect(promptCapsOf([])).toBeUndefined();
    expect(promptCapsOf([{ kind: "initialized", data: { agentCapabilities: {} } }])).toEqual({});
    expect(promptCapsOf([{ kind: "initialized", data: { agentCapabilities: { promptCapabilities: { image: true } } } }])).toEqual({ image: true });
  });
  test("only what the agent declared is offered; everything while it is unknown", () => {
    expect(offered(undefined)).toEqual({ images: true, files: true });
    expect(offered({})).toEqual({ images: false, files: false });
    expect(offered({ image: true, embeddedContext: true })).toEqual({ images: true, files: true });
  });
  test("a file is refused for the agent, its size, the count or the total", () => {
    const caps = { image: true, embeddedContext: true };
    expect(refusal([], { name: "a.png", mime: "image/png", size: 10 }, { embeddedContext: true })?.key).toBe("attachNoImages");
    expect(refusal([], { name: "a.md", mime: "text/markdown", size: 10 }, { image: true })?.key).toBe("attachNoFiles");
    expect(refusal([], { name: "a.png", mime: "image/png", size: 6 * MB }, caps)?.key).toBe("attachTooBig");
    expect(refusal([], { name: "a.log", mime: "text/plain", size: MB }, caps)?.key).toBe("attachTooBig");
    expect(refusal(Array(10).fill({ size: 1 }), { name: "a.png", mime: "image/png", size: 1 }, caps)?.key).toBe("attachTooMany");
    expect(refusal([{ size: 4 * MB }], { name: "a.png", mime: "image/png", size: 2 * MB }, caps)?.key).toBe("attachTotal");
    expect(refusal([{ size: MB }], { name: "a.png", mime: "image/png", size: MB }, caps)).toBeUndefined();
  });
  test("a file without a type gets one from its extension for pictures and PDFs", () => {
    expect(fileMime({ name: "Shot.PNG", type: "" })).toBe("image/png");
    expect(fileMime({ name: "doc.pdf", type: "" })).toBe("application/pdf");
    expect(fileMime({ name: "main.go", type: "" })).toBe("");
    expect(fileMime({ name: "x.png", type: "image/webp" })).toBe("image/webp");
  });
  test("text is UTF-8 without NUL bytes", () => {
    expect(isText(new TextEncoder().encode("héllo"))).toBe(true);
    expect(isText(new Uint8Array([0xff, 0xfe]))).toBe(false);
    expect(isText(new Uint8Array([0x61, 0, 0x62]))).toBe(false);
  });
  test("the picture cache keeps the most recent ones only", () => {
    const c = boundedCache<number>(2);
    c.put("a", 1);
    c.put("b", 2);
    c.put("a", 3); // put again: the newest
    c.put("c", 4);
    expect([c.has("a"), c.has("b"), c.has("c")]).toEqual([true, false, true]);
    expect(c.get("a")).toBe(3);
    expect(c.size).toBe(2);
  });
  test("base64 of large buffers, names and sizes", () => {
    const big = new Uint8Array(200_000).fill(65);
    expect(atob(toBase64(big)).length).toBe(200_000);
    expect(toBase64(new TextEncoder().encode("hi"))).toBe("aGk=");
    expect(pastedName("image/png", 2)).toBe("capture-2.png");
    expect(pastedName("image/jpeg", 1)).toBe("capture-1.jpg");
    expect(sizeLabel(512)).toBe("512 B");
    expect(sizeLabel(2048)).toBe("2 KB");
    expect(sizeLabel(3 * MB)).toBe("3.0 MB");
  });
});
