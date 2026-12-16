// The helper models of /subagents at work (2 Oct 2026, the user's picks): other models
// on the same Ollama service as the main one, each with a job. The panel and the
// defaults are terminal/src/app/subagents.mjs; this file is what each job does.
//   pictures     a picture your model cannot see is described by one that can, and
//                the words go in its place
//   side         the summary of a long chat, /btw and a memory save (agent.sideUse)
//   search       the code search's meanings, from the service (RemoteEmbedder)
//   review       a second opinion on a finished change: the request and the diff in,
//                at most three real problems out (or "LGTM")
//   designWrite  a page request runs on this model (agent.turnUse)
//   designCheck  a picture of the page it just built, looked at by a model that sees
// A helper is asked through the main model's endpoint with another model named
// (client.mjs `use`); one that cannot load or answer never stops the work: the job
// falls back to the main model or is skipped, with a note.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { streamChat } from './client.mjs';
import { commandChrome } from '../flows/layoutcheck.mjs';
import { authHeaders, endpointOf } from '../../../models/index.mjs';
import { abilitiesOf } from './abilities.mjs';

export const MAIN = 'main';
// The context each helper is loaded at: small, so it fits beside the main model.
export const HELPER_CTX = { side: 32_768, pictures: 8_192, review: 32_768, designCheck: 16_384, designWrite: null };
// How long the service keeps a helper after its last job (the main model: as long as the window is open).
export const HELPER_KEEP = '30m';

// A job as /subagents saved it, with the service's entry for its model (ollama.mjs),
// as the endpoint override client.mjs takes; undefined when the job is off, has no
// model, or is the main model itself.
export function useOf(job, id) {
  if (!job?.on || !job.model || job.model === MAIN) return undefined;
  const e = job.entry ?? {};
  return { model: job.model, ...(HELPER_CTX[id] ? { numCtx: HELPER_CTX[id] } : {}), thinks: Boolean(e.thinking), tools: e.tools !== false, family: e.family ?? '', keepAlive: HELPER_KEEP };
}

// One answer from a helper, as text: { text, secs, tokS }.
async function helperText({ url, use, messages, maxTokens = 600, thinking = false, effort, model, signal }) {
  const t0 = Date.now();
  let text = '', tokS;
  for await (const ev of streamChat({ url, use, messages, maxTokens, thinking, effort, model, sampling: { temperature: 0.2 }, signal })) {
    if (ev.type === 'text') text += ev.text;
    if (ev.type === 'done') tokS = ev.timings?.predicted_per_second;
  }
  return { text: text.trim(), secs: (Date.now() - t0) / 1000, tokS };
}

