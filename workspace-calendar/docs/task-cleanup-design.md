# 已归档任务清理机制设计

> 状态：设计稿，未修改代码。  
> 范围：`@local/workspace-calendar` 插件的任务生命周期与 Git 分支清理。  
> 核心决策：归档是软状态，删除是硬清理；只有已归档任务可以被删除，删除任务时清理其分支和工作树。

## 1. 背景与问题

当前插件把每个任务映射为一个 Git 分支，并在任务启动或打开时创建对应的工作树。任务归档后，分支和工作树仍然保留：

- 归档只改变会话的归档状态和插件状态中的 `archivedAt`，不删除分支。
- 工作区删除只删除工作区注册，不删除该工作区的任务分支。
- 随着任务数量增长，本地分支、远端分支和工作树目录持续累积，难以辨认和管理。

用户期望的清理路径是：

```text
未归档任务 --归档--> 已归档任务 --删除--> 删除任务记录 + 删除对应分支
```

归档保留恢复能力；删除是不可逆的最终清理。

## 2. 现状分析

### 2.1 任务与分支模型

- 任务记录保存在插件状态文件 `$DSH_HOME/workspace-calendar/state.json` 的 `workspaces[workspaceId].tasks[sessionId]` 中。
- 任务记录包含 `branch`、`worktreePath`、`archivedAt`、`autoBranch` 等字段。
- 任务分支默认由 `generatedBranch(sessionId)` 生成，之后可能被 `autoNameTaskBranches()` 重命名为可读名称。
- 工作树由 `ensureWorktree()` 创建，默认位于 `workRoot/worktrees/<repo>/<branch>`，也可能复用已有工作树或主工作区目录。
- 多个任务可以共享同一个分支（`assignBranch()` 允许把多个任务指向同一分支），因此工作树也可能被多个任务共享。

### 2.2 归档与恢复

- `archiveWorkspace()` 归档工作区的全部会话，并写入 `archivedAt`。
- `unarchiveWorkspace()` 恢复全部会话并清除归档时间。
- 任务级归档/恢复通过 DSH 的 `archiveSession` / `unarchiveSession` 完成。
- 归档是可逆的，删除必须是显式的、不可逆的清理动作。

### 2.3 当前没有任务删除

- 插件状态中没有 `deletedAt` 或类似的墓碑字段。
- `statePayload()` 从 `workspace.sessionIds` 构造任务列表，而不是只读 `record.tasks`。
- `tick()` 会遍历 `workspace.sessionIds` 并调用 `ensureTaskRecord()`，因此**单纯从状态中删除任务记录会被下一轮轮询重新创建**。
- DSH 的 `workspaceRegistry` 提供 `archiveSession` / `unarchiveSession`，当前插件使用的会话持久化接口也没有暴露删除会话的方法。因此本设计采用“插件级墓碑”隐藏已删除任务，而不是删除会话记录。

### 2.4 当前工作区删除

- 工作区菜单的“删除”调用 `ctx.workspaces.delete(workspaceId)`，只移除工作区注册。
- 分支、工作树、云端仓库都保留；这与“删除任务就删除分支”的目标不一致，需要区分“删除工作区注册”和“清理任务分支”。

## 3. 目标与非目标

### 3.1 目标

1. 在已归档任务上提供明确的“删除任务”入口。
2. 删除任务时删除其对应的本地分支、远端分支和工作树。
3. 删除后任务不再出现在插件的任务列表、归档列表和日历抽屉中。
4. 保护共享分支、默认分支、主工作区检出分支，避免误删其他任务或用户正在使用的分支。
5. 对未提交修改、未合并提交给出明确警告，并要求用户显式确认。
6. 远端删除失败不阻塞本地清理；失败可重试、可观测。
7. 删除操作幂等、可并发安全执行，重启后状态一致。
8. 为后续“批量清理已归档任务”和“删除工作区时清理分支”留出扩展点。

### 3.2 非目标

1. 不自动按时间删除分支（可作为后续策略）。
2. 不删除云端仓库（现有工作区删除/降级逻辑保持不变）。
3. 不删除 DSH 的会话记录（当前无可用删除接口；见第 14 节）。
4. 不强制要求所有任务都必须删除；归档仍然是默认的保留方式。
5. 不在删除时自动合并分支到默认分支。

## 4. 方案总览

### 4.1 生命周期

```text
未归档任务
   │ 归档（可恢复，保留分支）
   ▼
已归档任务
   │ 删除（不可逆，清理分支/工作树）
   ▼
已删除任务（墓碑，默认隐藏）
   │ 远端删除失败时后台重试
   ▼
清理完成（本地与远端均无该任务分支）
```

### 4.2 删除对象

一次“删除任务”包含四个部分：

