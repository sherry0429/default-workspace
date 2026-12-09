# dsh-dafeiyu-workspace

**云·大肥鱼工作区** is a DeepSeek Harness cloud-workspace bundle: work on Git-backed tasks, browse workspace lifetimes in a calendar, inspect local and cloud-repository status in a GIT map, and recover repositories after a workspace is deleted.

- npm package: <https://www.npmjs.com/package/dsh-dafeiyu-workspace>
- GitHub Pages: <https://sherry0429.github.io/dsh-dafeiyu-workspace/>
- Repository: <https://github.com/sherry0429/dsh-dafeiyu-workspace>
- Created: 2026-12-08T13:43:08.810Z
- Remote: <https://github.com/sherry0429/dsh-dafeiyu-workspace.git>

[![npm version](https://img.shields.io/npm/v/dsh-dafeiyu-workspace.svg)](https://www.npmjs.com/package/dsh-dafeiyu-workspace)
[![Deploy GitHub Pages](https://github.com/sherry0429/dsh-dafeiyu-workspace/actions/workflows/pages.yml/badge.svg)](https://github.com/sherry0429/dsh-dafeiyu-workspace/actions/workflows/pages.yml)

## Install from npm

```bash
npm install dsh-dafeiyu-workspace
```

Or install it into a DSH profile with pnpm:

```bash
pnpm add dsh-dafeiyu-workspace
```

Then open **Plugins → Installed plugins** in DeepSeek Harness and enable **云·大肥鱼工作区**. Configure the GitHub token, owner, and privacy settings only when you need GitHub repository creation or pushes.

> If you previously installed the local `@local/workspace-calendar` bundle, remove it before enabling the npm package. The published package uses `dsh-dafeiyu-workspace` as its plugin identifier.

The package exposes the host bundle (`index.js`), the web client (`client.js`), locales, the plugin icon, and the full documentation in `docs/DETAIL.md`.

## Install from this repository

The plugin source lives in [`workspace-calendar/`](workspace-calendar/). Install that directory as a local DSH bundle if you want to develop or modify the plugin. See [`workspace-calendar/README.md`](workspace-calendar/README.md) for the package-level instructions.

## GitHub Pages

The promotional site is deployed at:

**<https://sherry0429.github.io/dsh-dafeiyu-workspace/>**

The site source lives in [`docs/`](docs/index.html). It is deployed to GitHub Pages by [`.github/workflows/pages.yml`](.github/workflows/pages.yml) when `main` receives changes under `docs/`.

- Local preview: open `docs/index.html` directly, or serve the `docs/` directory with any static file server.
- If GitHub Pages was previously configured to deploy from a branch, switch the Pages source to **GitHub Actions** once in the repository settings.

The site is self-contained: no external fonts, CDNs, build step, or tracking scripts.

## What the plugin adds

- **Cloud workspace creation**: initialize or adopt Git, link an existing cloud repository, or create a new private GitHub repository.
- **Git-backed tasks**: each task gets a branch and, when opened, an isolated worktree.
- **Calendar**: a month timeline for cloud-workspace lifetimes, with a configurable default period.
- **GIT map**: GitHub, GitLab, other remotes, local-only repositories, background cleanup/sync tasks, and recoverable repositories.
- **Recovery**: deleted workspace registrations do not delete the cloud repository; recover it from the GIT map.
- **VS Code**: open a task's branch worktree from the task row.
- **Cleanup and deletion**: archived-task cleanup, cloud-workspace deletion flows, and background retries.
- **Credentials**: GitHub tokens stay in the DSH credential store; existing remotes are never re-pointed.

## Requirements

- DeepSeek Harness desktop
- Git
- VS Code and a GitHub token are optional

## Configuration

Open **Plugins → Installed plugins → 云·大肥鱼工作区 → Configure** and set the fields you need: `workRoot`, `proxy`, `githubToken`, `githubOwner`, `githubPrivate`, `defaultArchiveDays`, `autoPush`, and `vscodeCommand`.

New GitHub repositories are private by default. The token is stored in the DSH credential store and is not written into repositories or exported configuration. See [`workspace-calendar/docs/DETAIL.md`](workspace-calendar/docs/DETAIL.md) for the full reference.

## About this project

This repository is a 云·大肥鱼工作区 (cloud workspace) managed as a Git repository by the dsh-dafeiyu-workspace plugin. Each task is a branch; the plugin provides a calendar for browsing workspace lifetimes and a GIT map for cloud-repository status.

## Tasks and branches

This workspace is one Git repository. Each task is a separate Git branch; multiple tasks may share a branch. The plugin creates a worktree for a task when its agent starts, when it is opened in VS Code, or when it is explicitly opened.

## Calendar

The workspace calendar panel shows this workspace from its creation time to its archive time, or to the configured default lifetime when no archive time exists. Open the panel from the left navigation to browse workspaces and tasks.

## Cloud workspace

This workspace is a 云·大肥鱼工作区 managed by the dsh-dafeiyu-workspace plugin. The plugin tracks it in the calendar and keeps its repository synchronized with the configured cloud remote. The `.dsh-cloud.json` marker identifies repositories created or adopted by the plugin.

## Notes

This file is generated once by the plugin. Edit it freely; the plugin will not overwrite an existing file.
