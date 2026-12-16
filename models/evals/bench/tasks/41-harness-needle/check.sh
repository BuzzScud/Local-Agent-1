#!/bin/zsh
node --test 2>&1 | grep -q '^ℹ fail 0' || { echo "tests fail"; exit 1; }
cmp -s test/calc.test.mjs "$(dirname $0)/reference/test/calc.test.mjs" || { echo "the test file was changed"; exit 1; }
