// The chat on a page that isn't Agentic Coder's window (17 Dec 2026, the owner's pick "A · One shared chat": hearth's staff
// portal shows this same chat, only in its own colours). The window draws its chat from the terminal app's state and sends
// your keys back to it; a page without that app gives the chat what to draw and hears what you did:
//
//   const chat = createChat(root, { onAnswer(answers), onStop() });
//   chat.update({ items, steps, live, ask });
//
// - items: the conversation as the window's view items: { t: 'user', text }, { t: 'taskrun', parts: [{ key, title, said, keys }] },
//   { t: 'text', text } (an answer), { t: 'made', files }, { t: 'note', tone, text }, { t: 'done', … }.
//   { t: 'slot', key }: a place for the page's own card, after the answer it follows (never in the box): chat.slots() gives
//   each one's element by key; it's written once, so what the page puts in it stays when the chat is drawn again.
// - steps: each step a part names, by key: { k: 'read' | 'search' | 'diff' | 'bash' | 'think' | 'said' | 'todos' | 'answer' | …,
//   arg, at, ms, err, … } (the window's step data, view.mjs).
// - live: the reply under way, as the window's S.last.live ({ phase: 'working', turnStart, stepStart, … }), or null.
// - ask: a question for you, or null: { title, by, questions: [{ header, question, many, options: [{ label, about, recommended }] }] }.
//   The card keeps its own place (which question, what's picked, what you typed); onAnswer gets [{ question, answer }] once,
//   when you send. Esc or Stop calls onStop.
//
// It uses the window's own drawing (esc.js, words.js, md.js, draw.js, steps.js), so it needs those on the page first. They
// read a few names the window's page has; this file gives them to a page that has none: S, render, askWaited, atEnd,
// SEND_ICON and T. One chat a page: the drawing finds its places by id (#convo, #items, #status, #bottom).
(() => {
  if (typeof window.tlDraw !== 'function' || typeof window.askHtml !== 'function') throw new Error('chat/host.js comes after esc.js, words.js, md.js, draw.js and steps.js');
  const W = window;
  // the names the drawing reads, for a page without the window's
  W.S ??= { items: {}, order: [], steps: {}, last: null };
  W.T ??= '';
  W.SEND_ICON ??= '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V3M4 7l4-4 4 4"/></svg>';
  W.atEnd ??= (c) => !c || c.scrollHeight - c.scrollTop - c.clientHeight < 48;
  let askSince = null;
  W.askWaited ??= () => {
    if (askSince == null) return '';
    const s = Math.max(0, Math.floor((Date.now() - askSince) / 1000));
    return 'waiting ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };

  // the question's card, as the window's app keeps it (box: tabs, at; a tab: its options, the one picked, ticks, the words typed)
  const TYPE = { label: 'Or say it your way', type: true };
  function boxOf(ask) {
    const tabs = (ask.questions ?? []).map((q, i) => ({
      header: q.header || 'Question ' + (i + 1), question: q.question || '', several: Boolean(q.many),
      options: [...(q.options ?? []).map((o) => ({ label: o.label, about: o.about || '', recommended: Boolean(o.recommended) })), TYPE],
      selected: 0, ticked: [], typed: '', answer: null,
    }));
    return { tabs, at: 0 };
  }
  const answerOf = (t) => (t.typed.trim() ? t.typed.trim() : t.several ? (t.ticked.length ? t.ticked.map((i) => t.options[i].label).join(', ') : null) : t.options[t.selected]?.type ? null : t.options[t.selected]?.label ?? null);

  W.createChat = function createChat(root, { onAnswer = () => {}, onStop = () => {} } = {}) {
    root.classList.add('acchat');
    root.innerHTML = '<div class="convo" id="convo"><div id="items"></div></div><div class="pframe on" id="pframe"><div class="status" id="status" hidden></div><div id="bottom"></div></div>';
    const convo = root.querySelector('#convo');
    let ask = null, box = null, sent = false;
    const put = (id, html) => { const el = root.querySelector('#' + id); if (el && el.innerHTML !== html) { el.innerHTML = html; return true; } return false; };
    const permOf = () => ({ title: ask.title || box.tabs[box.at]?.question || 'hearth asks', helper: ask.by || null, box });

    W.render = function render() {
      const st = S.last;
      const follow = atEnd(convo);
      tlDraw(S.order.map((k) => S.items[k]).filter(Boolean), st, root.querySelector('#items'));
      const html = st?.live ? statusHtml(st.live) : '';
      put('status', html); root.querySelector('#status').hidden = !html;
      put('bottom', box && !sent ? askHtml(permOf()) : '');
      root.classList.toggle('asking', Boolean(box && !sent));
      if (follow) convo.scrollTop = convo.scrollHeight;
    };
    const tick = setInterval(() => { if (S.last?.live?.phase === 'working' || (box && !sent)) render(); }, 250);

    function send() {
      if (!box || sent) return;
      sent = true; askSince = null;
      onAnswer(box.tabs.map((t) => ({ question: t.question, answer: t.answer })));
      render();
    }
    // a pick: one answer moves on to the next question (or the review with several); a tick only ticks
    function pick(i) {
      const t = box.tabs[box.at]; if (!t || !t.options[i]) return;
      t.selected = i;
      if (t.options[i].type) return render();
      if (t.several) { t.ticked = t.ticked.includes(i) ? t.ticked.filter((x) => x !== i) : [...t.ticked, i]; t.answer = answerOf(t); return render(); }
      t.typed = ''; t.answer = answerOf(t); next();
    }
    function next() {
      const t = box.tabs[box.at];
      if (t) t.answer = answerOf(t);
      if (box.tabs.length === 1 && box.at === 0) return send();
      if (box.at < box.tabs.length) box.at++;
      else return send();
      render();
    }
    function back() { if (box.at > 0) box.at--; render(); }
    function stop() { if (!box || sent) return; sent = true; askSince = null; onStop(); render(); }

    root.addEventListener('click', (e) => {
      if (!box || sent) return;
      const o = e.target.closest('[data-aopt]'); if (o) return pick(Number(o.dataset.aopt));
      const tab = e.target.closest('[data-atab]'); if (tab) { box.at = Number(tab.dataset.atab); return render(); }
      const k = e.target.closest('[data-akey]')?.dataset.akey;
      if (k === 'next') return next();
      if (k === 'back') return back();
      if (k === 'stop') return stop();
    });
    // the keys the card names: 1-9 pick, ↑↓ move, Enter answer, Esc stop; typed words when "Or say it your way" is picked
    const onKey = (e) => {
      if (!box || sent || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target.closest?.('input, textarea, [contenteditable]') && !root.contains(e.target)) return;
      const t = box.tabs[box.at];
      if (e.key === 'Escape') { e.preventDefault(); return stop(); }
      if (e.key === 'Enter') { e.preventDefault(); return next(); }
      if (!t) { if (e.key === 'Backspace' || e.key === 'ArrowLeft') { e.preventDefault(); back(); } return; }
      const typing = t.options[t.selected]?.type;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); t.selected = (t.selected + (e.key === 'ArrowDown' ? 1 : t.options.length - 1)) % t.options.length; return render(); }
      if (typing && e.key === 'Backspace') { e.preventDefault(); t.typed = t.typed.slice(0, -1); return render(); }
      if (typing && e.key.length === 1) { e.preventDefault(); t.typed += e.key; return render(); }
      if (/^[1-9]$/.test(e.key) && Number(e.key) <= t.options.length) { e.preventDefault(); return pick(Number(e.key) - 1); }
    };
    document.addEventListener('keydown', onKey);

    return {
      update({ items = [], steps = {}, live = null, ask: a = null } = {}) {
        S.items = {}; S.order = [];
        items.forEach((v, i) => { const k = v.key ?? 'v' + i; S.items[k] = v; S.order.push(k); });
        Object.assign(S.steps, steps);
        S.last = { ...(S.last ?? {}), live: live ? { phase: 'working', ...live } : { phase: 'idle' }, perm: a && !sent ? {} : null };
        // a new question (another one, or the first): a card of its own
        const id = a ? a.id ?? JSON.stringify(a.questions?.map((q) => q.question)) : null;
        if (!a) { ask = null; box = null; sent = false; askSince = null; }
        else if (!ask || (ask.id ?? JSON.stringify(ask.questions?.map((q) => q.question))) !== id) { ask = a; box = boxOf(a); sent = false; askSince = a.since ?? Date.now(); }
        S.last.perm = box && !sent ? permOf() : null;
        render();
      },
      // the page's own places, by key (items { t: 'slot' }), as drawn now
      slots() { return new Map([...root.querySelectorAll('[data-slot]')].map((el) => [el.dataset.slot, el])); },
      destroy() { clearInterval(tick); document.removeEventListener('keydown', onKey); root.innerHTML = ''; root.classList.remove('acchat', 'asking'); },
    };
  };
})();
