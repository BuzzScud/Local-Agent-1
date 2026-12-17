// The Agent's pages (agent.mjs): the design studio and the layout check, the page question, pages
// opened and read back, and what goes on the Desktop.
// Its methods are put on Agent.prototype by agent.mjs, so this is the Agent: every this.x() is the agent's own.
import { pageWrongQuestion } from './questions.mjs';
import { parseArgs, resolvePath } from './tools.mjs';
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isHomeFolder } from './prompt.mjs';
import { emptyOf, pageReadLine, pageReadNote, readPage } from './page-read.mjs';
import { askedThing, briefAsk, designSettings, parseBrief, savePick } from './design.mjs';
import { complete } from '../flows/llm.mjs';
import { HOME } from '../../../models/index.mjs';
import { buildNote, buildStyles, isBuilt, readTheme, themeFor, withLook } from './studio.mjs';
import { lookTheme } from './library.mjs';
import { addRule, baseCss, fillBase, hasStylesOf, markOffered, offeredBefore, projectDesignMd, writeDesignMd, yourDesignMd } from './design-system.mjs';
import { pagePictures } from '../flows/page-pictures.mjs';
import { findChrome, layoutCheck, layoutNote, needsServer, pagesToCheck } from '../flows/layoutcheck.mjs';
import { quoteProblems, styleProblems } from '../flows/page-truth.mjs';
import { findProjects, foldersNamed, projectsNamed } from './projects.mjs';
import { findRepo } from '../shared/repo.mjs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { wantsDesktop } from '../flows/words.mjs';
import { canQuickLook, reviewPageSheet, screenshotPage } from './helper-models.mjs';
import { CHECK_IT, asksForWork, auto, looksGood, missingParts, wantsCheck } from './agent-said.mjs';

// Look and fix twice (plan A, 18 Oct 2026): the most rounds of the layout check and the scored look before you are asked.
const POLISH_ROUNDS = 2;
// The page plan's limit (16 Dec 2026): six lines take 5-10 s, but on a crowded server (the M2, hearth 4.0 beside two 200k
// Cline chats) it wrote at 3 words a second and held the real work back 147 s with only "planning the page" on screen.
// Past this it is skipped, said in a line, and the work starts. AGENTIC_DESIGN_BRIEF_MS changes it.
export const BRIEF_MAX_MS = () => Math.max(1000, Number(process.env.AGENTIC_DESIGN_BRIEF_MS) || 25_000);

export class PagesPart {
  // Outside a project, a request naming one ("the chart bug in MAIN2026") asks
  // once whether to work there. Each project is offered once a session.
  async offerProject(text, signal) {
    const home = this.home ?? homedir();
    this.namedFolder = null;
    // Only from the home folder or its Desktop, Documents and Downloads.
    if (!isHomeFolder(this.cwd, home)) return null;
    this.projects ??= findProjects(home);
    this.offered ??= new Set();
    const projects = projectsNamed(text, this.projects, this.cwd);
    // A folder the request names by its path, a code project or not (4 Oct 2026, the owner's pick: ask
    // "Work in that folder?"; either way the checks the home folder turns off work for it: turn.workFolder).
    // The app's own folder is never offered: it is where Agentic Coder itself lives (17 Dec 2026, a
    // screenshot of the "Work in …?" box named that folder, and a start that dropped the screenshot asked to move there).
    const named = projects.length ? projects : foldersNamed(text, this.cwd, home, findRepo());
    this.namedFolder = named.length === 1 ? named[0] : null;
    const found = named.filter((d) => !this.offered.has(d));
    if (!found.length || found.length > 4) return null;
    for (const d of found) this.offered.add(d);
    const tilde = (p) => (p === home ? '~' : p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p);
    const one = found.length === 1;
    const code = found.some((d) => this.projects.includes(d));
    const question = `${one ? `Work in ${tilde(found[0])}?` : `Work in which ${code ? 'project' : 'folder'}?`} ${code ? 'Agentic Coder then uses its tests and its AGENTS.md, and its' : 'Agentic Coder then starts there:'} commands can only change files there, until /clear.`;
    // Staying is the first choice, so enter keeps you where you started: a
    // pasted command that named the app's own repo once moved it there, and the
    // next request's page could not reach the Desktop (28 Sep).
    const options = [`No, stay in ${tilde(this.cwd)}`, ...found.map((d) => (one ? `Yes, work in ${basename(d)}` : tilde(d)))];
    const id = `project_${Date.now()}`;
    this.emit('tool-ask', { id, name: 'Ask', label: 'Ask', arg: question });
    const answer = await this.ask({ id, name: 'Ask', args: { question, options }, prepared: {}, label: 'Ask', arg: question });
    if (signal?.aborted) return { stop: 'interrupted' };
    const said = (answer.text ?? answer.feedback ?? '').trim();
    if (answer.choice === 'no' && !said) return { stop: 'declined' };
    this.emit('tool', { id, name: 'Ask', label: 'Ask', arg: question, view: { kind: 'answer', question, text: said } });
    const pick = one ? (/^(yes|y|ok|okay|sure|yep|go)\b/i.test(said) ? found[0] : null) : found.find((d) => said === tilde(d) || said === d);
    if (!pick) return null;
    this.moveTo(pick);
    // /rewind copies the new folder before anything in it changes.
    try { await this.rewind?.whenMoved(); } catch {}
    this.emit('note', { text: `Working in ${tilde(pick)} now: its tests and AGENTS.md, and commands can only change files there.`, tone: 'dim' });
    return { moved: pick };
  }

