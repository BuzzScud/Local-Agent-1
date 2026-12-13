// The Command Center (12 Dec 2026, the owner's pick, "its perfect": docs/design rounds/
// agentic-coder-command-center-design-2026-12-12.html). The window's rail had two sections, Set up and Lab, ten entries;
// now one entry opens this page: a card for each of the ten, in its group, with how it is standing. The cards are drawn
// here; each one's state is read in the browser from that page's own JSON (no endpoint of its own), and a click opens
// the place the old rail entry opened (the window's frame is told by postMessage; places.js takes only those ten).
import pageHtml from './command.html' with { type: 'text' };

const ic = (d) => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';

// name, what it is (the design's words), the window's place (its rail id, or the slash command), the JSON its state is
// read from, and its own page on this hub (opened when the page is not in the window).
export const CARDS = [
  { group: 'Set up', name: 'Connections', sub: 'Every service, key and tool, and how each is standing', place: '/connections', json: null, href: null,
    ic: '<path d="M3 6h9.5l-2.5-2.5M13 10H3.5L6 12.5"/>' },
  { group: 'Set up', name: 'Profiles', sub: 'Which server and model each AI, task type and skill uses', place: 'p:profiles', json: '/profiles.json', href: '/profiles',
    ic: '<circle cx="8" cy="5.5" r="2.5"/><path d="M3.5 13.5c.8-2.5 2.5-3.5 4.5-3.5s3.7 1 4.5 3.5"/>' },
  { group: 'Set up', name: 'Instructions', sub: 'AGENTS.md, TOOLS.md, SKILLS.md and the remote set', place: 'p:instructions', json: '/instructions.json', href: '/instructions',
    ic: '<path d="M4 3h8M4 6.5h8M4 10h5M4 13.5h6"/>' },
  { group: 'Set up', name: 'Harness', sub: 'One harness, every model beside the others', place: 'p:harness', json: '/harness.json', href: '/harness',
    ic: '<path d="M8 2.5v3M8 10.5v3M2.5 8h3M10.5 8h3"/><circle cx="8" cy="8" r="2.5"/>' },
  { group: 'Set up', name: 'Remote models', sub: 'The models on the services you connect to', place: 'p:remote', json: '/remote.json', href: '/remote',
    ic: '<circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c1.8 1.8 1.8 9.2 0 11M8 2.5c-1.8 1.8-1.8 9.2 0 11"/>' },
  { group: 'Lab', name: 'Arena', sub: 'Run a test on one model, or battle two; the test record', place: 'p:arena', json: '/tests.json', href: '/arena',
    ic: '<path d="M3 13l4-4M9 3l4 4-6 6-4-4z"/>' },
  { group: 'Lab', name: 'Flow', sub: 'How a request moves through Agentic Coder', place: 'p:flow', json: '/flow.json', href: '/flow',
    ic: '<circle cx="4" cy="4" r="1.5"/><circle cx="12" cy="12" r="1.5"/><path d="M5.5 4H10a2 2 0 0 1 2 2v4.5"/>' },
  { group: 'Lab', name: 'Test builder', sub: 'Make your own tests: easy, medium, hard', place: 'p:builder', json: '/builder.json', href: '/builder',
    ic: '<path d="M3 13h10M5 13V7l3-3 3 3v6"/>' },
  { group: 'Lab', name: 'Bonsai', sub: 'Bonsai on this Mac, live', place: 'p:bonsai', json: '/bonsai.json', href: '/bonsai',
    ic: '<path d="M8 14V8M8 8c-3 0-4.5-2-4.5-4C6 4 8 5.5 8 8zM8 9.5c2.5 0 4-1.5 4-3.5-2.5 0-4 1.5-4 3.5z"/>' },
  { group: 'Lab', name: 'All docs', sub: 'Every page about Agentic Coder: reports, diagrams, tests', place: 'p:hub', json: '/docs.json', href: '/?tab=docs',
    ic: '<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3M6 9h4M6 11.5h3"/>' },
];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function cardHtml(c) {
  return '<article class="card" tabindex="0" role="button" data-place="' + esc(c.place) + '"' + (c.json ? ' data-json="' + esc(c.json) + '"' : '') + (c.href ? ' data-href="' + esc(c.href) + '"' : '')
    + ' title="Open ' + esc(c.name) + '">'
    + '<div class="c-top"><span class="c-ic">' + ic(c.ic) + '</span><h3>' + esc(c.name) + '</h3><i class="c-dot neutral"></i></div>'
    + '<p class="c-sub">' + esc(c.sub) + '</p>'
    + '<p class="c-state"><span class="n">' + (c.json ? 'loading…' : 'opens ' + esc(c.place)) + '</span></p>'
    + '<span class="go">Go →</span></article>';
}

export function commandPage() {
  const groups = [...new Set(CARDS.map((c) => c.group))].map((g) => {
    const cards = CARDS.filter((c) => c.group === g);
    return '<section class="group"><h2>' + esc(g) + ' <span class="n">' + cards.length + '</span></h2><div class="grid">' + cards.map(cardHtml).join('') + '</div></section>';
  }).join('\n');
  return pageHtml.replace('<!--CARDS-->', groups);
}

export function commandRoute(url) {
  return new Response(commandPage(), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
