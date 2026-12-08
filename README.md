# default-workspace

default-workspace is a DeepSeek Harness workspace managed as a Git repository by the workspace calendar plugin.

- Created: 2026-11-05T06:50:02.326Z

- Remote: https://github.com/sherry0429/default-workspace.git

## About this project

default-workspace is a DeepSeek Harness workspace managed as a Git repository by the workspace calendar plugin. Each task is a branch; the plugin provides a calendar for browsing workspace lifetimes and tasks.

## Branch goal

工作区Git与日历插件

## Tasks and branches

This workspace is one Git repository. Each task is a separate Git branch; multiple tasks may share a branch. The plugin creates a worktree for a task when its agent starts, when it is opened in VS Code, or when it is explicitly opened.

## Calendar

The workspace calendar panel shows this workspace from its creation time to its archive time, or to the configured default lifetime when no archive time exists. Open the panel from the left navigation to browse workspaces and tasks.

## Notes

This file is generated once by the plugin. Edit it freely; the plugin will not overwrite an existing file.