  // The design studio's build of a page this turn changed: the text for the
  // model, or null (studio off, not a studio turn and never built, or a plain-CSS
  // page). A stock colour it used is said in the same reply.
  async buildStudio(prepared) {
    const design = designSettings(this.designSaved);
    let html = '';
    try { html = readFileSync(prepared.abs, 'utf8'); } catch { return null; }
    if (!isBuilt(html) && !(design.studio && this.turn?.studio)) return null;
    // A look the request asked for (library.mjs): its meta line on the page, and its colours in the build.
    html = withLook(html, this.turn?.studio?.look);
    let r;
    // A project's own DESIGN.md (design-system.mjs): its colours, unless the request named a look.
    const theme = this.turn?.projectLook && !this.turn?.studio?.look ? lookTheme(this.turn.projectLook, readTheme()) : themeFor(html);
    try { r = await buildStyles(html, { theme }); } catch (e) {
      this.emit('note', { text: `Could not build the styles into ${prepared.rel}: ${e.message}.`, tone: 'warn' });
      return null;
    }
    if (r.skipped) return null;
    try { writeFileSync(prepared.abs, r.html); } catch (e) { this.emit('note', { text: `Could not save the built styles into ${prepared.rel}: ${e.code ?? e.message}.`, tone: 'warn' }); return null; }
    this.emit('note', { text: `Built the styles into ${prepared.rel} (${r.classes} classes, ${(r.bytes / 1024).toFixed(1)} KB, ${(r.ms / 1000).toFixed(1)} s)${r.cdn ? ', in place of the Tailwind link' : ''}${r.stock.length ? `; not in your theme: ${r.stock.join(', ')}` : ''}.`, tone: r.stock.length ? 'warn' : 'dim' });
    return buildNote(prepared.rel, r);
  }

  // The base styles a page asked for with its marks (design-system.mjs fillBase, 13 Dec 2026): the whole of
  // DESIGN/bank/base.css put between them after every save, so a model never types it out (hearth's copy stopped at
  // line 61 of 102 and the page's table and toast drew bare). The text for the model the first time a turn fills a
  // page, else null.
  fillBasePage(prepared) {
    let html = '';
    try { html = readFileSync(prepared.abs, 'utf8'); } catch { return null; }
    const r = fillBase(html);
    if (!r) return null;
    try { writeFileSync(prepared.abs, r.html); } catch (e) { this.emit('note', { text: `Could not fill in the base styles in ${prepared.rel}: ${e.code ?? e.message}.`, tone: 'warn' }); return null; }
    const told = (this.turn && (this.turn.basedPages ??= new Set())) || new Set();
    if (told.has(prepared.rel)) return null;
    told.add(prepared.rel);
    this.emit('note', { text: `Filled in the base styles in ${prepared.rel} (DESIGN/bank/base.css, ${(r.bytes / 1024).toFixed(1)} KB, one line).`, tone: 'dim' });
    return `Agentic Coder filled in the whole of DESIGN/bank/base.css between the base marks of ${prepared.rel}, as one line: Read shows it folded, and it is filled in again after every save, so write the page's own styles after it, never inside it.`;
  }

