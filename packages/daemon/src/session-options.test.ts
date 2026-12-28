import { describe, expect, test } from "bun:test";
import { adoptedModelValue } from "./session-options.js";

// The `model` option as Claude's ACP adapter (0.120) reports it for a resumed session that ran on Opus 5.6.
const model = (currentValue: string, values: string[]) => ({ id: "model", type: "select", currentValue, options: values.map((value) => ({ value, name: value })) });
const offered = ["default", "opus", "claude-opus-5-5", "sonnet", "claude-sonnet-5-5", "haiku"];

describe("adoptedModelValue", () => {
  test("an option of exactly the model the session ran on wins", () => {
    expect(adoptedModelValue([model("opus", [...offered, "claude-opus-5-6"])], "claude-opus-5-6", true)).toBe("claude-opus-5-6");
    expect(adoptedModelValue([model("default", offered)], "claude-opus-5-5", false)).toBe("claude-opus-5-5");
  });
  test("in groups too", () => {
    const grouped = { id: "model", currentValue: "default", options: [{ group: "new", name: "New", options: [{ value: "claude-opus-5-6", name: "Opus 5.6" }] }] };
    expect(adoptedModelValue([grouped], "claude-opus-5-6", false)).toBe("claude-opus-5-6");
  });
  test("else the model the agent reports for the session it resumed: it knows what its aliases run", () => {
    expect(adoptedModelValue([{ id: "mode", currentValue: "auto" }, model("opus", offered)], "claude-opus-5-6", true)).toBe("opus");
  });
  test("an alias is never guessed: a new agent session (the old one was lost) reports its own default", () => {
    expect(adoptedModelValue([model("default", offered)], "claude-opus-5-6", false)).toBeUndefined();
  });
  test("no model option, nothing reported", () => {
    expect(adoptedModelValue([{ id: "effort", currentValue: "high" }], "claude-opus-5-6", true)).toBeUndefined();
    expect(adoptedModelValue(undefined, "claude-opus-5-6", true)).toBeUndefined();
  });
});
