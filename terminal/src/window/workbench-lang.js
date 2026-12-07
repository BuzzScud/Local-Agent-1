// Language smarts (27 Nov 2026, the owner's pick: "go to definition, find references, rename across files, hover info,
// JS/TS first"). A part of workbench.js. VS Code's editor part already carries the TypeScript language service, which
// knows JavaScript too; it only lacked the rest of the project. This part hands it every code file of the folder
// (host.sources → { files: [{ path, text }], cut }), so a definition, the references, a rename and the hover reach across
// files, and a jump to another file opens it in a tab. Nothing is installed for it. A file a rename changed that was not
// open opens as a tab, not saved, as a change you then save or drop.
// Since 7 Dec 2026 (a window on ~/Desktop took its page past 6 GB in 90 seconds, at about 1 MB a file, and froze the
// Mac): the project is read when the first JS/TS file opens, not with the window, and only the server's budget of it
// (workbench-run.mjs SOURCE_MAX), the files nearest the open ones first. A file opened outside them brings the nearest
// to it in place of the others; a file that changes on disk never takes the count past the budget.
(() => {
  const CODE = /\.(m?[jt]sx?|c[jt]s)$/i;
  // what the server never hands over either (workbench-run.mjs SKIP): a change there is no file of the project's code
  const SKIP = /(^|\/)(node_modules|\.git|dist|build|\.next|coverage|\.turbo|target|vendor)\//;
  (window.WorkbenchParts ??= []).push((api) => {
    const { h, host, plural } = api;
    if (!host.sources) return null;
    const L = { m: null, paths: new Set(), edited: new Set(), state: 'off', count: 0, cut: false, why: null, subs: new Map(), opener: null, renamed: new Set(), renameTimer: null, set: false, near: [], max: 150, total: 2_000_000, each: 200_000, bytes: 0, again: null };

    async function load(m) {
      const ts = m.languages.typescript;
      if (!ts?.javascriptDefaults) { L.state = 'none'; return api.renderFoot(); }
      if (L.state === 'loading') return;
      if (!L.set) {
        L.set = true;
        // a project of JavaScript and TypeScript side by side, its imports found the way a bundler finds them (by their
        // own names, .mjs and all), and nothing checked beyond what workbench.js asks (the file's own syntax)
        const o = { target: 99, module: 99, moduleResolution: 100, allowJs: true, checkJs: false, jsx: 1, allowNonTsExtensions: true, esModuleInterop: true, allowImportingTsExtensions: true, resolveJsonModule: true, noEmit: true, skipLibCheck: true };
        for (const d of [ts.javascriptDefaults, ts.typescriptDefaults]) { d.setCompilerOptions(o); d.setEagerModelSync(true); }
        L.opener = m.editor.registerEditorOpener?.({
          openCodeEditor(_from, uri, at) {
            if (uri.scheme !== 'file') return false;
            const path = uri.path.replace(/^\//, ''), line = at?.startLineNumber ?? at?.lineNumber, col = at?.startColumn ?? at?.column ?? 1;
            api.openFile(path, line ? { line, col } : {});
            return true;
          },
        });
      }
      L.state = 'loading'; api.renderFoot();
      const r = await host.sources(L.near).catch(() => null);
      if (!r?.files) { L.state = 'failed'; L.why = r?.why ?? 'The project\'s files did not come.'; return api.renderFoot(); }
      // the files this read leaves out go, so the budget holds over reads: never one open in a tab or changed by a rename
      const now = new Set(r.files.map((f) => f.path));
      for (const p of [...L.paths]) if (!now.has(p) && !api.docOf(`f:${p}`) && !L.edited.has(p)) drop(m, p);
      L.bytes = 0;
      for (const f of r.files) { put(m, f.path, f.text); L.bytes += f.text.length; }
      L.cut = Boolean(r.cut); L.max = r.max ?? L.max; L.total = r.total ?? L.total; L.each = r.each ?? L.each;
      L.count = L.paths.size; L.state = 'on';
      api.renderFoot();
    }
    function drop(m, path) {
      L.subs.get(path)?.dispose?.(); L.subs.delete(path);
      m.editor.getModel(m.Uri.from({ scheme: 'file', path: `/${path}` }))?.dispose();
      L.paths.delete(path);
    }
    // a file of the project into the language service: a model of its own (workbench.js modelFor takes it over when the
    // file opens), followed for edits a rename makes while it is not open
    function put(m, path, text) {
      const uri = m.Uri.from({ scheme: 'file', path: `/${path}` });
      let model = m.editor.getModel(uri);
      if (model) { if (!api.docOf(`f:${path}`) && !L.edited.has(path) && model.getValue() !== text) model.setValue(text); }
      else model = m.editor.createModel(text, undefined, uri);
      // followed from now on, a model a tab made before the project was read too (the file whose opening read it)
      if (!L.subs.has(path)) L.subs.set(path, model.onDidChangeContent((e) => { if (!e.isFlush && !api.docOf(`f:${path}`)) renamed(path); }));
      L.paths.add(path);
    }
    // an edit to a file that is not open (a rename across files): open it, not saved, and say so once for them all
    function renamed(path) {
      L.edited.add(path); L.renamed.add(path);
      clearTimeout(L.renameTimer);
      L.renameTimer = setTimeout(() => {
        const list = [...L.renamed]; L.renamed.clear();
        for (const p of list) api.openFile(p, { focus: false });
        api.notice({ text: `That change reached ${plural(list.length, 'more file')}, open now and not saved yet.`, actions: [['Save all', async () => { await api.saveAll(); api.notice(null); }, ''], ['Look first', () => api.notice(null)]] });
      }, 60);
    }
    async function refresh(paths) {
      const m = L.m; if (!m || L.state !== 'on') return;
      for (const p of (paths ?? []).filter((x) => CODE.test(x) && !SKIP.test(x) && !x.endsWith('.min.js')).slice(0, 200)) {
        if (api.docOf(`f:${p}`)) continue; // an open file follows the disk itself (workbench.js)
        // a file read already, or a new one while the budget has room: files that keep changing never grow it
        const known = L.paths.has(p);
        if (!known && (L.cut || L.paths.size >= L.max || L.bytes >= L.total)) continue;
        const r = await host.read(p);
        if (r?.gone || r?.error) { if (known && !L.edited.has(p)) drop(m, p); continue; }
        if (typeof r?.text !== 'string' || r.cut) continue;
        if (!known && (r.text.length > L.each || L.bytes + r.text.length > L.total)) continue;
        put(m, p, r.text);
        if (!known) L.bytes += r.text.length;
      }
      L.count = L.paths.size;
    }
    const word = () => ({ off: '', none: '', loading: 'JS/TS: reading the project…', failed: 'JS/TS: off', on: `JS/TS: ${plural(L.count, 'file')}${L.cut ? '+' : ''}` })[L.state] ?? '';

    return {
      id: 'lang',
      api: { state: () => ({ state: L.state, count: L.count, cut: L.cut, why: L.why }), reload: () => L.m && load(L.m) },
      monaco(m) { L.m = m; },
      keeps: (path) => L.paths.has(path),
      edited: (path) => L.edited.has(path),
      changed(paths) { if (paths) refresh(paths); },
      model(doc) {
        L.edited.delete(doc.path);
        if (!CODE.test(doc.path)) return;
        L.near = [doc.path, ...L.near.filter((p) => p !== doc.path)].slice(0, 8);
        if (!L.m) return;
        if (L.state === 'off') return load(L.m); // the first code file opened: now the project
        // one outside the files read: the nearest ones to it take their place
        if (L.state === 'on' && L.cut && !L.paths.has(doc.path)) { clearTimeout(L.again); L.again = setTimeout(() => L.m && load(L.m), 300); }
      },
      foot: () => (word() ? [h('button', { type: 'button', title: L.state === 'on' ? `Go to definition (F12), references (⇧F12), rename (F2) and hover reach every one of these files${L.cut ? ' (the project is bigger: the first ones only)' : ''}` : L.why ?? '', onclick: () => L.state !== 'loading' && L.m && load(L.m) }, word())] : []),
      commands: () => (L.m ? [
        { title: 'Language: Read the Project\'s Code Again', k: '', run: () => load(L.m) },
        { title: 'Go to Definition', k: 'F12', run: () => run('editor.action.revealDefinition') },
        { title: 'Go to References', k: '⇧F12', run: () => run('editor.action.goToReferences') },
        { title: 'Rename Symbol', k: 'F2', run: () => run('editor.action.rename') },
        { title: 'Peek Definition', k: '⌥F12', run: () => run('editor.action.peekDefinition') },
      ] : []),
      dispose() { clearTimeout(L.again); L.opener?.dispose?.(); for (const s of L.subs.values()) s.dispose?.(); },
    };
    // VS Code's editor part has these as commands, not as editor actions (getAction gives none): triggered by name
    function run(id) { const ed = api.now()?.editor; if (!ed) return; ed.focus(); ed.trigger('workbench', id, null); }
  });
})();
