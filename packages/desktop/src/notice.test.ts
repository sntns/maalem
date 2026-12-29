import { describe, expect, it } from "bun:test";
import { noticeHtml, percent } from "./notice.js";

const base = { type: "info" as const, message: "Maalem 1.2.0 is available", buttons: ["Install", "Later"], closeLabel: "Close" };

describe("the notification of an update", () => {
  it("draws the notes as a list and the first button as the main one", () => {
    const html = noticeHtml({ ...base, notes: "What's Changed\n• one\n• two" });
    expect(html).toContain('<p class="item">one</p><p class="item">two</p>');
    expect(html).toContain('<button data-n="0" class="main">Install</button><button data-n="1">Later</button>');
  });
  it("never takes what a release says for markup", () => {
    const html = noticeHtml({ ...base, message: '<img src=x onerror=alert(1)>', detail: "a & b", notes: "• <script>x</script>" });
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script>x");
    expect(html).toContain("a &#38; b");
  });
  it("has a bar for a download only", () => {
    expect(noticeHtml(base)).not.toContain('id="fill"');
    expect(noticeHtml({ ...base, buttons: [], progress: 0.427 })).toContain('style="width:43%"');
    expect(percent(2)).toBe(100);
  });
});