| 对象 | 处理方式 | 失败策略 |
| --- | --- | --- |
| 任务记录 | 写入 `deletedAt` 墓碑，保留分支/工作树审计信息 | 本地清理成功后才写入 |
| 工作树 | `git worktree remove`，必要时 `--force` | 有未提交修改且未授权 force 时中止 |
| 本地分支 | `git branch -d` 或 `git branch -D` | 未合并且未授权 force 时中止；共享/默认分支跳过 |
| 远端分支 | `git push origin --delete <branch>` | 失败时记录待重试，不阻塞本地清理 |

### 4.3 安全门

删除必须同时满足：

1. 任务是已归档状态（`archivedAt` 非空）。
2. 任务不是运行中；若仍在运行，先调用 `archiveSession(sessionId, { stopActivity: true })` 停止。
3. 用户在前端确认框中确认。
4. 分支不是默认分支。
5. 分支没有被其他未删除任务共享。
6. 分支没有在其他不可移除的工作树中检出（主工作区检出时，只有工作区干净才允许自动切回默认分支）。
7. 工作树没有未提交修改，或用户勾选“强制删除”。
8. 分支没有未合并提交，或用户勾选“强制删除”。

### 4.4 推荐默认值

- 单任务删除：默认不强制；遇到脏工作树或未合并分支时，确认框要求勾选“强制删除”。
- 共享分支：保留分支，只删除当前任务记录；如果工作树也被其他任务共享，则保留工作树。
- 默认分支：永远不删除。
- 远端删除失败：本地清理继续，任务隐藏，远端删除进入后台重试队列。
- 删除工作区：默认仍只删除注册；另提供“清理已归档任务”动作，避免把两个不可逆操作绑在一起。

## 5. 数据模型

### 5.1 任务记录扩展

在 `tasks[sessionId]` 上增加可选字段，不破坏现有状态：

```json
{
  "sessionId": "session-...",
  "branch": "task-...",
  "worktreePath": "/path/to/worktree",
  "archivedAt": "2026-12-09T...",
  "deletedAt": "2026-12-09T...",
  "cleanup": {
    "at": "2026-12-09T...",
    "branch": "task-...",
    "worktreePath": "/path/to/worktree",
    "localBranchDeletedAt": "2026-12-09T...",
    "remoteBranchDeletedAt": null,
    "remotePending": {
      "branch": "task-...",
      "at": "2026-12-09T...",
      "attempts": 1,
      "lastError": "network timeout"
    },
    "warnings": [
      "branch was not merged into main"
    ]
  }
}
```

说明：

- `deletedAt` 是墓碑标记。存在该字段的任务不再出现在 `statePayload()` 的任务列表中。
- 保留 `branch` 和 `worktreePath` 便于审计、远端重试和故障排查。
- `cleanup.remotePending` 只保存远端删除尚未完成的信息；本地分支删除完成后才写入 `deletedAt`。
- 不删除任务记录本身，避免 `tick()` 重新创建；后续可在会话已不在 `workspace.sessionIds` 中时清理旧墓碑。

### 5.2 状态版本

新增字段是向后兼容的可选字段，不需要强制升级 `STATE_VERSION`。实现时可以在 `ensureStateLoaded()` 中为旧记录补默认值：

- `task.deletedAt` 缺省视为 `null`。
- `task.cleanup` 缺省视为 `null`。
- 不改变现有 `archivedAt`、`branch`、`worktreePath` 的语义。

如果实现中希望显式迁移，可将 `STATE_VERSION` 升到 3，并在迁移逻辑中只补默认值，不做破坏性转换。

### 5.3 状态读取过滤

以下位置必须过滤或跳过已删除任务：

| 位置 | 处理 |
| --- | --- |
| `statePayload()` | 构造任务列表时跳过 `deletedAt` 非空的任务 |
| `tick()` | 不再根据会话归档状态更新已删除任务；不重建其工作树 |
| `archiveWorkspace()` | 归档循环跳过已删除任务；已删除任务不参与 `allArchived` 判断 |
| `unarchiveWorkspace()` | 恢复循环跳过已删除任务，避免墓碑任务被“复活” |
| `autoNameTaskBranches()` | 跳过已删除任务，避免重命名已删除任务的分支 |
| `ensureTaskWorktree()` | 已删除任务直接返回，不重新创建分支/工作树 |
| `assignBranch()` | 已删除任务拒绝改分支（或允许但不再创建工作树） |
| `openTarget()` | 已删除任务回退到工作区目录，不重新创建工作树 |

`ensureTaskRecord()` 创建新记录时写入 `deletedAt: null`；已存在的记录不重置该字段。

## 6. 删除流程

### 6.1 入口

建议新增三个 Host API：

