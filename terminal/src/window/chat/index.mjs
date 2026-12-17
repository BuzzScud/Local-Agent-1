// The window's chat in a folder of its own (17 Dec 2026, the owner: "agentic coder is going to be the cli for hearth, so we need to make
// sure that chat ui on the staff portal is the same exact way"; the pick "A · One shared chat"): your message, the reply's box and its
// rows, the answer, the working line, the chat box and the question's card. hearth copies this folder at a named commit
// (its deploy/sync-ac-chat.mjs) and adds only its colours, so a change made here is a change in both.
// - steps.js and steps.css: the reply's box, its parts and rows (the timeline of 27 Oct 2026, one box a reply since 14 Dec).
// - talk.css: your message, the answer, the working line over the chat box, the chat box itself.
// - ask.css: a question or a step to allow, as its own card in the chat box's place (16 Dec 2026, "B · Its own card").
// - The page's own drawing stays in ui.html, so the page opened on its own still works (window-workbench.test.mjs, ALONE), between
//   marks: /*chat:esc{*/ … /*}chat:esc*/, then words (plural, money, the clock), md (Markdown, the terminal's colours) and draw (a
//   message, a row, the step under way, the working line, the chat box, the question's card). CHAT reads them from there.
// - host.js: the way in for a page that isn't the window (createChat), never put into the window's page.
// The CSS goes back where it stood in ui.html (/*chat:talk*/, /*chat:ask*/), so every rule keeps its place in the cascade.
import STEPS_JS from './steps.js' with { type: 'text' };
import STEPS_CSS from './steps.css' with { type: 'text' };
import TALK_CSS from './talk.css' with { type: 'text' };
import ASK_CSS from './ask.css' with { type: 'text' };
import UI_PAGE from '../ui.html' with { type: 'text' };
import HOST_JS from './host.js' with { type: 'text' };

// a file's own last line break isn't part of what it puts in: the mark it replaces stands on a line of its own
const body = (text) => String(text).replace(/\n$/, '');
// a run of the page's own drawing, between its marks in ui.html
function marked(name) {
  const a = `/*chat:${name}{*/\n`, b = `\n/*}chat:${name}*/`, i = UI_PAGE.indexOf(a), j = UI_PAGE.indexOf(b);
  if (i < 0 || j < i) throw new Error(`ui.html has no chat:${name} marks`);
  return UI_PAGE.slice(i + a.length, j);
}

export const CHAT = { stepsJs: STEPS_JS, stepsCss: STEPS_CSS, talkCss: body(TALK_CSS), askCss: body(ASK_CSS), escJs: marked('esc'), wordsJs: marked('words'), mdJs: marked('md'), drawJs: marked('draw'), hostJs: HOST_JS };

// The page with the chat put in where its marks say. Replacers are functions, so a "$" in the CSS or code stays as written.
export function withChat(page) {
  return String(page)
    .replace('/*chat:talk*/', () => CHAT.talkCss)
    .replace('/*chat:ask*/', () => CHAT.askCss)
    .replace('<!--steps-page-->', () => `<style>\n${CHAT.stepsCss}</style>\n<script>\n${CHAT.stepsJs}</script>`);
}

// The chat on a page of its own (host.js, 17 Dec 2026: hearth's staff portal): its CSS and its scripts, in the order they
// need, for a page that gives the window's colour names (rootCss: a :root with --win, --text, --accent … as ui.html's).
// The page then calls createChat(root, { onAnswer, onStop }) and chat.update({ items, steps, live, ask }).
export function chatStandalone({ rootCss = '' } = {}) {
  const css = [rootCss, CHAT.talkCss, CHAT.askCss, CHAT.stepsCss].filter(Boolean).join('\n');
  const js = [CHAT.escJs, CHAT.wordsJs, CHAT.mdJs, CHAT.drawJs, CHAT.stepsJs, CHAT.hostJs].map((x) => `<script>\n${x}\n</script>`).join('\n');
  return `<style>\n${css}\n</style>\n${js}`;
}
