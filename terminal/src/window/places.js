// The window's places (11 Dec 2026, the owner's picks: one rail + tabs on top, the ~10 separate pages inside the window,
// the Agents board, Review changes, the Git / Gitea panel and ⌘K; the design they called "perfect" is
// ~/Desktop/designs/2026-12-11/agentic-coder-window-redesign/). The rail is the one place for every part of the app; the
// conversation tabs stay on top, over the chat and over each place; a click on a tab is the chat again. What each place
// reads and does is the window server's (places.mjs, under /places/ with the window's key). Put into ui.html after its own
// script (server.mjs), so it uses its names: S, T, send, run, keys, esc, svg, toast, goTab, newTab, newWindow …
(() => {
  const $ = (id) => document.getElementById(id);
  const PL = window.PL = { view: 'chat', folded: false, shut: new Set(), made: new Map(), agents: null, filter: 'all', review: null, file: null, git: null, timer: null, pal: null, commands: null, count: null, files: [] };
  try { PL.folded = localStorage.getItem('rail-folded') === '1'; PL.shut = new Set(JSON.parse(localStorage.getItem('rail-shut') || '[]')); } catch {}
  const at = (path, more = '') => path + '?t=' + encodeURIComponent(T || '') + more;
  const getJ = (path, more) => fetch(at(path, more)).then((r) => r.json());
  const postJ = (path, body) => fetch(at(path), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const kfmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n || 0));
  const span = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : Math.floor(s / 3600) + 'h ' + Math.round((s % 3600) / 60) + 'm'; };
  const agoMs = (t) => (t ? ago(new Date(t).toISOString()) : '');

  // ---- the rail ----------------------------------------------------------------------------------------------------
  const IC = {
    chat: svg('<path d="M3 4h10v7H7l-3 2.5V11H3z"/>'), side: svg('<rect x="2.5" y="3" width="11" height="10" rx="2"/><path d="M6.5 3v10"/>'),
    agents: svg('<rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1"/><rect x="9" y="9" width="4.5" height="4.5" rx="1"/>'),
    review: svg('<path d="M4 2.5h5l3 3v8H4z"/><path d="M6 8h4M8 6v4"/>'), git: svg('<circle cx="5" cy="4" r="1.5"/><circle cx="5" cy="12" r="1.5"/><circle cx="11" cy="7" r="1.5"/><path d="M5 5.5v5M11 8.5c0 2-6 1-6 2"/>'),
    loop: svg('<path d="M12.5 7A4.5 4.5 0 0 0 4 5.2M3.5 9A4.5 4.5 0 0 0 12 10.8"/><path d="M4 2.8v2.6h2.6M12 13.2v-2.6H9.4"/>'), mem: svg('<path d="M4.5 2.5h7v11L8 11l-3.5 2.5z"/>'),
    conn: svg('<path d="M3 6h9.5l-2.5-2.5M13 10H3.5L6 12.5"/>'), prof: svg('<circle cx="8" cy="5.5" r="2.5"/><path d="M3.5 13.5c.8-2.5 2.5-3.5 4.5-3.5s3.7 1 4.5 3.5"/>'),
    ins: svg('<path d="M4 3h8M4 6.5h8M4 10h5M4 13.5h6"/>'), harn: svg('<path d="M8 2.5v3M8 10.5v3M2.5 8h3M10.5 8h3"/><circle cx="8" cy="8" r="2.5"/>'), remote: svg('<circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c1.8 1.8 1.8 9.2 0 11M8 2.5c-1.8 1.8-1.8 9.2 0 11"/>'),
    arena: svg('<path d="M3 13l4-4M9 3l4 4-6 6-4-4z"/>'), flow: svg('<circle cx="4" cy="4" r="1.5"/><circle cx="12" cy="12" r="1.5"/><path d="M5.5 4H10a2 2 0 0 1 2 2v4.5"/>'), build: svg('<path d="M3 13h10M5 13V7l3-3 3 3v6"/>'),
    bonsai: svg('<path d="M8 14V8M8 8c-3 0-4.5-2-4.5-4C6 4 8 5.5 8 8zM8 9.5c2.5 0 4-1.5 4-3.5-2.5 0-4 1.5-4 3.5z"/>'), docs: svg('<path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3M6 9h4M6 11.5h3"/>'),
    cmd: svg('<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M2.5 8h11M8 2.5v11"/>'),
    map: svg('<circle cx="4" cy="4.5" r="1.5"/><circle cx="12" cy="4" r="1.5"/><circle cx="8" cy="12" r="1.5"/><circle cx="12.5" cy="11" r="1"/><path d="M5.4 5l1.9 5.6M10.5 4.2l-4.9.3M9.4 11.6l2.1-.4M8.8 10.7l2.6-5.3"/>'),
    gear: I.gear, help: I.help, plus: I.plus, caret: svg('<path d="M5 6.5l3 3 3-3"/>', 12), ext: svg('<path d="M9.5 3H13v3.5M13 3L7.5 8.5M11 9.5V13H3V5h3.5"/>', 13),
  };
  const PAGES = {
    memory: ['Memory', 'what Agentic Coder remembers about you and this project'], profiles: ['Profiles', 'which server and model each AI, task type and skill uses'],
    instructions: ['Instructions', 'AGENTS.md, TOOLS.md, SKILLS.md and the remote set'], harness: ['Harness', 'one harness, every model beside the others'],
    remote: ['Remote models', 'the models on the services you connect to'], arena: ['Arena', 'run a test on one model, or battle two; the test record'],
    flow: ['Flow', 'how a request moves through Agentic Coder'], map: ['Map', 'every file of this folder as a flow chart, a graph and notes: what each does, what it links to'], builder: ['Test builder', 'make your own tests: easy, medium, hard'],
    bonsai: ['Bonsai', 'Bonsai on this Mac, live'], help: ['Help', 'every command, key and setting'], hub: ['All docs', 'every page about Agentic Coder: reports, diagrams, tests'],
    command: ['Command Center', 'Set up and Lab on one page: every service, profile and test page, and how each is standing'],
  };
  // Each place: id (a view of the window: chat, agents, review, git, p:<page>), act (ui.html's own: side, fold) or run
  // (a slash command the conversation draws: Loops, Connections, Settings).
  const RAIL = [
    { sec: 'Work', key: 'work' },
    { id: 'chat', ic: 'chat', tx: 'Chat', why: 'The conversation in the tab shown' },
    { act: 'side', ic: 'side', tx: 'Past chats', why: 'The conversations saved in this folder, the files changed and the to-do' },
    { id: 'agents', ic: 'agents', tx: 'Agents', why: 'Every conversation in this window and every loop on this Mac', badge: 'agents' },
    { id: 'review', ic: 'review', tx: 'Review', why: 'What is not committed yet, change by change: keep or undo each', badge: 'review' },
    { id: 'git', ic: 'git', tx: 'Branch & PRs', why: 'The branch, its pull requests and their checks, the commits', badge: 'git' },
    { sec: 'Code', key: 'code' }, { codeat: true },
    { id: 'p:map', ic: 'map', tx: 'Map' },
    { sec: 'Automate', key: 'auto' },
    { run: '/loop', ic: 'loop', tx: 'Loops', why: 'The loops of this conversation: the board and the Library', badge: 'loops' },
    { id: 'p:memory', ic: 'mem', tx: 'Memory' },
    { id: 'p:command', ic: 'cmd', tx: 'Command Center', why: 'Set up and Lab: every service, profile and test page in one place', badge: 'command' },
  ];
  // Set up and Lab moved into the Command Center (12 Dec 2026, the owner's pick: docs/design rounds/
  // agentic-coder-command-center-design-2026-12-12.html). Each is still a place: a card there opens it, and ⌘K finds it.
  const MOVED = [
    { run: '/connections', ic: 'conn', tx: 'Connections', why: 'Every service, key and tool, and how each is' },
    { id: 'p:profiles', ic: 'prof', tx: 'Profiles' }, { id: 'p:instructions', ic: 'ins', tx: 'Instructions' }, { id: 'p:harness', ic: 'harn', tx: 'Harness' }, { id: 'p:remote', ic: 'remote', tx: 'Remote models' },
    { id: 'p:arena', ic: 'arena', tx: 'Arena' }, { id: 'p:flow', ic: 'flow', tx: 'Flow' }, { id: 'p:builder', ic: 'build', tx: 'Test builder' }, { id: 'p:bonsai', ic: 'bonsai', tx: 'Bonsai' }, { id: 'p:hub', ic: 'docs', tx: 'All docs' },
  ];
  const END = [{ run: '/settings', ic: 'gear', tx: 'Settings', why: 'The app’s switches' }, { id: 'p:help', ic: 'help', tx: 'Help' }, { act: 'fold', ic: 'side', tx: 'Fold the rail', k: '⌘B', why: 'Icons only (⌘B)' }];
  const nameOf = (r) => r.tx;
  const whyOf = (r) => r.why || (r.id?.startsWith('p:') ? PAGES[r.id.slice(2)][0] + ': ' + PAGES[r.id.slice(2)][1] : r.tx);
  function itemHtml(r, sec) {
    const attr = r.id ? 'data-place="' + r.id + '"' : r.act ? 'data-act="' + r.act + '"' : 'data-run="' + r.run + '"';
    return '<button class="it" ' + attr + (sec ? ' data-sec="' + sec + '"' : '') + ' title="' + esc(whyOf(r)) + '">' + IC[r.ic] + '<span class="tx">' + esc(nameOf(r)) + '</span>'
      + (r.badge ? '<span class="badge none" data-badge="' + r.badge + '"></span><i class="bdot none" data-bdot="' + r.badge + '"></i>' : '') + (r.k ? '<span class="k">' + r.k + '</span>' : '') + '</button>';
  }
  function drawRail() {
    let sec = null, h = '<button class="new" data-act="newtab" title="Another conversation in this window, in a tab (⌘T)">' + IC.plus + '<span class="tx">New chat</span><span class="k">⌘T</span></button>';
    for (const r of RAIL) {
      if (r.sec) { sec = r.key; h += '<button class="sec" data-shut="' + r.key + '" title="Fold or open ' + esc(r.sec) + '"><span class="tx">' + esc(r.sec) + '</span>' + IC.caret + '</button>'; continue; }
      if (r.codeat) { h += '<div class="codeat" data-sec="code"></div>'; continue; }
      h += itemHtml(r, sec);
    }
    h += '<div class="grow"></div><div class="rend">' + END.map((r) => itemHtml(r, null)).join('')
      + '<button class="who" data-act="folder" title="This window’s folder: show it in Finder, or open another"><span class="dot" id="raildot"></span><span class="wt"><b id="railfolder"></b><small id="railmodel"></small></span></button></div>';
    rail.innerHTML = h;
    for (const k of PL.shut) rail.classList.add('shut-' + k);
    markRail();
  }
  // One "where am I" for the rail and the Code panes (14 Dec 2026, the owner: "when i click a page, the chat page in the
  // sidebar menu glitches and i have to click it twice to close it"). The Code panes are the workbench's, with a view of
  // their own: Files opened over a page left the page in front and two rows lit, and Chat then closed the page but not
  // Files, so a second press of Chat did nothing. Now one row is lit: a Code pane open is the place (Chat is lit only with
  // none), a press of Chat or a page closes the pane, and a pane opened over a page brings the chat back beside it.
  // The bottom panels (Problems, Terminal) count as a Code pane too: they were lit beside Chat the same way.
  const codeOpen = () => { const s = window.WB?.state?.(); return Boolean(s?.view || s?.panel); };
  const codeClose = () => { const s = window.WB?.state?.(); if (s?.view) window.WB.setView(null); if (s?.panel) window.WB.togglePanel(s.panel); };
  function markRail() {
    const pane = codeOpen();
    for (const b of rail.querySelectorAll('[data-place]')) b.classList.toggle('on', b.dataset.place === PL.view && !(pane && b.dataset.place === 'chat'));
    for (const b of rail.querySelectorAll('[data-shut]')) b.classList.toggle('shut', PL.shut.has(b.dataset.shut));
  }
  // Icons only: folded with ⌘B (kept), on a window under 1000 px, and beside a file open in the editor.
  function railFit() {
    const slim = PL.folded || innerWidth < 1000 || $('wbrow')?.classList.contains('ed');
    if (rail.classList.contains('slim') !== slim) rail.classList.toggle('slim', slim);
    const f = rail.querySelector('[data-act="fold"] .tx'); if (f) f.textContent = PL.folded ? 'Open the rail' : 'Fold the rail';
  }
  function railFold() { rail.classList.add('anim'); clearTimeout(PL.animT); PL.animT = setTimeout(() => rail.classList.remove('anim'), 260); PL.folded = !PL.folded; try { localStorage.setItem('rail-folded', PL.folded ? '1' : '0'); } catch {} railFit(); setTimeout(() => { fit(); fitBar(); fitModes(); }, 220); }
  function railWho() {
    const f = $('railfolder'), m = $('railmodel'); if (!f) return;
    const folder = S.folder || '';
    if (f.textContent !== folder) f.textContent = folder;
    const words = S.last ? connectedName(S.last) + ' · ' + modelNow(S.last).words : S.gone ? 'quit' : 'starting…';
    if (m.textContent !== words) m.textContent = words;
  }
  // The badges: Agents (how many work, amber when one waits on you), Review (files not committed), Git (behind, or a
  // pull request's checks red), Loops (this conversation's).
  let badgeWas = '';
  function railBadges() {
    const working = S.tabs.filter((t) => t.state === 'work').length, asks = S.tabs.filter((t) => t.state === 'asks' || t.alert === 'needs').length;
    const g = PL.git, red = g?.prs?.some((p) => p.checks === 'bad') || g?.checks?.some((c) => c.state === 'bad');
    const loops = Number(String(S.last?.loopsBadge ?? '').match(/\d+/)?.[0] || 0) || (S.last?.loopsBadge ? 1 : 0);
    const b = { agents: [asks || working || '', asks ? 'amber' : 'blue'], review: [PL.count || '', ''], git: [red ? '!' : g?.behind ? '↓' + g.behind : '', red ? 'red' : 'amber'], loops: [loops || '', 'blue'], command: [PL.cmdWarn || '', 'amber'] };
    const key = JSON.stringify(b);
    if (key === badgeWas) return;
    badgeWas = key;
    for (const [k, [n, cls]] of Object.entries(b)) {
      const el = rail.querySelector('[data-badge="' + k + '"]'), dot = rail.querySelector('[data-bdot="' + k + '"]');
      if (el) { el.textContent = String(n); el.className = 'badge ' + cls + (n === '' ? ' none' : ''); }
      if (dot) dot.className = 'bdot ' + cls + (n === '' ? ' none' : '');
    }
  }
  // Review's count, cheap (git status), when files change (the workbench's watcher) and once at the start.
  let countTimer = null;
  function recount(wait = 2500) { clearTimeout(countTimer); countTimer = setTimeout(() => getJ('/places/review', '&count=1').then((r) => { PL.count = r?.files ?? null; railBadges(); }).catch(() => {}), wait); }
  window.placesFs = () => { recount(); if (PL.view === 'review') { clearTimeout(PL.reTimer); PL.reTimer = setTimeout(loadReview, 700); } };

  // ---- the places ---------------------------------------------------------------------------------------------------
  const pview = $('pview');
  function viewEl(id) {
    let el = PL.made.get(id);
    if (!el) { el = document.createElement('div'); el.className = 'pv'; el.dataset.view = id; pview.append(el); PL.made.set(id, el); }
    return el;
  }
  function placeGo(id, keepPane) {
    if (!id) return;
    if (PL.pal) palClose();
    if (!keepPane && codeOpen()) codeClose();
    const was = PL.view;
    PL.view = id;
    markRail();
    clearInterval(PL.timer); PL.timer = null;
    if (id === 'chat') { pview.hidden = true; return; }
    pview.hidden = false;
    for (const [k, el] of PL.made) el.hidden = k !== id;
    const el = viewEl(id);
    el.hidden = false;
    if (id === 'agents') { if (!el.firstChild) el.innerHTML = agentsFrame(); loadAgents(); PL.timer = setInterval(() => { if (!document.hidden) loadAgents(); }, 1000); }
    else if (id === 'review') { if (!el.firstChild) el.innerHTML = '<div class="pane-h"><h2>Review changes</h2><span class="sub" id="rvsub">Reading the repo…</span></div>'; loadReview(); }
    else if (id === 'git') { if (!el.firstChild) el.innerHTML = '<div class="pane-h"><h2>Git</h2><span class="sub">Reading the repo…</span></div>'; loadGit(was === id); }
    else if (id.startsWith('p:')) openPage(id.slice(2), el);
  }

  // ---- a page of the hub, inside the window -------------------------------------------------------------------------
  function openPage(name, el) {
    const [title, sub] = PAGES[name] ?? [name, ''];
    if (el.querySelector('iframe')) return;
    el.innerHTML = '<div class="pane-h"><h2>' + esc(title) + '</h2><span class="sub">' + esc(sub) + '</span><span class="sp"></span><button class="btn sm" data-preload="' + name + '" title="Load it again">Reload</button><button class="btn sm" data-popen="' + name + '" title="Open it in the browser">' + IC.ext + 'Browser</button></div><div class="pframe-wrap"><div class="pnote">Opening ' + esc(title) + '…</div></div>';
    getJ('/places/page', '&name=' + name).then((r) => {
      const wrap = el.querySelector('.pframe-wrap');
      if (!r?.ok) { wrap.innerHTML = '<div class="pnote">' + esc(r?.why || 'It could not open.') + '</div>'; return; }
      const f = document.createElement('iframe'); f.title = title; f.src = r.url; f.className = 'pframe-page';
      f.onload = () => wrap.querySelector('.pnote')?.remove();
      wrap.append(f);
    }).catch(() => { el.querySelector('.pframe-wrap').innerHTML = '<div class="pnote">The hub did not answer.</div>'; });
  }

  // ---- Agents -------------------------------------------------------------------------------------------------------
  // "Design 3 · Lanes+" (15 Dec 2026, the owner's pick, docs/design rounds/agentic-coder-agents-lanes-2026-12-15.html): a
  // band of the whole window's numbers, four lanes (Needs you · Working · Done · Asleep) with a count and their own numbers,
  // a card each with its context ring, its to-do steps, its speeds, tokens · speed · tools · files and its question or
  // error on the card; a click shows it whole in the side panel (its steps and their time, its files).
  const LANES = [['needs', 'Needs you', '#ffaf5f'], ['work', 'Working', '#5fafff'], ['done', 'Done', '#4fb59a'], ['asleep', 'Asleep', '#8a8a8f']];
  const COL = { needs: '#ffaf5f', error: '#ff6b6b', work: '#5fafff', done: '#4fb59a', idle: '#8a8a8f', asleep: '#8a8a8f' };
  function agentsFrame() {
    return '<div class="pane-h"><h2>Agents</h2><span class="sub" id="agsub">every conversation in this window and every loop on this Mac</span><span class="sp"></span><div class="seg2" id="agseg">'
      + [['all', 'All'], ['needs', 'Needs you'], ['work', 'Working'], ['done', 'Done'], ['asleep', 'Asleep']].map(([k, w]) => '<button data-agf="' + k + '"' + (PL.filter === k ? ' class="on"' : '') + '>' + w + '</button>').join('') + '</div></div>'
      + '<div class="agband" id="agtot"></div><div class="agwrap"><div class="aglanes" id="agboard"></div><aside class="agside" id="agside"></aside></div>';
  }
  const tabKind = (t) => (t.state === 'asks' || t.alert === 'needs' ? 'needs' : t.state === 'work' ? 'work' : t.state === 'asleep' ? 'asleep' : t.state === 'gone' || t.alert === 'error' ? 'error' : t.alert === 'done' ? 'done' : 'idle');
  const laneOf = (k) => (k === 'error' ? 'needs' : k === 'idle' ? 'done' : k);
  const pctOf = (t) => (t.ctx?.ctx && t.ctx.ctxUsed != null ? Math.max(0, Math.min(100, Math.round((t.ctx.ctxUsed / t.ctx.ctx) * 100))) : null);
  function agRing(p, c, sz = 34, sw = 3.5) {
    const r = sz / 2 - sw, C = 2 * Math.PI * r, v = p ?? 0;
    return '<span class="agring" style="width:' + sz + 'px;height:' + sz + 'px"><svg width="' + sz + '" height="' + sz + '"><circle cx="' + sz / 2 + '" cy="' + sz / 2 + '" r="' + r + '" fill="none" stroke="rgba(255,255,255,.09)" stroke-width="' + sw + '"/>'
      + (v ? '<circle cx="' + sz / 2 + '" cy="' + sz / 2 + '" r="' + r + '" fill="none" stroke="' + (v >= 85 ? '#ff6b6b' : v >= 70 ? '#ffaf5f' : c) + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + (C * v / 100).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 ' + sz / 2 + ' ' + sz / 2 + ')"/>' : '')
      + '</svg><b>' + (p == null ? '—' : p + '%') + '</b></span>';
  }
  function agSpark(v, c, w = 200, h = 24) {
    if (!v || v.length < 2) return '';
    const m = Math.max(...v, 1), pts = v.map((y, i) => (i * w / (v.length - 1)).toFixed(1) + ',' + (h - 2 - (y / m) * (h - 4)).toFixed(1)).join(' ');
    return '<svg class="agsp" width="100%" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none"><polygon points="0,' + h + ' ' + pts + ' ' + w + ',' + h + '" fill="' + c + '" opacity=".12"/><polyline points="' + pts + '" fill="none" stroke="' + c + '" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>';
  }
  const tabDoing = (t, k) => (t.asks ? t.asks : t.running ? 'Running ' + t.running : t.writing ? 'Writing ' + t.writing : k === 'work' ? (t.verb || 'Working') + (t.task ? ' · ' + t.task : '') : k === 'asleep' ? 'Asleep: its app ended to give its memory back; a click wakes it' : k === 'error' ? t.why || 'Stopped' : t.last ? (k === 'done' ? 'Done · ' : '') + t.last : 'Waiting for your message');
  const tabWhere = (t) => (t.served?.model ? shownModel(t.served.model) : shownModel(t.model) || '—') + (t.served?.door ? ' · ' + doorName(t.served.door) : '');
  function tabActs(t, k, side) {
    const b = (cls, attr, w) => '<button class="btn sm' + (cls ? ' ' + cls : '') + '" ' + attr + '="' + t.id + '">' + w + '</button>';
    return (k === 'needs' ? b('pri', 'data-ago', 'Answer') : k === 'asleep' ? b('pri', 'data-ago', 'Wake') : k === 'error' ? b('bad', 'data-ago', 'Open') : b('', 'data-ago', 'Open'))
      + (k === 'work' ? b('', 'data-astop', 'Stop') : '') + (t.canSleep && (side || k !== 'work') ? '<button class="btn sm" data-asleep="' + t.id + '" title="End its app now to give its memory back; its tab stays">Sleep</button>' : '');
  }
  function tabCard(t, now, i) {
    const k = tabKind(t), c = COL[k], p = pctOf(t), todo = t.todo, f = t.files ?? { n: 0 };
    const time = k === 'work' && t.turnStart ? span(now - t.turnStart) : k === 'asleep' ? 'zz ' + agoMs(t.since) : agoMs(t.since) || '—';
    const doing = tabDoing(t, k);
    const body = k === 'needs' ? '<div class="agq">' + esc(doing) + '</div>' : k === 'error' ? '<div class="agq bad">' + esc(doing) + '</div>' : '<div class="agw" title="' + esc(doing) + '">' + esc(doing) + '</div>';
    const steps = todo ? '<div class="agst" style="--lc:' + c + '">' + Array.from({ length: Math.min(todo.total, 24) }, (_, j) => '<i class="' + (j < todo.done ? 'd' : j === todo.done && k === 'work' ? 'n' : '') + '"></i>').join('') + '</div><div class="agstl"><span>step ' + Math.min(todo.done + (k === 'work' ? 1 : 0), todo.total) + ' of ' + todo.total + '</span><span>' + esc(todo.now || '') + '</span></div>' : '';
    return '<div class="agc' + (PL.agSel === t.id ? ' sel' : '') + '" data-agsel="' + t.id + '"><div class="agtop">' + agRing(p, c) + '<div class="tt"><div class="t">' + esc(t.title) + '</div><div class="s">' + (t.id === PL.agents?.active ? 'shown' : 'tab ' + (i + 1)) + ' · ' + esc(tabWhere(t)) + '</div></div></div>'
      + body + steps + (k === 'work' ? agSpark(t.speeds, c) : '')
      + '<div class="agch"><div><b>' + (t.tokens ? kfmt(t.tokens) : '—') + '</b>tokens</div><div><b>' + (k === 'work' && t.tps ? Math.round(t.tps) + '/s' : '—') + '</b>speed</div><div><b>' + (t.tools ?? 0) + '</b>tools</div><div><b>' + f.n + '</b>files</div></div>'
      + '<div class="agft"><span>' + esc(time) + (t.helpers?.length ? ' · ' + t.helpers.length + ' helper' + (t.helpers.length > 1 ? 's' : '') : '') + '</span><span class="sp"></span>' + tabActs(t, k) + '</div></div>';
  }
  function loopCard(l, now) {
    const k = l.state === 'work' ? 'work' : l.state === 'needs' ? 'needs' : 'done', c = COL[k];
    const next = l.state === 'work' && l.startedAt ? 'run ' + (l.runs + 1) + ' · ' + span(now - l.startedAt) : l.nextAt && l.state !== 'done' ? 'next in ' + span(Math.max(0, l.nextAt - now)) : l.doneWhy || '—';
    return '<div class="agc"><div class="agtop"><span class="agring loop" style="width:34px;height:34px;color:' + c + '">↻</span><div class="tt"><div class="t">' + esc(l.name) + '</div><div class="s">loop · ' + esc((l.model || 'the model') + (l.where ? ' · ' + l.where : '')) + '</div></div></div>'
      + '<div class="agw" title="' + esc(l.message) + '">' + esc(l.last || l.message) + '</div>'
      + '<div class="agch"><div><b>' + l.runs + '</b>runs</div><div><b>' + esc(next) + '</b>now</div><div><b>' + (l.spent ? '$' + Number(l.spent).toFixed(2) : '—') + '</b>spent</div><div><b>' + (l.every ? span(l.every * 1000) : 'until done') + '</b>every</div></div>'
      + '<div class="agft"><span>' + esc(l.folder || '') + '</span><span class="sp"></span><button class="btn sm" data-aloop="' + l.pid + '">Open its board</button></div></div>';
  }
  function agSide(t, now, i) {
    if (!t) return '<div class="pnote">Click a card to see it whole.</div>';
    const k = tabKind(t), c = COL[k], p = pctOf(t), f = t.files ?? { n: 0, add: 0, del: 0, list: [] }, steps = t.steps ?? [];
    const top = Math.max(1, ...steps.map((s) => s.ms ?? 0));
    const state = k === 'error' ? '<span style="color:var(--bad)">stopped ' + esc(agoMs(t.since)) + '</span>' : k === 'needs' ? '<span style="color:#ffaf5f">waiting on you ' + esc(agoMs(t.since)) + '</span>' : k === 'asleep' ? 'asleep ' + esc(agoMs(t.since)) : k === 'work' && t.turnStart ? 'working ' + span(now - t.turnStart) : 'ready · ' + esc(agoMs(t.since));
    return '<h4>' + esc(t.title) + '</h4><div class="s">' + (t.id === PL.agents?.active ? 'shown' : 'tab ' + (i + 1)) + ' · ' + esc(tabWhere(t)) + (t.mode ? ' · ' + esc(t.mode) : '') + '</div>'
      + '<div class="agbig">' + agRing(p, c, 62, 6) + '<div>' + (t.ctx?.ctx ? 'context <b>' + kfmt(t.ctx.ctxUsed ?? 0) + '</b> of ' + Math.round(t.ctx.ctx / 1024) + 'k' : 'context —') + '<br>' + state + '</div></div>'
      + (k === 'needs' || k === 'error' ? '<div class="k">' + (k === 'error' ? 'WHY IT STOPPED' : 'IT ASKS') + '</div><div class="agq' + (k === 'error' ? ' bad' : '') + '">' + esc(tabDoing(t, k)) + '</div>' : '<div class="k">NOW</div><div class="agw2">' + esc(tabDoing(t, k)) + '</div>')
      + '<div class="k">NUMBERS</div><div class="agkv"><div><b>' + (t.tokens ? kfmt(t.tokens) : '—') + '</b>tokens now</div><div><b>' + (t.tps ? Math.round(t.tps) + '/s' : '—') + '</b>speed</div><div><b>' + (t.spend || '—') + '</b>spent</div><div><b>' + (t.tools ?? 0) + '</b>tool calls</div><div><b>' + f.n + '</b>files</div><div><b>' + (t.helpers?.length ?? 0) + '</b>helpers</div></div>'
      + (t.todo ? '<div class="k">TO-DOS · ' + t.todo.done + ' OF ' + t.todo.total + '</div><div class="agst big" style="--lc:' + c + '">' + Array.from({ length: Math.min(t.todo.total, 24) }, (_, j) => '<i class="' + (j < t.todo.done ? 'd' : '') + '"></i>').join('') + '</div>' + (t.todo.now ? '<div class="agw2" style="margin-top:6px">Now: ' + esc(t.todo.now) + '</div>' : '') : '')
      + (steps.length ? '<div class="k">LAST STEPS · TIME EACH TOOK</div><div class="aggantt">' + steps.map((s) => '<div title="' + esc(s.label + ' ' + s.arg) + '"><span>' + esc(s.label) + (s.arg ? ' <em>' + esc(s.arg) + '</em>' : '') + '</span><i style="width:' + Math.max(4, ((s.ms ?? 0) / top) * 100) + '%;background:' + (s.err ? 'var(--bad)' : c) + '"></i><u>' + (s.ms != null ? (s.ms < 1000 ? s.ms + 'ms' : span(s.ms)) : '—') + '</u></div>').join('') + '</div>' : '')
      + (t.speeds?.length > 1 ? '<div class="k">SPEED, LAST REPLIES</div>' + agSpark(t.speeds, c, 300, 34) : '')
      + '<div class="k">FILES' + (f.n ? ' · <span class="add-n">+' + f.add + '</span> <span class="del-n">−' + f.del + '</span>' : '') + '</div><div class="agfiles">' + (f.list?.length ? f.list.map((x) => '<div><span>' + esc(x.name) + '</span><span class="add-n">+' + x.add + '</span><span class="del-n">−' + x.del + '</span></div>').join('') : '<span style="color:var(--faint)">none changed</span>') + '</div>'
      + (t.helpers?.length ? '<div class="k">HELPERS</div><div class="agfiles">' + t.helpers.slice(0, 4).map((h) => '<div><span>' + esc(h.kind) + ' · ' + esc(h.last || 'starting') + '</span><span>' + h.steps + ' steps</span></div>').join('') + '</div>' : '')
      + '<div class="agacts">' + tabActs(t, k, true) + '</div>';
  }
  let agHtml = '';
  function loadAgents() {
    getJ('/places/agents').then((a) => {
      PL.agents = a;
      if (PL.view !== 'agents' || !$('agboard')) return;
      const now = Date.now(), tabs = a.tabs ?? [], loops = a.loops ?? [];
      const kinds = tabs.map(tabKind), lane = (k) => laneOf(k);
      const n = (k) => kinds.filter((x) => lane(x) === k).length;
      const working = tabs.filter((t, i) => kinds[i] === 'work'), live = tabs.filter((t) => t.state !== 'asleep' && pctOf(t) != null);
      const tps = working.reduce((s, t) => s + (t.tps || 0), 0), ctxAvg = live.length ? Math.round(live.reduce((s, t) => s + pctOf(t), 0) / live.length) : null;
      const add = tabs.reduce((s, t) => s + (t.files?.add ?? 0), 0), del = tabs.reduce((s, t) => s + (t.files?.del ?? 0), 0), nf = tabs.reduce((s, t) => s + (t.files?.n ?? 0), 0);
      const tools = tabs.reduce((s, t) => s + (t.tools ?? 0), 0), stopped = kinds.filter((k) => k === 'error').length;
      const tot = '<div><b' + (n('needs') ? ' style="color:#ffaf5f"' : '') + '>' + n('needs') + (stopped ? '<small>' + stopped + ' stopped</small>' : '') + '</b>need you</div>'
        + '<div><b>' + n('work') + '<small>/ ' + tabs.length + '</small></b>working now</div>'
        + '<div><b>' + (tps ? Math.round(tps) : '—') + '<small>t/s</small></b>speed, all tabs</div>'
        + '<div><b>' + kfmt(working.reduce((s, t) => s + (t.tokens || 0), 0)) + '</b>tokens in requests now</div>'
        + '<div class="ring">' + agRing(ctxAvg, '#5fafff', 38, 4) + '<span><b>' + (ctxAvg == null ? '—' : ctxAvg + '%') + '</b>context, on average</span></div>'
        + '<div><b><span class="add-n">+' + add + '</span> <span class="del-n">−' + del + '</span></b>' + nf + ' files · ' + tools + ' tool calls</div>'
        + '<div><b>' + loops.filter((l) => l.state === 'work').length + '<small>/ ' + loops.length + '</small></b>loops running</div>'
        + '<div><b>' + n('asleep') + '</b>asleep' + (a.sleepMin ? ' after ' + a.sleepMin + ' min' : '') + '</div>';
      const meter = {
        needs: n('needs') ? (stopped ? stopped + ' stopped · ' : '') + (n('needs') - stopped) + ' asking' : 'nothing waiting on you',
        work: n('work') ? (tps ? Math.round(tps) + ' t/s · ' : '') + working.reduce((s, t) => s + (t.tools ?? 0), 0) + ' tool calls' : 'no tab is working',
        done: tabs.filter((t, i) => lane(kinds[i]) === 'done').reduce((s, t) => s + (t.files?.n ?? 0), 0) + ' files changed',
        asleep: n('asleep') ? 'memory given back' : (a.sleepMin ? 'a tab sleeps after ' + a.sleepMin + ' min' : 'none asleep'),
      };
      const cards = { needs: [], work: [], done: [], asleep: [] };
      tabs.forEach((t, i) => cards[lane(kinds[i])].push(tabCard(t, now, i)));
      loops.forEach((l) => cards[l.state === 'work' ? 'work' : l.state === 'needs' ? 'needs' : 'done'].push(loopCard(l, now)));
      if (PL.agSel != null && !tabs.some((t) => t.id === PL.agSel)) PL.agSel = null;
      if (PL.agSel == null) PL.agSel = (tabs[kinds.findIndex((k) => lane(k) === 'needs')] ?? tabs.find((t) => t.id === a.active) ?? tabs[0])?.id ?? null;
      const shown = LANES.filter(([id]) => PL.filter === 'all' || PL.filter === id);
      const board = shown.map(([id, w, c]) => '<div class="aglane" style="--lc:' + c + '"><div class="aglh"><b>' + cards[id].length + '</b><div><span>' + w + '</span><em>' + esc(meter[id]) + '</em></div></div>'
        + (cards[id].join('') || '<div class="agempty">' + (id === 'needs' ? 'Nothing is waiting on you' : id === 'work' ? 'No tab is working' : 'None') + '</div>') + '</div>').join('');
      const si = tabs.findIndex((t) => t.id === PL.agSel);
      const side = agSide(tabs[si], now, si);
      const h = tot + '\u0000' + shown.length + '\u0000' + board + '\u0000' + side;
      if (h === agHtml) return;
      agHtml = h;
      $('agtot').innerHTML = tot;
      $('agboard').style.gridTemplateColumns = 'repeat(' + shown.length + ', minmax(0, 1fr))';
      $('agboard').innerHTML = board;
      $('agside').innerHTML = side;
    }).catch(() => {});
  }

  // ---- Review -------------------------------------------------------------------------------------------------------
  // The files: what changed (git diff), what is kept (staged) and what is new; one list, a file once.
  function reviewFiles(r) {
    const by = new Map();
    const put = (f, part) => { const x = by.get(f.path) ?? { path: f.path, from: f.from, status: f.status, add: 0, del: 0, hunks: [], kept: [], fresh: null, binary: false }; by.set(f.path, x); x.add += f.add; x.del += f.del; x.binary ||= f.binary; if (part === 'kept') { x.kept = f.hunks; if (x.status === 'M') x.status = f.status; } else if (part === 'fresh') { x.fresh = f; x.status = '?'; } else { x.hunks = f.hunks; x.status = f.status; } };
    for (const f of r.changed ?? []) put(f, 'work');
    for (const f of r.kept ?? []) put(f, 'kept');
    for (const f of r.fresh ?? []) put(f, 'fresh');
    return [...by.values()];
  }
  function loadReview() {
    getJ('/places/review').then((r) => { PL.review = r; PL.count = r.repo ? r.files : null; railBadges(); drawReview(); }).catch(() => { PL.review = { error: true }; drawReview(); });
  }
  const STATUS = { M: 'changed', A: 'added', D: 'deleted', R: 'renamed', '?': 'new' };
  function linesHtml(head, lines) {
    if (!lines) return '<div class="ln cut"><span></span><span>Too long to show here: open the file in the editor.</span></div>';
    const m = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(head || '') || [0, 1, 1];
    let o = Number(m[1]), n = Number(m[2]);
    return lines.map((l) => {
      const c = l[0], text = esc(l.slice(1));
      if (c === '+') return '<div class="ln a"><span>' + n++ + '</span><span>+ ' + text + '</span></div>';
      if (c === '-') return '<div class="ln d"><span>' + o++ + '</span><span>− ' + text + '</span></div>';
      if (c === '\\') return '<div class="ln nl"><span></span><span>' + text + '</span></div>';
      o++; return '<div class="ln"><span>' + n++ + '</span><span>  ' + text + '</span></div>';
    }).join('');
  }
  function drawReview() {
    const el = viewEl('review'), r = PL.review;
    if (PL.view !== 'review') return;
    if (!r || r.error) { el.innerHTML = '<div class="pane-h"><h2>Review changes</h2></div><div class="pnote">The repo could not be read.</div>'; return; }
    if (!r.repo) { el.innerHTML = '<div class="pane-h"><h2>Review changes</h2></div><div class="pnote">' + esc(r.folder) + ' is not in a git repo, so there are no changes to review here.</div>'; return; }
    const files = reviewFiles(r);
    if (!files.find((f) => f.path === PL.file)) PL.file = files[0]?.path ?? null;
    const f = files.find((x) => x.path === PL.file);
    const keptN = (r.kept ?? []).length;
    const head = '<div class="pane-h"><h2>Review changes</h2><span class="sub" id="rvsub">' + (files.length ? plural(files.length, 'file') + ' · <span class="add-n">+' + r.add + '</span> <span class="del-n">−' + r.del + '</span> not committed' + (r.branch ? ' on ' + esc(r.branch) : '') + (keptN ? ' · ' + keptN + ' kept' : '') : 'Nothing to review: everything is committed' + (r.branch ? ' on ' + esc(r.branch) : '')) + '</span><span class="sp"></span>'
      + '<button class="btn sm" data-rv="reload" title="Read the changes again">Refresh</button>'
      + (files.length ? '<button class="btn sm" data-rv="undo-all" title="Undo every change not kept (a copy is kept first)">Undo all</button><button class="btn sm" data-rv="commit" title="The conversation commits what you kept, with a message">Commit…</button><button class="btn sm pri" data-rv="pr" title="The conversation commits, pushes this branch and opens a pull request">Commit and open PR</button>' : '') + '</div>';
    if (!files.length) { el.innerHTML = head + '<div class="pnote">When the agent changes files, each change shows here: keep it, or undo it.</div>'; return; }
    const list = '<div class="files">' + files.map((x) => '<button class="file' + (x.path === PL.file ? ' on' : '') + '" data-rvfile="' + esc(x.path) + '" title="' + esc(x.path) + ' · ' + STATUS[x.status] + (x.kept.length && !x.hunks.length ? ' · kept' : '') + '"><span class="st s' + (x.status === '?' ? 'n' : x.status) + '">' + (x.status === '?' ? 'N' : x.status) + '</span><span class="fn">' + esc(x.path.split('/').pop()) + '<small>' + esc(x.path.includes('/') ? x.path.slice(0, x.path.lastIndexOf('/')) : '') + '</small></span><span class="n">' + (x.kept.length && !x.hunks.length && !x.fresh ? '<span class="kept">kept</span>' : '<span class="add-n">+' + x.add + '</span> <span class="del-n">−' + x.del + '</span>') + '</span></button>').join('') + (r.freshMore ? '<div class="pnote">and ' + r.freshMore + ' more new files</div>' : '') + '</div>';
    let diff = '<div class="diff"><div class="dpath"><span>' + esc(f.path) + (f.from && f.from !== f.path ? ' <small>(was ' + esc(f.from) + ')</small>' : '') + '</span><span class="sp"></span><button class="btn sm" data-rvopen="' + esc(f.path) + '">Open in the editor</button></div>';
    if (f.fresh) {
      diff += '<div class="hunk"><div class="hh"><span>New file · ' + (f.fresh.binary ? 'not text' : plural(f.fresh.add, 'line')) + '</span><span class="sp"></span><button class="btn sm" data-rvkeepfile="' + esc(f.path) + '">Keep</button><button class="btn sm" data-rvundofile="' + esc(f.path) + '" title="Moved out of the repo, not deleted">Undo</button></div>' + (f.fresh.lines ? linesHtml('@@ -0,0 +1 @@', f.fresh.lines) + (f.fresh.cut ? '<div class="ln cut"><span></span><span>…the rest in the editor</span></div>' : '') : '') + '</div>';
    }
    if (f.binary && !f.fresh) diff += '<div class="pnote">A file that is not text: keep or undo it from the terminal, or with git.</div>';
    for (const h of f.hunks) diff += '<div class="hunk" data-h="' + h.id + '"><div class="hh"><span>' + esc(h.head) + '</span><span class="sp"></span><button class="btn sm" data-rvkeep="' + h.id + '" title="Keep it: it goes in the next commit">Keep</button><button class="btn sm" data-rvundo="' + h.id + '" title="Put it back as it was (a copy is kept)">Undo</button></div>' + linesHtml(h.head, h.lines) + '</div>';
    for (const h of f.kept) diff += '<div class="hunk kept" data-h="' + h.id + '"><div class="hh"><span>' + esc(h.head) + '</span><span class="sp"></span><span class="hs">kept</span><button class="btn sm" data-rvunkeep="' + h.id + '" title="Not kept any more: back with the other changes">Unkeep</button></div>' + linesHtml(h.head, h.lines) + '</div>';
    diff += '</div>';
    const scroll = el.querySelector('.diff')?.scrollTop ?? 0, fscroll = el.querySelector('.files')?.scrollTop ?? 0;
    el.innerHTML = head + '<div class="rv">' + list + diff + '</div>';
    const d = el.querySelector('.diff'); if (d && PL.keepScroll) d.scrollTop = scroll;
    const fl = el.querySelector('.files'); if (fl) fl.scrollTop = fscroll;
    PL.keepScroll = false;
  }
  function reviewAct(body, busyEl) {
    busyEl?.closest('.hunk')?.classList.add('busy');
    postJ('/places/review', body).then((r) => {
      if (!r.ok) toast(r.why || 'It did not work');
      else if (r.said) toast(r.said);
      PL.keepScroll = true;
      loadReview();
    }).catch(() => toast('The window server did not answer'));
  }
  // A message to the conversation, as if typed (only into an empty prompt, as run does), then the chat.
  function say(text) { placeGo('chat'); run(text); }
  // A card of the Command Center (a hub page in its frame) asks for a place: only from a frame of ours, only a place
  // that moved there (its own id, or Connections' /connections).
  // It also says how many of its cards need attention: the rail's Command Center shows that as its badge.
  addEventListener('message', (e) => {
    if (![...pview.querySelectorAll('iframe')].some((f) => f.contentWindow === e.source)) return;
    if (e.data?.command) { PL.cmdWarn = Math.max(0, Number(e.data.command.attention) || 0); railBadges(); return; }
    const go = e.data?.place;
    if (typeof go !== 'string') return;
    const r = MOVED.find((m) => m.id === go || m.run === go);
    if (r) { if (r.id) placeGo(r.id); else say(r.run); }
  });

  // ---- Git ----------------------------------------------------------------------------------------------------------
  function loadGit(fresh = false) {
    const el = viewEl('git');
    el.querySelector('.sub') && (el.querySelector('.pane-h .sub').textContent = fresh ? 'Fetching…' : el.querySelector('.pane-h .sub').textContent);
    getJ('/places/git', fresh ? '&fresh=1' : '').then((g) => { PL.git = g; railBadges(); drawGit(); }).catch(() => { PL.git = { error: true }; drawGit(); });
  }
  const chip = (state, words) => '<span class="chip ' + (state || '') + '">' + esc(words) + '</span>';
  const CHECK = { ok: '✓', run: '●', bad: '✗', wait: '·' };
  function drawGit() {
    const el = viewEl('git'), g = PL.git;
    if (PL.view !== 'git') return;
    if (!g || g.error) { el.innerHTML = '<div class="pane-h"><h2>Git</h2></div><div class="pnote">The repo could not be read.</div>'; return; }
    if (!g.repo) { el.innerHTML = '<div class="pane-h"><h2>Git</h2></div><div class="pnote">' + esc(g.folder) + ' is not in a git repo.</div>'; return; }
    const kind = g.remote?.kind ?? 'no remote';
    let h = '<div class="pane-h"><h2>Git</h2><span class="sub">' + esc(g.root) + ' · ' + esc(kind) + '</span><span class="sp"></span><button class="btn sm" data-git="fetch" title="Ask the remote what is new">Fetch</button><button class="btn sm" data-git="pull" title="A fast-forward pull, nothing else">Pull</button><button class="btn sm" data-git="push" title="The conversation pushes this branch (the app’s checks hold)">Push</button><button class="btn sm pri" data-git="pr" title="The conversation opens a pull request for this branch">New PR</button></div><div class="git">';
    h += '<div class="box branch"><span class="lab">Branch</span><b>' + esc(g.branch || '(no branch)') + '</b>' + (g.upstream ? chip('', '↑' + g.ahead + ' ↓' + g.behind + ' on ' + g.upstream) : chip('', 'no upstream')) + (g.dirty ? chip('run', g.dirty + ' not committed') : chip('ok', 'clean')) + '<span class="sp"></span><span class="lab">' + (g.fetched ? 'fetched ' + agoMs(g.fetched) + ' ago' : 'never fetched') + '</span></div>';
    h += '<div class="box"><h3>Open pull requests<span class="sp"></span>' + (g.prs ? chip('', String(g.prs.length)) : '') + '</h3>' + (g.prs ? (g.prs.length ? g.prs.map((p) => '<button class="li" data-gurl="' + esc(p.url) + '" title="Open it on ' + esc(kind) + '"><code>#' + p.n + '</code><span class="lt">' + esc(p.title) + (p.draft ? ' <small>draft</small>' : '') + '</span><span class="m">' + (p.labels.length ? p.labels.map((l) => chip('', l)).join(' ') + ' ' : '') + (p.checks ? chip(p.checks, p.checks === 'ok' ? 'checks ✓' : p.checks === 'bad' ? (p.counts.all - p.counts.ok) + ' red' : 'checks ' + p.counts.ok + '/' + p.counts.all) : '') + '</span></button>').join('') : '<div class="li empty">None open.</div>') : '<div class="li empty">' + esc(g.why || 'No remote to ask.') + '</div>') + '</div>';
    h += '<div class="box"><h3>This branch’s checks<span class="sp"></span>' + (g.checks?.length ? chip(g.checks.some((c) => c.state === 'bad') ? 'bad' : g.checks.some((c) => c.state !== 'ok') ? 'run' : 'ok', g.checks.some((c) => c.state === 'bad') ? 'red' : g.checks.some((c) => c.state !== 'ok') ? 'running' : 'green') : '') + '</h3>' + (g.checks?.length ? g.checks.map((c) => '<button class="li"' + (c.url ? ' data-gurl="' + esc(c.url) + '"' : '') + '>' + chip(c.state, CHECK[c.state] ?? '·') + '<span class="lt">' + esc(c.name) + '</span><span class="m">' + esc(c.about || '') + (c.at ? ' · ' + agoMs(Date.parse(c.at)) : '') + '</span></button>').join('') : '<div class="li empty">' + (g.remote ? 'No checks on its last commit.' : 'No remote.') + '</div>') + '</div>';
    h += '<div class="box wide"><h3>Commits</h3>' + g.commits.map((c) => '<div class="li"><code>' + esc(c.sha) + '</code><span class="lt">' + esc(c.subject) + '</span><span class="m">' + esc(c.author) + ' · ' + agoMs(c.at) + '</span></div>').join('') + '</div></div>';
    el.innerHTML = h;
  }

  // ---- ⌘K: one box for chats, commands, places and files -------------------------------------------------------------
  const ACTIONS = [
    { g: 'Actions', w: 'New chat in a tab', k: '⌘T', go: () => { newTab(); placeGo('chat'); } },
    { g: 'Actions', w: 'New window', k: '⌘N', attr: 'data-act="newwin"', go: () => newWindow() },
    { g: 'Actions', w: 'Fold or open the rail', k: '⌘B', go: () => railFold() },
    { g: 'Actions', w: 'Open another folder…', why: 'in a new window', go: () => fetch('/other-folder?t=' + T).then((r) => r.json()).then((r) => { if (r.ok) toast('Opening ' + r.folder + ' in a new window'); }) },
    { g: 'Actions', w: 'Show this folder in Finder', go: () => fetch('/reveal?t=' + T) },
  ];
  function palItems(q) {
    const out = [];
    for (const r of [...RAIL, ...MOVED, ...END]) if (r.tx && r.act !== 'fold') out.push({ g: 'Go to', w: r.tx, why: whyOf(r) === r.tx ? '' : whyOf(r), go: () => (r.id ? placeGo(r.id) : r.act === 'side' ? (S.side = true, loadSessions().then(renderSide), renderSide()) : (placeGo('chat'), run(r.run))) });
    S.tabs.forEach((t, i) => out.push({ g: 'Tabs', w: t.title, why: (t.asleep ? 'asleep · ' : '') + 'tab ' + (i + 1), k: i < 9 ? '⌘' + (i + 1) : '', go: () => { goTab(t.id); placeGo('chat'); } }));
    out.push(...ACTIONS);
    for (const c of (S.sessions ?? [])) out.push({ g: 'Chats', w: c.title, why: (c.openOn ? 'open on ' + c.openOn.mac + ' · ' : c.mac ? c.mac + ' · ' : '') + ago(c.updated), attr: 'data-resume="' + esc(c.id) + '"', resume: c.id });
    for (const c of PL.commands ?? []) out.push({ g: 'Commands', w: '/' + c.name, why: c.desc, cmd: c });
    for (const f of q ? PL.files : []) out.push({ g: 'Files', w: f, file: f });
    return out;
  }
  // How well an item fits what is typed: its name starting with it best, then a word of it, then inside it, then what it
  // is about; letters in order last. -1: not at all.
  function fitOf(it, q) {
    if (!q) return 1;
    const w = it.w.toLowerCase(), why = String(it.why ?? '').toLowerCase();
    if (w.startsWith(q) || w.startsWith('/' + q)) return 5;
    if (new RegExp('(^|[^a-z0-9])' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(w)) return 4;
    if (w.includes(q)) return 3;
    if (it.file) return 2.5; // the server picked these for it
    if (why.includes(q)) return 1.5;
    let i = 0; for (const ch of q) { i = w.indexOf(ch, i) + 1; if (!i) return -1; }
    return 1;
  }
  const PAL_MAX = { 'Go to': 6, Tabs: 8, Actions: 5, Chats: 8, Commands: 8, Files: 12 };
  const PAL_IDLE = ['Go to', 'Tabs', 'Actions', 'Chats', 'Commands'];
  function palShown() {
    const q = PL.pal.q.trim().toLowerCase();
    const groups = new Map();
    for (const it of palItems(q)) { const s = fitOf(it, q); if (s < 0) continue; const g = groups.get(it.g) ?? []; g.push([s, it]); groups.set(it.g, g); }
    let list = [...groups.entries()].map(([g, items]) => [g, items.sort((a, b) => b[0] - a[0]).slice(0, q ? PAL_MAX[g] : g === 'Commands' ? 6 : g === 'Chats' ? 6 : PAL_MAX[g])]);
    // typed: the group with the best fit first; nothing typed: places, tabs, actions, chats, commands
    list = q ? list.sort((a, b) => b[1][0][0] - a[1][0][0]) : list.sort((a, b) => PAL_IDLE.indexOf(a[0]) - PAL_IDLE.indexOf(b[0]));
    return list.flatMap(([, items]) => items.map(([, it]) => it));
  }
  function palDraw() {
    const p = PL.pal; if (!p) return;
    p.shown = palShown();
    p.at = Math.max(0, Math.min(p.at, p.shown.length - 1));
    let g = '', h = '';
    p.shown.forEach((it, i) => { if (it.g !== g) { g = it.g; h += '<div class="g">' + esc(g) + '</div>'; } h += '<div class="o' + (i === p.at ? ' on' : '') + '" data-pi="' + i + '" ' + (it.attr || '') + ' role="option" aria-selected="' + (i === p.at) + '"><span class="ow">' + esc(it.w) + '</span>' + (it.why ? '<span class="oy">' + esc(it.why) + '</span>' : '') + (it.k ? '<span class="k">' + esc(it.k) + '</span>' : '') + '</div>'; });
    $('palList').innerHTML = h || '<div class="g">Nothing matches “' + esc(p.q.trim()) + '”</div>';
    $('palList').querySelector('.o.on')?.scrollIntoView({ block: 'nearest' });
  }
  function palOpen() {
    if (PL.pal) return;
    PL.pal = { q: '', at: 0, shown: [] };
    const d = document.createElement('div'); d.className = 'palscrim'; d.id = 'palscrim';
    d.innerHTML = '<div class="pal" role="dialog" aria-label="Search or run a command"><div class="pin">' + I.search + '<input id="fq" placeholder="Search chats, commands, places and files…" autocomplete="off" spellcheck="false"><kbd>esc</kbd></div><div class="list2" id="palList" role="listbox"></div><div class="pfoot">↑↓ to pick · enter to open · ⌘enter opens a chat in a new window</div></div>';
    document.body.append(d);
    const inp = $('fq');
    inp.addEventListener('input', () => { PL.pal.q = inp.value; PL.pal.at = 0; palDraw(); palFiles(); });
    palDraw(); inp.focus();
    loadSessions().then(palDraw);
    if (!PL.commands) getJ('/places/commands').then((c) => { PL.commands = Array.isArray(c) ? c : []; palDraw(); }).catch(() => {});
  }
  function palClose() { $('palscrim')?.remove(); PL.pal = null; }
  function palToggle() { if (PL.pal) palClose(); else palOpen(); }
  let filesTimer = null;
  function palFiles() {
    clearTimeout(filesTimer);
    const q = PL.pal?.q.trim();
    if (!q) { PL.files = []; return; }
    filesTimer = setTimeout(() => getJ('/places/files', '&q=' + encodeURIComponent(q)).then((f) => { if (PL.pal?.q.trim() === q) { PL.files = Array.isArray(f) ? f : []; palDraw(); } }).catch(() => {}), 120);
  }
  // Pick an item: by the keyboard, or a click on one that has no click of its own in ui.html (a chat's and New window's do).
  function palPick(i, newWin = false) {
    const it = PL.pal?.shown[i]; if (!it) return;
    palClose();
    if (it.resume) { if (newWin) newWindow(it.resume); else { send({ t: 'act', do: 'resume', id: it.resume }); placeGo('chat'); } return; }
    if (it.cmd) { placeGo('chat'); if (it.cmd.arg && !/^\[/.test(it.cmd.arg) && !S.last?.input?.value) keys('/' + it.cmd.name + ' '); else run('/' + it.cmd.name); return; }
    if (it.file) { placeGo('chat'); if (window.WB?.openFile) window.WB.openFile(it.file); else toast('The editor is not ready yet'); return; }
    it.go?.();
  }
  window.palKey = (e) => {
    if (!PL.pal) return false;
    if (e.key === 'Escape') { e.preventDefault(); palClose(); return true; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (e.ctrlKey && (e.key === 'n' || e.key === 'p'))) { e.preventDefault(); const n = PL.pal.shown.length; if (n) { PL.pal.at = (PL.pal.at + (e.key === 'ArrowDown' || e.key === 'n' ? 1 : n - 1)) % n; palDraw(); } return true; }
    if (e.key === 'Enter') { e.preventDefault(); palPick(PL.pal.at, e.metaKey); return true; }
    if (e.metaKey && e.key.toLowerCase() === 'k') { e.preventDefault(); palClose(); return true; }
    return false;
  };

  // ---- clicks -------------------------------------------------------------------------------------------------------
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t.id === 'palscrim') { palClose(); return; }
    const o = t.closest('.pal .o[data-pi]');
    if (o) { if (o.dataset.resume || o.dataset.act) { const it = PL.pal?.shown[Number(o.dataset.pi)]; palClose(); if (it?.resume) placeGo('chat'); return; } palPick(Number(o.dataset.pi)); return; }
    const sh = t.closest('[data-shut]');
    if (sh) { const k = sh.dataset.shut; if (PL.shut.has(k)) PL.shut.delete(k); else PL.shut.add(k); rail.classList.toggle('shut-' + k, PL.shut.has(k)); try { localStorage.setItem('rail-shut', JSON.stringify([...PL.shut])); } catch {} markRail(); return; }
    const pl = t.closest('[data-place]'); if (pl) { placeGo(pl.dataset.place); return; }
    if (t.closest('[data-act="fold"]')) { railFold(); return; }
    const pr = t.closest('[data-preload]'); if (pr) { const el = viewEl('p:' + pr.dataset.preload); el.innerHTML = ''; openPage(pr.dataset.preload, el); return; }
    const po = t.closest('[data-popen]'); if (po) { getJ('/places/open', '&name=' + po.dataset.popen).then((r) => toast(r.ok ? 'Opened in the browser' : r.why || 'It could not open')); return; }
    // Agents
    const af = t.closest('[data-agf]'); if (af) { PL.filter = af.dataset.agf; for (const b of document.querySelectorAll('[data-agf]')) b.classList.toggle('on', b === af); agHtml = ''; loadAgents(); return; }
    const agb = t.closest('.agc [data-ago], .agc [data-astop], .agc [data-asleep], .agc [data-aloop]'); const agc = !agb && t.closest('[data-agsel]'); if (agc) { PL.agSel = Number(agc.dataset.agsel); agHtml = ''; loadAgents(); return; }
    const ag = t.closest('[data-ago]'); if (ag) { goTab(Number(ag.dataset.ago)); placeGo('chat'); return; }
    const as = t.closest('[data-astop]'); if (as) { send({ t: 'tab', op: 'stop', id: Number(as.dataset.astop) }); toast('Stopping it: esc, as if typed in it'); return; }
    const asl = t.closest('[data-asleep]'); if (asl) { send({ t: 'tab', op: 'sleep', id: Number(asl.dataset.asleep) }); toast('It saves and its app ends; its tab stays'); setTimeout(loadAgents, 400); return; }
    const al = t.closest('[data-aloop]'); if (al) { const tab = PL.agents?.tabs?.find((x) => x.pid === Number(al.dataset.aloop)); if (!tab) { toast('This loop runs in another window: /loop there'); return; } goTab(tab.id); placeGo('chat'); setTimeout(() => run('/loop'), tab.id === S.tabActive ? 0 : 600); return; }
    // Review
    const rf = t.closest('[data-rvfile]'); if (rf) { PL.file = rf.dataset.rvfile; drawReview(); return; }
    const rk = t.closest('[data-rvkeep]'); if (rk) { reviewAct({ op: 'keep', path: PL.file, hunk: rk.dataset.rvkeep }, rk); return; }
    const ru = t.closest('[data-rvundo]'); if (ru) { reviewAct({ op: 'undo', path: PL.file, hunk: ru.dataset.rvundo }, ru); return; }
    const rn = t.closest('[data-rvunkeep]'); if (rn) { reviewAct({ op: 'unkeep', path: PL.file, hunk: rn.dataset.rvunkeep }, rn); return; }
    const rkf = t.closest('[data-rvkeepfile]'); if (rkf) { reviewAct({ op: 'keep-file', path: rkf.dataset.rvkeepfile }); return; }
    const ruf = t.closest('[data-rvundofile]'); if (ruf) { reviewAct({ op: 'undo-file', path: ruf.dataset.rvundofile }); return; }
    const ro = t.closest('[data-rvopen]'); if (ro) { placeGo('chat'); window.WB?.openFile?.(ro.dataset.rvopen); return; }
    const rv = t.closest('[data-rv]')?.dataset.rv;
    if (rv === 'reload') { loadReview(); return; }
    if (rv === 'undo-all') { if (confirm('Undo every change that is not kept? A copy of each is kept first in ~/.agentic-coder/window/undone/.')) reviewAct({ op: 'undo-all' }); return; }
    if (rv === 'commit') { say((PL.review?.kept ?? []).length ? 'Commit the changes I kept (the staged ones) with a clear message; leave the rest as it is.' : 'Commit these changes with a clear message.'); return; }
    if (rv === 'pr') { say(((PL.review?.kept ?? []).length ? 'Commit the changes I kept (the staged ones)' : 'Commit these changes') + ' with a clear message, push this branch and open a pull request for it on ' + (PL.git?.remote?.kind ?? 'its remote') + ', then give me its link.'); return; }
    // Git
    const gu = t.closest('[data-gurl]'); if (gu) { fetch(at('/places/open-url', '&u=' + encodeURIComponent(gu.dataset.gurl))).then((r) => r.json()).then((r) => { if (!r.ok) toast(r.why || 'It could not open'); }); return; }
    const gb = t.closest('[data-git]')?.dataset.git;
    if (gb === 'fetch') { loadGit(true); return; }
    if (gb === 'pull') { toast('Pulling…'); postJ('/places/git', { op: 'pull' }).then((r) => { toast(r.ok ? r.said : r.why || 'It did not pull'); loadGit(); }); return; }
    if (gb === 'push') { say('Push this branch.'); return; }
    if (gb === 'pr') { say('Open a pull request for this branch on ' + (PL.git?.remote?.kind ?? 'its remote') + ' with a clear title and summary, then give me its link.'); return; }
  });

  // ---- start --------------------------------------------------------------------------------------------------------
  drawRail();
  railFit();
  railBadges();
  new MutationObserver(railFit).observe($('wbrow'), { attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', railFit);
  setInterval(() => { railBadges(); if (PL.view === 'agents') return; railWho(); }, 1000);
  if (!ALONE) recount(1500);
  // The Command Center's page, opened unseen once the window has settled, so its badge shows before you open it.
  if (!ALONE) setTimeout(() => { if (PL.made.has('p:command')) return; const el = viewEl('p:command'); el.hidden = PL.view !== 'p:command'; openPage('command', el); }, 4000);
  // the workbench's layout changed (workbench-host.js place): a Code pane just opened over a page shows the chat beside it
  let paneWas = false;
  const railPane = () => { const open = codeOpen(); if (open && !paneWas && PL.view !== 'chat') placeGo('chat', true); paneWas = open; markRail(); };
  Object.assign(window, { placeGo, palToggle, palClose, railFold, railFit, railWho, railBadges, railPane });
})();
