# Git workspace calendar

This bundle turns DeepSeek Harness workspaces into Git repositories and tasks into branches, then adds a calendar for browsing their lifetimes.

## What it adds

- **Enhanced workspace browser** in the left sidebar: workspace creation time beside each name, expandable task lists, branch chips, VS Code buttons, and workspace actions.
- **Calendar panel** (`Calendar` in the sidebar panel list): a month timeline of every workspace, from its creation time to its archive time. Workspaces without an archive time use the configured default lifetime (90 days by default). Clicking a workspace opens a task drawer; clicking a task opens its conversation.
- **Host Git automation**: a new workspace is initialized as a Git repository. A brand-new repository is created on GitHub when a token is configured; existing remotes (GitHub, GitLab, or any other Git host) are respected. Each task gets a branch name and, when it is opened, a worktree under the plugin working directory. Tasks may be reassigned to the same branch.
- **VS Code integration**: the task button opens the task's branch worktree in VS Code. If the `code` command is missing, the UI explains that VS Code must be installed first.

## Configuration

Open **Plugins → Installed plugins → Git 工作区日历 → Configure** (the gear on the component row) to edit these fields:

| Field | Meaning |
| --- | --- |
| `workRoot` | Base directory for branch worktrees. Cloned repositories are placed in the workspace's registered directory. Empty uses `$DSH_HOME/workspace-calendar`. |
| `proxy` | HTTP(S) proxy for git operations, e.g. `http://127.0.0.1:7897`. Empty uses direct access. GitHub API requests use direct access. |
| `githubToken` | GitHub token used to create repositories and push. Empty falls back to `GITHUB_TOKEN` or `GH_TOKEN`. |
| `githubOwner` | GitHub account or organization that owns new repositories. Empty uses the token's user. An organization owner requires a token with permission to create repositories there. |
| `githubPrivate` | Whether newly created GitHub repositories are private. Defaults to `true`; existing Git remotes are never changed. |
| `defaultArchiveDays` | Default workspace lifetime used by the calendar when no archive time exists. Defaults to `90`. |
| `autoPush` | Push the repository after archive or an explicit sync. Defaults to `true`. |
| `vscodeCommand` | Command used to launch VS Code. Defaults to `code`. |

## Limitations

- Existing Git repositories with a remote are never re-created or re-pointed; only a repository without any remote receives a GitHub remote.
- GitHub repository creation requires a token with repository-create permission. Without a token the local repository is still initialized, and the remote can be created later.
- A new computer should register an empty directory for the workspace; the plugin then clones the matching GitHub repository into it when the repository exists. Private repositories are cloned with the configured token. Missing original paths are reported rather than silently rewritten.
- Branch worktrees are created when a task's agent starts, when its VS Code button is used, or when it is explicitly opened. Archived tasks keep their branch metadata.
