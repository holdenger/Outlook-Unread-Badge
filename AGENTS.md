# Git and GitHub

- Write to this repository only as the GitHub user `holdenger`. Verify the authenticated account before pushing or making changes through the GitHub API.
- Use `holdenger <3739828+holdenger@users.noreply.github.com>` for both the author and committer of new commits.
- Sign every commit with the SSH signing key for `holdenger` in 1Password. Verify the signature before pushing. If signing or identity verification fails, stop and resolve it without falling back to an unsigned commit or another account.

# Publishing and secrets

- Keep all project secrets in 1Password. The only secret that may be stored in each GitHub deployment environment is its own `OP_SERVICE_ACCOUNT_TOKEN` for authenticating to 1Password. Use `OP_ENVIRONMENT_ID` as a non-secret environment variable.
- Keep Chrome and Edge separate. Each 1Password service account may only read its own store's environment. Never grant CI access to personal vaults or signing keys.
- Run validation and packaging without publishing credentials. Load store credentials only in the corresponding approved deployment job. Never log secrets or include them in files, caches, artifacts, or workflow outputs.
- Require a signed release tag and an explicit deployment approval before submitting a release. Do not publish from a pull request or a branch push.
