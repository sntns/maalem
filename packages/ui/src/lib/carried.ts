/*
 * What a prompt carried when no person wrote it: messages of other sessions and Maalem's own notices (pure, tested). Today's
 * messages are named by the prompt's `origin`; those stored before that are only text, in the exact forms the daemon wrote. Only
 * these are recognised, whole: a prompt that merely looks like one stays what it is.
 */

export type Carried =
  | { kind: "message"; /** Its id in the shared thread, when the log has it. */ id?: string; title: string; session?: string; text: string }
  | { kind: "notice"; text: string; about: NoticeKind };
/** `other`: a notice with no short wording of its own; its first sentence is shown. */
export type NoticeKind = "restarted" | "contractApproved" | "contractChanged" | "refused" | "approved" | "ciFailed" | "other";

const DIRECT = /^Message from session "(.+)" \((?:approved by the human|the two sessions are linked, so it was delivered directly)\):\n\n([\s\S]+)$/;
const WITH_ID = /^Message from session "(.+)" \(id ([^\s,)]+)(?:, approved by the human)?\)\. Answer with send_message if it needs one:\n\n([\s\S]+)$/;
const FRAMED = /^\[Maalem\] Message from another session \(id ([^\s,)]+)\), (?:approved by the human|sent without the human)\. .+\nThat session's title, as its agent named it: (.*)\n<<<(message-[0-9a-f]{12})\n([\s\S]*)\n\3>>>$/;
const NOTICES: [NoticeKind, RegExp][] = [
  ["restarted", /^\[Maalem\] Your process was restarted: /],
  ["contractApproved", /^Your contract proposal was approved as version \d+\.$/],
  ["contractChanged", /^The shared contract of task ".*" is now version \d+.* Read it with contract_get and adapt your work if needed\.$/],
  ["refused", /^The human rejected your (?:contract proposal|request \(|message to ")[\s\S]* Nothing was (?:done|sent)\.$/],
  ["approved", /^The human approved your request [\w-]+[:,] /],
  ["ciFailed", /^\[Maalem\] The CI of pull request #\d+ failed on commit /],
  ["other", /^\[Maalem\] (?!Message from )\S/],
];

/** `Login [back+front]`: the title without the repositories the daemon wrote beside it. */
const plainTitle = (label: string) => label.replace(/ \[[^\][]*\]$/, "");

function readOne(text: string): Carried | undefined {
  let m = DIRECT.exec(text);
  if (m) return { kind: "message", title: plainTitle(m[1]!), text: m[2]! };
  if ((m = WITH_ID.exec(text))) return { kind: "message", session: m[2]!, title: plainTitle(m[1]!), text: m[3]! };
  if ((m = FRAMED.exec(text))) return { kind: "message", session: m[1]!, title: plainTitle(m[2]!), text: m[4]! };
  const notice = NOTICES.find(([, re]) => re.test(text));
  return notice && { kind: "notice", about: notice[0], text: text.replace(/^\[Maalem\] /, "") };
}

/** The parts of "(1/3) … --- (2/3) … --- (3/3) …", or the text itself; undefined when the numbers do not follow, or when a mark is there twice: one of
 * the texts holds it (an agent can write anything in its own), and nothing tells which one is Maalem's. */
function split(text: string): string[] | undefined {
  const total = Number(/^\(1\/(\d+)\) /.exec(text)?.[1] ?? 1);
  if (total < 2) return [text];
  const out: string[] = [];
  let rest = text.slice(`(1/${total}) `.length);
  for (let n = 2; n <= total; n++) {
    const mark = `\n\n---\n\n(${n}/${total}) `;
    const at = rest.indexOf(mark);
    if (at < 0 || text.indexOf(mark) !== text.lastIndexOf(mark)) return undefined;
    out.push(rest.slice(0, at));
    rest = rest.slice(at + mark.length);
  }
  return [...out, rest];
}

/** What the text of a prompt without an author carried; undefined unless every part of it is a known form. */
export function readCarried(text: string): Carried[] | undefined {
  const parts = split(text)?.map(readOne);
  return parts?.every((p) => p !== undefined) ? (parts as Carried[]) : undefined;
}

/** The first line that says something, without its Markdown marks: what a folded message shows. */
export function firstLine(text: string): string {
  const line = text.split("\n").map((l) => l.trim()).find((l) => l && !/^(?:```|---+$)/.test(l)) ?? "";
  return line.replace(/^(?:#{1,6}|[-*+>]|\d+\.)\s+/, "").replace(/\*\*|__|`/g, "");
}
/** A notice's first sentence. */
export const firstSentence = (text: string) => /^.*?[.!?](?=\s|$)/.exec(firstLine(text))?.[0] ?? firstLine(text);
