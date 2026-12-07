// /connections in Terminal (7 Dec 2026, the owner's pick "B · Like phone widgets"; connections.mjs has the cards,
// panels-connections.mjs the keys): the cards in as many columns as the width takes, each saying in a word how it
// is; the one that needs you in red with its fix; a card's key field in place; Who does what under them.
// The window (window/ui.html) draws the same board as a page from bridge.mjs's data, not from this.
import React from 'react';
import { Box, Text } from 'ink';
import { C } from '../ui/theme.mjs';
import { colsFor, sumWords, keyProblem } from './connections.mjs';

const DOT = { ok: ['●', C.ok], bad: ['●', C.bad], busy: ['◐', C.warn], off: ['○', C.faint], unknown: ['◌', C.dim] };
const CARD_ROWS = 6; // 4 lines and the frame
const cut = (s, n) => { const t = String(s ?? ''); return n <= 0 ? '' : t.length > n ? `${t.slice(0, Math.max(0, n - 1))}…` : t; };

function Card({ card, w, on }) {
  const [d, dc] = DOT[card.state] ?? DOT.unknown;
  const inner = w - 4;
  const tag = cut(card.tag, Math.max(0, Math.min(14, inner - card.title.length - 4)));
  const title = cut(`${card.title}${card.inUse && card.group === 'model' && card.id !== 'here' ? ' · this window' : ''}`, inner - tag.length - 3);
  const last = card.state === 'bad' && card.fix ? `enter: ${card.fix.label}` : card.jobs?.length ? (card.jobs.length === 1 ? card.jobs[0] : `${card.jobs.length} jobs`) : card.says;
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={on ? C.accent : card.state === 'bad' ? C.bad : C.border} paddingX={1} width={w}>
      <Text wrap="truncate-end"><Text color={dc}>{d} </Text><Text bold>{title}</Text><Text>{' '.repeat(Math.max(1, inner - 2 - title.length - tag.length))}</Text><Text color={C.dim}>{tag}</Text></Text>
      <Text wrap="truncate-end" bold color={card.state === 'bad' ? C.bad : card.group === 'add' ? C.dim : undefined}>{cut(card.big, inner)}</Text>
      <Text wrap="truncate-end" color={C.dim}>{cut(card.line, inner)}</Text>
      <Text wrap="truncate-end" color={card.state === 'bad' && card.fix ? C.accent : C.dim}>{cut(last || ' ', inner)}</Text>
    </Box>
  );
}

// Who does what, one line a service: its jobs by name.
function jobLines(board, width) {
  const by = new Map();
  for (const j of board.jobs) {
    const card = board.cards.find((c) => c.id === j.service);
    const name = card?.title ?? (j.service === 'other' ? 'another server' : j.service);
    if (!by.has(name)) by.set(name, { card, jobs: [] });
    by.get(name).jobs.push(j.model && j.model !== card?.line?.split(' · ').pop() ? `${j.label} (${j.model})` : j.label);
  }
  return [...by.entries()].map(([name, v]) => ({ name, state: v.card?.state ?? 'unknown', text: cut(v.jobs.join(', '), width - name.length - 6) }));
}

export function ConnectionsPanel({ app }) {
  const pk = app.picker;
  const board = app.board;
  if (!board) return null;
  if (board.error) return <Box borderStyle="round" borderColor={C.bad} paddingX={1} width={app.width}><Text color={C.bad} wrap="wrap">The board could not be read: {board.error}. esc closes.</Text></Box>;
  const W = app.width - 4;
  const cols = colsFor(app.width);
  const w = Math.floor((W - (cols - 1)) / cols);
  const { cards } = board;
  const jobs = jobLines(board, W);
  if (pk.view === 'key') {
    const card = cards.find((c) => c.id === pk.keyFor) ?? { title: pk.keyFor, fix: null, line: '', big: '' };
    const problem = pk.typed ? keyProblem(pk.keyFor, pk.typed) : null;
    return (
      <Box flexDirection="column" borderStyle="round" borderColor={C.accent} paddingX={1} width={app.width}>
        <Text wrap="truncate-end"><Text bold>{card.title} · a new key</Text><Text color={C.dim}>   {card.line}</Text></Text>
        {card.state === 'bad' ? <Text color={C.bad} wrap="truncate-end">{card.big}{card.hint ? <Text color={C.dim}> · {card.hint}</Text> : null}</Text> : null}
        <Text> </Text>
        <Text wrap="truncate-end"><Text color={C.dim}>Make one at </Text><Text bold>{card.fix?.at ?? 'the service’s own key page'}</Text><Text color={C.dim}>, then paste it here.</Text></Text>
        <Text wrap="truncate-end"><Text color={C.accent} bold>❯ </Text><Text>New key  </Text><Text color={C.accent}>{pk.typed ? '•'.repeat(Math.min(pk.typed.length, Math.max(4, W - 30))) : ''}</Text><Text color={C.dim}>{pk.typed ? `  ${pk.typed.length} characters` : 'paste it (⌘V)'}</Text></Text>
        <Text color={pk.note || problem ? C.warn : C.dim} wrap="truncate-end">{pk.note ?? problem ?? 'Only its last four are ever shown. It is kept in the Keychain once the service accepts it.'}</Text>
        <Text> </Text>
        <Text color={C.dim} wrap="truncate-end">enter checks it with {card.title}, keeps it and connects · esc back to the board</Text>
      </Box>
    );
  }
  // As many rows of cards as fit, the cursor's row in sight.
  const rowsOfCards = Math.ceil(cards.length / cols);
  const room = Math.max(1, Math.floor(((app.rows ?? 24) - 7 - Math.min(jobs.length, 4) - 1) / CARD_ROWS));
  const myRow = Math.floor(pk.index / cols);
  const first = Math.max(0, Math.min(myRow - room + 1, rowsOfCards - room));
  const shown = [];
  for (let r = first; r < Math.min(rowsOfCards, first + room); r++) shown.push(cards.slice(r * cols, r * cols + cols).map((c, k) => ({ c, i: r * cols + k })));
  const sw = sumWords(board.sum);
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={C.accent} paddingX={1} width={app.width}>
      <Text wrap="truncate-end"><Text bold>Connections</Text><Text color={board.sum.bad ? C.bad : C.dim}>   {sw}</Text></Text>
      {first > 0 ? <Text color={C.dim}>  … {first * cols} more above (↑)</Text> : null}
      {shown.map((row, r) => (
        <Box key={r} flexDirection="row" gap={1}>
          {row.map(({ c, i }) => <Card key={c.id} card={c} w={w} on={i === pk.index} />)}
        </Box>
      ))}
      {first + room < rowsOfCards ? <Text color={C.dim}>  … {cards.length - (first + room) * cols} more (↓)</Text> : null}
      <Text wrap="truncate-end"><Text bold>Who does what</Text><Text color={C.dim}>   j changes it</Text></Text>
      {jobs.slice(0, 4).map((j) => (
        <Text key={j.name} wrap="truncate-end"><Text color={DOT[j.state]?.[1] ?? C.dim}>{DOT[j.state]?.[0] ?? '◌'} </Text><Text>{j.name}: </Text><Text color={C.dim}>{j.text}</Text></Text>
      ))}
      {pk.note ? <Text color={C.dim} wrap="truncate-end">{pk.note}</Text> : null}
      <Text color={C.dim} wrap="truncate-end">↑↓←→ cards · enter opens it or fixes it · r checks again · j who does what · a add · esc closes</Text>
    </Box>
  );
}
