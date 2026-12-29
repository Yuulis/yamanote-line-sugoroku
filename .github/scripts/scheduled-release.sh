#!/usr/bin/env bash
# Publishes one version at a fixed time; see .github/workflows/scheduled-release.yml.
# Safe to run again: it resumes after the merge and stops when the release exists.
# With PUBLISH other than "true" it only reads and reports.
set -euo pipefail

: "${GH_REPO:?}" "${VERSION:?}" "${RELEASE_AT:?}" "${PRODUCTION_URL:?}" "${PUBLISH:?}"

TAG="v$VERSION"
PR_TITLE="Release $TAG"
NOTES_PATH="docs/manual/public-launch/release-notes-$VERSION.md"
MAX_WAIT_SECONDS=$((5 * 3600)) # a GitHub-hosted job ends after 6 hours
MAX_DELAY_SECONDS=$((4 * 3600)) # later than this, a person should decide
DEPLOY_ATTEMPTS=60
DEPLOY_INTERVAL_SECONDS=15

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

say() {
  echo "$1"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "- $1" >> "$GITHUB_STEP_SUMMARY"; fi
}

fail() {
  echo "::error::$1"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "- FAILED: $1" >> "$GITHUB_STEP_SUMMARY"; fi
  exit 1
}

file_at() { # path, commit
  gh api -H "Accept: application/vnd.github.raw+json" "repos/$GH_REPO/contents/$1?ref=$2"
}

release_exists() {
  local tags
  tags=$(gh api --paginate "repos/$GH_REPO/releases" --jq '.[].tag_name') || fail "could not list the releases"
  grep -qxF "$TAG" <<< "$tags"
}

# Sets pr, pr_state and target (the head of an open PR, or the merge commit).
find_release_pr() {
  local rows
  rows=$(gh pr list --base master --head develop --state all --limit 100 \
    --json number,title,state,isDraft,headRefOid,mergeCommit \
    --jq ".[] | select(.title == \"$PR_TITLE\" and .state != \"CLOSED\")
          | [.number, .state, .isDraft, (.mergeCommit.oid // .headRefOid)] | @tsv")
  [ -n "$rows" ] || fail "no open or merged develop -> master PR is titled '$PR_TITLE'"
  [ "$(wc -l <<< "$rows")" -eq 1 ] || fail "more than one PR is titled '$PR_TITLE'"
  local draft
  IFS=$'\t' read -r pr pr_state draft target <<< "$rows"
  [ "$draft" = false ] || fail "PR #$pr is a draft, so the release is on hold"
}

# Writes the release title and body from the notes in the target commit.
read_release_notes() {
  file_at "$NOTES_PATH" "$target" > "$work/notes.md" || fail "could not read $NOTES_PATH"
  awk '/^## /{on = ($0 == "## 公開時の本文"); next} on' "$work/notes.md" > "$work/section.md"
  release_title=$(sed -n 's/^### //p' "$work/section.md" | head -n 1)
  awk '/^### /{next} started || NF {started = 1; print}' "$work/section.md" > "$work/body.md"
  [[ "$release_title" == "$TAG："* ]] || fail "the release title does not start with '$TAG：': '$release_title'"
  [ -s "$work/body.md" ] || fail "the release body is empty"
}

check_ready_to_merge() {
  local version day dated workflows state
  file_at package.json "$target" > "$work/package.json"
  version=$(sed -nE 's/^  "version": "([^"]+)",?$/\1/p' "$work/package.json")
  [ "$version" = "$VERSION" ] || fail "package.json says $version, not $VERSION"

  day=${RELEASE_AT%%T*}
  file_at src/features/releases/releaseNotes.ts "$target" > "$work/releaseNotes.ts"
  dated=$(grep -A1 -F "version: \"$VERSION\"" "$work/releaseNotes.ts" || true)
  [[ "$dated" == *"date: \"$day\""* ]] || fail "releaseNotes.ts does not date $VERSION as $day"

  # GITHUB_TOKEN may not merge a PR that changes workflow files.
  workflows=$(gh api --paginate "repos/$GH_REPO/pulls/$pr/files" \
    --jq '.[].filename | select(startswith(".github/workflows/"))')
  [ -z "$workflows" ] || fail "PR #$pr changes workflow files, so this token cannot merge it: $workflows"

  # GitHub computes the merge state in the background; UNKNOWN means not yet.
  for _ in {1..12}; do
    state=$(gh pr view "$pr" --json mergeStateStatus --jq .mergeStateStatus)
    [ "$state" = UNKNOWN ] || break
    sleep 5
  done
  case "$state" in
    CLEAN | UNSTABLE | HAS_HOOKS) ;; # UNSTABLE: only a check that is not required is red
    *) fail "PR #$pr cannot be merged now ($state): check its CI and conflicts" ;;
  esac
}

wait_for_release_time() {
  local remaining
  remaining=$((release_epoch - $(date +%s)))
  if [ "$remaining" -gt 0 ]; then
    [ "$remaining" -le "$MAX_WAIT_SECONDS" ] || fail "too early: $RELEASE_AT is $((remaining / 60)) minutes away"
    echo "Waiting $((remaining / 60)) minutes for $RELEASE_AT"
    sleep "$remaining"
  fi
}

production_serves() { # short commit
  local html script
  html=$(curl -fsS --max-time 20 "$PRODUCTION_URL/") || return 1
  script=$(grep -oE '/assets/index-[^"]+\.js' <<< "$html" | head -n 1)
  [ -n "$script" ] || return 1
  curl -fsS --max-time 60 "$PRODUCTION_URL$script" -o "$work/app.js" || return 1
  grep -qF "$1" "$work/app.js" && grep -qF "$VERSION" "$work/app.js"
}

wait_for_production() {
  for ((i = 1; i <= DEPLOY_ATTEMPTS; i++)); do
    if production_serves "${target:0:7}"; then return 0; fi
    sleep "$DEPLOY_INTERVAL_SECONDS"
  done
  fail "production does not serve ${target:0:7}; check the Vercel deployment, then run this workflow again with publish on"
}

if release_exists; then
  say "$TAG is already published; nothing to do"
  exit 0
fi

release_epoch=$(date -d "$RELEASE_AT" +%s)
find_release_pr
read_release_notes
if [ "$pr_state" = OPEN ]; then check_ready_to_merge; fi
say "Ready: PR #$pr ($pr_state, ${target:0:7}), release title '$release_title'"

if [ "$PUBLISH" != true ]; then
  say "Check only: nothing was published"
  echo "----- release body -----"
  cat "$work/body.md"
  exit 0
fi

[ $(($(date +%s) - release_epoch)) -le "$MAX_DELAY_SECONDS" ] || fail "too late: $RELEASE_AT has passed by hours"

if [ "$pr_state" = OPEN ]; then
  wait_for_release_time
  # The PR may have changed, or been merged by hand, during the wait.
  find_release_pr
fi
if [ "$pr_state" = OPEN ]; then
  check_ready_to_merge
  gh pr merge "$pr" --merge --match-head-commit "$target"
  target=$(gh pr view "$pr" --json mergeCommit --jq '.mergeCommit.oid // empty')
  [ -n "$target" ] || fail "PR #$pr has no merge commit after the merge"
  say "Merged PR #$pr as ${target:0:7}"
fi

wait_for_production
say "Production serves $TAG (${target:0:7})"

read_release_notes
gh release create "$TAG" --target "$target" --title "$release_title" --notes-file "$work/body.md"
say "Published the GitHub release $TAG"