| 动作 | 用途 |
| --- | --- |
| `task-delete?dryRun=1` | 返回删除预览：分支、工作树、共享情况、是否未合并、是否脏、远端是否存在、阻断原因 |
| `task-delete` | 执行单任务删除 |
| `cleanup?workspaceId=...&scope=archived&dryRun=1` | 批量清理某工作区的已归档任务（P1） |

所有动作沿用现有 `/api/workspace-calendar/*` 路由和 GET 查询参数风格。删除动作是幂等的；重复调用返回“已删除”而不是报错。

### 6.2 删除预览（dry-run）

预览需要返回：

```json
{
  "ok": true,
  "dryRun": true,
  "task": {
    "sessionId": "session-...",
    "title": "任务标题",
    "archivedAt": "2026-12-09T...",
    "branch": "task-...",
    "worktreePath": "/path/to/worktree"
  },
  "branch": {
    "name": "task-...",
    "existsLocal": true,
    "existsRemote": true,
    "isDefault": false,
    "sharedBy": [],
    "mergedIntoDefault": false,
    "aheadCount": 3
  },
  "worktree": {
    "path": "/path/to/worktree",
    "exists": true,
    "dirty": false,
    "isMainWorktree": false,
    "sharedBy": []
  },
  "remote": {
    "url": "https://github.com/owner/repo.git",
    "host": "github",
    "tokenConfigured": true
  },
  "blockers": [],
  "warnings": ["branch is not merged into main"],
  "requiresForce": false,
  "canDelete": true
}
```

`blockers` 是硬阻断，例如：

- `task-not-archived`
- `task-running`
- `workspace-path-missing`
- `branch-checked-out-elsewhere`
- `worktree-remove-failed`

`warnings` 是可用 force 继续的软阻断，例如：

- `worktree-dirty`
- `branch-unmerged`
- `branch-shared`（共享分支不会删除，只提示）
- `branch-is-default`（默认分支不会删除，只提示）
- `remote-token-missing`（远端删除可能失败）

### 6.3 单任务删除步骤

伪代码：

```text
deleteTask(sessionId, { force, dryRun }):
  state = loadState()
  workspace, record, task = findTask(sessionId)
  if task is missing:
      return alreadyDeleted or unknownTask
  if task.deletedAt is set:
      return { ok: true, alreadyDeleted: true }

  require task.archivedAt is set
  require workspace is managed and path exists
  if agent is running:
      archiveSession(sessionId, { stopActivity: true })

  info = inspectCleanup(workspace, task)
  if dryRun:
      return info
  if info.blockers is not empty:
      throw error with blockers
  if info.requiresForce and not force:
      throw error requiring force

  withWorkspaceCleanupLock(workspace.id):
      info = inspectCleanup(workspace, task)  // 锁内重新检查
      re-check shared/default/checked-out state

      removeWorktreeIfNeeded(info, force)
      remoteResult = deleteRemoteBranchIfNeeded(info)
      deleteLocalBranchIfNeeded(info, force)

      task.deletedAt = now
      task.cleanup = { ... }
      persistState()

  scheduleRemoteCleanupRetry if remoteResult.pending
  return result
```

关键顺序说明：

1. **先移除工作树，再删除本地分支**：Git 不允许删除仍被工作树检出的分支；先移除任务工作树可以解除检出。
2. **远端删除放在本地删除之前**：如果远端删除失败，本地仍可完成清理；远端进入重试队列。反过来如果先删本地再删远端，远端失败时本地已无分支，重试仍可进行，但本地状态更难判断。两种顺序都可接受；推荐远端先尝试，便于在本地失败时保留任务记录和重试入口。
3. **本地分支删除成功后才写墓碑**：如果本地删除失败，任务仍可见，用户可以重试。
4. **锁内重新检查共享关系**：两个任务共享同一分支时，避免并发删除把对方仍在使用的分支删掉。

### 6.4 分支与工作树保护规则

| 场景 | 本地分支 | 远端分支 | 工作树 | 结果 |
| --- | --- | --- | --- | --- |
| 分支是默认分支（main/master） | 保留 | 保留 | 若为任务工作树且非主工作区，可移除 | 任务隐藏，分支保留 |
| 分支被其他未删除任务共享 | 保留 | 保留 | 若工作树也被共享，保留；否则移除 | 任务隐藏，分支保留 |
| 分支在当前主工作区检出 | 若工作区干净，切回默认分支后删除；否则阻断 | 删除 | 不移除主工作区 | 视情况成功或阻断 |
| 分支在其他非任务工作树检出 | 阻断 | 不删除 | 不移除 | 阻断，提示先处理该工作树 |
| 工作树有未提交修改 | 需要 force | 需要 force | `--force` 移除 | 未授权 force 时阻断 |
| 分支有未合并提交 | 需要 force（`-D`） | 需要 force | 正常移除 | 未授权 force 时阻断 |
| 工作树路径不存在 | 正常删除 | 正常删除 | `git worktree prune` | 继续 |
| 分支本地不存在 | 跳过 | 若远端存在则删除 | 正常移除 | 继续 |
| 远端分支不存在 | 正常删除 | 视为成功 | 正常移除 | 继续 |
| 远端删除失败（网络/认证） | 正常删除 | 记录待重试 | 正常移除 | 任务隐藏，后台重试 |

