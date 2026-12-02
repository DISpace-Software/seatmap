#!/bin/zsh
# Local review launcher. Does not read production credentials or deploy anything.
cd "$(dirname "$0")/frontend" || exit 1
if [[ -f "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
  nvm use 22 >/dev/null || exit 1
fi
if [[ ! -d node_modules ]]; then
  npm ci || exit 1
fi
printf '\nSeatMap Workspace: http://127.0.0.1:5180\nОставьте это окно открытым. Для остановки нажмите Ctrl+C.\n\n'
npm run dev:workspace
