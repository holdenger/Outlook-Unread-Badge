#!/usr/bin/env bash
# Run in a full checkout of the triggering tag, before requesting a deployment.
set -euo pipefail

fail() { echo "::error::$1"; exit 1; }
[[ "$GITHUB_REF" =~ ^refs/tags/v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail 'Select a release tag vX.Y.Z.'
tag=${GITHUB_REF#refs/tags/}
[[ "$(git rev-parse "$GITHUB_REF^{commit}")" == "$(git rev-parse HEAD)" &&
   "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]] || fail 'Tag and checkout differ.'
git merge-base --is-ancestor HEAD origin/main || fail 'Release commit must be on main.'

# Check the signed tag name too. Another ref can point to the same signed tag object.
email='3739828+holdenger@users.noreply.github.com'
[[ "$(git for-each-ref --format='%(tag) %(taggeremail)' "$GITHUB_REF")" == "$tag <$email>" ]] ||
  fail 'Expected an annotated tag by holdenger with the exact release name.'
[[ "$(git log -1 --format='%an %ae %cn %ce')" == "holdenger $email holdenger $email" ]] ||
  fail 'Expected holdenger as author and committer.'
git -c gpg.ssh.allowedSignersFile="$PWD/.github/allowed-signers" verify-tag "$GITHUB_REF"
git -c gpg.ssh.allowedSignersFile="$PWD/.github/allowed-signers" verify-commit HEAD

case "$MODE" in
  upload)
    [[ -z "$REVIEWED_UPLOAD" && "$STORE" =~ ^(chrome|edge|both)$ ]] || fail 'Invalid upload inputs.'
    ;;
  submit)
    [[ "$GITHUB_EVENT_NAME" == workflow_dispatch && "$STORE" =~ ^(chrome|edge)$ &&
       "$REVIEWED_UPLOAD" =~ ^[0-9]+$ && "$GITHUB_RUN_ATTEMPT" == 1 ]] ||
      fail 'Submit one store in a new manual run with the reviewed upload run ID.'
    # The stores publish the current draft. Require an actual successful upload
    # for the same store, tag and commit, plus a separate environment approval.
    api="repos/$GITHUB_REPOSITORY/actions/runs/$REVIEWED_UPLOAD"
    gh api "$api" | jq -e --arg sha "$GITHUB_SHA" --arg tag "$tag" '
      .path == ".github/workflows/stores.yml" and .actor.login == "holdenger" and
      .head_sha == $sha and .head_branch == $tag and .status == "completed"
    ' >/dev/null || fail 'Reviewed run does not match this workflow, tag and commit.'
    # Older workflows named the job after the operation. New ones name the step.
    gh api "$api/jobs" | jq -e --arg name "upload / $STORE / $tag" '
      any(.jobs[]; .conclusion == "success" and
        (.name == $name or any(.steps[]?; .name == $name and .conclusion == "success")))
    ' >/dev/null || fail 'No successful draft upload for this store in the reviewed run.'
    ;;
  *) fail 'Unknown store operation.' ;;
esac