补充规则：

- **默认分支识别**：优先使用 `git symbolic-ref refs/remotes/origin/HEAD`，失败时回退到 `git ls-remote --symref origin HEAD`、`main`、`master`，再回退到工作区当前分支。默认分支永远不删除。
- **共享判断**：默认在同一工作区的所有任务中查找 `branch` 相同且 `deletedAt` 为空的其他任务。若多个工作区注册指向同一 Git 仓库根（例如嵌套目录），应按仓库根聚合检查，避免删除另一个工作区仍在使用的分支。
- **工作树共享判断**：检查其他未删除任务的 `worktreePath` 是否与当前任务的工作树相同；同时检查 `git worktree list --porcelain` 中该路径是否被其他分支/任务使用。
- **主工作区保护**：`worktreePath === workspace.path` 时不能 `git worktree remove`；如果当前分支就是任务分支，只有在工作区干净时才能 `git checkout <default>` 后删除分支。
- **孤儿工作树**：如果分支在某个工作树中检出，但该工作树不属于任何未删除任务，可视为孤儿工作树，先 `git worktree remove`（必要时 `--force`）再继续；否则按“在其他工作树检出”阻断。
- **锁定工作树**：`git worktree remove --force` 仍可能因 locked 失败；可先 `git worktree unlock <path>`，再重试。设计上把它归入 `worktree-remove-failed`，返回可读错误。
- **分支名校验**：删除前用 `git check-ref-format --branch <branch>` 校验，避免状态中的异常名称传给 Git。

### 6.5 远端分支删除

远端删除复用现有的 GitHub token 机制：

```text
remote = remoteUrl(workspace.path)
if remote is missing: return { deleted: true, skipped: true }
if branch is default or shared: return { deleted: false, skipped: true }

token = resolveGithubToken()
info = parseRemoteInfo(remote)
args = ['push', 'origin', '--delete', branch]
if token != '' and info.kind == 'github':
    args = ['-c', 'http.extraheader=' + gitAuthHeader(token), ...args]
result = git(workspace.path, args)
if result.ok: return { deleted: true }
if error indicates remote ref does not exist: return { deleted: true }
return { deleted: false, pending: { branch, error } }
```

注意：

- 非 GitHub 远端没有插件 token 时，`git push --delete` 可能依赖系统凭据；失败时进入重试队列，不阻塞本地清理。
- 远端删除前再次检查共享关系：如果另一个任务在删除后重新使用了同名分支，取消本次远端删除。
- 远端删除失败后，后台重试必须再次确认分支未被其他任务使用、远端仍存在该分支。
- 远端默认分支永远不删除。

### 6.6 远端删除重试

在 `tick()` 中增加低优先级重试任务：

- 扫描所有 `task.cleanup.remotePending`。
- 每个工作区最多同时执行一个远端删除。
- 重试间隔采用退避：首次 1 分钟，之后 5 分钟、15 分钟、1 小时，最大 6 小时。
- 成功或确认远端分支不存在后清除 `remotePending`，写入 `remoteBranchDeletedAt`。
- 失败时更新 `attempts` 和 `lastError`，不阻塞其他任务。
- 工作区路径缺失时保留 pending，并在 GIT 地图摘要中显示“待清理分支”。
- 如果分支被其他未删除任务重新使用，清除 pending，避免误删。

### 6.7 状态更新与幂等

- 删除成功后写入 `deletedAt`，并保留 `cleanup` 审计信息。
- 重复删除同一任务返回 `{ ok: true, alreadyDeleted: true }`，不报错。
- 本地分支已不存在、远端分支已不存在都视为成功。
- 并发删除同一任务由锁串行化；第二个请求看到 `deletedAt` 后直接返回。
- 删除过程中进程重启：状态只在本地清理完成后写入；如果本地分支已删但状态未写，重试时看到分支不存在，仍可完成墓碑写入。

## 7. 服务端改动点

