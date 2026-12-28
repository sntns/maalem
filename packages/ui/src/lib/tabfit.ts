/**
 * Which tabs of a row (`TabRow.vue`) are drawn and which go to its "More". The widths are those of the names with the longest state
 * each may have, so what is drawn depends on the room, the language and the choice of tabs only: a state that changes moves no tab.
 */
export interface TabRoom {
  /** One per tab, in order. */
  widths: number[];
  /** These stay as long as another can give way (a view the agent asked for). */
  keep?: boolean[];
  /** Index of the first tab after the separator, if there is one. */
  separatorBefore?: number;
  separator: number;
  gap: number;
  /** Width of "More". */
  more: number;
  /** "More" is there whatever fits: it holds other views. */
  always: boolean;
  room: number;
}

/** For each tab, whether it is in the row. The last ones give way first; the first tab always stays. */
export function fitTabs(o: TabRoom): boolean[] {
  const shown = o.widths.map(() => true);
  const needed = () => {
    const parts = o.widths.filter((_, i) => shown[i]);
    if (o.separatorBefore !== undefined && shown.some((on, i) => on && i >= o.separatorBefore!)) parts.push(o.separator);
    if (o.always || shown.includes(false)) parts.push(o.more);
    return parts.reduce((a, b) => a + b, 0) + o.gap * Math.max(0, parts.length - 1);
  };
  const last = (ok: (i: number) => boolean) => shown.findLastIndex((on, i) => on && i > 0 && ok(i));
  while (needed() > o.room) {
    const free = last((i) => !o.keep?.[i]);
    const i = free >= 0 ? free : last(() => true);
    if (i < 0) break;
    shown[i] = false;
  }
  return shown;
}
