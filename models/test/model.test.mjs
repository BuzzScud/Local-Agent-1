// The models part on its own: the registry (Qwen3.5 9B the default, K2 Horizon
// 7B in /model), the thinking switch, the memory math and the server's flags.
// Bonsai 2 27B and Gemma 4 12B left /model on 9 Oct 2026; their settings stay as
// test material (fixtures/), the measured models the memory math is checked on.
import { test, expect } from 'bun:test';
import { existsSync } from 'node:fs';
import { MODELS, DEFAULT_MODEL, EMBEDDERS, DEFAULT_EMBEDDER, RERANKERS, engineOf, serverBinOf, modelPath, thinkingKwargs, thinkingLevel, kvBytesPerToken, needBytes, chooseContext, serverArgs, modelFolder, cacheFlags, CACHE_ROOM } from '../index.mjs';
import bonsai27b from './fixtures/bonsai-2-27b.mjs';
import gemma12b from './fixtures/gemma-4-12b.mjs';

const m = bonsai27b; // the 27B: its settings as tested on this Mac (25-28 Sep 2026)
const g = gemma12b;

test('Qwen3.5 9B is the default (since 30 Sep 2026), K2 Horizon 7B the second model and Bonsai 2.5 27B the third (14 Dec 2026); Gemma and both Bonsai 2s left on 9 Oct 2026, their folders with them', () => {
  expect(Object.keys(MODELS)).toEqual(['qwen', 'k2', 'bonsai25']);
  expect(DEFAULT_MODEL).toBe('qwen');
  for (const id of ['gemma', 'bonsai', 'constantkv']) expect(MODELS[id]).toBeUndefined();
  for (const f of ['gemma-4-12b', 'bonsai-2-27b', 'bonsai-2-27b-constantkv']) expect(existsSync(new URL(`../${f}/model.mjs`, import.meta.url))).toBe(false);
  // the test material is the models as they were
  expect(g.file).toBe('gemma-4-12B-it-qat-UD-Q4_K_XL.gguf');
  expect(g.draft.file).toBe('mtp-gemma-4-12b-it.gguf');
  expect(m.file).toBe('Ternary-Bonsai-2-27B-PQ2_0.gguf');
  expect(m.bytes).toBe(7_206_168_928);
});