| 位置 | 改动 |
| --- | --- |
| `createRuntime()` | 增加清理锁、远端重试状态、默认分支缓存 |
| `ensureStateLoaded()` | 为旧任务补 `deletedAt`/`cleanup` 默认值（可选） |
| `ensureTaskRecord()` | 新任务写入 `deletedAt: null`；已有任务不重置 |
| `tick()` | 跳过已删除任务；调用远端清理重试 |
| `statePayload()` | 过滤 `deletedAt` 非空的任务；可选返回 `cleanup.pendingRemote` 计数 |
| `archiveWorkspace()` | 跳过已删除任务；`allArchived` 只统计未删除任务 |
| `unarchiveWorkspace()` | 跳过已删除任务 |
| `autoNameTaskBranches()` | 跳过已删除任务 |
| `ensureTaskWorktree()` | 已删除任务直接返回，不重建 |
| `assignBranch()` | 已删除任务拒绝改分支 |
| `openTarget()` | 已删除任务回退到工作区目录 |
| `handleApi()` | 增加 `task-delete`、`cleanup` 分支 |
| 路由注册 | 注册 `task-delete`、`cleanup` |
| 新增函数 | `inspectCleanup()`、`deleteTask()`、`cleanupWorkspace()`、`retryPendingRemoteCleanup()`、`detectDefaultBranch()`、`collectBranchRefs()` |
| 日志 | 记录任务、分支、工作树、本地/远端结果，不记录 token |

建议新增的 Git 辅助函数：

```text
detectDefaultBranch(directory)
listWorktrees(directory)
branchExists(directory, branch)
remoteBranchExists(directory, remote, branch, token)
branchIsMerged(directory, branch, defaultBranch)
branchAheadCount(directory, branch, defaultBranch)
worktreeIsDirty(directory)
```

这些函数应复用现有的 `git()`、`parseWorktrees()`、`resolveGithubToken()`、`gitAuthHeader()`，保持代理、超时和凭据行为一致。

## 8. API 设计

### 8.1 `GET /api/workspace-calendar/task-delete`

参数：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `sessionId` | string | 必填，任务会话 ID |
| `dryRun` | `1` | 可选，只返回预览，不修改状态 |
| `force` | `1` | 可选，允许丢弃未提交修改和删除未合并分支 |

成功响应（执行）：

```json
{
  "ok": true,
  "sessionId": "session-...",
  "branch": "task-...",
  "deletedAt": "2026-12-09T...",
  "worktreeRemoved": true,
  "localBranchDeleted": true,
  "remoteBranchDeleted": true,
  "remotePending": false,
  "warnings": []
}
```

错误响应沿用现有 `{ ok: false, error: { code, message } }`。建议错误码：

| code | HTTP | 说明 |
| --- | --- | --- |
| `workspace-calendar/unknown-task` | 404 | 找不到任务 |
| `workspace-calendar/task-not-archived` | 400 | 任务未归档 |
| `workspace-calendar/task-running` | 400 | 任务仍在运行且无法停止 |
| `workspace-calendar/workspace-path-missing` | 400 | 工作区路径不存在 |
| `workspace-calendar/branch-checked-out` | 400 | 分支在其他工作树检出 |
| `workspace-calendar/worktree-dirty` | 400 | 工作树有未提交修改，需要 force |
| `workspace-calendar/branch-unmerged` | 400 | 分支有未合并提交，需要 force |
| `workspace-calendar/git-failed` | 500 | Git 命令失败 |
| `workspace-calendar/cleanup-locked` | 409 | 同一工作区正在执行清理 |

### 8.2 `GET /api/workspace-calendar/cleanup`

参数：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `workspaceId` | string | 必填 |
| `scope` | `archived` | 当前只支持已归档任务 |
| `dryRun` | `1` | 可选，返回批量预览 |
| `force` | `1` | 可选，批量强制清理 |

响应：

```json
{
  "ok": true,
  "workspaceId": "...",
  "dryRun": false,
  "summary": {
    "total": 12,
    "deleted": 10,
    "skipped": 1,
    "failed": 1,
    "branchesDeleted": 9,
    "remotePending": 1
  },
  "tasks": [
    {
      "sessionId": "...",
      "branch": "...",
      "status": "deleted",
      "remotePending": false,
      "error": null
    }
  ]
}
```

批量清理应逐任务执行，单个失败不回滚已成功的任务；返回每个任务的结果，前端展示汇总和失败项。

### 8.3 路由风格

- 沿用现有 GET 查询参数风格，删除操作幂等，重复请求安全。
- `dryRun` 不写状态、不执行 Git 修改命令。
- 删除动作不需要新的鉴权；沿用 DSH 插件现有的本地 HTTP 路由权限。
- 所有响应设置 `cache-control: no-store`。

## 9. 客户端与 UI 设计

### 9.1 入口

建议提供三个层级的入口：

