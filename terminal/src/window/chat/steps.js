// The window's timeline (27 Oct 2026, the owner's pick "7 · Smooth" of five rounds of designs, private:
// docs/private/design rounds/agentic-coder-window-steps-v5-2026-10-27.html). Each part of a reply is a box: the model's
// line (or the to-do it moved on to) over a timeline of every step in it, thinking, tool calls, what it writes and the
// app's own steps, each its coloured verb (tools blue, thinking violet, writing sand, the app grey, a failure red), when it
// started, what it was on, how it went and how long it took; a click opens it in place. The part under way says in one
// row what it is doing and for how long, its plan under it, and what streams shows its newest five lines with a time bar.
// Every part, line and message keeps its element: only what changed is written, and what is new slides in.
// server.mjs puts this file into ui.html; it uses the page's own esc, md, itemHtml, plural, SPIN, STILL, S and render.
(() => {
  const FAM = { tools: 'var(--ch-fam-tools)', think: 'var(--ch-fam-think)', write: 'var(--ch-fam-write)', app: 'var(--ch-fam-app)', fail: 'var(--bad)' };
  const fam = (d) => (d.err || d.k === 'error' ? FAM.fail : d.k === 'think' ? FAM.think : d.k === 'said' || d.k === 'writing' || d.k === 'whole' ? FAM.write : d.k === 'note' || d.k === 'machine' ? FAM.app : FAM.tools);
  const TESTY = /\b(test|tests|pytest|vitest|jest|lake build|check)\b/;
  const base = (p) => String(p ?? '').split('/').pop();
  const cut = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const plain = (t) => String(t ?? '').replace(/\*\*|__|`/g, '').replace(/^\s*(\d+\.|[-*•])\s+/gm, '').replace(/\s+/g, ' ').trim();
  const firstSentence = (t) => plain(t).split(/(?<=[.!?])\s+(?=[A-Z0-9"(])/)[0] ?? '';
  const dur = (ms) => { if (ms == null || ms < 0) return ''; const s = ms / 1000; return s < 10 ? s.toFixed(1) + ' s' : s < 60 ? Math.round(s) + ' s' : Math.floor(s / 60) + 'm ' + String(Math.round(s % 60)).padStart(2, '0') + 's'; };
  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const ktok = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n ?? 0));
  const now = () => Date.now() - (S.skew || 0);
  const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h + ':' + s.length; };
  const isCall = (d) => !['think', 'said', 'note', 'machine'].includes(d.k);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  // what is opened (a step, a source list), what is folded (a part, a long answer opened), kept for this window
  const opened = new Set(), shut = new Set(), unfolded = new Set(), unshut = new Set();
  let tailOpen = true;
  try { tailOpen = localStorage.getItem('think-open') !== '0'; } catch {}

  // ---- a step in words ----
  function verbOf(d) {
    if (d.err || d.k === 'error') return ['Failed', (d.label ? d.label + ' · ' : '') + (d.message || d.arg || '')];
    switch (d.k) {
      case 'think': return ['Thought', firstSentence(d.text)];
      case 'said': return [String(d.text).length > 300 ? 'Wrote' : 'Said', plain(d.text)];
      case 'note': return ['App', d.text];
      case 'machine': return ['App', 'gave it ' + [d.notes?.length ? plural(d.notes.length, d.notes.every((n) => n.from === 'memory') ? 'memory fact' : 'note') : '', d.design?.length ? plural(d.design.length, 'design card') : ''].filter(Boolean).join(' and ')];
      case 'read': case 'same': return [/^SKILLS\//.test(d.arg) ? 'Skill' : /^RULES\//.test(d.arg) ? 'Guide' : 'Reading', d.arg];
      case 'search': return ['Searching', d.arg];
      case 'list': return ['Listing', d.arg];
      case 'diff': return [d.created ? 'Writing' : 'Editing', d.path];
      case 'bash': case 'job': return [TESTY.test(d.arg) ? 'Testing' : 'Running', d.arg];
      case 'todos': return ['Planning', plural((d.items ?? []).length, 'to-do') + ' · ' + (d.items ?? []).filter((t) => t.done).length + ' done'];
      case 'answer': return ['Asking you', d.question];
      case 'websearch': return ['Web search', d.query ? '“' + d.query + '”' : 'the query was not saved'];
      case 'fetched': return ['Fetched', d.url];
      default: return [d.label || d.k, d.arg ?? d.text ?? ''];
    }
  }
  // The helpers the request waits for (bridge.mjs helpersOf) as one (8 Dec 2026, the owner, on "running 0:00 · 0 tokens"
  // at the chat box while an explore helper took its 30th step: "i see no progress // or is it working?"): how many,
  // since the first began, their steps and tokens together, and the step that came last (its helper's kind). null with none.
  function helpersOf(L) {
    const hs = L?.helpers ?? [];
    if (!hs.length) return null;
    const newest = hs.reduce((a, h) => ((h.lastAt ?? 0) >= (a.lastAt ?? 0) ? h : a));
    return { n: hs.length, kind: newest.kind, last: newest.last ?? '', since: Math.min(...hs.map((h) => h.started ?? now())), steps: hs.reduce((x, h) => x + (h.steps ?? 0), 0), tokens: hs.reduce((x, h) => x + (h.tokens ?? 0), 0) };
  }
  // the step under way, from the app's live state: what it does now and since when
  const LABEL_VERB = { Read: 'Reading', Search: 'Searching', Grep: 'Searching', List: 'Listing', Edit: 'Editing', Write: 'Writing', WebSearch: 'Searching the web', WebFetch: 'Fetching', TodoWrite: 'Planning', Ask: 'Asking you', Agent: 'Asking a helper' };
  function liveStepOf(L) {
    const since = L.stepStart ?? L.turnStart ?? now();
    // hearth (an Ollama service) sends a tool call in one piece once it is written: its words stop while a long one is
    // written, so after 15 s of quiet the line says so, with about how much is written at the last reply's speed
    // (21 Nov 2026: a dashboard file written for 5 minutes read "Writing… 16 words" the whole time)
    const quiet = L.whole && L.lastTokenAt && !L.waiting && !L.running && !L.task ? (now() - L.lastTokenAt) / 1000 : 0;
    if (quiet >= 15) return { key: 'live', k: 'whole', text: L.text, since: L.lastTokenAt, tps: L.wholeTps ?? null, room: L.room ?? null, verb: ['Writing its next step', 'sent in one piece when it is done'] };
    // A reply with no words before its call (thinking off) sends nothing at all until the call is whole: once reading what is
    // new should be done (readSecs, at the service's usual reading speed) and 15 s more have passed, it is writing (21 Nov 2026:
    // a dashboard written for 11 minutes read "Waiting… for the model to read what is new" the whole time). Not while it waits in line.
    const readEnd = L.whole && L.waiting && !L.queued && !L.running && !L.task && L.readSecs != null && L.stepStart ? L.stepStart + L.readSecs * 1000 : null;
    if (readEnd && (now() - readEnd) / 1000 >= 15) return { key: 'live', k: 'whole', text: null, since: readEnd, tps: L.wholeTps ?? null, room: L.room ?? null, verb: ['Writing its next step', 'sent in one piece when it is done'] };
    // the answer once it comes (the thought before it is still in the live state until the reply ends)
    if (L.text) return { key: 'live', k: 'said', text: L.text, since: L.textStart ?? since, verb: ['Writing', ''] };
    if (L.thinking) return { key: 'live', k: 'think', text: L.thinking, tokens: L.thinkTokens ?? 0, since: L.thinkStart ?? since, verb: ['Thinking', ''] };
    // the call being written, by its words (bridge.mjs callWords): an edit, a file, a command
    if (L.writing) {
      const w = L.writing, words = w.words ?? null, cmd = words?.kind === 'command' ? words.text?.text ?? '' : '';
      const vb = words?.kind === 'edit' || w.name === 'Edit' ? 'Editing' : words?.kind === 'command' || w.name === 'Bash' ? (TESTY.test(cmd) ? 'Testing' : 'Running') : 'Writing';
      const path = words?.path ?? w.path;
      return { key: 'live', k: 'writing', words, since, verb: [vb, path ? base(path) : cmd ? cmd.split('\n')[0] : w.name === 'Edit' ? 'an edit' : w.name ? 'a ' + w.name + ' call' : ''] };
    }
    if (L.running) { const lb = L.running.label ?? ''; return { key: 'live', k: 'tool', since, cmd: lb === 'Bash' ? L.running.arg ?? '' : null, verb: [lb === 'Bash' ? (TESTY.test(L.running.arg) ? 'Testing' : 'Running') : LABEL_VERB[lb] ?? lb, L.running.arg ?? ''] }; }
    if (L.task) return { key: 'live', k: 'tool', since, verb: ['Working', L.task] };
    // helpers at work between their steps (one has ended, the others are not at their next yet): not "Waiting… for the model"
    const hp = helpersOf(L);
    if (hp) return { key: 'live', k: 'tool', since, verb: [hp.kind, hp.last || 'starting'] };
    // waiting in hearth's line, the service reading what is new (its time known), or only waiting
    if (L.waiting && L.queued) return { key: 'live', k: 'wait', since, verb: ['Waiting in line', L.queued] };
    // Reading what is new (16 Dec 2026, the owner: "can we change the ui to include what its actually doing? instead of it
    // looking like its frozen?"): how much it reads and about how long that takes, the whole time, never a bare "Waiting…".
    // Past its usual time and 15 s more ("over"), the card says so and offers Esc or another server (readCardHtml).
    if (L.waiting) {
      const secs = L.stepStart ? (now() - L.stepStart) / 1000 : 0, est = L.readSecs != null && L.readSecs >= 0 ? L.readSecs : null;
      const what = L.readTok > 0 ? ktok(L.readTok) + ' tokens' + (L.readAll ? ' of conversation' : ' of new text') : 'what is new';
      const over = est != null ? secs > est + 15 : secs > 60;
      return { key: 'live', k: 'read', since, est, saved: Boolean(L.readSaved), over, verb: ['Reading', what + (est != null ? ' · about ' + Math.max(1, Math.round(est)) + ' s' : '')] };
    }
    return { key: 'live', k: 'wait', since, verb: ['Waiting', ''] };
  }

  // what opens under a step: the change with its line numbers, the command and what it printed (the failing lines red),
  // the thought as written, what the app gave the model
  const HOT = (l) => /\b(fail(ed|ures?|ing)?|errors?|✗|not ok|Traceback|exception)\b/i.test(l) && !/\b(fail(ed|ures?)?|errors?)\W{0,3}0\b|\b0\s+(fail(ed|ures?)?|errors?)\b/i.test(l);
  function detailHtml(d) {
    if (d.k === 'think') return '<div class="dt"><div class="prose md">' + md(String(d.text).replace(/^[ \t]+/gm, '')) + '</div></div>';
    if (d.k === 'check') return '<div class="dt"><div class="prose">' + esc(d.text) + '</div></div>';
    if (d.k === 'said' || d.k === 'note') return '<div class="dt"><div class="prose">' + esc(d.text) + '</div></div>';
    if (d.k === 'machine') return '<div class="dt">' + (d.notes ?? []).map((n) => '<div class="memo"><span class="chip7">' + esc(n.from) + ' · ' + n.tokens + ' tokens</span> ' + esc(n.text) + '</div>').join('') + (d.design?.length ? '<div class="memo"><span class="chip7">design cards</span> ' + d.design.map(esc).join(', ') + '</div>' : '') + '</div>';
    if (d.k === 'diff') return '<div class="dt"><div class="diff">' + (d.hunk ?? []).map(([t, o, n, x]) => '<div class="' + (t === '+' ? 'add' : t === '-' ? 'del' : '') + '"><span class="n">' + (t === '-' ? o ?? '' : n ?? '') + '</span><span class="t">' + esc(x) + '</span></div>').join('') + (d.more ? '<div><span class="n"></span><span class="t dim">… ' + d.more + ' more lines</span></div>' : '') + '</div></div>';
    if (d.k === 'bash' || d.k === 'job') {
      const line = (l) => '<div' + (HOT(l) ? ' class="hot"' : '') + '>' + esc(l) + '</div>';
      const out = (d.head ?? []).map(line).join('') + ((d.tail ?? []).length ? (d.n > d.head.length + d.tail.length ? '<div class="gap">… ' + (d.n - d.head.length - d.tail.length) + ' lines between …</div>' : '') + d.tail.map(line).join('') : '');
      return '<div class="dt"><div class="cmd">' + esc(d.arg) + '</div>' + (d.n ? '<div class="out">' + out + '</div>' : '') + '</div>';
    }
    if (d.k === 'todos') return '<div class="dt">' + (d.items ?? []).map((t) => '<div class="todo' + (t.done ? ' done' : t.now ? ' now' : '') + '">' + (t.done ? '✓' : t.now ? '▸' : '○') + ' ' + esc(t.text) + '</div>').join('') + '</div>';
    if (d.k === 'answer') return '<div class="dt"><div class="prose">' + esc(d.question) + '</div><div class="ans">→ ' + esc(d.answer || '(no answer kept)') + '</div></div>';
    if (d.content?.length) return '<div class="dt"><div class="out">' + d.content.map((l) => '<div>' + esc(l) + '</div>').join('') + '</div></div>';
    if (d.message) return '<div class="dt"><div class="cmd bad">' + esc(d.message) + '</div></div>';
    return '<div class="dt"><div class="cmd">' + esc(d.arg || d.url || '') + '</div></div>';
  }

  // ---- a line: one row a step ----
  // (14 Dec 2026, the owner's chat redesign "1 · Steps box, answer under it", docs/private/design rounds/
  // agentic-coder-chat-redesign-2-designs-2026-12-14.html; before it, 19 Nov 2026's "A · Claude Code transcript".) A row
  // is a mark, the step's name, what it was on, what it came to and how long it took, each in its own column, the same in
  // every row. Colour only says something: ✓ green passed, ✗ red failed, ! amber sent back or a warning; the rest is
  // grey and white (no purple, no blue names). Reads, searches and lists in a row are one row; edits to one file in a row
  // are one row with their sum; the same failure twice is one row. A thought is a faint row that opens to the whole of it.
  const failed = (d) => Boolean(d.err || d.k === 'error');
  const LOOK = new Set(['read', 'same', 'search', 'list']);
  const looks = (d) => LOOK.has(d.k) && !failed(d);
  const NAME = { Reading: 'Read', Searching: 'Searched', Listing: 'Listed', Skill: 'Skill', Guide: 'Guide' };
  // a tool that answers in words (the Browser, an MCP tool) comes as an 'answer' too; only Ask's is your answer
  const asked = (d) => d.k === 'answer' && (!d.label || d.label === 'Ask');
  const toolSays = (d) => d.k === 'answer' && !asked(d);
  const CHECK_NAME = { 'Layout check': 'Layout', 'Design look': 'Design', 'Page check': 'Page', 'Second look': 'Reviewed' };
  // a step's name and what it was on
  function ccOf(d) {
    if (failed(d)) return [d.label || 'Error', d.arg && d.arg !== d.message ? d.arg : ''];
    switch (d.k) {
      case 'diff': return [d.created ? 'Wrote' : 'Edited', d.path];
      case 'bash': case 'job': return ['Ran', d.arg];
      case 'todos': return ['Planned', ''];
      case 'answer': return asked(d) ? ['Asked', d.question] : [d.label, String(d.question ?? '').replace(d.label, '').trim() || d.arg || ''];
      case 'websearch': return ['Web search', d.query ? '“' + d.query + '”' : ''];
      case 'fetched': return ['Fetched', d.url];
      case 'check': return [CHECK_NAME[d.title] ?? d.title, d.page];
      case 'think': return ['Thought', firstSentence(d.text)];
      case 'note': return ['Note', d.text];
      default: { const [v, t] = verbOf(d); return [NAME[v] ?? v, t]; }
    }
  }
  // its mark and the colour that says how it went (a class of the row)
  function toneOf(d) {
    if (failed(d)) return 'bad';
    if (d.k === 'check') return d.problems?.length ? 'warn' : 'ok';
    if (d.tests) return d.tests.failed ? 'bad' : 'ok';
    if ((d.k === 'bash' || d.k === 'job') && d.code) return 'bad';
    if (asked(d) && d.answer) return 'ok';
    if (d.k === 'note') return d.tone === 'error' ? 'bad' : 'warn';
    if (d.k === 'think') return 'faint';
    return '';
  }
  const MARK = { ok: '✓', bad: '✗', warn: '!', faint: '◦', '': '•' };
  // what it came to, on the right; a failure's words go under the row (⎿), being long
  const many = (n, one, more) => n + ' ' + (n === 1 ? one : more);
  function rightOf(d) {
    if (failed(d)) return '';
    if (d.k === 'diff') return '<span class="add">+' + d.add + '</span> <span class="del">−' + d.del + '</span>';
    if (d.tests) return d.tests.failed ? d.tests.failed + ' failed' : d.tests.passed + ' passed';
    if ((d.k === 'bash' || d.k === 'job') && d.code) return 'exit ' + d.code;
    if (d.k === 'job') return 'in the background';
    if (d.k === 'bash') return d.n ? plural(d.n, 'line') : 'no output';
    if (d.k === 'todos') return plural((d.items ?? []).length, 'to-do') + ' · ' + (d.items ?? []).filter((t) => t.done).length + ' done';
    if (d.k === 'websearch') return plural(d.sources?.length || d.count || 0, 'source');
    if (toolSays(d)) return '<span class="mono">' + esc(cut(plain(d.answer), 64)) + '</span>';
    if (d.k === 'answer') return d.answer ? 'You: ' + esc(cut(d.answer, 80)) : 'no answer kept';
    if (d.k === 'read' || d.k === 'same') return d.lines ? plural(d.lines, 'line') : '';
    if (d.k === 'search') return d.count ? many(d.count, 'match', 'matches') : 'none found';
    if (d.k === 'list') return d.count ? many(d.count, 'entry', 'entries') : '';
    if (d.k === 'check') return d.problems?.length ? esc(d.bad ?? plural(d.problems.length, 'problem') + (d.again ? ' left' : '')) + (d.sent ? '<small>sent back to fix</small>' : '') : esc(cut((d.ok ?? 'nothing broken').split(' · ')[0], 60)) + (d.where ? '<small>' + esc(d.where) + '</small>' : d.title === 'Layout check' ? '<small>1440 px, phone, dark</small>' : '');
    return '';
  }
  const under = (d) => failed(d) ? esc(cut(d.message || d.arg || 'failed', 260)) : d.k === 'check' && d.problems?.length ? d.problems.map(esc).join('<br>') + (d.more ? '<br>… ' + d.more + ' more' : '') : '';
  // a row; when it started, in its tip; a press opens what it holds
  function ccHtml(key, d, t0, name, arg, n) {
    const tip = [d.at && t0 ? mmss(d.at - t0) : '', d.ms != null ? dur(d.ms) : ''].filter(Boolean).join(' · ');
    const tone = toneOf(d), sub = under(d), right = rightOf(d) + (n > 1 && d.k === 'diff' ? ' <small>' + n + ' edits</small>' : n > 1 && failed(d) ? ' <small>×' + n + '</small>' : '');
    return '<div class="l7' + (tone ? ' ' + tone : '') + (opened.has(key) ? ' op' : '') + '" data-r7="' + esc(key) + '"' + (tip ? ' title="' + esc(tip) + '"' : '') + '><span class="b7">' + MARK[tone] + '</span><span class="nm">' + esc(name) + '</span><span class="ar' + (d.k === 'bash' || d.k === 'job' || d.k === 'diff' || LOOK.has(d.k) ? ' mono' : '') + '">' + esc(cut(arg, 220)) + '</span><span class="rs7">' + right + '</span><span class="du">' + (d.ms != null ? dur(d.ms) : '') + '</span></div>'
      + (sub ? '<div class="sub7"><span class="k">⎿</span><span class="v">' + sub + '</span></div>' : '')
      + (opened.has(key) ? '<div class="det7">' + detailHtml(d) + '</div>' : '');
  }
  // what the model said inside a part (a line the plan moved past): its words, plain
  function sayHtml(key, text) {
    const t = String(text ?? ''), long = t.length > 300;
    return '<div class="l7 say"' + (long ? ' data-r7="' + esc(key) + '"' : '') + '><span class="b7"></span><span class="sy">' + esc(long && !opened.has(key) ? cut(plain(t), 300) : t) + '</span></div>';
  }
  // reads, searches and lists in a row: "Read · 2 files, 1 pattern"; one alone names what it read
  function lookHtml(group, t0) {
    const [k0, d0] = group[0];
    if (group.length === 1) { const [nm, ar] = ccOf(d0); return [k0, ccHtml(k0, d0, t0, nm, ar, 1)]; }
    const n = (ks) => group.filter(([, d]) => ks.includes(d.k)).length, r = n(['read', 'same']), s = n(['search']), l = n(['list']);
    const name = r ? 'Read' : s ? 'Searched' : 'Listed';
    const words = [r ? plural(r, 'file') : '', s ? (r ? 'searched ' : '') + plural(s, 'pattern') : '', l ? (r || s ? 'listed ' : '') + plural(l, 'folder') : ''].filter(Boolean).join(', ');
    const key = 'g:' + k0, ms = group.reduce((x, [, d]) => x + (d.ms ?? 0), 0);
    const inner = opened.has(key) ? '<div class="grp7">' + group.map(([k, d]) => { const [nm, ar] = ccOf(d); return '<div class="gl7" data-r7="' + esc(k) + '"><span class="nm">' + esc(nm) + '</span> <span class="ar">' + esc(cut(ar, 200)) + '</span></div>' + (opened.has(k) ? '<div class="det7">' + detailHtml(d) + '</div>' : ''); }).join('') + '</div>' : '';
    const hits = group.reduce((x, [, d]) => x + (d.k === 'search' ? d.count ?? 0 : 0), 0), read = group.reduce((x, [, d]) => x + (d.k === 'read' || d.k === 'same' ? d.lines ?? 0 : 0), 0);
    const came = [s ? many(hits, 'match', 'matches') : '', read ? plural(read, 'line') : ''].filter(Boolean).join(' · ');
    return [key, '<div class="l7 grp' + (opened.has(key) ? ' op' : '') + '" data-r7="' + esc(key) + '"><span class="b7">•</span><span class="nm">' + name + '</span><span class="ar">' + esc(words) + '</span><span class="rs7">' + came + '</span><span class="du">' + (ms ? dur(ms) : '') + '</span></div>' + inner];
  }
  // the app's own lines for the model (dim notes, what it read for it) are not rows: the reply's box counts them
  const appLine = (d) => d.k === 'machine' || (d.k === 'note' && (d.tone ?? 'dim') === 'dim');
  // The step under way as a card (4 Dec 2026, the owner's pick "Inline card (Claude Code)", then "combine it at the chat
  // box"): its line says what it does and on what, and how long this step has taken; under it the words as the model
  // writes them: the thought, the answer, the change or file of a call (its old lines, then its new ones), a command. The
  // rest (tokens, speed, the first word, who answers, the context, the to-do) is the strip at the chat box (ui.html).
  // What streams grows with its text to TAIL_LINES whole lines, its newest at the bottom; a press on the line hides it.
  const GLYPHS = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢'];
  const TAIL_LINES = 10;
  // About how much a call that comes whole has written, at the last reply's speed; past the most this reply may write
  // (its room: 25 Nov 2026, "about 12.4k tokens so far" on hearth, whose steps write 3k at most) the time is the server's.
  function estOf(ls) {
    const secs = (now() - ls.since) / 1000, est = ls.k === 'whole' && ls.tps > 0 ? Math.round(secs * ls.tps) : null;
    return { est, slow: est != null && ls.room > 0 && est > ls.room };
  }
  function cardHtml(ls) {
    const [vb, tg] = ls.verb;
    // the request is open while nothing has come: a dot that beats beside the time, so a long read is not a frozen screen
    const beat = ls.k === 'read' || ls.k === 'wait' ? '<span class="hb7' + (ls.over ? ' slow' : '') + '" title="The request is open: the server has it"></span>' : '';
    const line = '<div class="l7 live" data-tail7="1" style="--c:' + fam(ls) + '"><span class="b7 ac">' + (STILL.matches ? '✻' : GLYPHS[Math.floor(now() / 120) % GLYPHS.length]) + '</span><span class="nm vb">' + esc(vb) + '…</span>' + (tg ? '<span class="ar">' + esc(cut(tg, 160)) + '</span>' : '') + '<span class="mt">' + beat + dur(now() - ls.since) + '</span></div>';
    const body = tailOpen ? bodyHtml(ls) : '';
    return '<div class="cd7">' + line + (body ? '<div class="bd7">' + body + '</div>' : '') + '</div>';
  }
  // what streams: its newest words, TAIL_LINES whole lines at most, starting at a whole word
  function tailHtml(d) {
    let t = d.k === 'said' || d.k === 'whole' ? String(d.text ?? '') : plain(d.text);
    if (t.length > 3200) { t = t.slice(-3200); t = '… ' + t.slice(t.search(/\s/) + 1); }
    return '<div class="tail7' + (d.k === 'said' || d.k === 'whole' ? ' w' : '') + '"><div>' + esc(t) + '<span class="caret7"></span></div></div>';
  }
  const codeRow = (mark, n, text, last) => '<div class="' + (mark === '+' ? 'add' : mark === '-' ? 'del' : '') + '"><span class="n">' + (n ?? '') + '</span><span class="t">' + esc(text) + (last ? '<span class="caret7"></span>' : '') + '</span></div>';
  // a call as it is written: an edit's old lines then its new ones, a file with its line numbers, a command
  function wordsHtml(w) {
    if (!w) return '';
    const rows = [];
    if (w.kind === 'edit') {
      for (const x of (w.old?.text ?? '').split('\n')) if (w.old) rows.push(['-', null, x]);
      for (const x of (w.new?.text ?? '').split('\n')) if (w.new) rows.push(['+', null, x]);
    } else if (w.kind === 'write' && w.text) {
      const ls = w.text.text.split('\n'), first = w.text.lines - ls.length + 1;
      ls.forEach((x, i) => rows.push(['+', first + i, x]));
    } else if (w.kind === 'command' && w.text) {
      return '<div class="code7"><div class="cmd7">' + esc(w.text.text.split('\n').slice(-TAIL_LINES).join('\n')) + '<span class="caret7"></span></div></div>';
    }
    if (!rows.length) return '';
    const shown = rows.slice(-TAIL_LINES);
    return '<div class="code7 diff' + (w.kind === 'edit' ? ' nonum' : '') + '">' + shown.map(([m, n, x], i) => codeRow(m, n, x, i === shown.length - 1)).join('') + '</div>';
  }
  function bodyHtml(ls) {
    if (ls.k === 'think' || ls.k === 'said') return tailHtml(ls);
    if (ls.k === 'whole') {
      const { est, slow } = estOf(ls);
      const said = est != null ? (slow ? 'slower than its last reply: the server is slow or busy (this step writes ' + ktok(ls.room) + ' tokens at most)' : 'about ' + ktok(est) + ' tokens so far, at its last reply’s ' + Math.round(ls.tps) + ' a second') : 'its size shows once it lands';
      return (ls.text ? tailHtml(ls) : '') + '<div class="est7">hearth sends a call <b>whole</b> once it is written: ' + esc(said) + '</div>';
    }
    if (ls.k === 'writing') return wordsHtml(ls.words);
    if (ls.k === 'read' || (ls.k === 'wait' && ls.verb[0] === 'Waiting in line')) return readBodyHtml(ls);
    if (ls.k === 'tool' && ls.cmd) return '<div class="code7"><div class="cmd7">' + esc(ls.cmd) + '</div></div>';
    return '';
  }
  // Under "Reading" and "Waiting in line": the steps to its first word (In line › Reading › Writing), why it reads more
  // than the step's new lines, where the time comes from, and past its usual time what you can do: Esc stops it, and on
  // hearth or a profile with a backup, "try another server" (bridge.mjs 'elsewhere', agent-model.mjs sendElsewhere).
  let liveL = null;
  function readBodyHtml(ls) {
    const L = liveL ?? {}, inLine = ls.k === 'wait';
    const stages = [(inLine || L.wasQueued) ? ['In line', inLine ? 'now' : 'done'] : null, ['Reading', inLine ? '' : 'now'], ['Writing', '']].filter(Boolean);
    const strip = '<div class="stg7">' + stages.map(([n, c]) => '<span class="' + c + '">' + (c === 'done' ? '✓ ' : '') + n + '</span>').join('<span class="sep">›</span>') + '</div>';
    const why = L.readWhy ? 'It reads more than the new lines: ' + L.readWhy + '.' : !inLine && L.readAll && L.readTok > 8000 ? 'The whole conversation: the first step on this server since it opened.' : '';
    const from = !inLine && ls.est != null && ls.saved ? 'Time from this server’s reading speed last session.' : !inLine && ls.est == null ? 'No reading speed known for this server yet: it shows after this reply.' : '';
    const lines = [why, from].filter(Boolean).map((t) => '<div class="est7">' + esc(t) + '</div>').join('');
    const usual = ls.est != null ? ', usually about ' + Math.max(1, Math.round(ls.est)) + ' s' : '';
    const warn = ls.over ? '<div class="warn7">⚠ Taking longer than usual: ' + esc(dur(now() - ls.since)) + esc(usual) + ' <span class="sep">·</span> <kbd>Esc</kbd> stops it'
      + (L.elsewhere ? ' <span class="sep">·</span> <button class="else7" data-else7="1">' + (L.elsewhere === 'backup' ? 'Send to the backup server' : 'Try another server') + '</button>' : '') + '</div>' : '';
    return strip + lines + warn;
  }
  window.tlLive = (L) => liveStepOf(L);
  window.tlEst = estOf;
  window.tlHelpers = helpersOf;
  // the rows of a part: the model's line when the plan renamed it, each step (opened, what it holds under it), a web
  // search's sources, the step under way
  function linesOf(p, t0, ls, turn) {
    const out = [];
    if (p.line) out.push([p.key + '#said', sayHtml(p.key + '#said', p.line)]);
    const ds = p.keys.map((k) => [k, S.steps[k]]).filter(([, d]) => d && !appLine(d));
    for (let i = 0; i < ds.length;) {
      const [k, d] = ds[i];
      if (d.k === 'said') { out.push([k, sayHtml(k, d.text)]); i++; continue; }
      if (looks(d)) { let j = i; while (j < ds.length && looks(ds[j][1])) j++; out.push(lookHtml(ds.slice(i, j), t0)); i = j; continue; }
      // the same file changed again and again, or the same failure: one row
      let j = i + 1;
      const same = (x) => (d.k === 'diff' && !failed(d) ? x.k === 'diff' && !failed(x) && !x.created && !d.created && x.path === d.path : failed(d) && failed(x) && x.label === d.label && (x.message || x.arg) === (d.message || d.arg));
      while (j < ds.length && same(ds[j][1])) j++;
      const run = ds.slice(i, j).map(([, x]) => x), [nm, ar] = ccOf(d);
      const sum = run.length > 1 && d.k === 'diff' ? { ...d, add: run.reduce((s, x) => s + x.add, 0), del: run.reduce((s, x) => s + x.del, 0), ms: run.reduce((s, x) => s + (x.ms ?? 0), 0), hunk: run.flatMap((x) => x.hunk ?? []) } : d;
      out.push([k, ccHtml(k, sum, t0, nm, ar, run.length)]);
      if (d.k === 'websearch') {
        const all = opened.has(k + '#src'), n = (d.sources ?? []).length, show = all ? n : Math.min(n, 4);
        for (const [x, s] of (d.sources ?? []).slice(0, show).entries()) out.push([k + '#' + x, '<a class="src7" href="' + esc(s.url) + '" target="_blank" rel="noopener"><span class="fav">' + esc((host(s.url)[0] ?? '?').toUpperCase()) + '</span><span class="host">' + esc(host(s.url)) + '</span><span class="st">' + esc(s.title || s.url) + '</span><span class="age">' + esc(s.age ?? '') + '</span></a>']);
        if (n > 4) out.push([k + '#more', '<div class="srcmore" data-r7="' + esc(k + '#src') + '">' + (all ? 'Show fewer' : '+ ' + plural(n - 4, 'more source')) + '</div>']);
      }
      i = j;
    }
    if (ls) out.push(['live', cardHtml(ls)]);
    return out;
  }

  // ---- a part ----
  // Its head is the model's line for it or the to-do the plan moved on to, two lines at most while it is folded, whole
  // when open; on the right what the part came to (files changed, tests, failures) and its steps. A press folds or opens
  // it. A reply's last three parts are open at first, the ones before folded (closedOf).
  const inlineCode = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>');
  function partHead(p, n, live, turn, closed) {
    const ds = p.keys.map((k) => S.steps[k]).filter((d) => d && !appLine(d)), acts = ds.filter(isCall);
    if (!p.title || (!p.said && !p.plan)) return '<div class="hd7 none"></div>';
    const text = closed ? p.title : p.full ?? p.title;
    const title = '<span class="cv">▶</span><span class="ti' + (p.plan ? ' plan' : '') + '">' + inlineCode(text) + '</span>';
    if (live) return '<div class="hd7" data-o7="' + esc(p.key) + '">' + title + '</div>';
    const files = {}; for (const d of acts) if (d.k === 'diff') { const f = files[base(d.path)] ??= { a: 0, r: 0 }; f.a += d.add; f.r += d.del; }
    const names = Object.keys(files), test = acts.filter((d) => d.tests).pop(), fails = acts.filter(failed).length;
    const sum = [names.length ? '<span class="ed"><span class="fn">' + esc(names.length === 1 ? names[0] : names.length + ' files') + '</span> <span class="add">+' + names.reduce((s, x) => s + files[x].a, 0) + '</span> <span class="del">−' + names.reduce((s, x) => s + files[x].r, 0) + '</span></span>' : '', test ? (test.tests.failed ? '<span class="bad">✗ ' + test.tests.failed + ' failed</span>' : '<span class="ok">✓ ' + test.tests.passed + ' passed</span>') : '', fails ? '<span class="bad">✗ ' + fails + '</span>' : '', acts.length ? '<span>' + plural(acts.length, 'step') + '</span>' : ''].filter(Boolean).join('<span class="sep">·</span>');
    return '<div class="hd7" data-o7="' + esc(p.key) + '">' + title + '<span class="oc">' + sum + '</span></div>';
  }
  // the to-dos under the spinner line, in two rows: what is done as a count, the one under way, the next two and how
  // many more
  function planOf(turn) {
    const last = turn.steps.filter((d) => d.k === 'todos').pop(), items = last?.items ?? [];
    if (!items.length) return '';
    const done = items.filter((t) => t.done).length, i = items.findIndex((t) => !t.done);
    if (i < 0) return '<div class="plan7"><div><span class="k">⎿</span><span class="done">☒ ' + plural(done, 'to-do') + ' done</span></div></div>';
    const next = items.slice(i + 1).filter((t) => !t.done), more = next.length - 2;
    return '<div class="plan7"><div><span class="k">⎿</span>' + (done ? '<span class="done">☒ ' + done + ' done</span><span class="sep">·</span>' : '') + '<span class="now">☐ ' + esc(cut(items[i].text, 80)) + '</span></div>'
      + (next.length ? '<div><span class="k"></span>' + next.slice(0, 2).map((t) => '<span>☐ ' + esc(cut(t.text, 48)) + '</span>').join('<span class="sep">·</span>') + (more > 0 ? '<span class="sep">· +' + more + ' more</span>' : '') + '</div>' : '') + '</div>';
  }

  // ---- kept elements ----
  const COPY = '<button class="cp7" data-copy7 title="Copy"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="2"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/></svg></button>';
  // Copy in the top corner of a code block, a command's output, a change and an opened thought, inside its box
  function addCopy(root) {
    for (const el of root.querySelectorAll('pre, .dt .out, .dt .diff, .dt .prose.md')) {
      if (el.parentElement?.classList.contains('cpw')) continue;
      const w = document.createElement('div'); w.className = 'cpw'; el.replaceWith(w); w.append(el); w.insertAdjacentHTML('beforeend', COPY);
    }
  }
  function write(el, html) { const h = hash(html); if (el.dataset.h !== h) { el.innerHTML = html; el.dataset.h = h; addCopy(el); } }
  const made = (cls, key, quiet) => { const el = document.createElement('div'); el.className = cls + (quiet ? '' : ' enter7'); el.dataset.k = key; return el; };
  function place(box, el, prev) { if ((prev ? prev.nextSibling : box.firstChild) !== el) box.insertBefore(el, prev ? prev.nextSibling : box.firstChild); return el; }
  function partInto(el, p, n, t0, live, turn, quiet, closed) {
    // a finished part that nothing changed in is left as it is
    const sig = live ? null : [p.key, p.keys.length, n, t0, closed, [...opened].join(','), p.keys.filter((k) => !S.steps[k]).length].join('|');
    if (sig && el.dataset.sig === sig) return;
    el.dataset.sig = sig ?? '';
    if (!el.firstChild) el.innerHTML = '<div class="hd7w"></div><div class="fold7"><div class="in7"><div class="tl7"></div><div class="live7"><div class="li7"></div></div></div></div>';
    el.classList.add('ch7');
    el.classList.toggle('live', Boolean(live));
    el.classList.toggle('shut', Boolean(closed));
    write(el.querySelector('.hd7w'), partHead(p, n, live, turn, closed));
    if (live) write(el.querySelector('.li7'), ''); // the to-do under way is the strip's, at the chat box (ui.html)
    const tl = el.querySelector('.tl7'), have = new Map([...tl.children].map((x) => [x.dataset.k, x]));
    let prev = null;
    for (const [k, html] of linesOf(p, t0, live, turn)) {
      const x = have.get(k) ?? made('s7', k, quiet);
      write(x, html);
      prev = place(tl, x, prev);
      have.delete(k);
    }
    for (const x of have.values()) x.remove();
  }
  // a message: an answer that pastes a whole file folds to its first lines; the end line counts tool calls
  function itemOf(v) {
    if (v.t === 'text') {
      const block = Math.max(0, ...[...String(v.text).matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1].split('\n').length));
      if (block >= 25) { const open = unfolded.has(v.key), n = String(v.text).split('\n').length; return '<div class="reply reply7' + (open ? ' open' : '') + '"><div class="rb">' + md(v.text) + '</div><button class="more7" data-fold7="' + esc(v.key) + '">' + (open ? 'Show less' : 'Show all · ' + plural(n, 'line')) + '</button></div>'; }
    }
    if (v.t === 'done' && v.calls != null) return itemHtml({ ...v, steps: 0 }, null, null).replace(/<\/div>$/, ' · ' + plural(v.calls, 'tool call') + '</div>');
    return itemHtml(v, null, null);
  }

  // ---- the conversation ----
  // A reply is one box (14 Dec 2026, the owner's pick "1 · Steps box, answer under it"): its bar (tool calls, time, Open
  // all · Close all), its parts, the app's checks and the model's words between them, and its foot (what it made, when it
  // was done, what it cost, the app's own lines as one count); the answer under the box, open, on the box's inner edge.
  // The elements stay flat in #items (each kept and only rewritten when it changed); the box is drawn by classes: bx on
  // every member, bx-top on the first and bx-end on the last. A reply still working keeps every word inside its box; the
  // last words go under it once it has ended.
  let drawnOnce = false;
  const appsOpen = new Set();
  // A reply's box folds to its bar and foot 3 s after it ended well (15 Dec 2026, the owner: "when its done writing and
  // all, close it after 3 seconds, so it doesnt stay open"). One that ended in an error or a stop stays open; so does one
  // with a part or a step opened by hand while it worked; a chat opened again shows its replies folded at once (they
  // ended long ago). Open all opens it for good; Close all folds it again.
  const FOLD_MS = 3000;
  const boxShut = new Set(), boxKept = new Set(), byHand = new Set();
  let foldTimer = null;
  const touchedBy = (t) => t.blocks.some((b) => b.part && (byHand.has(b.part.key) || [...byHand].some((h) => b.part.keys.some((k) => h === k || h.startsWith(k + '#')))));
  function foldOf(t) {
    const key = t.done?.key;
    if (!key || boxKept.has(key)) return false;
    if (boxShut.has(key)) return true;
    if ((t.done.reason && t.done.reason !== 'done') || touchedBy(t)) { boxKept.add(key); return false; }
    const left = FOLD_MS - (now() - (t.done.at || 0));
    if (left <= 0) { boxShut.add(key); return true; }
    clearTimeout(foldTimer);
    foldTimer = setTimeout(() => render(), left + 20);
    return false;
  }
  // a part folded: by a press, else the reply's parts before its last three are, until opened
  const closedOf = (key, older) => shut.has(key) || (older && !unshut.has(key));
  // A finished part rolls up by itself 10 s after the window first drew it finished (16 Dec 2026, the owner: "after each
  // row is built and written, close it after 10 seconds automatically, so it doesnt say open", then their pick "1 · Roll
  // up" in ~/Desktop/Fixes/agentic-coder step parts close after 10s/). Not one opened or folded by hand, nor one with a
  // step opened by hand; one under the pointer waits until the pointer leaves it. The part under way stays open.
  const PART_MS = 10000;
  const doneSeen = new Map();
  let partTimer = null, partAt = Infinity, hoverPart = null, heldByHover = null;
  function wakeIn(ms) {
    const at = now() + ms;
    if (partTimer && partAt <= at) return;
    clearTimeout(partTimer);
    partAt = at;
    partTimer = setTimeout(() => { partTimer = null; partAt = Infinity; render(); }, ms + 20);
  }
  const keptByHand = (p) => unshut.has(p.key) || byHand.has(p.key) || p.keys.some((k) => opened.has(k) || [...byHand].some((h) => h === k || h.startsWith(k + '#')));
  function dueOf(p) {
    if (keptByHand(p)) return false;
    if (!doneSeen.has(p.key)) doneSeen.set(p.key, now());
    const left = PART_MS - (now() - doneSeen.get(p.key));
    if (left > 0) { wakeIn(left); return false; }
    if (hoverPart === p.key) { heldByHover = p.key; return false; }
    return true;
  }
  document.addEventListener('pointerover', (e) => {
    const k = e.target.closest?.('#items > .ch7')?.dataset.k ?? null;
    if (k === hoverPart) return;
    hoverPart = k;
    if (heldByHover && heldByHover !== k) { heldByHover = null; render(); }
  });
  document.documentElement.addEventListener('pointerleave', () => { hoverPart = null; if (heldByHover) { heldByHover = null; render(); } });
  const footSecs = (s) => (typeof fmtSecs === 'function' ? fmtSecs(s) : dur(s * 1000));
  function footHtml(t) {
    const d = t.done, bits = [];
    if (t.made?.files?.length) bits.push('<span>Made</span>' + t.made.files.map((f) => '<span class="f">' + esc(f.name) + '</span>').join(''));
    if (d && d.reason && d.reason !== 'done') bits.push('<span class="warn">' + esc(d.text || 'Stopped (' + d.reason + ')') + (d.left ? ' · ' + plural(d.left, 'layout problem') + ' left' : '') + '</span>');
    if (d?.at) bits.push('<span>done ' + esc(clock(d.at)) + '</span>');
    if (d?.usd > 0) bits.push('<span>' + esc(money(d.usd)) + '</span>');
    if (d?.reread) bits.push('<span>' + esc(d.reread) + '</span>');
    if (t.apps.length) bits.push('<button class="lk8" data-apps7="' + t.i + '">' + plural(t.apps.length, 'app note') + (appsOpen.has(t.i) ? ' ▾' : ' ▸') + '</button>');
    return '<div class="bf7">' + bits.join('<span class="sep">·</span>') + '</div>'
      + (appsOpen.has(t.i) ? '<div class="apps7">' + t.apps.map((a) => '<div><span class="k">·</span><span>' + esc(a) + '</span></div>').join('') + '</div>' : '');
  }
  // list: the printed items; st: the state (its held part, the live state); box: #items
  function draw(list, st, box) {
    const working = st?.live?.phase === 'working';
    const held = working ? st.held : null;
    const blocks = [];
    for (const v of list) {
      if (v.t === 'taskend') continue;
      if (v.t === 'taskrun' && v.parts) { for (const p of v.parts) blocks.push({ part: p }); continue; }
      // a check or a thought after the reply's steps: a step of a part of its own, joined to the one before it
      if (v.t === 'step') {
        S.steps[v.key] ??= v.step;
        const last = blocks.at(-1);
        if (last?.part?.loose) { last.part.keys.push(v.key); continue; }
        blocks.push({ part: { key: 'p:' + v.key, title: '', said: false, keys: [v.key], loose: true } });
        continue;
      }
      blocks.push({ item: v });
    }
    let ls = null, hp = null;
    if (working) {
      ls = liveStepOf(st.live);
      liveL = st.live;
      hp = helpersOf(st.live);
      if (held?.t === 'live' && held.parts) { let live = false; for (const p of held.parts) { blocks.push({ part: p, live: Boolean(p.now) }); live ||= Boolean(p.now); } if (!live) blocks.push({ part: { key: 'p:live', title: held.line ?? '', said: Boolean(held.line), keys: [] }, live: true }); }
      else if (held) blocks.push({ old: true });
      else blocks.push({ part: { key: 'p:live', title: '', said: false, keys: [] }, live: true });
    }
    // the turns: each part numbered within its turn, its times from the turn's start, the turn's own counts
    let turn = null, lastUser = -1;
    blocks.forEach((b, i) => { if (b.item?.t === 'user') lastUser = i; });
    const turns = [];
    blocks.forEach((b, i) => {
      if (b.item?.t === 'user' || !turn) { turn = { n: 0, start: null, steps: [], think: 0, parts: 0, apps: [], i: turns.length, blocks: [] }; turns.push(turn); }
      b.turn = turn;
      turn.blocks.push(b);
      if (b.part) {
        b.n = ++turn.n; turn.parts++;
        for (const k of b.part.keys) { const d = S.steps[k]; if (!d) continue; turn.steps.push(d); if (appLine(d)) turn.apps.push(d.k === 'machine' ? 'Read ' + plural((d.notes ?? []).length, 'note') + ' for the model' + (d.design?.length ? ' and ' + plural(d.design.length, 'design card') : '') : d.text); if (d.k === 'think') turn.think += d.tokens ?? 0; turn.start ??= d.at ?? null; }
      }
      // a turn that ended started where its end line says (so its times read as they did while it worked)
      if (b.item?.t === 'done' && b.item.at > 0 && b.item.secs != null) { turn.start = b.item.at - b.item.secs * 1000; turn.secs = b.item.secs; }
      if (working && i > lastUser) turn.start = st.live.turnStart ?? turn.start;
    });
    // each turn: its box (when it has steps), what goes in it, and the answer under it
    const ordered = [];
    for (const t of turns) {
      const live = working && t.i === turns.length - 1;
      t.boxed = t.parts > 0 || t.blocks.some((b) => b.old);
      const texts = t.blocks.filter((b) => b.item?.t === 'text');
      const answer = t.boxed && !live ? texts.at(-1) : null;
      const older = t.blocks.filter((b) => b.part && !b.live).length - 3;
      let seen = 0;
      const inBox = [], after = [];
      for (const b of t.blocks) {
        if (b.part) { if (!b.live) b.older = seen++ < older; inBox.push(b); continue; }
        const v = b.item;
        if (!v) { inBox.push(b); continue; }
        if (v.t === 'user') { ordered.push(b); continue; }
        // a page's own card (host.js: hearth's Changes, Retry, an OK to give…) goes after the answer, never in the box
        if (v.t === 'slot') { after.push(b); continue; }
        if (!t.boxed) { after.push(b); continue; }
        if (v.t === 'done') { t.done = v; t.calls = v.calls; continue; }
        if (v.t === 'made') { t.made = v; continue; }
        if (v.t === 'note' && (v.tone ?? 'dim') === 'dim') { t.apps.push(v.text); continue; }
        if (b === answer) { after.push(b); continue; }
        inBox.push(b);
      }
      if (t.boxed) {
        const folded = !live && foldOf(t);
        ordered.push({ bar: t, inBox: true }, ...(folded ? [] : inBox.map((b) => ((b.inBox = true), b))));
        if (!live) ordered.push({ foot: t, inBox: true });
      }
      ordered.push(...after);
    }
    // the box's ends: the first and last of each run of members
    ordered.forEach((b, i) => { b.top = b.inBox && !ordered[i - 1]?.inBox; b.end = b.inBox && !ordered[i + 1]?.inBox; });
    const have = new Map([...box.children].map((el) => [el.dataset.k, el]));
    const fresh = !drawnOnce || ordered.filter((b) => !have.has(b.part ? b.part.key : b.item ? 'i:' + b.item.key : 'old')).length > 6;
    drawnOnce = true;
    let prev = null;
    for (const b of ordered) {
      let el;
      if (b.part) {
        const key = b.part.key;
        el = have.get(key);
        // the part under way keeps its box when its first step comes and its key becomes that step's
        if (!el && b.live) el = have.get('p:live') ?? [...have.values()].find((x) => x.classList.contains('live'));
        el ??= made('', key, fresh);
        have.delete(el.dataset.k);
        el.dataset.k = key;
        partInto(el, b.part, b.n, b.turn.start, b.live ? ls : null, b.turn, fresh, !b.live && (closedOf(key, b.older) || dueOf(b.part)));
      } else if (b.bar) {
        const key = 'th:' + b.bar.i, t = b.bar, calls = t.calls ?? t.steps.filter(isCall).length;
        const secs = t.secs != null ? t.secs : t.start ? (now() - t.start) / 1000 : null;
        el = have.get(key) ?? made('th8w', key, fresh);
        have.delete(key);
        el.dataset.turn = t.done?.key ?? '';
        // the reply under way: its helpers' steps too, while they work (its own count takes a helper in once it has ended)
        const helping = hp && t.i === turns.length - 1 ? '<span>·</span><span>' + plural(hp.steps, 'helper step') + '</span>' : '';
        write(el, '<div class="th8"><span><b>' + calls + '</b> tool call' + (calls === 1 ? '' : 's') + '</span>' + helping + (secs != null ? '<span>·</span><span class="v">' + (t.secs != null ? footSecs(secs) : mmss(secs * 1000)) + '</span>' : '') + '<span class="sp"></span><button class="lk8" data-all7="open">Open all</button><span>·</span><button class="lk8" data-all7="close">Close all</button></div>');
      } else if (b.foot) {
        const key = 'bf:' + b.foot.i;
        el = have.get(key) ?? made('bf7w', key, fresh);
        have.delete(key);
        write(el, footHtml(b.foot));
      } else if (b.item) {
        const key = 'i:' + b.item.key;
        el = have.get(key) ?? made('it7', key, fresh);
        have.delete(key);
        write(el, itemOf(b.item));
      } else {
        el = have.get('old') ?? made('it7', 'old', true);
        have.delete('old');
        write(el, liveHtml(st.live, held));
      }
      el.classList.toggle('bx', Boolean(b.inBox));
      el.classList.toggle('bx-top', Boolean(b.top));
      el.classList.toggle('bx-end', Boolean(b.end));
      prev = place(box, el, prev);
    }
    for (const el of have.values()) el.remove();
  }
  window.tlDraw = draw;

  // While it works the times move: the conversation is drawn again five times a second (only what changed is written).
  setInterval(() => {
    if (S.last?.live?.phase !== 'working' || typeof frame === 'undefined' || frame !== 'main') return;
    const c = document.getElementById('convo');
    // the same anchoring as render (ui.html): a part rolling up here must not move what the reader is looking at
    const follow = atEnd(c);
    const anch = follow || S.jumpNext ? null : anchorOf(c);
    draw(S.order.map((k) => S.items[k]).filter(Boolean), S.last, document.getElementById('items'));
    if (S.jumpNext || follow) { S.jumpNext = false; c.scrollTop = c.scrollHeight; }
    else if (anch) restoreAnchor(c, anch);
  }, 200);

  // A press opens a step, folds a part, opens a long answer, shows or hides what streams (on the press: the part under
  // way is drawn again five times a second); a click copies.
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('[data-else7]')) { e.preventDefault(); if (typeof send === 'function') send({ t: 'act', do: 'elsewhere' }); return; }
    const el = e.target.closest('[data-r7],[data-o7],[data-fold7],[data-tail7],[data-apps7],[data-all7]');
    if (!el) return;
    if (el.dataset.all7) {
      const turn = el.closest('[data-turn]')?.dataset.turn, open = el.dataset.all7 === 'open';
      if (turn) { if (open) { boxShut.delete(turn); boxKept.add(turn); } else { boxKept.delete(turn); boxShut.add(turn); } }
      if (turn && !open) { render(); return; }
      if (turn) render();
      allRows(el.isConnected ? el : document.querySelector('[data-turn="' + CSS.escape(turn) + '"] [data-all7="open"]') ?? el, open);
      return;
    }
    if (el.dataset.r7 || el.dataset.o7) byHand.add(el.dataset.r7 || el.dataset.o7);
    if (el.dataset.r7) { const k = el.dataset.r7; opened.has(k) ? opened.delete(k) : opened.add(k); }
    else if (el.dataset.o7) { const k = el.dataset.o7; if (el.closest('.ch7')?.classList.contains('shut')) { shut.delete(k); unshut.add(k); } else { shut.add(k); unshut.delete(k); } }
    else if (el.dataset.fold7) { const k = el.dataset.fold7; unfolded.has(k) ? unfolded.delete(k) : unfolded.add(k); }
    else if (el.dataset.apps7) { const i = Number(el.dataset.apps7); appsOpen.has(i) ? appsOpen.delete(i) : appsOpen.add(i); }
    else if (el.dataset.tail7) { tailOpen = !tailOpen; try { localStorage.setItem('think-open', tailOpen ? '1' : '0'); } catch {} }
    render();
  });
  // Open all or Close all: every line of that reply's steps (its parts, up to the next reply), groups and their lines too:
  // a group opened shows lines of its own, so it is gone over again until nothing new opens.
  function allRows(btn, open) {
    const bar = btn.closest('[data-k]');
    const keysUnder = () => { const ks = [], parts = []; for (let el = bar?.nextElementSibling; el && !el.dataset.k?.startsWith('th:') && !el.querySelector('.you'); el = el.nextElementSibling) { for (const r of el.querySelectorAll('[data-r7]')) if (!r.dataset.r7.endsWith('#src')) ks.push(r.dataset.r7); for (const h of el.querySelectorAll('[data-o7]')) parts.push(h.dataset.o7); } return { ks, parts }; };
    for (let round = 0; round < 3; round++) {
      const { ks, parts } = keysUnder();
      const before = opened.size;
      for (const k of ks) open ? opened.add(k) : opened.delete(k);
      for (const k of parts) if (open) { shut.delete(k); unshut.add(k); } else { shut.add(k); unshut.delete(k); }
      // the bar stays where it was pressed (14 Dec 2026): a conversation at its end followed the new rows down, and the
      // Open all just pressed went out of sight with Close all beside it
      const c = document.getElementById('convo'), y0 = bar?.getBoundingClientRect().top;
      render();
      if (c && bar?.isConnected && y0 != null) c.scrollTop += bar.getBoundingClientRect().top - y0;
      if (!open || opened.size === before) break;
    }
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy7]');
    if (!b) return;
    const host = b.parentElement, el = host.firstElementChild;
    const text = el.matches('.diff') ? [...el.children].map((r) => (r.classList.contains('add') ? '+' : r.classList.contains('del') ? '-' : ' ') + (r.querySelector('.t')?.textContent ?? '')).join('\n') : String(el.innerText ?? el.textContent).replace(/\n{3,}/g, '\n\n').trim();
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px;opacity:0'; document.body.append(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch {} ta.remove();
    }
    b.classList.toggle('done', ok); b.classList.toggle('fail', !ok);
    clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove('done', 'fail'), 1600);
  });
})();
