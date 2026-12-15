# Backport

A local dashboard for moving one change at a time to lower release branches.

Use the **Theme** icon beside the settings gear to choose **System**, **Light** or **Dark**. The default follows your system appearance. Your browser remembers the selection across all three repositories.

| Repository | Devcontainer path          | Source branch                              |
| ---------- | -------------------------- | ------------------------------------------ |
| Web        | `/workspace/doubtfire-web` | `development`                              |
| API        | `/workspace/doubtfire-api` | `development`                              |
| Deploy     | `/workspace`               | Highest numbered release branch by default |

On **Deploy**, use the source menu beside **Commits** to review another release line or `development` without switching your checkout. Choose **Last 3 years** for older history. Deploy Git operations leave the Web and API submodule checkouts alone. Local edits, including changes to tracked submodule pointers, block switching and cherry-picking. The dashboard ignores its own untracked `backport/` directory.

## Start

In the VS Code devcontainer, open **Tasks: Run Task** from the Command Palette, choose **Serve Backport** and open [Backport on port 4318](http://127.0.0.1:4318). This task starts manually.

For the host launcher, use Node 22 or newer in a **host terminal** at the deployment checkout root with the devcontainer running.

```sh
node backport/server.mjs
```

Open [Backport](http://127.0.0.1:4317). No package install or container rebuild is needed. The host serves the UI on loopback and runs a Git worker via `docker exec -i 1-formatif-dev-container node /workspace/backport/worker.mjs`. Use `BACKPORT_CONTAINER` to override the container name and `PORT` to change the port.

Inside the devcontainer you can instead run `node /workspace/backport/server.mjs` and forward port 4317 locally in VS Code. Keep the port private. The server can change the actual checkouts. Stop it with Ctrl+C.

## Review a release

1. Choose **Web**, **API** or **Deploy**. **Refresh** rereads local refs. Open the current branch menu and choose **Fetch upstream** to update remote-tracking refs. Fetching does not update an existing local branch. Use **Fast-forward** from that menu for a cleanly behind branch. Reconcile diverged branches yourself.
2. Start with **Last 3 months** and **Fixes**. Click a release column heading to show outstanding commits for that branch. Click it again to clear the filter. Use the gear to choose visible branches, including `12.0.x`. **All commits** includes merges and releases.
3. Select one row. Use **J** and **K** or the arrow keys to move between commits. Press **/** to search by title, hash, author or path. Click the Commit heading to reverse the order. Reviewing older changes first can help with dependencies.
4. Inspect **View diff**, the branch graph and **Related commits**. The graph shows evidence for each target independently. A line does not imply that one release branch merged another.
5. Choose **Cherry-pick** on one target. Confirm the displayed commands. Backport switches that repository if necessary, runs `git cherry-pick -x` and leaves the target checked out. It refuses dirty worktrees, in-progress operations, merges as sources, stale previews, known duplicates and targets behind their fetched refs. It never stashes, resets, pushes, creates release tags or runs migrations.
6. If Git stops, open the affected repository in the devcontainer. Run `git status`, resolve and stage the files, then use `git cherry-pick --continue`. Use `git cherry-pick --abort` to abandon the pick. Refresh the dashboard afterwards.
7. Use the branch menu to switch back to the source branch or work on another release. The tag under each target is the nearest reachable local version tag for that series. The number after it counts commits since that tag. Publishing and prerelease tagging stay manual.

## Interpreting coverage

| Result        | Evidence                                                                                                                                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Direct        | The original commit is reachable from the branch tip.                                                                                                                                                                       |
| Cherry-picked | A target commit names the source hash in a Git cherry-pick trailer.                                                                                                                                                         |
| Patch match   | Git's stable patch IDs agree, including when commit hashes differ.                                                                                                                                                          |
| Same edits    | The title and author timestamp agree and Git's stable patch IDs agree with surrounding context removed.                                                                                                                     |
| Review        | A title matches without matching edits, or Git records a revert. Use **Compare patches** and inspect the differences. For adapted changes, **Mark as backported** records your assessment for that specific pair of hashes. |
| Missing       | No matching evidence was found. A squash, rewrite or manual application can be missed.                                                                                                                                      |
| Skipped       | You used the branch's options to take it out of the outstanding work. Undo it there.                                                                                                                                        |

The app prefers local refs, falls back to fetched branches and prefers `upstream` over `origin`. Ancestry checks use full history. Other matches use the selected time window. Stable patch IDs ignore whitespace. Historical evidence cannot establish that later commits kept the behaviour intact. Skips, verifications and display preferences live in this browser.

## Related commits

Local suggestions use title overlap, changed paths and timing across all three repositories. **Ask Codex** is optional. After confirmation, the server uses the signed-in Codex CLI in a temporary directory with read-only sandboxing. It supplies repository names, dates, titles and up to eight file paths per commit for the selection and up to 48 candidates. The prompt omits patches and file contents. This uses your Codex allowance. The response suggests prerequisites, companions, tests and follow-ups. It cannot queue or run picks.

The launcher checks `BACKPORT_CODEX`, then the bundled ChatGPT macOS CLI, then `codex` on the server's PATH. If the CLI is unavailable, local suggestions and Git actions still work.

## Focused checks

From `/workspace` inside the devcontainer, the following checks exercise command planning and grouping using synthetic data. They do not invoke Git.

```sh
node --test backport/backport.test.mjs
```
