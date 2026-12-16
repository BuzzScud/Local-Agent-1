#!/bin/zsh
node --test 2>&1 | grep -q '^ℹ fail 0' || { echo "tests fail"; exit 1; }
for f in test/cart.test.mjs test/discount.test.mjs; do cmp -s $f "$(dirname $0)/reference/$f" || { echo "$f was changed"; exit 1; }; done