// A model's files may leave the Mac to free the disk (3 Oct 2026: all but Qwen's) and come back with
// coding setup --model <id>: every link names a fixed revision of its repo, so a later upload cannot
// change a file under its checksum.
test('every download names a fixed revision of its repo, so coding setup brings back the file its checksum names', () => {
  const all = [...Object.values(MODELS), ...Object.values(EMBEDDERS), ...Object.values(RERANKERS)];
  const links = all.flatMap((x) => [x, x.draft, x.vision]).filter((x) => x?.url && x.sha256).map((x) => x.url);
  expect(links.length).toBeGreaterThanOrEqual(5); // 11 until Gemma and the Bonsais left (9 Oct 2026)
  for (const u of links) expect(u).toMatch(/^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\//);
  // an MLX model's folder: every file at its pinned revision
  for (const x of all.filter((x) => x.files)) expect(x.revision).toMatch(/^[0-9a-f]{40}$/);
});

test('Gemma: Low answers straight away, High turns its thinking on (no Medium: it has no effort dial)', () => {
  expect(g.thinkingLevels.map((l) => l.label)).toEqual(['Low', 'High']);
  expect(thinkingKwargs(g, false)).toEqual({ enable_thinking: false });
  expect(thinkingKwargs(g, true)).toEqual({ enable_thinking: true, reasoning_effort: 'high' });
  expect(thinkingLevel(g, true, 'medium').label).toBe('High'); // an old saved "medium" lands on High
  expect(thinkingLevel(g, false).label).toBe('Low');
  // 8 global layers, 1 kv head of 512: far less per token than the 27B
  expect(kvBytesPerToken(g)).toBeLessThan(kvBytesPerToken(m) / 3);
  expect(needBytes(g, 32_768)).toBeLessThan(10e9);
});

test('effort levels: low (no thinking, the default), medium or high', () => {
  expect(thinkingKwargs(m, false)).toEqual({ enable_thinking: false });
  expect(thinkingKwargs(m, true)).toEqual({ enable_thinking: true, reasoning_effort: 'medium' });
  expect(thinkingKwargs(m, true, 'medium')).toEqual({ enable_thinking: true, reasoning_effort: 'medium' });
  // "High" is the template's "xhigh" ("high" errors in this build)
  expect(thinkingKwargs(m, true, 'high')).toEqual({ enable_thinking: true, reasoning_effort: 'xhigh' });
  expect(thinkingKwargs(m, false, 'high')).toEqual({ enable_thinking: false });
  expect(m.thinkingLevels.map((l) => l.label)).toEqual(['Low', 'Medium', 'High']);
  // Low is thinking off: it sends no thinking at all, never the template's own "low"
  expect(thinkingLevel(m, false, 'high').id).toBe('low');
  expect(thinkingLevel(m, true, 'nonsense').id).toBe('medium');
});

test('memory: only 16 layers keep a per-token cache; the estimate covers what was measured', () => {
  expect(kvBytesPerToken(m)).toBe(34_816);
  // without the helper, measured 2026-09-25 with two slots at 32k: 7.21 file + 2.38 working memory;
  // the estimate is the worst case (both slots full of checkpoints), not far above it
  const plain32 = needBytes(m, 32_768, { draft: false }) / 1e9;
  expect(plain32).toBeGreaterThanOrEqual(7.21 + 2.38);
  expect(plain32).toBeLessThan(7.21 + 2.38 + 0.6);
  // with the helper, measured the same way: 7.21 + 1.14 files + 3.39 working memory
  const at32 = needBytes(m, 32_768) / 1e9;
  expect(at32).toBeGreaterThanOrEqual(7.21 + 1.14 + 3.39);
  expect(at32).toBeLessThan(7.21 + 1.14 + 3.39 + 0.6);
  expect(needBytes(m, 16_384)).toBeLessThan(needBytes(m, 32_768));
  expect(chooseContext(m, { available: 12e9 }).ctx).toBe(32_768);
  const short = chooseContext(m, { available: 11.5e9 });
  expect(short.ctx).toBe(16_384);
  expect(short.reason).toMatch(/^11\.5 GB free, so using 16k \(11\.4 GB\) instead of 32k \(11\.9 GB\)$/);
  const tight = chooseContext(m, { available: 8e9 });
  expect(tight.ctx).toBe(16_384);
  expect(tight.reason).toContain('close other apps');
});

test("the server uses the model's own chat template, an 8-bit cache, a thinking budget and capped saved states", () => {
  const a = serverArgs(m, { ctx: 32_768, port: 17_600, available: 12e9 });
  expect(a).toContain('--jinja');
  expect(a).not.toContain('--chat-template-file');
  // The server's cap is High's (14 Dec 2026, "Follow effort": twice the model's own); a request asks for less. A cap
  // picked in /effort (thinkingFixed) is the server's as it is.
  expect(a[a.indexOf('--reasoning-budget') + 1]).toBe(String(2 * m.thinkingBudget));
  const fixed = serverArgs({ ...m, thinkingBudget: 2048, thinkingFixed: true }, { ctx: 32_768, port: 17_600, available: 12e9 });
  expect(fixed[fixed.indexOf('--reasoning-budget') + 1]).toBe('2048');
  expect(a[a.indexOf('-ctk') + 1]).toBe('q8_0');
  expect(a[a.indexOf('-c') + 1]).toBe('32768');
  // saved states capped: the defaults grew to 9 GB in 13 prompts
  expect(a[a.indexOf('--ctx-checkpoints') + 1]).toBe('3');
  expect(a[a.indexOf('--cache-ram') + 1]).toBe('0');
  expect(a).not.toContain('--cache-idle-slots');
  expect(a).not.toContain('--cache-reuse');
  // two slots sharing one cache (conversation + side requests), and a folder for saved warm-ups
  expect(a[a.indexOf('-np') + 1]).toBe('2');
  expect(a).toContain('-kvu');
  expect(a[a.indexOf('--slot-save-path') + 1]).toMatch(/slots$/);
  // n-gram speculative decoding from the prompt (measured 25-35% faster on rewrites)
  expect(a[a.indexOf('--spec-type') + 1]).toBe('ngram-simple');
});

test('with 32 GB free the server keeps more of what it read; a 16 GB Mac stays at 3 + 0; a model with no checkpoints stays at 0', () => {
  expect(CACHE_ROOM).toBe(32 * 2 ** 30);
  expect(cacheFlags(m, CACHE_ROOM)).toEqual({ checkpoints: 32, cacheRam: 4096, idle: true });
  expect(cacheFlags(m, 12e9)).toEqual({ checkpoints: 3, cacheRam: 0, idle: false });
  expect(cacheFlags(MODELS.k2, CACHE_ROOM)).toEqual({ checkpoints: 0, cacheRam: 0, idle: false });
  const roomy = serverArgs(m, { ctx: 32_768, port: 17_600, available: CACHE_ROOM });
  expect(roomy[roomy.indexOf('--ctx-checkpoints') + 1]).toBe('32');
  expect(roomy[roomy.indexOf('--cache-ram') + 1]).toBe('4096');
  expect(roomy).toContain('--cache-idle-slots');
  const tight = serverArgs(m, { ctx: 32_768, port: 17_600, available: 12e9 });
  expect(tight[tight.indexOf('--ctx-checkpoints') + 1]).toBe('3');
  expect(tight[tight.indexOf('--cache-ram') + 1]).toBe('0');
  expect(tight).not.toContain('--cache-idle-slots');
  const k2 = serverArgs(MODELS.k2, { ctx: 16_384, port: 17_600, available: CACHE_ROOM });
  expect(k2[k2.indexOf('--ctx-checkpoints') + 1]).toBe('0');
  expect(k2[k2.indexOf('--cache-ram') + 1]).toBe('0');
  expect(k2).not.toContain('--cache-idle-slots');
});

test('with its helper the server guesses one word ahead and checks it in the same pass; without it, n-grams', () => {
  expect(m.draft.file).toBe('Qwen3.8-27B-DFlash2-r3-Q4_K_M.gguf');
  expect(m.draft.sha256).toMatch(/^[0-9a-f]{64}$/);
  const a = serverArgs(m, { ctx: 32_768, port: 17_600, draft: true });
  expect(a[a.indexOf('--spec-type') + 1]).toBe('draft-dflash');
  expect(a[a.indexOf('-md') + 1]).toMatch(/models\/Qwen3\.8-27B-DFlash2-r3-Q4_K_M\.gguf$/);
  // 1 guess per check: 3 and 7 were slower on prose (measured 2026-09-25)
  expect(a[a.indexOf('--spec-draft-n-max') + 1]).toBe('1');
  // the helper's working space is sized by the micro-batch: 128 keeps it at ~0.4 GB
  expect(a[a.indexOf('-ub') + 1]).toBe('128');
  expect(a).not.toContain('--spec-ngram-simple-size-n');
  // the file is missing, or AGENTIC_HELPER=off: the old n-gram guessing, no helper memory counted
  const b = serverArgs(m, { ctx: 32_768, port: 17_600, draft: false });
  expect(b).not.toContain('-md');
  expect(b[b.indexOf('--spec-type') + 1]).toBe('ngram-simple');
  expect(needBytes(m, 32_768, { draft: false })).toBeLessThan(needBytes(m, 32_768));
});

test('Qwen3.5 9B: Low / High like Gemma, its own MTP inside the file, about twice Gemma\'s cache a token', () => {
  const q = MODELS.qwen;
  expect([q.name, q.file, q.bytes, q.folder]).toEqual(['Qwen3.5 9B', 'Qwen3.5-9B-MTP-UD-Q5_K_XL.gguf', 6_874_345_824, 'qwen3.5-9b']);
  expect(q.sha256).toBe('bb0aa4bf2acf4b6d97eca051a7af91200729e9e97449ce98785af9e70f6d703c');
  // the MTP build won the speed test (1.12×, 29 Sep): the helper is the model file itself
  expect(q.draft).toMatchObject({ inFile: true, file: q.file, bytes: 0, type: 'draft-mtp,ngram-simple', nMax: 1, helpsThinking: true });
  const m1 = serverArgs(q, { ctx: 65_536, port: 17_600, draft: true });
  expect(m1).not.toContain('-md');
  expect(m1[m1.indexOf('--spec-type') + 1]).toBe('draft-mtp,ngram-simple');
  expect(modelFolder(q)).toMatch(/models\/qwen3\.5-9b\/$/);
  expect(q.thinkingLevels.map((l) => l.label)).toEqual(['Low', 'High']);
  expect(thinkingKwargs(q, false)).toEqual({ enable_thinking: false });
  expect(thinkingKwargs(q, true).enable_thinking).toBe(true);
  // 8 full-attention layers, 4 kv heads of 256
  expect(kvBytesPerToken(q)).toBe(8 * 4 * 256 * 2 * (34 / 32));
  expect(kvBytesPerToken(q)).toBeGreaterThan(1.9 * kvBytesPerToken(g));
  const a = serverArgs(q, { ctx: 65_536, port: 17_600, draft: false });
  expect(a).not.toContain('-md');
  expect(a[a.indexOf('--spec-type') + 1]).toBe('ngram-simple');
  expect(a[a.indexOf('-np') + 1]).toBe('2');
});

// 14 Dec 2026 (the owner: "lets use bonsai … add a local model and use it on agentic coder"; picks: a /model pick, the
// newest Prism engine): the Mac-tuned file with its own MTP head, on Prism's build of 10 Dec, PrismML's Mac helper setting.
test('Bonsai 2.5 27B: the Mac-tuned PQ2_0-mtp file on Prism\'s 10 Dec engine, its MTP helper at 1 guess and 60% sure, PrismML\'s sampling', () => {
  const b = MODELS.bonsai25;
  expect([b.name, b.file, b.bytes, b.folder, b.engine, b.engineOnly]).toEqual(['Bonsai 2.5 27B', 'Ternary-Bonsai-2.5-27B-PQ2_0-mtp.gguf', 7_492_338_944, 'bonsai-2.5-27b', 'prism25', true]);
  expect(b.sha256).toBe('ededc9fc0a8a6a8dd30914d107b2d2ce7674d789f1d05a1a481f240609aa6c23');
  expect(engineOf(b)).toMatchObject({ id: 'prism25', tag: 'prism-b12368-cefef7c', commit: 'cefef7c9d1415814ef2d00ca721ee1b8a6984d55', patch: false });
  expect(serverBinOf(b)).toMatch(/engine\/prism-b12368-cefef7c\/llama-server$/);
  expect(b.draft).toMatchObject({ inFile: true, file: b.file, bytes: 0, type: 'draft-mtp', nMax: 1, nMin: 0, pMin: 0.6 });
  const a = serverArgs(b, { ctx: 16_384, port: 17_600, draft: true });
  for (const f of ['-md', '-ngld']) expect(a).not.toContain(f);
  expect(a[a.indexOf('--spec-type') + 1]).toBe('draft-mtp');
  expect(a[a.indexOf('--spec-draft-n-max') + 1]).toBe('1');
  expect(a[a.indexOf('--spec-draft-n-min') + 1]).toBe('0');
  expect(a[a.indexOf('--spec-draft-p-min') + 1]).toBe('0.6');
  // without the helper: none of its flags, the n-grams instead
  const off = serverArgs(b, { ctx: 16_384, port: 17_600, draft: false });
  for (const f of ['--spec-draft-p-min', '--spec-draft-n-min']) expect(off).not.toContain(f);
  expect(off[off.indexOf('--spec-type') + 1]).toBe('ngram-simple');
  // a model that names no minimum or cut-off sends neither (older engines lack the flags)
  const q = serverArgs(MODELS.qwen, { ctx: 16_384, port: 17_600, draft: true });
  for (const f of ['--spec-draft-p-min', '--spec-draft-n-min']) expect(q).not.toContain(f);
  expect(b.sampling).toEqual({ temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0 });
  expect(b.thinkingSampling).toEqual({ temperature: 1.0, top_p: 0.95, top_k: 20, min_p: 0 });
  expect(b.thinkingLevels.map((l) => [l.label, l.effort])).toEqual([['Low', null], ['Medium', 'medium'], ['High', 'xhigh']]);
  // Qwen3.8-27B's layout, as Bonsai 2's: the same cache a token
  expect(kvBytesPerToken(b)).toBe(kvBytesPerToken(m));
  expect(b.measured).toEqual({ read: 53, write: 13.8 });
});

test('a helper inside the model file (draft.inFile, Qwen3.5\'s own MTP layer): no -md file to load, the same guessing flags', () => {
  const q = { ...MODELS.qwen, draft: { inFile: true, file: MODELS.qwen.file, bytes: 0, type: 'draft-mtp,ngram-simple', nMax: 1, computeBytes: 0.25e9 } };
  const a = serverArgs(q, { ctx: 65_536, port: 17_600, draft: true });
  for (const f of ['-md', '-ngld']) expect(a).not.toContain(f);
  expect(a[a.indexOf('--spec-type') + 1]).toBe('draft-mtp,ngram-simple');
  expect(a[a.indexOf('--spec-draft-n-max') + 1]).toBe('1');
  expect(a[a.indexOf('-m') + 1]).toBe(modelPath(q));
  // its file is the model's own, so nothing extra is counted for it
  expect(needBytes(q, 65_536) - needBytes(q, 65_536, { draft: false })).toBeCloseTo(0.25e9 + 2 * 1 * q.fixedStateBytes, -6);
});

test('Gemma: MTP guesses one word ahead and n-grams copy what is on screen; without the helper, n-grams alone', () => {
  expect(g.draft).toMatchObject({ type: 'draft-mtp,ngram-simple', nMax: 1, ownCache: false, helpsThinking: true, bytes: 465_109_248 });
  expect(g.draft.sha256).toBe('145db9094bc0f85f1701e255a2ed216dcc9800fc8bc8631ad00905b456bd451b');
  const a = serverArgs(g, { ctx: 32_768, port: 17_600, draft: true });
  expect(a[a.indexOf('--spec-type') + 1]).toBe('draft-mtp,ngram-simple');
  expect(a[a.indexOf('-md') + 1]).toMatch(/models\/mtp-gemma-4-12b-it\.gguf$/);
  // 1 guess: checking 2 words costs 1.19× one, 4 words 2.4× (measured 28 Sep)
  expect(a[a.indexOf('--spec-draft-n-max') + 1]).toBe('1');
  // it shares Gemma's cache and its default micro-batch
  for (const f of ['-ctkd', '-ctvd', '-ub']) expect(a).not.toContain(f);
  expect(a[a.indexOf('--spec-ngram-simple-size-n') + 1]).toBe('12');
  const b = serverArgs(g, { ctx: 32_768, port: 17_600, draft: false });
  expect(b).not.toContain('-md');
  expect(b[b.indexOf('--spec-type') + 1]).toBe('ngram-simple');
  // it speeds up thinking too, so High keeps it when memory is short (the 27B's helper went first)
  const short = needBytes(g, 16_384) + 0.2e9;
  expect(chooseContext(g, { available: short, effort: 'high' }).helper).toBeUndefined();
  expect(chooseContext(m, { available: needBytes(m, 32_768, { draft: false }) + 0.1e9, effort: 'high' }).helper).toBe(false);
});

test('the engine patch travels inside the code: patch.mjs is byte for byte pq2-multicol.patch', async () => {
  const { readFileSync } = await import('node:fs');
  const { PATCH } = await import('../runtime/engine/patch.mjs');
  expect(PATCH).toBe(readFileSync(new URL('../runtime/engine/pq2-multicol.patch', import.meta.url), 'utf8'));
  // the routine and its switch are in it
  expect(PATCH).toContain('kernel_mul_mv_pq2_0_multicol');
  expect(PATCH).toContain('GGML_METAL_PQ2_MULTICOL');
});

test('the memory\'s matcher: BGE-M3, in the engine\'s embedding mode, beside the model in use', () => {
  expect(Object.keys(EMBEDDERS)).toEqual(['bge-m3']);
  const e = EMBEDDERS[DEFAULT_EMBEDDER];
  expect([e.kind, e.file, e.bytes, e.pooling, e.cut, e.margin]).toEqual(['embedding', 'bge-m3-Q8_0.gguf', 634_553_760, 'cls', 0.56, 0.02]);
  expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
  const a = serverArgs(e, { port: 17_605 });
  expect(a.slice(0, 2)).toEqual(['-m', modelPath(e)]);
  expect(a.join(' ')).toContain('--port 17605 --embedding --pooling cls -c 2048 -ub 2048 -ngl 99 -np 1');
  // none of the chat model's flags
  for (const f of ['--jinja', '--reasoning-budget', '-md', '--slot-save-path', '--spec-type']) expect(a).not.toContain(f);
  // and it is not one of the models /model offers
  expect(Object.keys(MODELS)).toEqual(['qwen', 'k2', 'bonsai25']);
});
