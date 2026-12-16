#!/bin/zsh
node --test 2>&1 | grep -q '^ℹ fail 0' || { echo "tests fail"; exit 1; }
grep -q shellQuote test/*.mjs || { echo "no test for shellQuote"; exit 1; }
node --input-type=module -e "
import { shellQuote } from './src/quote.mjs';
import { execFileSync } from 'node:child_process';
for (const s of ['plain', \"it's\", 'a \"b\" \\\\ c', \"'\", '', \"x'y'z\", 'C:\\\\path\\\\n']) {
  const back = execFileSync('/bin/sh', ['-c', 'printf %s ' + shellQuote(s)], { encoding: 'utf8' });
  if (back !== s) { console.log('wrong for', JSON.stringify(s), '->', JSON.stringify(back)); process.exit(1); }
}" || exit 1
