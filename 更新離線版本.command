#!/bin/zsh
cd -- "$(dirname -- "$0")" || exit 1
python3 build-release.py
printf "\n按 Enter 關閉…"
read -r