// Pictures → words, for a main model that cannot see. question: what you asked with them.
export async function describePictures({ url, use, images, question = '', signal }) {
  const ask = [
    { role: 'system', content: 'You describe pictures for a coding assistant that cannot see them. Be exact and complete: every piece of text you can read (word for word), the layout, any error message, and anything that looks broken or out of place. No guesses about what you cannot see.' },
    { role: 'user', content: `${question ? `The user's message with ${images.length === 1 ? 'this picture' : 'these pictures'}: "${question.slice(0, 600)}"\n\n` : ''}Describe ${images.length === 1 ? 'the picture' : 'each picture in turn'}.`, images },
  ];
  // At most PICTURE_SECS (16 Dec 2026: a helper that never answered held the message on "looks at the picture
  // first…" for good). Past it, the message goes on with a line saying a picture was attached (agent-start.mjs).
  const limit = AbortSignal.timeout(PICTURE_SECS * 1000);
  try {
    return await helperText({ url, use, messages: ask, maxTokens: 700, signal: signal ? AbortSignal.any([signal, limit]) : limit });
  } catch (e) {
    if (limit.aborted && !signal?.aborted) throw new Error(`no answer in ${PICTURE_SECS} s`);
    throw e;
  }
}
export const PICTURE_SECS = Number(process.env.AGENTIC_PICTURE_SECS) || 90;

// The words a description goes into the message as.
export const describedNote = (images, model, text) => `(The user attached ${images.length === 1 ? 'a picture' : `${images.length} pictures`} (${images.map((i) => i.path).join(', ')}). You cannot see ${images.length === 1 ? 'it' : 'them'}; ${model}, which can, describes ${images.length === 1 ? 'it' : 'them'}:\n${text})`;

// A second opinion on a finished change. Answers { ok, findings: [line, …], secs }:
// ok when it found nothing; at most three findings, each one line.
// How it thinks: one that can think does, a little (gpt-oss at its lowest level). On hearth it does not (21 Nov 2026, the
// hearth fit check: a run held on hearth@poseidon-seats had its own 27b read the change with thinking on; it thought for
// 142 s to the end of its 3,000 tokens and wrote no word, so the change was not read at all. hearth's other side jobs
// ask for no thinking either, and its door takes no thinking cap).
export function reviewThink(use, ep) {
  if (!abilitiesOf(ep).sideJobsThink) return false;
  return use?.thinks ? (/gpt-?oss/i.test(`${use.family ?? ''} ${use.model}`) ? 'low' : true) : undefined;
}
export async function reviewChange({ url, use, request, diff, signal, send = helperText }) {
  const ask = [
    { role: 'system', content: 'You review a code change another assistant just made. Report only real problems: bugs, a part of the request not done, something broken or removed by mistake. Not style, not naming, not ideas for more. If there is nothing real, answer exactly: LGTM' },
    { role: 'user', content: `The request:\n${String(request).slice(0, 2000)}\n\nThe change, as its edits in order (a file edited more than once is listed more than once, so the same lines can show twice here without being twice in the file):\n${String(diff).slice(-24_000)}\n\nList at most 3 real problems, one per line, each starting with "- " and naming the file. Or answer LGTM.` },
  ];
  // The room is for the thinking and the answer.
  const think = reviewThink(use, endpointOf(use?.url ?? url));
  let r = await send({ url, use: { ...use, think }, messages: ask, maxTokens: think ? 3000 : 500, signal });
  // It thought to the end of its room and wrote no word (a service takes no thinking cap): once more, thinking off.
  if (think && !r.text) {
    const again = await send({ url, use: { ...use, think: false }, messages: ask, maxTokens: 500, signal });
    r = { ...again, secs: (r.secs ?? 0) + (again.secs ?? 0) };
  }
  return { ...r, ...findingsOf(r.text) };
}

// A picture of a page, looked at by a model that sees, as a designer would (8 Oct 2026: the layout check
// already measures what is broken; what it cannot see is a card stretched across the window, a lone
// square for a sync mark, a main thing that is not first). use: a helper on the service; model: the
// window's own model when it sees (agent-pages.mjs pageReviewer). brief: the page's plan, when one was
// made. Answers { ok, findings, secs }.
const LOOK_OVER = `You review how a web page or component looks, from a screenshot, as a careful designer would. Check:
1. The main thing the request asks for comes first and largest; the eye knows where to start.
2. Sizes fit what it is: a card or widget is card-sized (about 320-440 px wide, centred or in a grid), never stretched across the window; a full page keeps a centred column; nothing is oversized or squeezed.
3. Spacing is even and roomy, and parts line up on shared edges.
4. Every part the request names is there and looks finished: no stray coloured squares, broken image icons, empty placeholder boxes, or an emoji where a real mark belongs.
5. Text is easy to read, buttons look like buttons, and one main action stands out.
Report only what a person would notice at a glance, not taste you cannot point at. If it looks right, answer exactly: LGTM`;
export async function checkPagePicture({ url, use, model, image, page, request, brief, signal }) {
  const ask = [
    { role: 'system', content: LOOK_OVER },
    { role: 'user', content: `The page ${page}, made for this request: "${String(request).slice(0, 600)}".${brief ? `\n\nIts plan:\n${brief}` : ''}\n\nThe screenshot is the page as it opens in a browser window 1440 px wide.\n\nList at most 3 fixes, one per line, each starting with "- ": name the part and what to change (a width, a size, a colour, a spacing, an order). Or answer LGTM.`, images: [image] },
  ];
  const r = await helperText({ url, use, model, messages: ask, maxTokens: 500, signal });
  return { ...r, ...findingsOf(r.text) };
}

// The page four ways, scored (18 Oct 2026, plan A of the design system: "look and fix twice" on every model). One
// picture (flows/page-pictures.mjs: desktop and phone, light above dark), six points each scored 1-5; what scores 3 or
// less goes back with what to change. The scores are kept for the screen and for the before/after (agent-pages.mjs).
export const RUBRIC = [
  ['focus', 'the one thing the page is for comes first and largest; the eye knows where to start'],
  ['spacing', 'even, roomy spacing; related parts close together and groups apart; nothing cramped, stretched or oversized'],
  ['alignment', 'parts line up on shared edges; repeated cards and rows have the same size, parts and ends'],
  ['contrast', 'every word easy to read in light AND in dark; one accent colour; colour used for meaning, not decoration'],
  ['finish', 'one type scale, one corner radius, one look throughout; nothing placeholder, broken, empty or unfinished'],
  ['phone', 'on the phone: one readable column in the same order, nothing cut off or sideways, controls big enough to touch'],
];
export const REVIEW_SHEET = `You review how a web page looks, as a careful designer would, from one picture of it four ways: a desktop window 1440 px wide beside a phone 390 px wide, light mode on top and dark mode below. Score each point from 1 (poor) to 5 (nothing to change):
${RUBRIC.map(([k, w]) => `${k}: ${w}`).join('\n')}
Be strict and specific: 3 or less is something a person notices at a glance. Judge only what you can see; never ask for features the request did not name.`;
export async function reviewPageSheet({ url, use, model, image, page, request, brief, round = 1, signal }) {
  const ask = [
    { role: 'system', content: REVIEW_SHEET },
    { role: 'user', content: `The page ${page}, made for this request: "${String(request).slice(0, 600)}".${brief ? `\n\nIts plan:\n${brief}` : ''}${round > 1 ? '\n\nThis is after a round of fixes: judge it as it is now.' : ''}\n\nAnswer with exactly six lines, one per point, in this form:\n${RUBRIC.map(([k]) => `${k}: <1-5> | <what to change, naming the part and the change (a size, a spacing, a colour, an order), or ok>`).join('\n')}`, images: [image] },
  ];
  const r = await helperText({ url, use, model, messages: ask, maxTokens: 700, signal });
  return { ...r, ...scoresOf(r.text) };
}
// The six lines → { ok, findings, scores: { focus: 4, … }, score: the mean }; an answer not in that form is read as
// the older list of fixes (findingsOf), with no scores.
export function scoresOf(text) {
  const t = String(text ?? '');
  const scores = {};
  const fixes = [];
  for (const line of t.split('\n')) {
    const m = /^\s*(?:[-*•]\s*)?\**(focus|spacing|alignment|contrast|finish|phone)\**\s*[:=]\s*\**([1-5])\**(?:\s*\/\s*5)?\s*(?:[|—–-]\s*(.*))?$/i.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k in scores) continue;
    scores[k] = Number(m[2]);
    const fix = String(m[3] ?? '').trim().replace(/^["']|["']$/g, '');
    if (scores[k] <= 3) fixes.push(`${k} (${scores[k]}/5): ${fix && !/^ok\.?$/i.test(fix) ? fix : RUBRIC.find(([n]) => n === k)[1]}`);
  }
  const n = Object.keys(scores).length;
  if (n < 3) return { ...findingsOf(t), scores: null, score: null };
  const score = Math.round((Object.values(scores).reduce((a, b) => a + b, 0) / n) * 10) / 10;
  return { ok: fixes.length === 0, findings: fixes.slice(0, 4), scores, score };
}

// "LGTM" or "- one\n- two" → { ok, findings }.
// A review that says nothing (it ran out of room while thinking) or says something in prose is not a pass (18 Nov
// 2026, the audit: both counted as "LGTM", so a change went through unreviewed). empty: nothing came back.
export function findingsOf(text) {
  const t = String(text ?? '').trim();
  if (!t) return { ok: false, findings: [], empty: true };
  const findings = t.split('\n').map((l) => l.trim()).filter((l) => /^[-*•]\s+\S/.test(l) || /^\d+[.)]\s+\S/.test(l)).map((l) => l.replace(/^([-*•]|\d+[.)])\s+/, '')).slice(0, 3);
  if (!findings.length && /\bLGTM\b|looks good|no (real )?(problems|issues)|nothing (?:to fix|wrong)/i.test(t)) return { ok: true, findings: [] };
  if (!findings.length) return { ok: false, findings: [t.replace(/\s+/g, ' ').slice(0, 300)] };
  return { ok: false, findings };
}

