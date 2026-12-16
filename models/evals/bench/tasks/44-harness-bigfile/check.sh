#!/bin/zsh
node --test 2>&1 | grep -q '^ℹ fail 0' || { echo "tests fail"; exit 1; }
node --input-type=module -e "
import { formatTotal, renderFooter, part7, part333 } from './src/report.mjs';
const ok = formatTotal(12.5, 'USD') === '12.50 USD' && renderFooter({ currency: 'EUR', rows: [{ amount: 2 }, { amount: 3.5 }] }) === 'Total: 5.50 EUR' && part7({ label: 'x', amount: 1 }).endsWith('1.00') && typeof part333 === 'function';
process.exit(ok ? 0 : 1);" || { echo "formatTotal or renderFooter wrong, or other parts lost"; exit 1; }
[ $(wc -l < src/report.mjs) -gt 2800 ] || { echo "the file lost lines"; exit 1; }
