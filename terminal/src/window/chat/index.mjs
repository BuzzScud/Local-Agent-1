// The window's chat in a folder of its own (17 Dec 2026, the owner: "agentic coder is going to be the cli for hearth, so we need to make
// sure that chat ui on the staff portal is the same exact way"; the pick "A · One shared chat"): your message, the reply's box and its
// rows, the answer, the working line, the chat box and the question's card. hearth copies this folder at a named commit
// (its deploy/sync-ac-chat.mjs) and adds only its colours, so a change made here is a change in both.
// - steps.js and steps.css: the reply's box, its parts and rows (the timeline of 27 Oct 2026, one box a reply since 14 Dec).
// - talk.css: your message, the answer, the working line over the chat box, the chat box itself.
// - ask.css: a question or a step to allow, as its own card in the chat box's place (16 Dec 2026, "B · Its own card").
// The CSS goes back where it stood in ui.html (/*chat:talk*/, /*chat:ask*/), so every rule keeps its place in the cascade.
import STEPS_JS from './steps.js' with { type: 'text' };
import STEPS_CSS from './steps.css' with { type: 'text' };
import TALK_CSS from './talk.css' with { type: 'text' };
import ASK_CSS from './ask.css' with { type: 'text' };

// a file's own last line break isn't part of what it puts in: the mark it replaces stands on a line of its own
const body = (text) => String(text).replace(/\n$/, '');

export const CHAT = { stepsJs: STEPS_JS, stepsCss: STEPS_CSS, talkCss: body(TALK_CSS), askCss: body(ASK_CSS) };

// The page with the chat put in where its marks say. Replacers are functions, so a "$" in the CSS or code stays as written.
export function withChat(page) {
  return String(page)
    .replace('/*chat:talk*/', () => CHAT.talkCss)
    .replace('/*chat:ask*/', () => CHAT.askCss)
    .replace('<!--steps-page-->', () => `<style>\n${CHAT.stepsCss}</style>\n<script>\n${CHAT.stepsJs}</script>`);
}
