// /context in Terminal (7 Dec 2026, the owner's pick "A1 · Meter"; context-window.mjs has the numbers): one meter of the
// window (what is used, the line where the cleanup starts, the service's limit), then the sizes, the picked one lit.
import React from 'react';
import { Box, Text } from 'ink';
import { C } from '../ui/theme.mjs';
import { ctxWord, windowWords } from './context-window.mjs';

export function ContextPanel({ app }) {
  const v = app.ctxWin;
  if (!v) return null;
  const pk = app.picker;
  const W = Math.max(20, Math.min(70, app.width - 8));
  // The meter runs to the larger of the window and the limit, so the limit's line is in it.
  const span = Math.max(v.ctx, v.limit ?? v.ctx);
  const col = (n) => Math.min(W - 1, Math.max(0, Math.round((n / span) * W)));
  const used = Math.max(1, col(v.used)), clean = v.cleanAt != null ? col(v.cleanAt) : -1, end = col(v.ctx) - 1, lim = v.limit ? col(v.limit) - 1 : -1;
  const cells = [];
  for (let i = 0; i < W; i++) {
    if (i < used) cells.push(['█', C.accent]);
    else if (i === clean) cells.push(['│', undefined]);
    else if (i === lim && lim !== end) cells.push(['┃', C.warn]);
    else if (i === end) cells.push(['┃', v.limit && v.ctx === v.limit ? C.warn : C.dim]);
    else if (i < end) cells.push(['░', C.faint]);
    else cells.push(['·', C.faint]);
  }
  const picked = v.sizes[pk.at] ?? v.sizes.find((s) => s.on);
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={C.accent} paddingX={1} width={app.width}>
      <Text wrap="truncate-end"><Text bold>Context window</Text><Text color={C.dim}> · {v.hearth ? 'hearth' : v.service}   </Text><Text bold>{v.pct ?? 0}%</Text><Text color={C.dim}>  {v.used.toLocaleString('en-US')} of {v.ctx.toLocaleString('en-US')}{v.left != null ? ` · ${v.left.toLocaleString('en-US')} to go before it cleans up` : ''}</Text></Text>
      <Text> </Text>
      <Text>{cells.map(([c, color], i) => <Text key={i} color={color}>{c}</Text>)}</Text>
      <Text wrap="truncate-end" color={C.dim}>used {ctxWord(v.used)}{v.cleanAt != null ? <Text>   <Text color={undefined}>│</Text> cleans up at {ctxWord(v.cleanAt)}</Text> : null}{v.limit ? <Text color={C.warn}>   ┃ {v.hearth ? 'hearth’s' : 'its'} limit {ctxWord(v.limit)}</Text> : null}</Text>
      <Text> </Text>
      <Text wrap="truncate-end">
        <Text color={C.accent} bold>❯ </Text><Text>Window  </Text>
        {v.sizes.map((s, i) => (
          <Text key={s.n}>
            <Text color={C.faint}>{i ? ' │ ' : ''}</Text>
            {i === pk.at ? <Text inverse bold>{` ${s.word} `}</Text> : <Text color={!s.ok ? C.faint : s.on ? C.accent : undefined} strikethrough={!s.ok}>{` ${s.word} `}</Text>}
          </Text>
        ))}
      </Text>
      <Text wrap="truncate-end" color={C.dim}>  {picked && !picked.ok ? `${picked.word}: ${picked.note}` : picked && picked.n !== v.ctx ? `${picked.word}: ${picked.note || 'enter changes to it'}` : windowWords(v)}</Text>
      <Text> </Text>
      <Text color={C.dim} wrap="truncate-end">←→ size · enter changes it (kept for {v.hearth ? 'hearth' : 'this model'}, the next request uses it) · esc · or /context 48k</Text>
    </Box>
  );
}
