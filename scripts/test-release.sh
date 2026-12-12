#!/usr/bin/env bash
# Exercise the release policy with local Git and GitHub response fixtures.
set -euo pipefail
export GITHUB_REF=refs/tags/v0.2.2 GITHUB_SHA=abcd GITHUB_EVENT_NAME=push
export GITHUB_REPOSITORY=holdenger/Outlook-Unread-Badge GITHUB_RUN_ATTEMPT=1
export MODE=upload STORE=both REVIEWED_UPLOAD=''

git() {
  case "$1" in
    rev-parse) echo abcd ;;
    merge-base) [[ "${ANCESTOR:-yes}" == yes ]] ;;
    for-each-ref) echo 'v0.2.2 <3739828+holdenger@users.noreply.github.com>' ;;
    log) echo 'holdenger 3739828+holdenger@users.noreply.github.com holdenger 3739828+holdenger@users.noreply.github.com' ;;
    -c) [[ "$3" != "${FAIL_SIGNATURE:-}" ]] ;;
    *) return 1 ;;
  esac
}

gh() {
  case "$2" in
    repos/holdenger/Outlook-Unread-Badge/actions/runs/4[23])
      echo '{"path":".github/workflows/stores.yml","actor":{"login":"holdenger"},"head_sha":"abcd","head_branch":"v0.2.2","status":"completed"}' ;;
    repos/holdenger/Outlook-Unread-Badge/actions/runs/42/jobs)
      jq -n --arg name "${STEP_NAME:-upload / edge / v0.2.2}" \
        --arg job "${JOB_RESULT:-success}" --arg step "${STEP_RESULT:-success}" '
        {jobs: [
          {name: "Microsoft Edge Add-ons", conclusion: $job, steps: [{name: $name, conclusion: $step}]},
          {name: "Chrome Web Store", conclusion: "skipped"}
        ]}' ;;
    repos/holdenger/Outlook-Unread-Badge/actions/runs/43/jobs)
      echo '{"jobs":[{"name":"upload / edge / v0.2.2","conclusion":"success"},{"name":"upload / chrome / v0.2.2","conclusion":"failure"}]}' ;;
    *) return 1 ;;
  esac
}
export -f git gh

reject() {
  if bash scripts/verify-release.sh >/dev/null 2>&1; then
    echo "Expected release check to fail for $1"
    exit 1
  fi
}

bash scripts/verify-release.sh
GITHUB_REF=refs/heads/main reject branch
GITHUB_REF=refs/tags/v0.2.2-store-check.1 reject test-tag
GITHUB_REF=refs/tags/v0.2.3 reject renamed-tag
GITHUB_SHA=def0 reject wrong-commit
ANCESTOR=no reject outside-main
FAIL_SIGNATURE=verify-tag reject unsigned-tag
FAIL_SIGNATURE=verify-commit reject unsigned-commit
MODE=submit
STORE=edge
REVIEWED_UPLOAD=42
reject push-submission
GITHUB_EVENT_NAME=workflow_dispatch
bash scripts/verify-release.sh
STEP_NAME='submit / edge / v0.2.2' reject previous-submission
STEP_NAME='upload / chrome / v0.2.2' reject wrong-store
STEP_NAME='upload / edge / v0.2.1' reject wrong-version
STEP_RESULT=skipped reject skipped-upload
STEP_RESULT=failure reject failed-step
JOB_RESULT=failure reject failed-job
STORE=chrome reject skipped-store
REVIEWED_UPLOAD=43 bash scripts/verify-release.sh
REVIEWED_UPLOAD=43 STORE=chrome reject failed-legacy-upload
REVIEWED_UPLOAD='' reject missing-review
STORE=both reject bulk-submission
GITHUB_RUN_ATTEMPT=2 reject submit-retry
echo 'Release policy checks passed.'
