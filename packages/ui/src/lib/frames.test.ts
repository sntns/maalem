import { describe, expect, it, vi } from "vitest";
import { createHost, MAX_FRAMES, type Page } from "./frames";

const page = () => ({ go: vi.fn(), setShown: vi.fn(), closeBack: vi.fn() }) satisfies Page;

function setup() {
  const own = page();
  const made: { daemon: string; url: string; visible: boolean; removed: boolean }[] = [];
  const leave = vi.fn();
  const h = createHost({
    own: () => "mac",
    page: own,
    url: (d, w) => `/?d=${d}&w=${w}`,
    open: (daemon, url) => {
      const f = { daemon, url, visible: false, removed: false };
      made.push(f);
      return { show: (on) => (f.visible = on), remove: () => (f.removed = true) };
    },
    leave,
  });
  return { ...h, own, made, leave };
}

describe("a frame per daemon", () => {
  it("is made once, then only shown again", () => {
    const { host, own, made } = setup();
    host.show("xenux", "w1");
    const x = page();
    host.join("xenux", x);
    expect(x.setShown).toHaveBeenLastCalledWith(true);
    host.show("mac", "w0", "s0");
    expect(own.go).toHaveBeenLastCalledWith("w0", "s0");
    expect(made[0]!.visible).toBe(false);
    host.show("xenux", "w2", "s2");
    expect(made).toHaveLength(1);
    expect(x.go).toHaveBeenLastCalledWith("w2", "s2");
    expect(made[0]!.visible).toBe(true);
    expect(own.setShown).toHaveBeenLastCalledWith(false);
  });
  it("closes the one seen longest ago past the limit", () => {
    const { host, made } = setup();
    for (let i = 0; i < MAX_FRAMES; i++) host.show(`d${i}`, "");
    host.show("d0", "");
    host.show("more", "");
    expect(made.filter((f) => f.removed).map((f) => f.daemon)).toEqual(["d1"]);
  });
  it("tells the host how far back the frame shown can go, and only that one", () => {
    const { host, depth, closeBack } = setup();
    host.show("xenux", "");
    const x = page();
    host.join("xenux", x);
    host.backDepth("xenux", 2);
    expect(depth.value).toBe(2);
    closeBack();
    expect(x.closeBack).toHaveBeenCalled();
    host.show("mac", "");
    expect(depth.value).toBe(0);
  });
  it("passes the app's \"New window\" on to the frame shown, if it knows it", () => {
    const { host, newWindow } = setup();
    host.show("old", "");
    host.join("old", page());
    newWindow(); // an older interface: nothing, and no error
    host.show("xenux", "");
    const x = { ...page(), newWindow: vi.fn() };
    host.join("xenux", x);
    newWindow();
    expect(x.newWindow).toHaveBeenCalledTimes(1);
  });
  it("drops every frame on the way back to the list", () => {
    const { host, made, leave } = setup();
    host.show("xenux", "");
    host.home();
    expect(made[0]!.removed).toBe(true);
    expect(leave).toHaveBeenCalled();
  });
});