// A 1440 × 900 picture of a page in headless Chrome (layoutcheck's findChrome), as
// the conversation carries one: { path, mime, data, w, h }; null when it cannot be made.
// Quick Look (macOS qlmanage) draws a page's top when there is no Chrome (4 Oct 2026: the Mac the
// owner's report page was made on has none, so no page was ever looked at there).
export const canQuickLook = () => process.platform === 'darwin' && existsSync('/usr/bin/qlmanage');
// Run off the window's thread (18 Nov 2026, the audit: spawnSync held the screen still for up to 30 s).
function runQuiet(cmd, args, timeoutMs = 30_000) {
  return new Promise((done) => {
    let child;
    try { child = spawn(cmd, args, { stdio: 'ignore' }); } catch { done(); return; }
    const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, timeoutMs);
    child.on('error', () => { clearTimeout(t); done(); });
    child.on('close', () => { clearTimeout(t); done(); });
  });
}
async function quickLookPage(abs) {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-look-'));
  try {
    await runQuiet('/usr/bin/qlmanage', ['-t', '-s', '1440', '-o', dir, abs]);
    const png = readFileSync(join(dir, `${basename(abs)}.png`));
    // The size from the PNG's own header (IHDR: width at byte 16, height at 20).
    return { path: abs, mime: 'image/png', data: png.toString('base64'), w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
  } catch { return null; } finally { rmSync(dir, { recursive: true, force: true }); }
}

export async function screenshotPage(abs, chrome) {
  if (!chrome) return canQuickLook() ? quickLookPage(abs) : null;
  const dir = mkdtempSync(join(tmpdir(), 'agentic-look-'));
  const out = join(dir, 'page.png');
  try {
    await runQuiet(chrome, ['--headless=new', '--disable-gpu', ...commandChrome(), `--user-data-dir=${join(dir, 'profile')}`, '--hide-scrollbars', '--window-size=1440,900', `--screenshot=${out}`, pathToFileURL(abs).href]);
    const data = readFileSync(out).toString('base64');
    return { path: abs, mime: 'image/png', data, w: 1440, h: 900 };
  } catch { return null; } finally { rmSync(dir, { recursive: true, force: true }); }
}

// The code search's meanings from the service (Ollama's /api/embed), shaped as
// models/runtime/embed.mjs's Embedder: start(), embed(texts) → unit-length vectors,
// stop(). Its `model.file` names it, so the saved vectors of this Mac's embedder
// are never mixed with these (rank.mjs, codeindex keep them by that name).
export class RemoteEmbedder {
  constructor({ url, model }) {
    this.url = url;
    this.model = { id: model, file: `remote:${model}`, remote: true };
    this.cache = new Map();
  }
  async start() { return this.url; }
  async embed(texts, { signal } = {}) {
    if (!texts.length) return [];
    const keys = texts.map((t) => String(t).slice(0, 4000));
    const want = [...new Set(keys.filter((k) => !this.cache.has(k)))];
    for (let i = 0; i < want.length; i += 16) {
      const batch = want.slice(i, i + 16);
      const res = await fetch(`${this.url.replace(/\/+$/, '')}/api/embed`, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders(this.url) }, signal, body: JSON.stringify({ model: this.model.id, input: batch, keep_alive: HELPER_KEEP }) });
      if (!res.ok) throw new Error(`the service's ${this.model.id} answered ${res.status}`);
      const rows = (await res.json()).embeddings ?? [];
      rows.forEach((r, k) => {
        const v = Float32Array.from(r);
        let n = 0;
        for (const x of v) n += x * x;
        n = Math.sqrt(n) || 1;
        for (let j = 0; j < v.length; j++) v[j] /= n;
        this.cache.set(batch[k], v);
      });
    }
    const out = keys.map((k) => this.cache.get(k));
    while (this.cache.size > 256) this.cache.delete(this.cache.keys().next().value);
    return out;
  }
  async stop() {}
}
