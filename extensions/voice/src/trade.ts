/**
 * The trade's words, said in the middle of a sentence in another language. Two helps: the engine favours them as it reads (`favoured`),
 * and what it regularly writes in their place is put right afterwards (`corrected`).
 */
const TRADE = [
  "pull request", "typecheck", "worktree", "workspace", "commit", "push", "merge", "rebase", "build", "frontend", "backend", "logs", "daemon", "review", "refactor",
  "GitHub", "Claude", "Maalem", "composer", "prompt", "endpoint", "Docker", "hook", "store", "Pinia", "render", "fallback", "parser", "timeout", "websocket", "worker",
  "crash", "token", "debug", "README", "changelog", "lockfile", "CI", "issue", "cluster", "TypeScript", "deploy", "release", "sandbox", "transcript", "diff",
];
const MAX_WORDS = 80;
/** Ours, then the caller's (the workspace, its repositories). A name the engine cannot spell is left out. */
export function favoured(words: readonly string[]): string[] {
  return [...new Set([...TRADE, ...words.map((w) => w.replace(/[_/-]+/g, " ").trim()).filter((w) => /^\p{L}[\p{L}\d ]{2,30}$/u.test(w))])].slice(0, MAX_WORDS);
}

/**
 * What is written in place of a word → the word. Seen in what the engine gives for French voices. Only what is no word at all, or makes
 * no sense there in French ("un commis" is, "j'ai commis" is not touched): a sentence that has nothing to do with code must come out as said.
 */
const MISHEARD: [pattern: string, word: string][] = [
  ["(?:work|worth|orc|ork|wor)[ -]?(?:tree|trees|trait|traits|tri)", "worktree"],
  ["type[ -]?(?:check|checks|chèque|chek)", "typecheck"],
  ["(?:poule|pool|poul|pull)[ -]?(?:request|requeste|requête|ricouest)", "pull request"],
  ["(?:poule|pool|poul|pull)[ -]?(?:requests|requestes|requêtes)", "pull requests"],
  ["front[ -]?(?:end|ende|and|ant|hend)", "frontend"],
  ["back[ -]?(?:end|ende|and|ant|hend)|bacc?an|bakan|bac end", "backend"],
  ["end[ -]point|empoint|emppoint", "endpoint"],
  ["end[ -]points|empoints", "endpoints"],
  ["re-?bass|rebace|re-base", "rebase"],
  ["(?<=(?:un|du|ce) )(?:rebat|rebasse)|(?<=le )(?:rebat|rebasse)(?= (?:sur|de) )", "rebase"],
  ["refacteur", "refactor"],
  ["(?<=(?:un|le|du|ce|mon|ton|dernier|premier|nouveau) )commis(?! (?:de |d['’]|voyageur))", "commit"],
  ["(?<=la )(?:sill[ée]e?|sille|c\\. ?i\\.(?!$)|c\\.? ?i)", "CI"],
  ["(?<=la )(?:série|scie|sci)(?= (?:est|passe|devient) (?:verte|rouge|au vert|au rouge))", "CI"],
  ["(?<=la branche )émerge(?= (?:quand|si|dans|sur|dès|après) )", "et merge"],
  ["(?<!(?:la|ma|ta|sa|une|les|mes|tes|ses|des|de|en|leur|notre|votre) )(?:poche|pouche)(?= (?:la|le|les|sur|tout|ça|cette) )", "push"],
  ["(?<=(?:le|un|du|ce) )(?:rendez|rendait)(?= (?:du|des|de) )", "render"],
  ["réadme|read me|ridmi", "README"],
  ["change[ -]?(?:log|logue|lof)", "changelog"],
  ["lock[ -]?(?:file|fil|fille)|loch ?phil|lobe fil", "lockfile"],
  ["(?:fall|fal|file|fol)[ -]?(?:back|bag|bac)", "fallback"],
  ["time[ -]?out|timu", "timeout"],
  ["(?:git|guit|guite)[ -]?hub|ghub", "GitHub"],
  ["(?:cloud|clode|claud|clôde) code", "Claude Code"],
  ["ma (?:allem|alem|lemme|lem)|maa?ll?em|mahalem|maâlem", "Maalem"],
  // last: what they are the logs of may just have been corrected
  ["(?<=(?:les|aux|mes|tes|ces) )lots(?= d(?:u|es|e la|e l['’]) ?(?:frontend|backend|daemon|démon|build|CI|serveur|conteneurs?|container|worker|cluster|service|relay|tests?|API)(?![\\p{L}\\d]))", "logs"],
];
const RULES = MISHEARD.map(([p, word]) => [new RegExp(`(?<![\\p{L}\\d])(?:${p})(?![\\p{L}\\d])`, "giu"), word] as const);

export const corrected = (text: string): string => RULES.reduce((s, [rule, word]) => s.replace(rule, (found, ...rest) => (rest.at(-2) === 0 && /^\p{Lu}/u.test(found) ? word[0]!.toUpperCase() + word.slice(1) : word)), text);
