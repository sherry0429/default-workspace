# dafeiyu-workspace

dafeiyu-workspace is a 云·大肥鱼工作区 (cloud workspace) managed as a Git repository by the workspace-calendar plugin.

- Created: 2026-12-08T13:43:08.810Z
- Remote: https://github.com/sherry0429/default-workspace.git

## About this project

dafeiyu-workspace is a 云·大肥鱼工作区 (cloud workspace) managed as a Git repository by the workspace-calendar plugin. Each task is a branch; the plugin provides a calendar for browsing workspace lifetimes and a GIT map for cloud-repository status.

## Branch goal



## Tasks and branches

This workspace is one Git repository. Each task is a separate Git branch; multiple tasks may share a branch. The plugin creates a worktree for a task when its agent starts, when it is opened in VS Code, or when it is explicitly opened.

## Calendar

The workspace calendar panel shows this workspace from its creation time to its archive time, or to the configured default lifetime when no archive time exists. Open the panel from the left navigation to browse workspaces and tasks.

## Cloud workspace

This workspace is a 云·大肥鱼工作区 managed by the workspace-calendar plugin. The plugin tracks it in the calendar and keeps its repository synchronized with the configured cloud remote. The `.dsh-cloud.json` marker identifies repositories created or adopted by the plugin.

## Notes

This file is generated once by the plugin. Edit it freely; the plugin will not overwrite an existing file.
