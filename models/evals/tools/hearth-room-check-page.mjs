// The results page of the hearth room check (hearth-room-check.mjs): one self-contained HTML file for the DOCS folder,
// opened from the run's line in the hub's Tests tab, drawn by check-page.mjs (Result · The checks · Before and after ·
// Replay · How it was measured).   roomPage({ summary, rows, prev, raw }) → html
import { buildCheckPage } from './check-page.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (x) => (x == null ? '—' : Math.round(Number(x)).toLocaleString('en-US'));
const k = (x) => (x == null ? '—' : `${Math.round(Number(x) / 1000).toLocaleString('en-US')}k`);
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const min = (x) => (x == null ? '—' : `${Math.round(x)} min`);
const tps = (x) => (x == null ? '—' : `${x.toFixed(1)} /s`);
const servers = (s) => (s ? Object.entries(s).sort((a, b) => b[1] - a[1]).map(([id, c]) => `${esc(id)} ${c}`).join(', ') || '—' : '—');

export function roomPage({ summary: s, rows, prev = null, raw = [] }) {
  const b = s.before, a = s.after, r = s.replay;
  const line = (name, dir, x, y, show = n) => `<tr><td><b>${esc(name)}</b><small class="dim"> · ${esc(dir)}</small></td><td class="num">${show(x)}</td><td class="num">${a ? show(y) : '—'}</td></tr>`;
  const sides = `<div class="table-wrap"><table><thead><tr><th>Measure</th><th class="num">Before<small>the conversation measured</small></th><th class="num">After<small>${a ? `${n(s.afterSteps)} steps since` : 'none yet'}</small></th></tr></thead><tbody>
${line('Steps of the conversation', 'count', b.steps, a?.steps)}
${line('Time in all', 'lower is faster', b.minutes, a?.minutes, min)}
${line('Reading', 'lower is faster', b.readMinutes, a?.readMinutes, min)}
${line('Writing', 'lower is faster', b.writeMinutes, a?.writeMinutes, min)}
${line('Writing speed', 'higher is faster', b.tps, a?.tps, tps)}
${line('Thinking in what it wrote', 'lower is faster', b.thinkShare, a?.thinkShare, pct)}
${line('Whole reads again', 'lower is faster', b.again, a?.again)}
${line('Steps that were a whole read again', 'lower is faster', b.againShare, a?.againShare, pct)}
${line('Time reading again', 'lower is faster', b.againMinutes, a?.againMinutes, min)}
${line('Steps cut at the thinking cap', 'lower is faster', b.cuts, a?.cuts)}
${line('Time in cut steps', 'lower is faster', b.cutMinutes, a?.cutMinutes, min)}
<tr><td><b>Servers</b><small class="dim"> · steps on each</small></td><td class="num">${servers(b.servers)}</td><td class="num">${a ? servers(a.servers) : '—'}</td></tr>
</tbody></table></div>${a ? '' : '<p class="dim">No step of yours on hearth since this code was installed yet: run the check again after some work and the After side fills in.</p>'}`;
  const replay = `<div class="table-wrap"><table><thead><tr><th>The cleanup</th><th class="num">Line<small>model's tokens</small></th><th class="num">Cleanups<small>lower is faster</small></th><th class="num">Read again<small>lower is faster</small></th><th class="num">At 450 a second<small>lower is faster</small></th></tr></thead><tbody>
<tr><td><b>Before</b><small class="dim"> · 45,056, notes first, a fresh start at ${k(r.restart)}</small></td><td class="num">${k(r.oldLine)}</td><td class="num">${n(r.was.cleanups)}</td><td class="num">${k(r.was.reread)}</td><td class="num">${min(r.was.reread / 450 / 60)}</td></tr>
<tr><td><b>Now</b><small class="dim"> · the door's line by its count, old output trimmed</small></td><td class="num">${k(r.newLine)}</td><td class="num">${n(r.now.cleanups)}</td><td class="num">${k(r.now.reread)}</td><td class="num">${min(r.now.reread / 450 / 60)}</td></tr>
</tbody></table></div><p class="dim">${n(r.steps)} steps of the conversation measured, each adding what it added there (the usual ${k(r.usual)} where a cleanup hid it). The door counted ${r.rate.toFixed(2)} of its tokens to one of the model's.</p>`;
  return buildCheckPage({
    title: 'hearth room check', summary: s, rows, prev, raw,
    passRule: `all ${s.of} checks`,
    more: [{ id: 'sides', name: 'Before and after', html: sides }, { id: 'replay', name: 'Replay', html: replay }],
    how: [
      'From the app’s own record of each request (activity/requests.jsonl): seconds, reading, writing, thinking, the server and what the server already held. No model ran and no server was asked anything.',
      `Before: the newest conversation with 30 hearth steps or more before ${esc(new Date(s.since).toLocaleString('en-US'))} (its process ${esc(s.pid)}). After: every step of yours on hearth since then.`,
      'A whole read again: a prompt of 8k tokens or more of which the server held less than half. A cut step: one the app stopped after 100 to 400 s with nothing back (a stop of yours mostly comes sooner).',
      'The replay plays the conversation’s own step sizes through each cleanup; each cleanup reads again what it keeps. It counts tokens, not what the model then did differently.',
    ],
  });
}