  // What a saved page claims that is not so (flows/page-truth.mjs, 13 Dec 2026): code quoted under a file and line that
  // the file does not have there, and styles the page uses but never gives. A file a quote names is found from the
  // working folder or among the files this conversation read (hearth's page named them from the repo's root while it
  // worked from the Desktop).
  pageTruth(html) {
    const seen = this.readFiles?.paths?.() ?? [];
    const roots = [this.cwd, this.turn?.workFolder].filter(Boolean);
    const cache = new Map();
    const find = (path) => {
      if (cache.has(path)) return cache.get(path);
      const clean = path.replace(/^~\//, `${homedir()}/`).replace(/^\.\//, '');
      const tries = [...(clean.startsWith('/') ? [clean] : roots.map((r) => resolve(r, clean))), ...seen.filter((a) => a.endsWith(`/${clean}`))];
      let file = null;
      for (const abs of tries) {
        try { if (statSync(abs).isFile() && statSync(abs).size < 2_000_000) { file = { rel: path, lines: readFileSync(abs, 'utf8').split('\n') }; break; } } catch {}
      }
      cache.set(path, file);
      return file;
    };
    try { return [...quoteProblems(html, { find }), ...styleProblems(html, { base: baseCss() })]; } catch { return []; }
  }

  // The layout check of the pages this message changed (flows/layoutcheck.mjs):
  // the text for the model when something is broken, else null. `again`: a
  // look after its fix, which says what is left. `send`: what it finds goes
  // back to the model (the first look, and the second of LAYOUT_ROUNDS).
  // `quiet`: no notes (the look at the end of the turn, see stillBroken).
  async checkLayout(again = false, { quiet = false, send = !again } = {}) {
    if (!designSettings(this.designSaved).check || !(this.turn?.startTexts?.size || this.madePages().length)) return null;
    const pages = pagesToCheck(this.cwd, [...(this.turn.startTexts?.keys() ?? []), ...this.madePages()]);
    if (!pages.length) return null;
    const chrome = findChrome();
    if (!chrome) {
      if (!this.layoutTold) { this.layoutTold = true; this.emit('note', { text: 'Layout check skipped: no headless Chrome on this Mac (Chrome, or Playwright\'s own).', tone: 'dim' }); }
      return null;
    }
    const notes = [];
    const left = [];
    let ran = 0;
    for (const rel of pages) {
      const abs = resolvePath(this.cwd, rel).abs;
      let html = '';
      try { html = readFileSync(abs, 'utf8'); } catch { continue; }
      const server = needsServer(html);
      if (server) { this.emit('note', { text: `Layout check skipped for ${rel}: ${server}.`, tone: 'dim' }); continue; }
      const truth = this.pageTruth(html);
      const r = await layoutCheck(abs, { chrome });
      if (r.skipped) {
        this.emit('note', { text: `Layout check skipped for ${rel}: ${r.skipped}.`, tone: 'dim' });
        if (!truth.length) continue;
        Object.assign(r, { problems: [], secs: 0 });
      }
      r.problems = [...(r.problems ?? []), ...truth];
      ran++;
      const n = r.problems.length;
      // `check` is the same result for the screen, which draws it as a step with each problem named.
      const check = { page: rel, problems: r.problems, secs: r.secs, again, sent: send };
      if (quiet) { if (n) left.push({ page: rel, problems: r.problems }); continue; }
      if (!n) this.emit('note', { text: `Layout check, ${rel}: nothing broken at 1440 px, on a phone or in dark mode (${r.secs.toFixed(1)} s).`, tone: 'dim', check });
      else this.emit('note', { text: `Layout check, ${rel}: ${n} problem${n === 1 ? '' : 's'}${again ? ' left' : ''} (${r.secs.toFixed(1)} s)${send ? ', sent back to fix.' : `: ${r.problems.slice(0, 3).join(' ')}`}`, tone: 'warn', check });
      if (n) { notes.push(layoutNote(rel, r.problems, again)); left.push({ page: rel, problems: r.problems }); }
    }
    // After its fix: what is still broken, and how many edits the turn had then.
    if (this.turn && again) { this.turn.layoutLeft = left.length ? left : null; this.turn.editsAtLook = this.turn.edits ?? 0; }
    if (quiet) return null;
    // ran: the pages really opened (not skipped); found: each problem, for the question after it (askPage).
    if (this.turn) this.turn.layout = { pages, problems: notes.length, again, ran, found: left.flatMap((p) => p.problems) };
    return notes.length ? notes.join('\n\n') : null;
  }

  // Look first, check after (the user's pick, 1 Oct 2026): a page saved for a request opens in
  // the browser and you are asked before anything checks it. On Bonsai at 16k the invoice page
  // was saved 6 minutes in and the checks after it took the next 14 (its own commands, then the
  // layout check sending it back). "Check it for me" runs the layout check (under a second, no
  // model) and asks again before anything goes back to be fixed; what you type goes to the model.
  // /design ask off (or AGENTIC_LAYOUT_ASK=off): the checks run by themselves, as before.
  askFirst() {
    return Boolean(this.pageAsk && this.turn && designSettings(this.designSaved).ask && asksForWork(this.turn.request));
  }

  // The page a Write of this reply saved, ready to look at: an .html file whose own files (a
  // script or style sheet it links by a relative path) are there too. One that still waits
  // for its app.js is not finished, so the turn goes on.
  savedPage(calls) {
    for (const c of [...calls].reverse()) {
      const path = parseArgs('Write', c.args).args?.path;
      if (!path || !/\.html?$/i.test(path)) continue;
      const { abs, rel, inside } = resolvePath(this.cwd, path);
      if (!inside) continue;
      let html = '';
      try { html = readFileSync(abs, 'utf8'); } catch { continue; }
      if (missingParts(html, dirname(abs)).length) continue;
      return rel;
    }
    return null;
  }

  // → { end: reason } the turn stops here · { send, fix } go on with that message · {} nothing to ask.
  //   saved: asked right after the Write, before the model's reply (the app says the last line).
  //   again: a look after a fix you asked for.
  async askPage(pages, signal, { saved = false, again = false } = {}) {
    const t = this.turn;
    const names = pages.map((p) => basename(p)).join(' and ');
    const it = pages.length === 1 ? 'it' : 'them';
    const mtimes = () => pages.map((p) => { try { return statSync(resolvePath(this.cwd, p).abs).mtimeMs; } catch { return 0; } }).join();
    const end = (line) => { if (saved) this.finishLine(line); return { end: 'done' }; };
    if (!t.checkWanted) {
      // Asked already, and the page has not changed since: nothing new to look at.
      if (t.askedAt === mtimes()) return {};
      t.pageAsked = (t.pageAsked ?? 0) + 1;
      t.askedAt = mtimes();
      const opened = await this.openPages(pages);
      const canCheck = designSettings(this.designSaved).check && Boolean(findChrome());
      const question = `${names} ${pages.length === 1 ? 'is' : 'are'} saved${opened ? ' and open in your browser' : ''}${this.polishSaid()}. Have a look: is ${it} right?`;
      const id = `page_${Date.now()}`;
      this.emit('tool-ask', { id, name: 'Ask', label: 'Ask', arg: question });
      const answer = await this.ask({ id, name: 'Ask', kind: 'page', args: { question, options: ['Looks good', ...(t.design ? ['Not quite'] : []), ...(canCheck ? [CHECK_IT] : [])] }, prepared: {}, label: 'Ask', arg: question });
      if (signal?.aborted) return { end: 'interrupted' };
      const text = (answer.text ?? answer.feedback ?? '').trim();
      if (answer.choice === 'no' && !text) return { end: 'declined' }; // "Stop here"
      this.emit('tool', { id, name: 'Ask', label: 'Ask', arg: question, view: { kind: 'answer', question, text: text || 'Looks good' } });
      if (!text || looksGood(text)) { await this.offerPick(pages, signal); await this.offerDesignMd(pages, signal); return end(`Saved ${pages.join(' and ')}. You looked at ${it} and said ${it} looks good, so nothing more was checked.`); }
      if (!wantsCheck(text) || !canCheck) {
        // "No, this is wrong" and little more: what is wrong, as choices; then back with that and the request.
        let what = '';
        const wrong = /^\W*(no|nope|wrong|not right|not quite|this is wrong|that'?s wrong|incorrect|bad)\b/i.test(text) && text.split(/\s+/).length <= 8;
        if (wrong) {
          const q = pageWrongQuestion(names);
          const id2 = `pagewrong_${Date.now()}`;
          this.emit('tool-ask', { id: id2, name: 'Ask', label: 'Ask', arg: q.question });
          const a2 = await this.ask({ id: id2, name: 'Ask', kind: 'page', args: q, prepared: {}, label: 'Ask', arg: q.question });
          if (signal?.aborted) return { end: 'interrupted' };
          what = String(a2.text ?? a2.feedback ?? '').trim();
          if (what) this.emit('tool', { id: id2, name: 'Ask', label: 'Ask', arg: q.question, view: { kind: 'answer', question: q.question, text: what } });
        }
        // What the user says in their own words can be kept for every page (plan A: "Not quite keeps a rule").
        const own = wrong ? (pageWrongQuestion(names).options.includes(what) ? '' : what) : text;
        if (own) await this.offerRule(own, signal);
        if (signal?.aborted) return { end: 'interrupted' };
        // An instruction ("make the total bold") goes back as it was; "wrong" with its detail and the request.
        if (!wrong) return { send: `[Page] You stopped after saving ${names} so the user could look at ${it}. The user answered: ${text}\nFollow that.` };
        const asked = String(t.task ?? t.request ?? '').split('\n\n(')[0].replace(/\s+/g, ' ').trim();
        const hint = this.rememberHint('corrected');
        return { send: `[Page] You stopped after saving ${names} so the user could look at ${it}. The user answered: ${text}${what ? `\nWhat is wrong, in their words: ${what}` : ''}\nTheir request, to hold the page against: "${asked.length > 900 ? `${asked.slice(0, 899)}…` : asked}"\nFollow that.${hint ? `\n${hint}` : ''}` };
      }
      t.checkWanted = true;
    }
    const found = await this.checkLayout(again, { send: false });
    if (signal?.aborted) return { end: 'interrupted' };
    if (!found) return end(`Saved ${pages.join(' and ')}. ${t.layout?.ran ? 'The page check found nothing broken.' : 'The page check could not run (the line above says why).'}`);
    const n = t.layout?.found?.length || 1;
    const question = `The page check found ${n === 1 ? 'a problem' : `${n} problems`}${again ? ' left after the fix' : ''} (above). Fix ${n === 1 ? 'it' : 'them'}?`;
    const id = `pagefix_${Date.now()}`;
    this.emit('tool-ask', { id, name: 'Ask', label: 'Ask', arg: question });
    const answer = await this.ask({ id, name: 'Ask', kind: 'page', args: { question, options: [n === 1 ? 'Fix it' : 'Fix them', 'Leave it'] }, prepared: {}, label: 'Ask', arg: question });
    if (signal?.aborted) return { end: 'interrupted' };
    const text = (answer.text ?? answer.feedback ?? '').trim();
    if (answer.choice === 'no' && !text) return { end: 'declined' };
    this.emit('tool', { id, name: 'Ask', label: 'Ask', arg: question, view: { kind: 'answer', question, text } });
    if (/^(fix|yes|y|ok|okay|go|sure|do it)\b/i.test(text)) return { send: auto(found), fix: true };
    if (/^(leave|no|n|skip)\b/i.test(text)) return end(`Saved ${pages.join(' and ')}. You chose to leave what the page check found.`);
    return { send: `[Page check] The page check found this:\n\n${found}\n\nThe user answered: ${text}\nFollow that.`, fix: true };
  }

  // The pages, opened in your browser by the app (openPage): true when any is open. A page is
  // opened again only once it changed, and deliverDesktop does not open it a second time.
  async openPages(pages) {
    if (!this.openPage) return false;
    const t = this.turn;
    t.opened ??= new Map();
    let any = false;
    for (const rel of pages) {
      const abs = resolvePath(this.cwd, rel).abs;
      let mtime = 0;
      try { mtime = statSync(abs).mtimeMs; } catch { continue; }
      if (t.opened.get(abs) === mtime) { any = true; continue; }
      try { await this.openPage(abs); } catch (e) { this.emit('note', { text: `Could not open ${this.tilde(abs)}: ${e.message}.`, tone: 'warn' }); continue; }
      t.opened.set(abs, mtime);
      any = true;
      this.emit('note', { text: `Opened ${this.tilde(abs)} in your browser.`, tone: 'dim' });
    }
    return any;
  }

  // The turn's last reply, said by the app when it ends at a question of its own (askPage
  // right after a Write): the conversation gets its answer, and the screen shows it.
  finishLine(text) {
    this.messages.push({ role: 'assistant', content: text });
    this.emit('assistant', { text, reasoning: '', secs: 0, thinkSecs: 0, tokens: 0, final: true });
  }

  // The Desktop, as `~/…` for the screen, and whether this folder's commands
  // can write there (started from the home folder or the Desktop itself).
  get desktopDir() { return join(this.home, 'Desktop'); }
  desktopInside() { return this.desktopDir === this.cwd || this.desktopDir.startsWith(`${this.cwd}/`); }
  // The Desktop from a project folder, outside the fence (3 Oct 2026, the user's ask: "allow them to
  // think and write on my desktop"; the file had gone into the project as Desktop/CodeIndex-Helper.md
  // and every mv out was refused). Once a request in this conversation asked for a file there, a new
  // file goes right on it with Write, and the files it made there may be read and edited again.
  // Nothing else: not your files already there, not its folders (your other projects), no commands.
  desktopOpen(name, abs) {
    if (this.desktopInside() || dirname(abs) !== this.desktopDir) return false;
    if (this.desktopMade?.has(abs)) return name === 'Read' || name === 'Edit' || name === 'Write';
    return name === 'Write' && Boolean(this.desktopAsked) && !existsSync(abs);
  }
  // Files and folders you dropped into the window (app/attach.mjs) may be read where they are, outside
  // the fence (8 Oct 2026: a big one's first part goes with the message, and the model is told where
  // the rest is): the copy, its text, a folder and what is in it. Read, List and Search only, never a
  // change and never a command; nothing else outside the project.
  allowAttached(paths) { this.attachedPaths ??= new Set(); for (const p of paths ?? []) if (p) this.attachedPaths.add(resolve(p)); }
  attachedOpen(name, abs) {
    if (!['Read', 'List', 'Search'].includes(name) || !this.attachedPaths?.size) return false;
    for (const p of this.attachedPaths) if (abs === p || abs.startsWith(`${p}/`)) return true;
    return false;
  }
  tilde(p) { return p === this.home ? '~' : p.startsWith(`${this.home}/`) ? `~${p.slice(this.home.length)}` : p; }
  // The pages this message changed that are somewhere else than the Desktop
  // (one moved there since is gone from where it was, so it is not counted).
  pagesOffDesktop() {
    const t = this.turn;
    if (!t?.startTexts) return [];
    const out = [];
    for (const rel of [...t.startTexts.keys()].filter((r) => /\.html?$/i.test(r))) {
      const abs = resolvePath(this.cwd, rel).abs;
      if (!existsSync(abs) || abs.startsWith(`${this.desktopDir}/`)) continue;
      out.push({ rel, abs });
    }
    return out.slice(0, 2);
  }
  // Where a page goes on the Desktop: its own name, or name-v2, -v3… when a
  // page of that name is there already (the user keeps the original).
  desktopTarget(abs) {
    const name = basename(abs);
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let target = join(this.desktopDir, name);
    for (let v = 2; existsSync(target); v++) target = join(this.desktopDir, `${stem}-v${v}${ext}`);
    return target;
  }

  // The end of a turn that made a page "on my desktop", on the app's screen
  // (openPage): what the model cannot do from inside the fence. A page still
  // somewhere else is offered to be copied to the Desktop (the user's pick,
  // 30 Sep: ask each time), and the page on the Desktop opens in the browser.
  async deliverDesktop(reason) {
    const t = this.turn;
    if (!this.openPage || reason !== 'done' || !t?.changed || !t.startTexts || !asksForWork(t.request) || !wantsDesktop(t.request)) return;
    const pages = [];
    for (const rel of [...t.startTexts.keys()].filter((r) => /\.html?$/i.test(r))) {
      const abs = resolvePath(this.cwd, rel).abs;
      // Moved to the Desktop with a Bash mv: there under its own name, changed in this message.
      const moved = join(this.desktopDir, basename(abs));
      if (!existsSync(abs)) { try { if (statSync(moved).mtimeMs >= t.since - 1000) pages.push(moved); } catch {} continue; }
      if (abs.startsWith(`${this.desktopDir}/`)) { pages.push(abs); continue; }
      const target = this.desktopTarget(abs);
      const question = `Copy ${basename(abs)} to your Desktop${basename(target) !== basename(abs) ? ` as ${basename(target)}` : ''}? It is in ${this.tilde(dirname(abs))} now.`;
      const id = `desktop_${Date.now()}`;
      this.emit('tool-ask', { id, name: 'Ask', label: 'Ask', arg: question });
      const answer = await this.ask({ id, name: 'Ask', args: { question, options: ['Yes, copy it', 'No, leave it there'] }, prepared: {}, label: 'Ask', arg: question });
      const said = (answer.text ?? '').trim();
      const yes = answer.choice === 'yes' || answer.choice === 'always' || /^(yes|y|ok|okay|sure|copy)\b/i.test(said);
      this.emit('tool', { id, name: 'Ask', label: 'Ask', arg: question, view: { kind: 'answer', question, text: said || (yes ? 'yes' : 'no') } });
      if (!yes) continue;
      try { copyFileSync(abs, target); } catch (e) { this.emit('note', { text: `Could not copy ${basename(abs)} to the Desktop: ${e.code ?? e.message}.`, tone: 'warn' }); continue; }
      this.emit('note', { text: `Copied to ${this.tilde(target)}.`, tone: 'dim' });
      pages.push(target);
    }
    for (const page of pages.slice(0, 2)) {
      // Open already as it is now (askPage opened it for you to look at): not a second time.
      try { if (t.opened?.get(page) === statSync(page).mtimeMs) continue; } catch {}
      try { await this.openPage(page); this.emit('note', { text: `Opened ${this.tilde(page)} in your browser.`, tone: 'dim' }); } catch (e) { this.emit('note', { text: `Could not open ${this.tilde(page)}: ${e.message}.`, tone: 'warn' }); }
    }
  }

  // Who looks at a picture of a page (8 Oct 2026, the owner's pick "the one I'm on"): the model the window
  // is on, when it is on another machine and can see (Qwen3.6 on the Ollama service, gemma4 on the other);
  // else UI design · checks (/subagents), another model on the same Ollama service. Before, only that
  // helper looked, so a main model that sees never did. Not the Claude API, not this Mac's model, for now.
  // Since 18 Oct 2026 every model (the owner: "Both, same quality", then "i do want this to be apart of any model used in
  // the agentic coder"): the Claude API, a service's model and the one on this Mac, whichever sees; else the helper.
  pageReviewer() {
    if (this.isHelper) return null;
    if (this.canSee) return { model: this.model, name: this.model.remote?.model ?? this.model.name };
    const use = this.helperUse('designCheck');
    return use ? { use, name: use.model } : null;
  }

  // Fix + review, then ask (8 Oct 2026, the owner's pick): a page saved for a request is not shown to you as the
  // model first wrote it. Since 18 Oct 2026 (plan A, "look and fix twice"), up to POLISH_ROUNDS rounds, each the layout
  // check (under a second, no model) and the reviewer's scores on the page four ways (lookAtPages); what either finds
  // goes back as one message; a round that finds nothing ends it, and then it opens and you are asked (askPage).
  // /design polish off (AGENTIC_DESIGN_POLISH=off): asked at once, as before. → the text that goes back, or null.
  async polishPage(signal) {
    const t = this.turn;
    if (!t || !designSettings(this.designSaved).polish) return null;
    t.polish ??= {};
    if (t.polish.done || (t.polish.rounds ?? 0) >= POLISH_ROUNDS || signal?.aborted) return null;
    t.polish.rounds = (t.polish.rounds ?? 0) + 1;
    const found = await this.checkLayout(t.polish.rounds > 1, { send: true });
    if (found) { t.polish.broken = Math.max(t.polish.broken ?? 0, t.layout?.found?.length ?? 1); t.polish.brokenRounds = (t.polish.brokenRounds ?? 0) + 1; }
    const looks = signal?.aborted ? null : await this.lookAtPages(signal);
    const back = [found, looks].filter(Boolean);
    if (!back.length) t.polish.done = true;
    return back.length ? back.join('\n\n') : null;
  }

  // What went before you were asked, for the question: '' when nothing ran.
  polishSaid() {
    const p = this.turn?.polish;
    if (!p || (!this.turn.layout?.ran && !p.looked)) return '';
    const parts = [p.broken ? `${p.broken} layout problem${p.broken === 1 ? '' : 's'} sent back${p.brokenRounds > 1 ? `, ${p.brokenRounds} rounds` : ''}` : this.turn.layout?.ran ? 'nothing broken' : '', p.looked ? (p.looks ? `${p.looks} design note${p.looks === 1 ? '' : 's'} from ${p.looked} sent back` : `${p.looked} saw nothing off`) : '', p.score != null ? `its design score ${p.score}/5${p.first != null && p.first !== p.score ? ` (from ${p.first})` : ''}` : ''].filter(Boolean);
    return parts.length ? ` (checked first: ${parts.join(', ')})` : '';
  }

  // The page plan (design.mjs briefAsk; the owner's pick "Plan before writing"): six lines from the model
  // the window is on, before its first step on a page request. On every model since 18 Oct 2026 (before, only one on
  // another machine), with /design plan on (AGENTIC_DESIGN_BRIEF). → the plan, or null.
  async pageBrief(request, notes, signal) {
    if (!designSettings(this.designSaved).brief || this.isHelper) return null;
    this.emit('busy', { task: 'planning the page' });
    const { system, user } = briefAsk(request, notes);
    const max = BRIEF_MAX_MS();
    const late = AbortSignal.timeout(max);
    try {
      const r = await complete({ url: this.url, model: this.model, system, user, maxTokens: 400, temperature: 0.2, thinking: false, signal: signal ? AbortSignal.any([signal, late]) : late, what: 'the page plan' });
      const brief = parseBrief(r.text);
      this.emit('note', brief ? { text: `Page plan (${r.secs.toFixed(1)} s): ${brief.split('\n').join(' · ')}`, tone: 'dim', fold: true } : { text: `Page plan skipped: the answer did not hold its six lines (${r.secs.toFixed(1)} s).`, tone: 'dim' });
      return brief;
    } catch (e) {
      if (signal?.aborted) throw e;
      if (late.aborted) {
        this.emit('note', { text: `Page plan skipped: the model took over ${Math.round(max / 1000)} s (a busy server), so the work starts without it.`, tone: 'dim' });
        return null;
      }
      this.emit('note', { text: `Page plan skipped: ${e.message}.`, tone: 'dim' });
      return null;
    }
  }

  // "Not quite" (plan A, 18 Oct 2026): what you say is wrong with a page, in your own words, can be kept for every page
  // from now on, under "Your rules" in your DESIGN.md (design-system.mjs addRule). Asked once a message, design pages only.
  async offerRule(rule, signal) {
    const t = this.turn;
    const said = String(rule ?? '').replace(/\s+/g, ' ').trim();
    if (!t?.design || t.ruleOffered || this.isHelper || !yourDesignMd() || said.length < 6 || said.length > 240) return;
    t.ruleOffered = true;
    const question = `Keep this for every page from now on? "${said}"`;
    const id = `pagerule_${Date.now()}`;
    this.emit('tool-ask', { id, name: 'Ask', label: 'Ask', arg: question });
    const answer = await this.ask({ id, name: 'Ask', kind: 'page', args: { question, options: ['Just this page', 'Keep it as a rule'] }, prepared: {}, label: 'Ask', arg: question });
    if (signal?.aborted) return;
    const text = String(answer.text ?? answer.feedback ?? '').trim();
    const keep = /\b(keep|rule|always|yes)\b/i.test(text) && !/^just\b/i.test(text);
    this.emit('tool', { id, name: 'Ask', label: 'Ask', arg: question, view: { kind: 'answer', question, text: text || 'Just this page' } });
    if (!keep) return;
    try { if (addRule(said)) this.emit('note', { text: 'Kept in your DESIGN.md (DESIGN/DESIGN.md) under Your rules: every page gets it from now on.', tone: 'dim' }); } catch (e) { this.emit('note', { text: `Could not keep it: ${e.code ?? e.message}.`, tone: 'warn' }); }
  }

  // A DESIGN.md offered once a project (plan A: "Your look, then offer one"): a project with styles of its own and no
  // DESIGN.md gets your look; after a page you call good there, it is asked once whether to write one from its styles
  // (design-system.mjs writeDesignMd), so later pages keep the project's look. Not in the home folder or on the Desktop.
  async offerDesignMd(pages, signal) {
    const t = this.turn;
    const cwd = this.cwd;
    if (!t?.design || t.mdOffered || this.isHelper || !cwd) return;
    t.mdOffered = true;
    const project = existsSync(join(cwd, '.git')) || existsSync(join(cwd, 'package.json'));
    if (!project || isHomeFolder(cwd) || resolve(cwd) === join(homedir(), 'Desktop') || projectDesignMd(cwd) || offeredBefore(HOME, cwd) || !hasStylesOf(cwd, pages)) return;
    const question = `${basename(cwd)} has no DESIGN.md: pages here took your look. Write one from the project's own styles, so the pages made here keep its look?`;
    const id = `designmd_${Date.now()}`;
    this.emit('tool-ask', { id, name: 'Ask', label: 'Ask', arg: question });
    const answer = await this.ask({ id, name: 'Ask', kind: 'page', args: { question, options: ['Yes, write DESIGN.md', 'No'] }, prepared: {}, label: 'Ask', arg: question });
    if (signal?.aborted) return;
    const text = String(answer.text ?? answer.feedback ?? '').trim();
    const yes = answer.choice === 'yes' || /^(yes|y|write|ok|okay|sure)\b/i.test(text);
    this.emit('tool', { id, name: 'Ask', label: 'Ask', arg: question, view: { kind: 'answer', question, text: text || (yes ? 'Yes, write DESIGN.md' : 'No') } });
    markOffered(HOME, cwd, yes ? 'yes' : 'no');
    if (!yes) return;
    try {
      const r = writeDesignMd(cwd);
      this.emit('note', r.abs ? { text: `Wrote DESIGN.md from ${basename(cwd)}'s styles: pages made here keep its look. Edit it to change them.`, tone: 'dim' } : { text: r.exists ? 'This project has a DESIGN.md already.' : 'No styles to read here.', tone: 'dim' });
    } catch (e) { this.emit('note', { text: `Could not write DESIGN.md: ${e.code ?? e.message}.`, tone: 'warn' }); }
  }

  // Learn from "Looks good" (the owner's pick): a page made for a design request that you call good can be
  // kept as one of your picks (design.mjs savePick): a card and the page in "your picks", which later
  // requests for the same kind of thing get as their example. Asked once a message; never saved unasked.
  async offerPick(pages, signal) {
    const t = this.turn;
    if (!t?.design || t.pickOffered || !pages.length || !designSettings(this.designSaved).learn) return;
    t.pickOffered = true;
    const rel = pages[0];
    const thing = askedThing(t.request);
    const question = `Keep ${basename(rel)} as one of your picks? Later requests for ${thing ? `a ${thing.phrase}` : 'a page like it'} get it as their example.`;
    const id = `pagekeep_${Date.now()}`;
    this.emit('tool-ask', { id, name: 'Ask', label: 'Ask', arg: question });
    const answer = await this.ask({ id, name: 'Ask', kind: 'page', args: { question, options: ['Yes, keep it', 'No'] }, prepared: {}, label: 'Ask', arg: question });
    if (signal?.aborted) return;
    const said = String(answer.text ?? answer.feedback ?? '').trim();
    const yes = answer.choice === 'yes' || /^(yes|y|keep|ok|okay|sure)\b/i.test(said);
    this.emit('tool', { id, name: 'Ask', label: 'Ask', arg: question, view: { kind: 'answer', question, text: said || (yes ? 'Yes, keep it' : 'No') } });
    if (!yes) return;
    try {
      const kept = savePick({ abs: resolvePath(this.cwd, rel).abs, request: String(t.task ?? t.request ?? '').split('\n\n(')[0] });
      this.emit('note', kept ? { text: `Kept as DESIGN/${kept.card}, with the page beside it.`, tone: 'dim' } : { text: 'Not kept: there is no design folder (docs/private/design examples).', tone: 'warn' });
    } catch (e) { this.emit('note', { text: `Could not keep ${basename(rel)}: ${e.code ?? e.message}.`, tone: 'warn' }); }
  }

  // Each page this message changed, four ways in one picture (desktop and phone, light and dark: flows/
  // page-pictures.mjs; a desktop picture where Chrome cannot make it), scored by the reviewer on the design guide's six
  // points (helper-models.mjs reviewPageSheet). Answers the message that goes back, or null.
  async lookAtPages(signal) {
    const who = this.pageReviewer();
    if (!who || !(this.turn?.startTexts?.size || this.madePages().length)) return null;
    const use = who.use;
    const pages = pagesToCheck(this.cwd, [...(this.turn.startTexts?.keys() ?? []), ...this.madePages()]);
    if (!pages.length) return null;
    const chrome = findChrome();
    if (!chrome && !canQuickLook()) return null;
    const notes = [];
    const p = (this.turn.polish ??= {});
    for (const rel of pages) {
      const abs = resolvePath(this.cwd, rel).abs;
      const image = (chrome ? await pagePictures(abs, { chrome }) : null) ?? await screenshotPage(abs, chrome);
      if (!image) continue;
      const ways = image.views?.length ? 'four ways' : 'on a desktop';
      this.emit('busy', { task: `${who.name} looks at ${basename(rel)} ${ways}` });
      this.emit('note', { text: `UI design: ${who.name} looks at ${rel} ${ways}…`, tone: 'dim' });
      try {
        const r = await reviewPageSheet({ url: this.url, use, model: use ? undefined : who.model, image, page: rel, request: this.turn.request, brief: this.turn.brief, round: p.rounds ?? 1, signal });
        p.looked = who.name;
        if (r.score != null) { p.first ??= r.score; p.score = r.score; p.scores = r.scores; }
        const scored = r.score != null ? `${r.score}/5 · ${Object.entries(r.scores).map(([k, v]) => `${k} ${v}`).join(' · ')}` : '';
        if (r.ok) { this.emit('note', { text: `UI design: ${who.name} says ${rel} looks right${scored ? ` (${scored})` : ''} (${r.secs.toFixed(0)} s).`, tone: 'dim', check: { title: 'Design look', page: rel, problems: [], ok: scored || 'looks right', where: `${r.secs.toFixed(0)} s` } }); continue; }
        p.looks = (p.looks ?? 0) + r.findings.length;
        this.emit('note', { text: `UI design: ${who.name} sees ${r.findings.length} thing${r.findings.length === 1 ? '' : 's'} to change in ${rel}${scored ? ` (${scored})` : ''}: ${r.findings.join(' · ')}`, tone: 'warn', check: { title: 'Design look', page: rel, problems: r.findings, bad: `${r.findings.length} to change`, where: `${r.secs.toFixed(0)} s`, sent: true } });
        notes.push(`${rel}${r.score != null ? ` (scored ${r.score}/5)` : ''}:\n${r.findings.map((f) => `- ${f}`).join('\n')}`);
      } catch (e) {
        if (signal?.aborted) throw e;
        this.emit('note', { text: `UI design look skipped: ${who.name} did not answer (${e.message}).`, tone: 'dim' });
        return null;
      }
    }
    return notes.length ? `A model that can see looked at the page as a person meets it (a desktop window and a phone, light and dark), as a designer would, and scored it on the design guide (it can be wrong):\n${notes.join('\n')}\nMake the ones that are real with Edit, keeping what already works; then say in one sentence what you changed.` : null;
  }

  // What a reader sees of each page this message wrote (page-read.mjs, at most 3, newest first): a line
  // each on screen, kept for the second look. send: a page mostly empty to a reader is the text that
  // goes back to the model (else null).
  async readPages({ send = true } = {}) {
    const t = this.turn;
    const rels = pagesToCheck(this.cwd, [...(t?.startTexts?.keys() ?? []), ...this.madePages()], 3);
    if (!rels.length) return null;
    let back = null;
    t.pageReads = [];
    t.pageEmpty = new Set();
    for (const rel of rels) {
      const abs = resolvePath(this.cwd, rel).abs;
      this.emit('busy', { task: `opening ${basename(abs)} to see what a reader sees` });
      const read = await readPage(abs);
      if (!read) continue;
      const e = emptyOf(read);
      const said = this.tilde(abs);
      const line = pageReadLine(said, read, e);
      t.pageReads.push(line);
      const sending = send && e.problem && !back;
      if (e.problem) t.pageEmpty.add(said);
      const shown = e.of ? `${e.of - e.empty.length} of ${e.of} sections show text` : `${read.text.toLocaleString('en-US')} characters on screen`;
      const problems = e.problem ? [e.of ? `${e.empty.length} of ${e.of} sections show only their heading: ${e.empty.slice(0, 6).map((x) => x.title || x.id || 'untitled').join(', ')}` : `only ${read.text} characters on screen of ${(read.bytes / 1000).toFixed(1)} KB`, ...(read.errors?.length ? ['a script stopped with an error when it opened'] : [])] : [];
      this.emit('note', { text: `Page check, ${line}${sending ? '; sent back to fill it' : ''}.`, tone: e.problem ? 'warn' : 'dim', check: { title: 'Page check', page: said, problems, ok: shown, bad: shown, where: read.ran ? 'opened in WebKit, scripts run' : 'read as text', sent: sending } });
      if (sending) back = pageReadNote(said, read, e);
    }
    return back;
  }

  // What this message made or changed: its Writes and Edits and the files its commands wrote, each with
  // its size now and, for a page, what the page check found (the "Made" lines under the answer).
  madeSummary() {
    const t = this.turn;
    if (!t || this.isHelper) return [];
    const files = new Map();
    const created = new Set((t.created ?? []).map((c) => resolvePath(this.cwd, String(c)).abs));
    for (const rel of t.startTexts?.keys() ?? []) { const abs = resolvePath(this.cwd, rel).abs; files.set(abs, created.has(abs) || t.startTexts.get(rel) == null); }
    for (const abs of t.madeByCommand?.keys() ?? []) if (!files.has(abs)) files.set(abs, true);
    const out = [];
    for (const [abs, isNew] of files) {
      let bytes;
      try { bytes = statSync(abs).size; } catch { continue; }
      // Inside the project: its path from there; elsewhere with ~ (the page check's lines use ~ throughout).
      const said = this.tilde(abs);
      const page = (t.pageReads ?? []).find((l) => l.startsWith(`${said}:`));
      out.push({ path: abs.startsWith(`${this.cwd}/`) ? relative(this.cwd, abs) : said, bytes, created: isNew, ...(page ? { page: `page check: ${page.slice(said.length + 2)}`, empty: Boolean(t.pageEmpty?.has(said)) } : {}) });
    }
    return out;
  }

  // The pages a command wrote this message (made.mjs), as paths from the project folder.
  madePages() {
    return [...(this.turn?.madeByCommand?.keys() ?? [])].filter((a) => /\.html?$/i.test(a) && existsSync(a)).map((a) => relative(this.cwd, a));
  }
}