| 层级 | 入口 | 阶段 |
| --- | --- | --- |
| 单任务 | 已归档任务行悬停操作中的“删除任务”按钮 | P0 |
| 单任务 | 日历抽屉中已归档任务的“删除任务”按钮 | P0 |
| 工作区批量 | 已归档工作区菜单/归档标签页的“清理已归档任务” | P1 |
| 全局批量 | 归档标签页顶部的“清理全部已归档任务” | P2 |

### 9.2 单任务删除确认框

确认框应包含：

- 任务标题、所属工作区。
- 将被删除的分支名称。
- 将被移除的工作树路径。
- 风险提示：
  - “此操作不可撤销。”
  - 未合并提交数量（例如“该分支有 3 个提交未合并到 main”）。
  - 工作树有未提交修改时提示。
  - 分支被其他任务共享时提示“分支将保留，仅删除当前任务”。
  - 分支是默认分支时提示“默认分支不会被删除”。
- 强制选项（仅在 `requiresForce` 时显示）：
  - “丢弃工作树中的未提交修改，并删除未合并的分支。”
- 按钮：取消 / 删除任务（danger）。

交互流程：

```text
点击删除
  -> 请求 task-delete?dryRun=1
  -> 展示 loading
  -> 展示预览信息/阻断原因
  -> 用户确认（必要时勾选 force）
  -> 请求 task-delete
  -> 成功：toast + refresh
  -> 部分失败：toast 说明远端待清理/失败原因
```

如果 `canDelete === false`，确认按钮禁用，展示 `blockers` 的可读说明。

### 9.3 批量清理确认框

- 显示工作区名称、已归档任务数量、将被删除的分支数量。
- 列出任务标题和分支名（可滚动）。
- 汇总风险：未合并分支数量、脏工作树数量、共享分支数量。
- 强制选项：批量丢弃未提交修改/删除未合并分支。
- 执行时显示进度（已完成/总数），失败项在结果中列出。
- 单个任务失败不回滚其他任务。

### 9.4 归档提示文案

在归档确认框中增加说明：

> 归档不会删除分支。你可以在“已归档”列表中进一步删除任务并清理对应分支。

### 9.5 i18n

需要新增中英文键，至少包括：

```text
task.delete
task.deleteBranch
modal.deleteTask
modal.deleteTaskDesc
modal.deleteTaskBranch
modal.deleteTaskWorktree
modal.deleteTaskWarning
modal.deleteTaskUnmerged
modal.deleteTaskDirty
modal.deleteTaskShared
modal.deleteTaskDefault
modal.deleteTaskForce
modal.deleteTaskBlocked
modal.deleteTaskLoading
modal.deleteTaskConfirm
toast.taskDeleted
toast.taskDeleteFailed
toast.taskDeletePartial
toast.remoteCleanupPending
browser.cleanupArchived
modal.cleanupArchived
modal.cleanupArchivedDesc
modal.cleanupArchivedSummary
modal.cleanupArchivedForce
toast.cleanupDone
toast.cleanupPartial
gitmap.summary.pendingCleanup
```

### 9.6 状态展示

- 已删除任务从任务列表、归档列表、日历抽屉中消失。
- 远端删除待重试时，可在 GIT 地图摘要显示“待清理分支 N”，tooltip 说明原因。
- 可选：在工作区菜单中显示“有 N 个分支待清理”，点击触发重试或查看详情。

## 10. 边界情况

| 情况 | 处理 |
| --- | --- |
| 任务未归档 | 拒绝删除，提示先归档 |
| 任务已删除 | 幂等返回成功 |
| 任务正在运行 | 先 `archiveSession(stopActivity)`；失败则拒绝 |
| 工作区路径缺失 | 拒绝本地清理；可提示删除工作区注册或恢复路径 |
| 分支不存在 | 视为已删除，继续写墓碑 |
| 远端不存在 | 视为远端已删除 |
| 远端删除失败 | 本地清理继续，记录 pending，后台重试 |
| 分支被其他任务共享 | 保留分支和共享工作树，只写当前任务墓碑 |
| 分支是默认分支 | 保留分支，只写墓碑 |
| 分支在主工作区检出 | 工作区干净时切回默认分支再删；否则阻断 |
| 分支在其他工作树检出 | 阻断，提示先移除/切换该工作树 |
| 工作树有未提交修改 | 需要 force；未授权则阻断 |
| 分支有未合并提交 | 需要 force；未授权则阻断 |
| 工作树被锁定 | `worktree unlock` 后重试；失败则报错 |
| 工作区未归档但有已归档任务 | 允许单任务删除；批量清理只处理 `archivedAt` 非空的任务 |
| 工作区已归档 | 批量清理可处理全部任务 |
| 任务记录缺失但会话存在 | 创建最小墓碑记录，避免 tick 重建；分支从工作树或会话推断，无法推断则只写墓碑 |
| 会话已被 DSH 删除 | 墓碑保留；后续可清理旧墓碑 |
| 分支名含 Unicode/斜杠 | 使用 `execFile` 参数传递，不做 shell 拼接；删除前校验 ref 格式 |
| 多个任务并发删除同一共享分支 | 工作区锁串行化；锁内重新检查共享关系 |
| 删除后新任务复用同名分支 | 远端重试前重新检查共享关系，避免误删新分支 |
| 非 GitHub 远端且无 token | 尝试系统凭据；失败进入 pending，提示配置凭据或用插件同步 |
| 代理配置 | 复用 `git()` 的 proxy 参数 |
| 子模块/嵌套仓库 | 工作树移除使用 Git 原生命令；失败时返回可读错误 |

