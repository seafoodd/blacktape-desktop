# Releasing Blacktape

Use the existing bump script and GitHub Release workflow. Start with a version-only PR from current master, merge it with passing CI, then tag the merged commit. Building creates a draft; publishing is a separate action that requires the user's explicit request.

## Check the starting state

Read `scripts/bump.js` and `.github/workflows/release.yml` before running release commands. They define the current behavior; update this guide when that behavior changes.

Check for uncommitted work, existing release branches and PRs, tags, releases and running workflows. Preserve unrelated work. Do not bump a version or push a tag from whichever feature branch happens to be checked out.

```powershell
git status --short --branch
git fetch origin
git branch -vv
gh pr list --state open
git ls-remote origin 'refs/tags/v*'
gh release list
gh run list --workflow release.yml --limit 10
```

Verify that the intended feature commits are in `origin/master` using ancestry and diffs. For example, `git merge-base --is-ancestor <feature-commit> origin/master` must exit with code 0. A branch name or version label does not prove that its changes are included.

## Prepare the version-only PR

The following commands use `0.8.1` as an example. Substitute the intended version and choose an unused branch name. Do not reuse this version if it has already been released.

```powershell
git switch -c chore/release-0.8.1 origin/master
npm run bump -- 0.8.1
git diff --check
git diff
```

The bump script updates exactly these five files:

- `package.json`
- `package-lock.json`
- `src-tauri/tauri.conf.json`
- `src-tauri/Cargo.toml`
- `src-tauri/Cargo.lock`

It accepts an exact version or `patch`, `minor`, or `major`. Prefer an exact version when preparing an agreed release. Its success message does not prove that Cargo check passed: the script catches that command's failure.

Run the required checks explicitly:

```powershell
npm run build
npm test
Push-Location src-tauri
cargo check --all-targets
cargo test
Pop-Location
```

Check each exit code; stop on failure. Review and commit only the version changes, push the release branch, and open a PR against `master`. Keep CI optimizations, formatting and application fixes in separate PRs. If a prerequisite fix is needed, merge it with passing CI first and update the release branch.

```powershell
git add package.json package-lock.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "chore(release): bump version to 0.8.1"
git push -u origin chore/release-0.8.1
gh pr create --base master --head chore/release-0.8.1 --title "chore(release): bump version to 0.8.1" --body "Prepare the version-only 0.8.1 release from current master."
gh pr checks <pr-number> --watch
```

Before merging, review `git diff origin/master...HEAD` and require all PR checks to pass. Resolve a recurring failure's cause rather than retrying until it happens to pass.

## Merge, tag and build

Merge through the PR. Fetch master again, obtain the PR's merged commit SHA, and verify it is the intended `origin/master` commit. If master advanced meanwhile, inspect the intervening changes before choosing the release commit.

Create the tag on that verified merged SHA, never on the pre-merge release branch. These commands assume the tag does not already exist locally or remotely:

```powershell
git fetch origin master
git log -1 --oneline origin/master
git tag v0.8.1 <verified-merged-commit-sha>
git push origin refs/tags/v0.8.1
git ls-remote origin refs/heads/master refs/tags/v0.8.1
gh run list --workflow release.yml --limit 10
```

Verify the remote tag SHA and the tag-triggered run's `headSha` equal the chosen release commit. Do not use a force push to repair a mismatch without first inspecting the recovery state below.

The workflow currently triggers on master pushes, `v*` tag pushes and manual dispatch. A master push skips the build when the version tag or release already exists; otherwise it can start a release itself. Tag pushes and manual dispatch always request a build. Master and tag runs use different concurrency groups, so inspect both and avoid duplicate builds for the same version. A successful master run with skipped build jobs is not evidence that binaries were built.

Let the workflow create the draft and upload its assets. Do not manually create an empty draft or dispatch another build as a workaround for an unexplained error.

## Verify the result

Use the specific run ID, not the newest run on a different branch:

```powershell
gh run view <run-id> --json status,conclusion,headSha,jobs
gh release view v0.8.1 --json tagName,isDraft,targetCommitish,assets
```

Require both Windows and Linux build jobs and the release-notes job to succeed. Check that the draft contains the Windows installer, MSI and portable executable, Linux DEB/RPM/AppImage packages, updater signatures and `latest.json`. Check artifact timestamps against the intended run, and verify `latest.json` describes the intended version and uploaded packages.

Report the exact source commit, run URL and artifact state. Do not equate a pushed tag, a queued build or an empty draft with a completed release. Leave the completed release as a draft until the user explicitly requests publication.

## Troubleshoot or replace a failed release

First inspect the exact run and failed step:

```powershell
gh run view <run-id> --json headSha,event,status,conclusion,jobs
gh run view <run-id> --log-failed
```

Distinguish PR CI, master CI, master release runs and tag release runs. Compilation, tests, signing, release creation and asset upload are separate failure stages. Compare with the last successful release workflow and fix the specific cause. Never print signing keys, tokens or other secrets.

Treat these as separate facts:

- **Source:** ancestry and diffs show which changes a commit contains.
- **Tag:** a Git ref selects a commit; moving it does not rebuild existing assets.
- **Workflow:** each run uses a particular commit and can outlive release/tag deletion.
- **Assets:** a release can contain binaries from an earlier run even when its tag now points elsewhere.

Before deleting or replacing anything, inspect active workflows and the local/remote tag and release state. Cancel conflicting runs and wait for cancellation before cleanup; otherwise an older run can recreate the release or upload stale files. Deleting a GitHub release does not cancel its workflows or necessarily delete its Git tag. Deleting a remote tag does not remove the local tag.

Do not silently move a published version to different code. Obtain explicit authorization before removing or replacing an existing tag/release. After authorized cleanup, return to the normal version-only PR and merged-commit tag process. Retry only after identifying and addressing the failure or establishing a concrete transient cause.
