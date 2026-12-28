/**
 * What Enter does in the message field, as in messaging apps: it sends, and Option/Alt or Shift + Enter is a new line.
 * On a touch screen there is no such key to hold: Enter is a new line and the send button sends. Ctrl/⌘ + Enter always sends.
 */
export function enterAction(e: Pick<KeyboardEvent, "key" | "altKey" | "shiftKey" | "ctrlKey" | "metaKey" | "isComposing" | "keyCode">, touch: boolean): "send" | "newline" | undefined {
  // while an input method composes a character (Japanese, Chinese…), Enter belongs to it
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return undefined;
  if (e.ctrlKey || e.metaKey) return "send";
  if (e.altKey || e.shiftKey || touch) return "newline";
  return "send";
}