## 11. 安全与数据保留

### 11.1 防止误删

- 只有已归档任务可删除。
- 默认分支、共享分支永远不删除。
- 脏工作树、未合并分支默认阻断，必须显式 force。
- 删除前展示分支名和工作树路径。
- 批量删除展示数量和分支列表。

### 11.2 数据丢失说明

- 删除本地分支会丢失该分支独有的提交（除非已合并或已推送到其他引用）。
- 删除远端分支后，GitHub 上的分支引用消失；提交对象可能仍可通过 reflog/API 恢复一段时间，但不应依赖。
- 工作树中的未提交修改在 force 删除时丢失。
- 会话记录保留（墓碑），因此对话内容不会因删除任务而消失。

### 11.3 可选备份策略（后续）

- 删除前创建标签 `archive/<sessionId>` 指向分支 HEAD，保留提交但不占用分支列表。
- 或增加配置 `keepDeletedBranchTag`，默认关闭。
- 备份标签会出现在 `git tag` 中，但不会出现在分支列表，符合“减少分支”的目标。

## 12. 分阶段实施

### P0：单任务删除（MVP）

- Host：`inspectCleanup()`、`deleteTask()`、`task-delete` 路由、状态墓碑、`statePayload()` 过滤。
- Client：已归档任务行/日历抽屉删除按钮、确认框、dry-run 预览、force 选项、toast。
- 保护规则：默认分支、共享分支、主工作区、脏工作树、未合并分支。
- 远端删除：best-effort，失败记录 pending（后台重试可在 P1 完整实现）。
- 测试：本地分支/工作树删除、保护规则、幂等、tick 不复活。

### P1：批量清理与远端重试

- `cleanup` 路由与工作区批量清理 UI。
- 远端删除重试队列、退避、GIT 地图待清理提示。
- 批量结果汇总与失败项展示。
- 归档提示文案。

### P2：工作区删除集成与全局清理

- 删除工作区时可选“同时清理已归档任务分支”（默认关闭或仅在全部任务已归档时可用）。
- 归档标签页全局“清理全部已归档任务”。
- 墓碑清理策略（例如会话已不在工作区且超过 90 天）。
- 可选备份标签。

## 13. 验收标准

1. 已归档任务删除后，本地分支不存在，工作树目录被移除。
2. 远端存在同名分支时，远端分支被删除；远端删除失败时任务仍隐藏，并在后台重试。
3. 未归档任务无法删除。
4. 默认分支、共享分支不会被删除；共享工作树不会被移除。
5. 脏工作树/未合并分支在未 force 时阻断；force 后成功。
6. 删除后任务不再出现在任务列表、归档列表、日历抽屉。
7. 轮询/重启后已删除任务不会重新出现。
8. 重复删除、并发删除安全且幂等。
9. 删除一个任务不影响同工作区其他任务的分支、工作树和会话。
10. 批量清理单个失败不回滚已成功任务，结果可读。
11. 删除操作日志包含任务、分支、本地/远端结果，不包含 token。
12. 中英文界面文案完整。

### 13.1 测试场景

- 临时 Git 仓库中创建任务分支和工作树，归档后删除，断言本地分支、工作树、远端分支均被清理。
- 未归档任务调用删除，断言返回 `task-not-archived`，状态不变。
- 两个任务共享同一分支/工作树，删除其中一个，断言分支和工作树保留，另一个任务仍可打开。
- 任务分支为 `main`/默认分支，删除任务，断言分支保留，任务隐藏。
- 工作树有未提交修改，未 force 时阻断；force 后删除成功。
- 分支有未合并提交，未 force 时阻断；force 后 `-D` 成功。
- 分支在主工作区检出且工作区干净，删除后主工作区切回默认分支；工作区脏时阻断。
- 远端删除失败（模拟网络/认证错误），断言本地清理完成、`remotePending` 写入、后台重试成功后清除。
- 重复删除、并发删除同一任务，断言幂等且无 Git 错误。
- 删除后执行 `tick()` 和重启插件，断言任务不会被重建。
- 批量清理包含成功、失败、跳过三类任务，断言成功项不回滚，失败项可读。
- 分支名包含 Unicode、斜杠、空格替换后的字符，断言删除命令参数安全。

