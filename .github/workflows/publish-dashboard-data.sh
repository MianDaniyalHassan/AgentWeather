#!/usr/bin/env bash
set -euo pipefail

branch="$1"
source_file="$2"
if git ls-remote --exit-code --heads origin "refs/heads/$branch"; then
    git fetch --no-tags origin "refs/heads/$branch"
    git switch --detach FETCH_HEAD
else
    status=$?
    if [[ "$status" != 2 ]]; then
        exit "$status"
    fi
    git switch --orphan "$branch"
fi

cp "$source_file" latest.json
git add -- latest.json
if git diff --cached --quiet; then
    exit 0
fi
git -c user.name='github-actions[bot]' \
    -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    commit -m "Refresh AgentWeather dashboard data"
git push origin "HEAD:refs/heads/$branch"
