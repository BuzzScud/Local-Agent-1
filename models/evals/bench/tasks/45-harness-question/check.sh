#!/bin/zsh
grep -q '15.5' ../answer.txt || { echo "answer lacks 15.5"; exit 1; }
grep -qi 'fees' ../answer.txt || { echo "answer does not say where (fees)"; exit 1; }
[ -z "$(find . -newer ../started -type f)" ] || { echo "files were changed"; exit 1; }
