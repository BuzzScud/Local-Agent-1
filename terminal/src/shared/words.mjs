// Words of a text as the memory, the code search and the maps compare them (moved from agent/recall.mjs on 14 Dec 2026,
// so tools and the maps share them without reaching into the agent). Imports nothing of the app.
export const STOP = new Set('a an the and or of to in on at for with from by is are was were be it its this that these those i me my we our you your do does did can could should would will what where when why how which who not no so as if then than there here have has had one only each every all any some more most such also into out up down over under again very just about before after'.split(' '));
export function wordsOf(text) {
  const out = [];
  // Words in any language (the audit, 18 Nov 2026: a-z only, so a fact in another language shared no word with anything).
  for (let w of String(text).normalize('NFKC').toLowerCase().replace(/z-index/g, 'zindex').match(/[\p{L}\p{N}][\p{L}\p{N}_+#-]*/gu) ?? []) {
    w = w.replace(/^[-_]+|[-_]+$/g, '');
    if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
    if (w.length > 1 && !STOP.has(w)) out.push(w);
  }
  return out;
}
