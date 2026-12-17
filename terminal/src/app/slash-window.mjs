// The slash commands of the window: /meters, /home, /steps, /bot, /mouse, /update, /status, /powers, /quit (app-slash.mjs sends each its own).
// Moved word for word out of runSlashFn's switch: the same cases, in the same order.
import { HOME_LOOKS, lookOf, nextLook } from './home-nav.mjs';
import { botAllowed, STEPS } from './screen-switches.mjs';
import { saveSettings } from './store.mjs';
import { noted } from '../quiet.mjs';

export const WINDOW_COMMANDS = ['meters', 'home', 'steps', 'bot', 'mouse', 'update', 'status', 'powers', 'exit', 'quit'];

export function slashWindow(self) {
  return async (cmd, arg, busy, line) => {
    switch (cmd) {
      case 'meters': {
        if (!arg.trim()) { self.openChoice('meters'); break; }
        self.applyChoice('meters', /^(on|show|yes)$/i.test(arg) ? 'on' : 'off');
        break;
      }
      case 'home': {
        // The start page, the Menu or the Launcher (home-looks.jsx): typed alone the other one, else the one
        // named; kept in settings.json. The page is live until your first message, so it changes in front of you.
        const asked = arg.trim().toLowerCase();
        if (asked && !HOME_LOOKS.some((l, i) => asked === l.id || asked === l.name.toLowerCase() || asked === String(i + 1))) { self.flash(`No look called ${arg.trim()}: ${HOME_LOOKS.map((l) => l.id).join(' or ')}`); break; }
        const look = asked ? lookOf(asked) : nextLook(self.S.current.homeLook); // S: this render's, not the one runSlash was made in
        self.setHomeLook(look);
        self.setHomeFocus(null);
        try { saveSettings({ homeLook: look }); } catch (e) { noted('slash-window saveSettings', e); }
        const { name, note } = HOME_LOOKS.find((l) => l.id === look);
        self.flash(self.holdRef.current ? `${name}: ${note} · /home again for the other` : `${name} it is: /clear shows it now, and every new window starts with it`, 6000);
        break;
      }
      case 'steps': {
        // How a reply's steps show (task-rows.jsx): typed alone the next one, else the one named; kept in
        // settings.json. The conversation is printed again in the new way (App.jsx viewKey).
        const w = arg.trim().toLowerCase();
        if (w && !STEPS.includes(w)) { self.flash('/steps grouped, open or words (alone: the next one)'); break; }
        const next = w || STEPS[(STEPS.indexOf(self.S.current.steps) + 1) % STEPS.length];
        self.setSteps(next);
        try { saveSettings({ steps: next }); } catch (e) { noted('slash-window saveSettings', e); }
        self.flash({ grouped: 'Grouped: a row for each kind of work · a click or ctrl+o opens it', open: 'Open: every step, as before', words: 'Words: only what the model says, your messages and the end lines' }[next], 5000);
        break;
      }
      case 'bot': {
        // The bot over the prompt box (bot-layer.jsx): typed alone the other state, else the one named; kept in
        // settings.json for every window. Hidden, it waves and dives into the box; shown, it pops back out.
        const w = arg.trim().toLowerCase();
        if (w && !/^(hide|show|off|on)$/.test(w)) { self.flash('/bot hide or /bot show (alone: the other one)'); break; }
        const on = w ? w === 'show' || w === 'on' : !self.S.current.botOn; // S: this render's, not the one runSlash was made in
        self.setBotOn(on);
        try { saveSettings({ bot: on }); } catch (e) { noted('slash-window saveSettings', e); }
        self.flash(!botAllowed() ? 'The bot is left out of this window (AGENTIC_BOT=off); /bot is kept for the next' : on ? 'The bot is back · /bot hides it' : 'The bot is hidden · /bot brings it back', 4000);
        break;
      }
      case 'mouse': {
        if (!arg.trim()) { self.openChoice('mouse'); break; }
        self.applyChoice('mouse', /^(on|yes)$/i.test(arg.trim()) ? 'on' : 'off');
        break;
      }
      case 'update':
        // /update memory [what]: save to memory now, like saying "update memory".
        // Not while anything runs (app-run.mjs canStartTurn): it starts a turn, and took the running one's stop.
        if (/^memory\b/i.test(arg.trim())) { if (!self.canStartTurn()) break; const what = arg.trim().replace(/^memory\b[\s:]*/i, ''); self.sendPrompt(what ? `update memory: ${what}` : 'update memory'); break; }
        await self.updateNow();
        break;
      case 'status': {
        // /status: which Agentic Coder runs here and on your other Macs, against GitHub's main (status.mjs).
        self.push({ type: 'note', text: 'Asking GitHub and your other Macs…', tone: 'dim' });
        const { statusRows, statusText } = await import('./status.mjs');
        const s = await statusRows().catch((e) => ({ head: `The status could not be had: ${e.message}`, rows: [] }));
        self.push({ type: 'note', text: statusText(s), tone: s.rows.some((r) => r.mark === '!') ? 'warn' : 'dim' });
        break;
      }
      case 'powers': {
        // /powers (17 Dec 2026): what it can do from this folder, each checked (powers.mjs). /powers signing <key>:
        // point git at a key you have, for every repo (/powers signing <key> here: this repo only); never makes one.
        const m = /^sign(?:ing)?\s+(\S+)(?:\s+(here|repo|global))?\s*$/i.exec(arg.trim());
        if (/^sign(?:ing)?\s*$/i.test(arg.trim())) {
          const { signingKeys } = await import('../tools/ssh.mjs');
          const { homedir } = await import('node:os');
          const h = homedir();
          const keys = signingKeys();
          self.push({ type: 'note', text: keys.length ? `Keys you have: ${keys.map((k) => (k.key.startsWith(`${h}/`) ? `~${k.key.slice(h.length)}` : k.key)).join(', ')}\n/powers signing <key> signs every repo's commits with it; add "here" for this repo only.` : 'No key in ~/.ssh with its .pub beside it. Make one in your own Terminal (ssh-keygen -t ed25519), then /powers signing <key>.', tone: 'dim' });
          break;
        }
        if (m) {
          const { configureSigning } = await import('../tools/ssh.mjs');
          const r = await configureSigning({ keyPath: m[1], cwd: self.cwd, global: !/^(here|repo)$/i.test(m[2] ?? '') });
          self.push({ type: 'note', text: r.ok ? `Signing is on for ${r.scope === 'global' ? 'every repo' : 'this repo'}, with ${m[1]}. Its public key, for GitHub → Settings → SSH and GPG keys → New SSH key → Signing key:\n${r.line}` : r.why, tone: r.ok ? 'dim' : 'warn' });
          break;
        }
        self.push({ type: 'note', text: 'Checking what it can do from here…', tone: 'dim' });
        const { powersRows, powersText } = await import('./powers.mjs');
        const p = await powersRows({ cwd: self.cwd, mode: self.agent?.mode }).catch((e) => ({ head: `The powers could not be checked: ${e.message}`, rows: [] }));
        self.push({ type: 'note', text: `${powersText(p)}\n/powers signing <key> points git at a key you have.`, tone: p.rows.some((r) => r.mark === '!') ? 'warn' : 'dim' });
        break;
      }
      case 'exit':
      case 'quit':
        await self.quit();
        break;
    }
  };
}