## 14. 待确认问题

1. **是否要删除会话记录？**  
   当前 DSH 的会话持久化接口没有删除方法，插件只能写墓碑并从自己的 UI 隐藏任务。对话记录仍保留在 DSH 中。如果用户期望“删除任务”同时删除对话，需要 DSH 提供会话删除 API，或在插件中调用宿主提供的删除动作。建议本期按“保留会话、隐藏任务”实现。

2. **删除工作区时是否自动清理分支？**  
   建议默认不自动，保持现有“删除注册但保留仓库/分支”的行为；另提供“清理已归档任务”动作。若希望一键清理，可在删除工作区确认框中增加“同时删除所有任务分支”选项，但要求用户明确确认。

3. **未合并分支是否允许删除？**  
   建议允许，但必须显式 force，并在确认框中显示未合并提交数量。

4. **批量清理范围？**  
   建议先做“按工作区清理已归档任务”，再做“全局清理全部已归档任务”。

5. **是否需要删除前备份标签？**  
   建议默认不创建；可作为配置项后续加入。

6. **是否自动按时间清理？**  
   本期不做。后续可增加“归档超过 N 天的任务自动删除分支”的策略，但必须可配置、可预览。

## 15. 备选方案与取舍

### 15.1 归档时自动删除分支

- 优点：无需额外操作。
- 缺点：归档本应可恢复；自动删除会让“恢复任务”失去分支，风险高。
- 结论：不采用。归档保留，删除显式。

### 15.2 删除工作区时删除全部分支

- 优点：一步清理。
- 缺点：工作区删除和分支删除耦合；未归档任务的分支也会被删。
- 结论：不作为默认行为；作为可选勾选项。

### 15.3 用 GitHub API 删除远端分支

- 优点：权限明确、可返回结构化错误。
- 缺点：只适用于 GitHub；GitLab/其他远端仍需 Git 命令。
- 结论：使用 `git push --delete` 统一处理；GitHub token 通过 transient header 注入，复用现有机制。

### 15.4 只允许删除已合并分支（`git branch -d`）

- 优点：最安全。
- 缺点：大量任务分支未合并，无法清理，问题依旧。
- 结论：默认 `-d`，未合并时要求 force 后 `-D`。

### 15.5 删除任务时删除会话

- 优点：语义完整。
- 缺点：当前 DSH 没有暴露删除会话的接口；实现成本高。
- 结论：本期用墓碑隐藏；后续视 DSH API 补齐。

## 16. 代码改动清单（设计层面，不在本次实施）

### Host

- `workspace-calendar/index.js`
  - 新增 `detectDefaultBranch()`、`listWorktrees()`、`branchExists()`、`branchIsMerged()`、`worktreeIsDirty()`、`inspectCleanup()`、`deleteTask()`、`cleanupWorkspace()`、`retryPendingRemoteCleanup()`。
  - 修改 `ensureStateLoaded()`、`ensureTaskRecord()`、`tick()`、`statePayload()`、`archiveWorkspace()`、`unarchiveWorkspace()`、`autoNameTaskBranches()`、`ensureTaskWorktree()`、`assignBranch()`、`openTarget()`、`handleApi()`、路由注册。
  - 增加清理锁和远端重试状态。

### Client

- `workspace-calendar/client.js`
  - 注入 `deleteTask`、`cleanupWorkspace`、`taskDeleteInfo`。
  - 在 `renderTask()` 的已归档分支增加删除按钮。
  - 在 `TaskCard` 的已归档分支增加删除按钮。
  - 新增删除确认 Modal、批量清理 Modal。
  - 新增 dry-run 预览加载、force 选项、错误/阻断展示。
  - 归档确认框增加“归档不删除分支”的提示。

### Locale / Docs

- `workspace-calendar/locale/zh.json`
- `workspace-calendar/locale/en.json`
- `workspace-calendar/docs/DETAIL.md`（实现后补充“任务删除与分支清理”说明）
- 本设计文档。

## 17. 结论

推荐按“归档 → 删除 → 清理分支”的两阶段模型实现：

- 归档保留恢复能力，不自动删除分支。
- 删除只对已归档任务开放，删除任务记录（墓碑）、工作树、本地分支和远端分支。
- 默认分支、共享分支、主工作区检出分支受保护。
- 脏工作树、未合并分支需要显式 force。
- 远端删除失败不阻塞本地清理，进入后台重试。
- 会话记录暂时保留；如果未来 DSH 提供会话删除接口，可在同一删除流程中接入。

该方案能直接解决分支和工作树无限累积的问题，同时把误删风险控制在可解释、可确认的范围内。
