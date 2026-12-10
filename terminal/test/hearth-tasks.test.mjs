// hearth's Orchestrate tasks (terminal/src/app/hearth-tasks.mjs): asked for only on hearth, sent once the window is free, and
// hearth hears how each went. A stand-in door; no network.
import { test, expect } from 'bun:test';
import { hearthTasks, tasksUrl, taskText, endOf } from '../src/app/hearth-tasks.mjs';

const door = () => {
  const calls = [];
  let tasks = [{ id: 't1', text: 'Run the door tests', folder: 'hearth-agent', at: 1 }];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    if ((init.method || 'GET') === 'GET') { const out = tasks; tasks = []; return { ok: true, json: async () => ({ tasks: out }) }; }
    return { ok: true, json: async () => ({ ok: true }) };
  };
  return { calls, fetchFn, add: (t) => tasks.push(t) };
};
const noTimers = { setInterval: () => null, clearInterval: () => {} };

test('the door address on the same site, and the words that go into the chat', () => {
  expect(tasksUrl('https://employee.hearth.monster/door/v1')).toBe('https://employee.hearth.monster/door/api/tasks');
  expect(tasksUrl('not a url')).toBe(null);
  expect(taskText({ text: ' Run it ', folder: 'hearth-agent' })).toBe('Work in the hearth-agent folder. Run it');
  expect(taskText({ text: 'Run it', folder: 'where it is now' })).toBe('Run it');
  expect(endOf({ reason: 'done', secs: 41.2, steps: 5 })).toEqual(['done', 'finished in Agentic Coder in 41 s · 5 steps']);
  expect(endOf({ reason: 'interrupted' })[0]).toBe('failed');
});

test('nothing is asked while the window is not on hearth', async () => {
  const d = door();
  const t = hearthTasks({ urlOf: () => null, headersOf: () => ({}), busy: () => null, send: () => {}, fetchFn: d.fetchFn, timers: noTimers });
  await t.tick();
  expect(d.calls).toEqual([]);
});

test('a task waits while the window is busy, goes once it is free, and hearth hears working then done', async () => {
  const d = door();
  const sent = [];
  let busy = 'a reply is under way';
  const t = hearthTasks({ urlOf: () => 'https://h.example/door/v1', headersOf: () => ({ authorization: 'Bearer hk_test' }), busy: () => busy, send: (x) => sent.push(x), fetchFn: d.fetchFn, timers: noTimers });
  await t.tick();
  expect(d.calls[0]).toMatchObject({ url: 'https://h.example/door/api/tasks?tool=agentic-coder', method: 'GET', headers: { authorization: 'Bearer hk_test' } });
  expect(sent).toEqual([]);
  expect(t.pending.length).toBe(1);
  busy = null;
  await t.tick();
  expect(sent).toEqual(['Work in the hearth-agent folder. Run the door tests']);
  expect(d.calls.find((c) => c.method === 'POST')).toMatchObject({ url: 'https://h.example/door/api/tasks/t1', body: { state: 'working' } });
  // a second task waits for the first one's reply to end
  d.add({ id: 't2', text: 'Second' });
  await t.tick();
  expect(sent.length).toBe(1);
  await t.turnEnded({ reason: 'done', secs: 30, steps: 2 });
  expect(d.calls.filter((c) => c.method === 'POST').at(-1)).toMatchObject({ url: 'https://h.example/door/api/tasks/t1', body: { state: 'done' } });
  await t.tick();
  expect(sent.at(-1)).toBe('Second');
  await t.turnEnded({ reason: 'interrupted' });
  expect(d.calls.filter((c) => c.method === 'POST').at(-1).body.state).toBe('failed');
  // a reply ending with no task on it says nothing to hearth
  const before = d.calls.length;
  await t.turnEnded({ reason: 'done' });
  expect(d.calls.length).toBe(before);
});
