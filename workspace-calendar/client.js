/* rev: diagnostics-2 */
/**
 * Git workspace calendar — Client half.
 *
 * Replaces the workspace browser with an enhanced list (creation time, branch
 * chips, VS Code actions) and adds a calendar main panel. Plain-JS module; only
 * React is imported from the browser module table.
 */
const PLUGIN_NAME = 'dsh-dafeiyu-workspace'

window.__ModuleLoader__.load({
  id: PLUGIN_NAME,
  factory(require) {
    const React = require('react')
    const h = React.createElement
    let ReactDOM
    try { ReactDOM = require('react-dom') } catch (_ignored) { ReactDOM = undefined }
    const NS = 'workspaceCalendar'
    const PANEL_ID = 'workspace-calendar'
    const GITMAP_PANEL_ID = 'workspace-gitmap'
    const API = '/api/workspace-calendar'
    reportClientDiagnostic('factory-start')

    /* ------------------------------------------------------------------ */
    /* Locale dictionaries                                                */
    /* ------------------------------------------------------------------ */

    const zh = {
      'panel.title': '日历',
      'panel.description': '按创建与归档时间浏览工作区',
      'browser.title': '工作区',
      'browser.search': '搜索工作区或任务',
      'browser.add': '添加工作区',
      'browser.calendar': '日历',
      'browser.empty': '暂无工作区',
      'browser.emptyHint': '添加一个目录作为工作区，插件会把它初始化为 Git 仓库。',
      'browser.unarchived': '未归档工作区',
      'browser.archived': '已归档工作区',
      'browser.noUnarchived': '暂无未归档工作区',
      'browser.noArchived': '暂无已归档内容',
      'browser.rail.expand': '展开侧栏',
      'browser.rail.add': '添加工作区',
      'browser.rail.calendar': '打开日历',
      'browser.noPicker': '目录选择器不可用',
      'workspace.created': '创建于 {time}',
      'workspace.collapse': '收起',
      'workspace.expand': '展开',
      'workspace.tasks': '{n} 个任务',
      'workspace.archived': '已归档',
      'workspace.menu': '工作区操作',
      'workspace.rename': '重命名',
      'workspace.delete': '删除',
      'workspace.archive': '归档工作区',
      'workspace.restore': '恢复工作区',
      'workspace.sync': '同步到远程',
      'workspace.vscode': '在 VS Code 中打开',
      'workspace.newTask': '新建任务',
      'workspace.calendar': '在日历中查看',
      'workspace.missing': '目录缺失',
      'workspace.repoPending': 'Git 初始化中',
      'workspace.repoError': 'Git 错误',
      'workspace.repoOk': 'Git 已就绪',
      'task.untitled': '未命名任务',
      'task.open': '打开聊天',
      'task.vscode': 'VS Code',
      'task.branch': '分支',
      'task.branchPlaceholder': '输入或选择分支',
      'task.branchApply': '应用',
      'task.menu': '任务操作',
      'task.created': '创建于 {time}',
      'task.archived': '已归档',
      'task.statusRunning': '运行中',
      'task.statusDone': '已完成，未查看',
      'task.statusPending': '等待处理',
      'task.sessionMissing': '会话记录不可用',
      'modal.cancel': '取消',
      'modal.confirm': '确定',
      'modal.close': '关闭',
      'modal.renameWorkspace': '重命名工作区',
      'modal.workspaceName': '工作区名称',
      'modal.deleteWorkspace': '删除工作区',
      'modal.deleteDesc': '将从工作区列表移除“{name}”。文件夹与会话记录会保留，会话会出现在“未分组”下。',
      'modal.archiveWorkspace': '归档工作区',
      'modal.archiveDesc': '将归档“{name}”的全部任务，并停止仍在运行的工作。',
      'modal.restoreWorkspace': '恢复工作区',
      'modal.restoreDesc': '将恢复“{name}”的全部任务，并清除归档时间。',
      'modal.vscodeMissing': '需要先安装 VS Code',
      'modal.vscodeMissingDesc': '未找到可用的 VS Code 启动方式。请先安装 Visual Studio Code；macOS 上可在 VS Code 命令面板执行“Shell Command: Install ‘code’ command in PATH”，或把 VS Code 安装到“应用程序”目录。',
      'modal.vscodeDownload': '下载 VS Code',
      'toast.renamed': '工作区已重命名',
      'toast.deleted': '工作区已删除',
      'toast.archived': '工作区已归档',
      'toast.archiveFailed': '归档完成，但 {n} 个任务失败',
      'toast.restored': '工作区已恢复',
      'toast.restoreFailed': '恢复完成，但 {n} 个任务失败',
      'toast.taskArchived': '任务已归档',
      'toast.taskRestored': '任务已恢复',
      'toast.synced': '已同步 {n} 个分支',
      'toast.syncFailed': '同步失败：{message}',
      'toast.branchUpdated': '分支已更新',
      'toast.branchFailed': '分支更新失败：{message}',
      'toast.added': '工作区已添加',
      'toast.addFailed': '添加工作区失败：{message}',
      'toast.vscodeOpened': '已在 VS Code 中打开',
      'toast.vscodeFailed': '打开 VS Code 失败：{message}',
      'toast.refreshed': '已刷新',
      'task.delete': '删除任务',
      'modal.deleteTask': '删除任务',
      'modal.deleteTaskDesc': '将删除任务“{name}”的会话、分支和工作树。此操作不可撤销。',
      'modal.deleteTaskSession': '会话：{id}',
      'modal.deleteTaskBranch': '分支：{branch}',
      'modal.deleteTaskWorktree': '工作树：{path}',
      'modal.deleteTaskUnmerged': '该分支有 {n} 个提交未合并到 {branch}。',
      'modal.deleteTaskDirty': '工作树有未提交修改。',
      'modal.deleteTaskShared': '分支被其他任务共享，将保留分支。',
      'modal.deleteTaskDefault': '这是默认分支，将保留分支。',
      'modal.deleteTaskForce': '强制删除：丢弃未提交修改并删除未合并分支。',
      'modal.deleteTaskBlocked': '无法删除：{message}',
      'modal.deleteTaskLoading': '正在检查…',
      'modal.deleteTaskConfirm': '删除任务',
      'modal.deleteTaskNoInfo': '无法获取删除预览。',
      'modal.deleteTaskSessionUnsupported': '当前后端不支持删除会话文件，任务会从列表隐藏。',
      'toast.taskDeleted': '任务已删除',
      'toast.taskDeleteFailed': '删除任务失败：{message}',
      'toast.taskDeletePartial': '任务已删除，部分清理将在后台重试：{message}',
      'toast.remoteCleanupPending': '远端分支待清理',
      'toast.sessionDeletePending': '会话文件待清理',
      'browser.cleanupArchived': '清理已归档任务',
      'modal.cleanupArchived': '清理已归档任务',
      'modal.cleanupArchivedDesc': '将删除“{name}”的 {n} 个已归档任务及其会话、分支和工作树。',
      'modal.cleanupArchivedSummary': '共 {total} 个任务，{deletable} 个可删除，{blocked} 个被阻断。',
      'modal.cleanupArchivedBlocked': '被阻断',
      'modal.cleanupArchivedForce': '强制清理：丢弃未提交修改并删除未合并分支。',
      'modal.cleanupArchivedConfirm': '开始清理',
      'toast.cleanupDone': '已清理 {n} 个任务',
      'toast.cleanupPartial': '清理完成，{n} 个任务失败',
      'modal.deleteCloudWorkspace': '删除大肥鱼工作区',
      'modal.deleteCloudWorkspaceDesc': '这是一个大肥鱼工作区。请选择删除方式；云端仓库会保留。',
      'modal.deleteCloudWorkspaceRevert': '还原为原始工作区并删除',
      'modal.deleteCloudWorkspaceRevertDesc': '停止日历追踪并移除云端标记和 origin；本地仓库、任务和分支保留，云端仓库保留。',
      'modal.deleteCloudWorkspaceCleanup': '归档并删除全部任务后删除',
      'modal.deleteCloudWorkspaceCleanupDesc': '归档全部任务，删除会话、分支和工作树，然后删除工作区；云端仓库保留。',
      'modal.deleteCloudWorkspaceCleanupForce': '会强制丢弃未提交修改并删除未合并分支。',
      'modal.deleteCloudWorkspaceRepoRetained': '云端仓库会保留，可稍后从 GIT 地图找回。',
      'modal.deleteCloudWorkspaceTasks': '任务：{n} 个',
      'toast.workspaceDeleted': '工作区已删除',
      'toast.workspaceDeleteFailed': '删除工作区失败：{message}',
      'calendar.drawer.deleteTask': '删除任务',
      'gitmap.summary.pendingCleanup': '待清理 {n}',
      'toast.syncStarted': '同步已在后台开始',
      'toast.syncAlreadyRunning': '该工作区已有同步任务',
      'toast.backgroundCancelled': '后台任务已停止',
      'toast.backgroundCancelFailed': '停止后台任务失败：{message}',
      'calendar.drawer.syncing': '同步中…',
      'calendar.drawer.syncProgress': '已推送 {done}/{total} 个分支',
      'gitmap.background.title': '后台任务',
      'gitmap.background.empty': '暂无后台任务',
      'gitmap.background.sync': '同步到远程',
      'gitmap.background.remoteCleanup': '清理远端分支',
      'gitmap.background.sessionCleanup': '清理会话文件',
      'gitmap.background.queued': '等待中',
      'gitmap.background.running': '运行中',
      'gitmap.background.done': '已完成',
      'gitmap.background.failed': '失败',
      'gitmap.background.cancelled': '已取消',
      'gitmap.background.cancel': '停止',
      'gitmap.background.progress': '{done}/{total}',
      'gitmap.background.nextRetry': '下次重试：{time}',
      'gitmap.background.branch': '分支：{branch}',
      'gitmap.background.session': '会话：{id}',
      'calendar.title': '工作区日历',
      'calendar.subtitle': '按创建与归档时间浏览工作区；点击工作区查看任务。',
      'calendar.prev': '上个月',
      'calendar.next': '下个月',
      'calendar.today': '今天',
      'calendar.refresh': '刷新',
      'calendar.legend.created': '创建',
      'calendar.legend.archived': '归档',
      'calendar.legend.default': '未归档按默认时长显示',
      'calendar.legend.unarchived': '未归档',
      'calendar.legend.managed': '仅显示云·大肥鱼工作区',
      'calendar.filter.label': '过滤',
      'calendar.filter.unarchived': '未归档',
      'calendar.filter.archived': '已归档',
      'calendar.filter.all': '全部',
      'calendar.createdDaysAgo': '创建于 {n} 天前',
      'calendar.githubConfigured': 'GitHub：已配置',
      'calendar.githubTokenMissing': 'GitHub：缺少令牌',
      'config.title': '云·大肥鱼工作区配置',
      'config.loading': '正在读取配置…',
      'config.error': '配置错误',
      'config.save': '保存',
      'config.saving': '保存中…',
      'config.saved': '已保存',
      'config.workRoot': '工作目录',
      'config.workRootPlaceholder': '留空使用默认目录',
      'config.proxy': 'Git 代理',
      'config.proxyPlaceholder': '例如 http://127.0.0.1:7897，留空则直连',
      'config.githubOwner': 'GitHub 账号或组织',
      'config.githubOwnerPlaceholder': '留空则使用令牌对应的账号',
      'config.githubToken': 'GitHub 令牌',
      'config.githubTokenPlaceholder': '留空则使用 GITHUB_TOKEN / GH_TOKEN',
      'config.githubPrivate': '新建仓库默认私有',
      'config.defaultArchiveDays': '默认归档天数',
      'config.autoPush': '归档后自动推送',
      'config.vscodeCommand': 'VS Code 命令',
      'config.defaultRoot': '默认目录',
      'config.days': '天',
      'config.tokenSet': '已保存（留空保持不变）',
      'config.clearToken': '清除已保存的令牌',
      'config.export': '导出配置',
      'config.import': '导入配置',
      'config.exportFailed': '导出失败',
      'config.importFailed': '导入失败',
      'toast.exported': '配置已导出',
      'toast.imported': '配置已导入',
      'calendar.loading': '正在加载日历…',
      'calendar.error': '日历加载失败：{message}',
      'calendar.retry': '重试',
      'calendar.noWorkspaces': '本月没有工作区',
      'calendar.outside': '本月之外还有 {n} 个工作区',
      'calendar.drawer.title': '工作区详情',
      'calendar.drawer.close': '关闭',
      'calendar.drawer.path': '路径',
      'calendar.drawer.repo': '远程仓库',
      'calendar.drawer.status': '状态',
      'calendar.drawer.created': '创建时间',
      'calendar.drawer.archived': '归档时间',
      'calendar.drawer.defaultEnd': '默认结束',
      'calendar.drawer.tasks': '任务',
      'calendar.drawer.noTasks': '暂无任务',
      'calendar.drawer.openVscode': '在 VS Code 中打开',
      'calendar.drawer.newTask': '新建任务',
      'calendar.drawer.archiveTask': '归档任务',
      'calendar.drawer.restoreTask': '恢复任务',
      'calendar.drawer.archive': '归档工作区',
      'calendar.drawer.restore': '恢复工作区',
      'calendar.drawer.sync': '同步',
      'calendar.drawer.branch': '分支',
      'calendar.drawer.openChat': '打开聊天',
      'calendar.drawer.vscode': 'VS Code',
      'calendar.drawer.createdAt': '创建于 {time}',
      'calendar.drawer.archivedAt': '归档于 {time}',
      'calendar.drawer.pathMissing': '本机缺少该目录',
      'calendar.drawer.repoNone': '未配置远程',
      'calendar.drawer.repoOk': '已连接',
      'calendar.drawer.repoError': '错误：{message}',
      'calendar.drawer.repoPending': '正在初始化',
      'calendar.drawer.repoMissing': '目录缺失',
      'calendar.drawer.archivedBadge': '已归档',
      'calendar.weekday.sun': '日',
      'calendar.weekday.mon': '一',
      'calendar.weekday.tue': '二',
      'calendar.weekday.wed': '三',
      'calendar.weekday.thu': '四',
      'calendar.weekday.fri': '五',
      'calendar.weekday.sat': '六',
      'common.loading': '加载中…',
      'common.error': '错误',
      'common.close': '关闭',
      'common.cancel': '取消',
      'common.save': '保存',
      'common.apply': '应用',
      'common.delete': '删除',
      'common.confirm': '确定',
      'common.none': '无',
      'common.unknown': '未知',
      'common.refresh': '刷新',
      'panel.gitmap': 'GIT地图',
      'browser.gitmap': 'GIT地图',
      'browser.rail.gitmap': '打开 GIT地图',
      'browser.managed': '云·大肥鱼',
      'browser.regular': '普通工作区',
      'browser.unmanagedHint': '未启用云能力',
      'browser.promote': '转化为云·大肥鱼工作区',
      'browser.demote': '还原为普通工作区',
      'browser.linkRepo': '关联云端仓库',
      'browser.addNormal': '添加普通工作区',
      'browser.addCloud': '添加云·大肥鱼工作区',
      'modal.promoteWorkspace': '转化为云·大肥鱼工作区',
      'modal.promoteDesc': '将把“{name}”初始化为云工作区：启用 Git 自动化、写入 AGENTS.md 与云标记，并创建或关联云端仓库。',
      'modal.promoteCreate': '创建新的云端仓库',
      'modal.promoteLocal': '仅启用本地 Git',
      'modal.promoteAdopt': '使用现有远程仓库',
      'modal.promoteNoToken': '未配置 GitHub 令牌，将只启用本地 Git；稍后可在配置中补充令牌。',
      'modal.demoteWorkspace': '还原为普通工作区',
      'modal.demoteDesc': '将取消“{name}”的云端能力并停止日历追踪。由本插件创建的 GitHub 仓库会被删除；本地 Git 仓库会保留。',
      'modal.linkRepo': '关联云端仓库',
      'modal.linkRepoDesc': '选择一个已有云端仓库，把“{name}”从该仓库的历史继续。',
      'modal.linkRepoNone': '没有可用的云端仓库',
      'modal.linkRepoManual': '或输入仓库地址',
      'modal.linkRepoWarn': '本地目录非空时，检出仓库历史可能覆盖同名文件。',
      'modal.linkRepoBusy': '正在关联…',
      'modal.linkRepoConfirm': '关联',
      'flow.title': '添加工作区',
      'flow.subtitle': '选择工作区的类型。普通工作区不受插件影响。',
      'flow.normal': '普通工作区',
      'flow.normalDesc': '仅注册目录，不初始化 Git，不写入 AGENTS.md，也不进入日历。',
      'flow.cloud': '云·大肥鱼工作区',
      'flow.cloudDesc': '初始化或使用 Git，创建或关联云端仓库，写入 AGENTS.md 与云标记，并启用日历追踪。',
      'flow.choose': '选择文件夹',
      'flow.picking': '正在选择文件夹…',
      'flow.inspectTitle': '检查目录',
      'flow.hasGit': '检测到已有 Git 仓库',
      'flow.noGit': '未检测到 Git 仓库',
      'flow.remote': '远程仓库：{url}',
      'flow.noRemote': '尚未配置远程仓库',
      'flow.empty': '目录为空',
      'flow.nonEmpty': '目录非空',
      'flow.linkTitle': '是否从已有仓库关联？',
      'flow.linkDesc': '该目录还没有 Git 仓库。可以从一个已有云端仓库继续，也可以创建新仓库。',
      'flow.createNew': '创建新的云端仓库',
      'flow.localOnly': '仅启用本地 Git',
      'flow.useExisting': '使用现有远程仓库',
      'flow.adoptLocal': '保留本地 Git，不创建远程',
      'flow.manual': '手动输入仓库地址',
      'flow.repoSearch': '搜索仓库',
      'flow.reposLoading': '正在读取云端仓库…',
      'flow.reposEmpty': '没有找到云端仓库',
      'flow.reposError': '读取仓库失败：{message}',
      'flow.back': '上一步',
      'flow.next': '下一步',
      'flow.confirm': '开始创建',
      'flow.preparing': '正在准备…',
      'flow.creating': '正在创建工作区…',
      'flow.cancel': '取消',
      'toast.promoted': '已转化为云·大肥鱼工作区',
      'toast.promoteFailed': '转化失败：{message}',
      'toast.demoted': '已还原为普通工作区',
      'toast.demoteFailed': '还原失败：{message}',
      'toast.repoDeleted': '云端仓库已删除',
      'toast.repoDeleteFailed': '云端仓库删除失败：{message}',
      'toast.linked': '已关联云端仓库',
      'toast.linkFailed': '关联失败：{message}',
      'toast.gitmapRefreshed': 'GIT地图已刷新',
      'gitmap.title': 'GIT地图',
      'gitmap.subtitle': '查看工作区与云端仓库的关联状态；搜索已有仓库并关联或找回为工作区。',
      'gitmap.refresh': '刷新',
      'gitmap.loading': '正在加载 GIT地图…',
      'gitmap.loadingHint': '正在读取工作区与云端仓库状态，请稍候…',
      'gitmap.error': 'GIT地图加载失败：{message}',
      'gitmap.retry': '重试',
      'gitmap.summary.github': 'GitHub 云端',
      'gitmap.summary.gitlab': 'GitLab 云端',
      'gitmap.summary.other': '其他云端',
      'gitmap.summary.local': '仅本地 Git',
      'gitmap.summary.none': '未云端同步',
      'gitmap.summary.pluginRepos': '插件创建仓库',
      'gitmap.summary.orphanRepos': '待找回仓库',
      'gitmap.tab.workspaces': '工作区',
      'gitmap.noWorkspaces': '没有符合筛选条件的工作区',
      'gitmap.tab.repos': 'GitHub 仓库',
      'gitmap.filter.all': '全部',
      'gitmap.filter.github': 'GitHub',
      'gitmap.filter.gitlab': 'GitLab',
      'gitmap.filter.local': '本地 Git',
      'gitmap.filter.none': '未同步',
      'gitmap.filter.managed': '大肥鱼工作区',
      'gitmap.filter.label': '筛选工作区',
      'gitmap.workspace.managed': '云·大肥鱼',
      'gitmap.workspace.regular': '普通工作区',
      'gitmap.workspace.github': 'GitHub 云端',
      'gitmap.workspace.gitlab': 'GitLab 云端',
      'gitmap.workspace.other': '其他云端',
      'gitmap.workspace.local': '仅本地 Git',
      'gitmap.workspace.none': '未云端同步',
      'gitmap.workspace.missing': '目录缺失',
      'gitmap.workspace.tasks': '{n} 个任务',
      'gitmap.workspace.menu': '工作区操作',
      'gitmap.workspace.promote': '转为云工作区',
      'gitmap.workspace.promoteTip': '转为云工作区：初始化 Git、写入云标记，并按需创建或关联云端仓库。',
      'gitmap.workspace.promoting': '转化中…',
      'gitmap.workspace.demote': '还原',
      'gitmap.workspace.demoting': '还原中…',
      'gitmap.workspace.sync': '同步',
      'gitmap.workspace.syncing': '同步中…',
      'gitmap.workspace.openRepo': '打开仓库',
      'gitmap.workspace.link': '关联仓库',
      'gitmap.workspace.linking': '关联中…',
      'gitmap.workspace.recover': '找回',
      'gitmap.repo.plugin': '插件创建',
      'gitmap.repo.pluginTip': '插件创建仓库：由本插件创建并写入云标记的云端仓库。',
      'gitmap.repo.adopted': '插件接管',
      'gitmap.repo.private': '私有',
      'gitmap.repo.linked': '已关联：{name}',
      'gitmap.repo.orphan': '未关联',
      'gitmap.repo.orphanTip': '未关联仓库：该云端仓库目前没有对应的本地工作区，可以关联到现有工作区，或找回为新工作区。',
      'gitmap.repo.previous': '原工作区：{name}',
      'gitmap.repo.open': '打开',
      'gitmap.repo.menu': '仓库操作',
      'gitmap.repo.filterOrphan': '筛选：待找回仓库',
      'gitmap.repo.filterClear': '清除筛选',
      'gitmap.repo.link': '关联为工作区',
      'gitmap.repo.linkTip': '关联为工作区：把这个仓库关联到一个已存在的工作区目录，不会新建工作区。',
      'gitmap.repo.recover': '找回为工作区',
      'gitmap.repo.recoverTip': '找回为工作区：用这个仓库新建一个云·大肥鱼工作区，并拉取仓库内容。',
      'gitmap.repo.updated': '更新于 {time}',
      'gitmap.repo.noRepos': '暂无 GitHub 仓库',
      'gitmap.repo.noToken': '未配置 GitHub 令牌，无法搜索仓库',
      'gitmap.repo.error': '仓库搜索失败：{message}',
      'gitmap.repo.catalogError': '仓库统计加载失败：{message}',
      'gitmap.repo.searchPlaceholder': '搜索 GitHub 仓库（名称或 owner/name）',
      'gitmap.repo.searchHint': '输入关键字搜索已存在的 GitHub 仓库；找到后可关联为工作区，或找回为新的工作区。',
      'gitmap.repo.searchEmpty': '没有找到匹配的仓库。',
      'gitmap.repo.searchError': '仓库搜索失败：{message}',
      'gitmap.repo.searchLoading': '正在搜索…',
      'gitmap.tab.search': '查找云端仓库',
      'gitmap.summary.pluginReposTip': '插件创建仓库：本插件创建过的云端仓库数量。',
      'gitmap.summary.orphanReposTip': '待找回仓库：工作区已删除、但云端仓库仍可找回的数量。',
      'gitmap.link.title': '关联为工作区',
      'gitmap.link.desc': '选择要关联“{repo}”的工作区。目录为空或没有远程仓库的工作区最适合。',
      'gitmap.link.empty': '没有可关联的工作区',
      'gitmap.link.confirm': '关联',
      'gitmap.link.newCloud': '新建云·大肥鱼工作区',
      'gitmap.addCloud': '添加云·大肥鱼工作区',
      'gitmap.openVscode': 'VS Code',
      'modal.promoting': '正在转化…',
    }

    const en = {
      'panel.title': 'Calendar',
      'panel.description': 'Browse workspaces by creation and archive time',
      'browser.title': 'Workspaces',
      'browser.search': 'Search workspaces or tasks',
      'browser.add': 'Add workspace',
      'browser.calendar': 'Calendar',
      'browser.empty': 'No workspaces yet',
      'browser.emptyHint': 'Add a directory as a workspace; the plugin initializes it as a Git repository.',
      'browser.unarchived': 'Unarchived workspaces',
      'browser.archived': 'Archived workspaces',
      'browser.noUnarchived': 'No unarchived workspaces',
      'browser.noArchived': 'No archived content',
      'browser.rail.expand': 'Expand sidebar',
      'browser.rail.add': 'Add workspace',
      'browser.rail.calendar': 'Open calendar',
      'browser.noPicker': 'Directory picker unavailable',
      'workspace.created': 'Created {time}',
      'workspace.collapse': 'Collapse',
      'workspace.expand': 'Expand',
      'workspace.tasks': '{n} tasks',
      'workspace.archived': 'Archived',
      'workspace.menu': 'Workspace actions',
      'workspace.rename': 'Rename',
      'workspace.delete': 'Delete',
      'workspace.archive': 'Archive workspace',
      'workspace.restore': 'Restore workspace',
      'workspace.sync': 'Sync remote',
      'workspace.vscode': 'Open in VS Code',
      'workspace.newTask': 'New task',
      'workspace.calendar': 'View in calendar',
      'workspace.missing': 'Directory missing',
      'workspace.repoPending': 'Git initializing',
      'workspace.repoError': 'Git error',
      'workspace.repoOk': 'Git ready',
      'task.untitled': 'Untitled task',
      'task.open': 'Open chat',
      'task.vscode': 'VS Code',
      'task.branch': 'Branch',
      'task.branchPlaceholder': 'Type or choose a branch',
      'task.branchApply': 'Apply',
      'task.menu': 'Task actions',
      'task.created': 'Created {time}',
      'task.archived': 'Archived',
      'task.statusRunning': 'Running',
      'task.statusDone': 'Completed, unviewed',
      'task.statusPending': 'Waiting for attention',
      'task.sessionMissing': 'Session record unavailable',
      'modal.cancel': 'Cancel',
      'modal.confirm': 'Confirm',
      'modal.close': 'Close',
      'modal.renameWorkspace': 'Rename workspace',
      'modal.workspaceName': 'Workspace name',
      'modal.deleteWorkspace': 'Delete workspace',
      'modal.deleteDesc': 'This removes “{name}” from the workspace list. The folder and session logs are kept; its sessions appear under Ungrouped.',
      'modal.archiveWorkspace': 'Archive workspace',
      'modal.archiveDesc': 'This archives every task in “{name}” and stops any work still running.',
      'modal.restoreWorkspace': 'Restore workspace',
      'modal.restoreDesc': 'This restores every task in “{name}” and clears its archive time.',
      'modal.vscodeMissing': 'Install VS Code first',
      'modal.vscodeMissingDesc': 'No working VS Code launcher was found. Install Visual Studio Code; on macOS, run “Shell Command: Install ‘code’ command in PATH” from its Command Palette, or install VS Code into the Applications folder.',
      'modal.vscodeDownload': 'Download VS Code',
      'toast.renamed': 'Workspace renamed',
      'toast.deleted': 'Workspace deleted',
      'toast.archived': 'Workspace archived',
      'toast.archiveFailed': 'Archived, but {n} tasks failed',
      'toast.restored': 'Workspace restored',
      'toast.restoreFailed': 'Restored, but {n} tasks failed',
      'toast.taskArchived': 'Task archived',
      'toast.taskRestored': 'Task restored',
      'toast.synced': 'Synced {n} branches',
      'toast.syncFailed': 'Sync failed: {message}',
      'toast.branchUpdated': 'Branch updated',
      'toast.branchFailed': 'Branch update failed: {message}',
      'toast.added': 'Workspace added',
      'toast.addFailed': 'Add workspace failed: {message}',
      'toast.vscodeOpened': 'Opened in VS Code',
      'toast.vscodeFailed': 'VS Code failed: {message}',
      'toast.refreshed': 'Refreshed',
      'task.delete': 'Delete task',
      'modal.deleteTask': 'Delete task',
      'modal.deleteTaskDesc': 'This deletes the session, branch, and worktree of "{name}". This cannot be undone.',
      'modal.deleteTaskSession': 'Session: {id}',
      'modal.deleteTaskBranch': 'Branch: {branch}',
      'modal.deleteTaskWorktree': 'Worktree: {path}',
      'modal.deleteTaskUnmerged': 'This branch has {n} commit(s) not merged into {branch}.',
      'modal.deleteTaskDirty': 'The worktree has uncommitted changes.',
      'modal.deleteTaskShared': 'The branch is shared by another task and will be kept.',
      'modal.deleteTaskDefault': 'This is the default branch and will be kept.',
      'modal.deleteTaskForce': 'Force delete: discard uncommitted changes and delete unmerged commits.',
      'modal.deleteTaskBlocked': 'Cannot delete: {message}',
      'modal.deleteTaskLoading': 'Checking…',
      'modal.deleteTaskConfirm': 'Delete task',
      'modal.deleteTaskNoInfo': 'Could not load the delete preview.',
      'modal.deleteTaskSessionUnsupported': 'This backend cannot delete session files; the task will be hidden from the list.',
      'toast.taskDeleted': 'Task deleted',
      'toast.taskDeleteFailed': 'Delete task failed: {message}',
      'toast.taskDeletePartial': 'Task deleted; some cleanup will retry in the background: {message}',
      'toast.remoteCleanupPending': 'Remote branch cleanup pending',
      'toast.sessionDeletePending': 'Session file cleanup pending',
      'browser.cleanupArchived': 'Clean archived tasks',
      'modal.cleanupArchived': 'Clean archived tasks',
      'modal.cleanupArchivedDesc': 'This deletes {n} archived task(s) in "{name}" with their sessions, branches, and worktrees.',
      'modal.cleanupArchivedSummary': 'Total {total}, {deletable} deletable, {blocked} blocked.',
      'modal.cleanupArchivedBlocked': 'Blocked',
      'modal.cleanupArchivedForce': 'Force cleanup: discard uncommitted changes and delete unmerged branches.',
      'modal.cleanupArchivedConfirm': 'Start cleanup',
      'toast.cleanupDone': 'Cleaned {n} task(s)',
      'toast.cleanupPartial': 'Cleanup finished; {n} task(s) failed',
      'modal.deleteCloudWorkspace': 'Delete cloud workspace',
      'modal.deleteCloudWorkspaceDesc': 'This is a cloud workspace. Choose a deletion path; the cloud repository is retained.',
      'modal.deleteCloudWorkspaceRevert': 'Revert to a regular workspace and delete',
      'modal.deleteCloudWorkspaceRevertDesc': 'Stops calendar tracking and removes the cloud marker and origin; local repository, tasks, and branches remain; the cloud repository is retained.',
      'modal.deleteCloudWorkspaceCleanup': 'Archive and delete all tasks, then delete',
      'modal.deleteCloudWorkspaceCleanupDesc': 'Archives all tasks, deletes sessions, branches, and worktrees, then deletes the workspace; the cloud repository is retained.',
      'modal.deleteCloudWorkspaceCleanupForce': 'This force-discards uncommitted changes and deletes unmerged branches.',
      'modal.deleteCloudWorkspaceRepoRetained': 'The cloud repository is retained and can be recovered from the GIT map.',
      'modal.deleteCloudWorkspaceTasks': 'Tasks: {n}',
      'toast.workspaceDeleted': 'Workspace deleted',
      'toast.workspaceDeleteFailed': 'Delete workspace failed: {message}',
      'calendar.drawer.deleteTask': 'Delete task',
      'gitmap.summary.pendingCleanup': 'Pending cleanup {n}',
      'toast.syncStarted': 'Sync started in the background',
      'toast.syncAlreadyRunning': 'A sync task is already running for this workspace',
      'toast.backgroundCancelled': 'Background task stopped',
      'toast.backgroundCancelFailed': 'Stop background task failed: {message}',
      'calendar.drawer.syncing': 'Syncing…',
      'calendar.drawer.syncProgress': 'Pushed {done}/{total} branches',
      'gitmap.background.title': 'Background tasks',
      'gitmap.background.empty': 'No background tasks',
      'gitmap.background.sync': 'Sync to remote',
      'gitmap.background.remoteCleanup': 'Clean up remote branch',
      'gitmap.background.sessionCleanup': 'Clean up session file',
      'gitmap.background.queued': 'Queued',
      'gitmap.background.running': 'Running',
      'gitmap.background.done': 'Done',
      'gitmap.background.failed': 'Failed',
      'gitmap.background.cancelled': 'Cancelled',
      'gitmap.background.cancel': 'Stop',
      'gitmap.background.progress': '{done}/{total}',
      'gitmap.background.nextRetry': 'Next retry: {time}',
      'gitmap.background.branch': 'Branch: {branch}',
      'gitmap.background.session': 'Session: {id}',
      'calendar.title': 'Workspace calendar',
      'calendar.subtitle': 'Browse workspace lifetimes by creation and archive time; click a workspace for its tasks.',
      'calendar.prev': 'Previous month',
      'calendar.next': 'Next month',
      'calendar.today': 'Today',
      'calendar.refresh': 'Refresh',
      'calendar.legend.created': 'Created',
      'calendar.legend.archived': 'Archived',
      'calendar.legend.default': 'Unarchived bars use the default lifetime',
      'calendar.legend.unarchived': 'Unarchived',
      'calendar.legend.managed': 'Cloud workspaces only',
      'calendar.filter.label': 'Filter',
      'calendar.filter.unarchived': 'Unarchived',
      'calendar.filter.archived': 'Archived',
      'calendar.filter.all': 'All',
      'calendar.createdDaysAgo': 'Created {n} days ago',
      'calendar.githubConfigured': 'GitHub: configured',
      'calendar.githubTokenMissing': 'GitHub: token missing',
      'config.title': 'Cloud workspace configuration',
      'config.loading': 'Loading configuration…',
      'config.error': 'Configuration error',
      'config.save': 'Save',
      'config.saving': 'Saving…',
      'config.saved': 'Saved',
      'config.workRoot': 'Working directory',
      'config.workRootPlaceholder': 'Leave empty for the default directory',
      'config.proxy': 'Git proxy',
      'config.proxyPlaceholder': 'e.g. http://127.0.0.1:7897; empty uses direct access',
      'config.githubOwner': 'GitHub account or organization',
      'config.githubOwnerPlaceholder': 'Empty uses the token owner',
      'config.githubToken': 'GitHub token',
      'config.githubTokenPlaceholder': 'Empty falls back to GITHUB_TOKEN / GH_TOKEN',
      'config.githubPrivate': 'New repositories are private',
      'config.defaultArchiveDays': 'Default archive days',
      'config.autoPush': 'Push after archive',
      'config.vscodeCommand': 'VS Code command',
      'config.defaultRoot': 'default directory',
      'config.days': 'days',
      'config.tokenSet': 'Saved (leave empty to keep)',
      'config.clearToken': 'Clear saved token',
      'config.export': 'Export configuration',
      'config.import': 'Import configuration',
      'config.exportFailed': 'Export failed',
      'config.importFailed': 'Import failed',
      'toast.exported': 'Configuration exported',
      'toast.imported': 'Configuration imported',
      'calendar.loading': 'Loading calendar…',
      'calendar.error': 'Calendar failed to load: {message}',
      'calendar.retry': 'Retry',
      'calendar.noWorkspaces': 'No workspaces this month',
      'calendar.outside': '{n} workspaces are outside this month',
      'calendar.drawer.title': 'Workspace details',
      'calendar.drawer.close': 'Close',
      'calendar.drawer.path': 'Path',
      'calendar.drawer.repo': 'Remote repository',
      'calendar.drawer.status': 'Status',
      'calendar.drawer.created': 'Created',
      'calendar.drawer.archived': 'Archived',
      'calendar.drawer.defaultEnd': 'Default end',
      'calendar.drawer.tasks': 'Tasks',
      'calendar.drawer.noTasks': 'No tasks yet',
      'calendar.drawer.openVscode': 'Open in VS Code',
      'calendar.drawer.newTask': 'New task',
      'calendar.drawer.archiveTask': 'Archive task',
      'calendar.drawer.restoreTask': 'Restore task',
      'calendar.drawer.archive': 'Archive workspace',
      'calendar.drawer.restore': 'Restore workspace',
      'calendar.drawer.sync': 'Sync',
      'calendar.drawer.branch': 'Branch',
      'calendar.drawer.openChat': 'Open chat',
      'calendar.drawer.vscode': 'VS Code',
      'calendar.drawer.createdAt': 'Created {time}',
      'calendar.drawer.archivedAt': 'Archived {time}',
      'calendar.drawer.pathMissing': 'Directory missing on this machine',
      'calendar.drawer.repoNone': 'No remote configured',
      'calendar.drawer.repoOk': 'Connected',
      'calendar.drawer.repoError': 'Error: {message}',
      'calendar.drawer.repoPending': 'Initializing',
      'calendar.drawer.repoMissing': 'Directory missing',
      'calendar.drawer.archivedBadge': 'Archived',
      'calendar.weekday.sun': 'Sun',
      'calendar.weekday.mon': 'Mon',
      'calendar.weekday.tue': 'Tue',
      'calendar.weekday.wed': 'Wed',
      'calendar.weekday.thu': 'Thu',
      'calendar.weekday.fri': 'Fri',
      'calendar.weekday.sat': 'Sat',
      'common.loading': 'Loading…',
      'common.error': 'Error',
      'common.close': 'Close',
      'common.cancel': 'Cancel',
      'common.save': 'Save',
      'common.apply': 'Apply',
      'common.delete': 'Delete',
      'common.confirm': 'Confirm',
      'common.none': 'None',
      'common.unknown': 'Unknown',
      'common.refresh': 'Refresh',
      'panel.gitmap': 'GIT map',
      'browser.gitmap': 'GIT map',
      'browser.rail.gitmap': 'Open GIT map',
      'browser.managed': 'Cloud workspace',
      'browser.regular': 'Regular workspace',
      'browser.unmanagedHint': 'Cloud disabled',
      'browser.promote': 'Convert to cloud workspace',
      'browser.demote': 'Revert to regular workspace',
      'browser.linkRepo': 'Link cloud repository',
      'browser.addNormal': 'Add regular workspace',
      'browser.addCloud': 'Add cloud workspace',
      'modal.promoteWorkspace': 'Convert to cloud workspace',
      'modal.promoteDesc': 'This turns “{name}” into a cloud workspace: Git automation, generated AGENTS.md and cloud marker, plus a created or linked cloud repository.',
      'modal.promoteCreate': 'Create a new cloud repository',
      'modal.promoteLocal': 'Local Git only',
      'modal.promoteAdopt': 'Use the existing remote',
      'modal.promoteNoToken': 'No GitHub token is configured. Only local Git will be enabled; add a token in the plugin configuration later.',
      'modal.demoteWorkspace': 'Revert to regular workspace',
      'modal.demoteDesc': 'This disables the cloud capability of “{name}” and stops calendar tracking. GitHub repositories created by this plugin are deleted; the local Git repository is kept.',
      'modal.linkRepo': 'Link cloud repository',
      'modal.linkRepoDesc': 'Choose an existing cloud repository to continue “{name}” from its history.',
      'modal.linkRepoNone': 'No cloud repositories available',
      'modal.linkRepoManual': 'Or enter a repository URL',
      'modal.linkRepoWarn': 'When the local directory is not empty, checking out the repository history may overwrite files with the same name.',
      'modal.linkRepoBusy': 'Linking…',
      'modal.linkRepoConfirm': 'Link',
      'flow.title': 'Add workspace',
      'flow.subtitle': 'Choose the workspace type. Regular workspaces are untouched by the plugin.',
      'flow.normal': 'Regular workspace',
      'flow.normalDesc': 'Register the directory only: no Git init, no AGENTS.md, and no calendar tracking.',
      'flow.cloud': 'Cloud workspace',
      'flow.cloudDesc': 'Initialize or reuse Git, create or link a cloud repository, write AGENTS.md and the cloud marker, and enable calendar tracking.',
      'flow.choose': 'Choose folder',
      'flow.picking': 'Choosing a folder…',
      'flow.inspectTitle': 'Inspect directory',
      'flow.hasGit': 'An existing Git repository was found',
      'flow.noGit': 'No Git repository was found',
      'flow.remote': 'Remote: {url}',
      'flow.noRemote': 'No remote repository configured',
      'flow.empty': 'Directory is empty',
      'flow.nonEmpty': 'Directory is not empty',
      'flow.linkTitle': 'Link an existing repository?',
      'flow.linkDesc': 'This directory has no Git repository yet. Continue from an existing cloud repository or create a new one.',
      'flow.createNew': 'Create a new cloud repository',
      'flow.localOnly': 'Local Git only',
      'flow.useExisting': 'Use the existing remote',
      'flow.adoptLocal': 'Keep local Git without a remote',
      'flow.manual': 'Enter a repository URL',
      'flow.repoSearch': 'Search repositories',
      'flow.reposLoading': 'Loading cloud repositories…',
      'flow.reposEmpty': 'No cloud repositories found',
      'flow.reposError': 'Repository loading failed: {message}',
      'flow.back': 'Back',
      'flow.next': 'Next',
      'flow.confirm': 'Start',
      'flow.preparing': 'Preparing…',
      'flow.creating': 'Creating workspace…',
      'flow.cancel': 'Cancel',
      'toast.promoted': 'Converted to a cloud workspace',
      'toast.promoteFailed': 'Conversion failed: {message}',
      'toast.demoted': 'Reverted to a regular workspace',
      'toast.demoteFailed': 'Revert failed: {message}',
      'toast.repoDeleted': 'Cloud repository deleted',
      'toast.repoDeleteFailed': 'Cloud repository deletion failed: {message}',
      'toast.linked': 'Cloud repository linked',
      'toast.linkFailed': 'Link failed: {message}',
      'toast.gitmapRefreshed': 'GIT map refreshed',
      'gitmap.title': 'GIT map',
      'gitmap.subtitle': 'Inspect workspace-to-cloud-repository status; search existing repositories to link or recover them as workspaces.',
      'gitmap.refresh': 'Refresh',
      'gitmap.loading': 'Loading GIT map…',
      'gitmap.loadingHint': 'Reading workspace and cloud repository status, please wait…',
      'gitmap.error': 'GIT map failed to load: {message}',
      'gitmap.retry': 'Retry',
      'gitmap.summary.github': 'GitHub cloud',
      'gitmap.summary.gitlab': 'GitLab cloud',
      'gitmap.summary.other': 'Other cloud',
      'gitmap.summary.local': 'Local Git only',
      'gitmap.summary.none': 'Not cloud-synced',
      'gitmap.summary.pluginRepos': 'Plugin-created repos',
      'gitmap.summary.orphanRepos': 'Recoverable repos',
      'gitmap.tab.workspaces': 'Workspaces',
      'gitmap.noWorkspaces': 'No workspaces match the filter',
      'gitmap.tab.repos': 'GitHub repositories',
      'gitmap.filter.all': 'All',
      'gitmap.filter.github': 'GitHub',
      'gitmap.filter.gitlab': 'GitLab',
      'gitmap.filter.local': 'Local Git',
      'gitmap.filter.none': 'Not synced',
      'gitmap.filter.managed': 'Cloud workspace',
      'gitmap.filter.label': 'Filter workspaces',
      'gitmap.workspace.managed': 'Cloud workspace',
      'gitmap.workspace.regular': 'Regular workspace',
      'gitmap.workspace.github': 'GitHub cloud',
      'gitmap.workspace.gitlab': 'GitLab cloud',
      'gitmap.workspace.other': 'Other cloud',
      'gitmap.workspace.local': 'Local Git only',
      'gitmap.workspace.none': 'Not cloud-synced',
      'gitmap.workspace.missing': 'Directory missing',
      'gitmap.workspace.tasks': '{n} tasks',
      'gitmap.workspace.menu': 'Workspace actions',
      'gitmap.workspace.promote': 'Make cloud',
      'gitmap.workspace.promoteTip': 'Make cloud: initialize Git, write the cloud marker, and create or link a cloud repository as needed.',
      'gitmap.workspace.promoting': 'Converting…',
      'gitmap.workspace.demote': 'Revert',
      'gitmap.workspace.demoting': 'Reverting…',
      'gitmap.workspace.sync': 'Sync',
      'gitmap.workspace.syncing': 'Syncing…',
      'gitmap.workspace.openRepo': 'Open repo',
      'gitmap.workspace.link': 'Link repo',
      'gitmap.workspace.linking': 'Linking…',
      'gitmap.workspace.recover': 'Recover',
      'gitmap.repo.plugin': 'Plugin-created',
      'gitmap.repo.pluginTip': 'Plugin-created repository: a cloud repository created by this plugin and carrying its cloud marker.',
      'gitmap.repo.adopted': 'Plugin-adopted',
      'gitmap.repo.private': 'Private',
      'gitmap.repo.linked': 'Linked: {name}',
      'gitmap.repo.orphan': 'Unlinked',
      'gitmap.repo.orphanTip': 'Unlinked repository: no local workspace currently points at this cloud repository; link it to an existing workspace or recover it as a new workspace.',
      'gitmap.repo.previous': 'Previous workspace: {name}',
      'gitmap.repo.open': 'Open',
      'gitmap.repo.menu': 'Repository actions',
      'gitmap.repo.filterOrphan': 'Filter: recoverable repositories',
      'gitmap.repo.filterClear': 'Clear filter',
      'gitmap.repo.link': 'Link as workspace',
      'gitmap.repo.linkTip': 'Link as workspace: attach this repository to an existing workspace directory without creating a new workspace.',
      'gitmap.repo.recover': 'Recover as workspace',
      'gitmap.repo.recoverTip': 'Recover as workspace: create a new cloud workspace from this repository and pull its contents.',
      'gitmap.repo.updated': 'Updated {time}',
      'gitmap.repo.noRepos': 'No GitHub repositories',
      'gitmap.repo.noToken': 'No GitHub token configured; repository search is unavailable',
      'gitmap.repo.error': 'Repository search failed: {message}',
      'gitmap.repo.catalogError': 'Repository counts failed to load: {message}',
      'gitmap.repo.searchPlaceholder': 'Search GitHub repositories (name or owner/name)',
      'gitmap.repo.searchHint': 'Type a keyword to search existing GitHub repositories; link a match as a workspace or recover it as a new workspace.',
      'gitmap.repo.searchEmpty': 'No matching repositories.',
      'gitmap.repo.searchError': 'Repository search failed: {message}',
      'gitmap.repo.searchLoading': 'Searching…',
      'gitmap.tab.search': 'Find cloud repositories',
      'gitmap.summary.pluginReposTip': 'Plugin-created repositories: cloud repositories created by this plugin.',
      'gitmap.summary.orphanReposTip': 'Recoverable repositories: cloud repositories whose workspace was deleted and that can still be recovered.',
      'gitmap.link.title': 'Link as workspace',
      'gitmap.link.desc': 'Choose a workspace to link “{repo}”. Empty workspaces or workspaces without a remote are best.',
      'gitmap.link.empty': 'No workspace available',
      'gitmap.link.confirm': 'Link',
      'gitmap.link.newCloud': 'New cloud workspace',
      'gitmap.addCloud': 'Add cloud workspace',
      'gitmap.openVscode': 'VS Code',
      'modal.promoting': 'Converting…',
    }

    /* ------------------------------------------------------------------ */
    /* Shared stores and API                                              */
    /* ------------------------------------------------------------------ */

    function createStore(initial) {
      let value = initial
      const listeners = new Set()
      return {
        getSnapshot: () => value,
        subscribe: listener => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set: next => {
          value = typeof next === 'function' ? next(value) : next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    const stateStore = createStore({ status: 'loading', data: null, error: null, updatedAt: 0 })
    const gitmapSnapshotCache = { data: null }
    const selectionStore = createStore({ workspaceId: null })
    const toastStore = createStore(null)
    const vscodeMissingStore = createStore({ open: false, message: '' })
    const flowIntentStore = createStore(null)
    const poll = { timer: null, inFlight: false }

    function notify(text, tone = 'success') {
      toastStore.set({ text, tone, seq: Date.now() + Math.random() })
    }

    function showError(error, prefix) {
      const message = error instanceof Error ? error.message : String(error)
      notify(prefix === undefined ? message : `${prefix}${message}`, 'error')
    }

    function syncResultMessage(t, result) {
      const branches = result?.branches ?? []
      const ok = branches.filter(item => item.ok).length
      if (ok > 0) return { text: t('toast.synced', { n: ok }), tone: 'success' }
      const failure = branches.find(item => !item.ok)
      return { text: t('toast.syncFailed', { message: failure?.error ?? 'unknown' }), tone: 'error' }
    }

    async function api(action, params = {}) {
      const search = new URLSearchParams()
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
      }
      const response = await fetch(`${API}/${action}${search.size > 0 ? `?${search.toString()}` : ''}`, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
      })
      let body
      try { body = await response.json() } catch { body = undefined }
      if (!response.ok || body?.ok === false) {
        const error = new Error(body?.error?.message ?? `HTTP ${response.status}`)
        error.code = body?.error?.code ?? `http-${response.status}`
        throw error
      }
      return body
    }

    function reportClientDiagnostic(message) {
      try {
        void fetch(`${API}/client-error`, { method: 'POST', body: String(message ?? '').slice(0, 8000), cache: 'no-store' })
      } catch (_ignored) { /* diagnostics only */ }
    }

    async function refreshState() {
      if (poll.inFlight) return
      poll.inFlight = true
      try {
        const data = await api('state')
        stateStore.set({ status: 'ready', data, error: null, updatedAt: Date.now() })
      } catch (error) {
        stateStore.set(current => ({
          status: current.data === null ? 'error' : 'ready',
          data: current.data,
          error: error instanceof Error ? error.message : String(error),
          updatedAt: Date.now(),
        }))
      } finally {
        poll.inFlight = false
      }
    }

    function startPolling() {
      if (poll.timer !== null) return
      void refreshState()
      poll.timer = setInterval(() => { void refreshState() }, 5_000)
    }

    function stopPolling() {
      if (poll.timer !== null) clearInterval(poll.timer)
      poll.timer = null
    }

    function useStore(store) {
      return React.useSyncExternalStore(store.subscribe, store.getSnapshot)
    }

    /* ------------------------------------------------------------------ */
    /* Formatting                                                         */
    /* ------------------------------------------------------------------ */

    function pad2(value) { return String(value).padStart(2, '0') }

    function formatDateTime(value) {
      if (value === undefined || value === null || value === '') return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
    }

    function formatDate(value) {
      if (value === undefined || value === null || value === '') return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
    }

    function daysInMonth(year, month) {
      return new Date(year, month + 1, 0).getDate()
    }

    function sameDay(a, b) {
      return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
    }

    /* ------------------------------------------------------------------ */
    /* Icons                                                              */
    /* ------------------------------------------------------------------ */

    function iconBase(children, props = {}) {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: props.size ?? 16,
        height: props.size ?? 16,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...props,
      }, children)
    }

    function CalendarIcon(props) {
      return iconBase([
        h('rect', { key: 'a', x: 3, y: 5, width: 18, height: 16, rx: 3 }),
        h('path', { key: 'b', d: 'M8 3v4M16 3v4M3 10h18' }),
        h('path', { key: 'c', d: 'M8 14h3v3H8z' }),
      ], props)
    }

    function FolderIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }),
      ], props)
    }

    function ChevronIcon(props) {
      const direction = props.direction ?? (props.open ? 'down' : 'right')
      const path = direction === 'left' ? 'M15 6l-6 6 6 6'
        : direction === 'up' ? 'M6 15l6-6 6 6'
          : direction === 'down' ? 'M6 9l6 6 6-6'
            : 'M9 6l6 6-6 6'
      return iconBase([h('path', { key: 'a', d: path })], props)
    }

    function VscodeIcon(props) {
      return h('svg', {
        viewBox: '0 0 24 24', width: props.size ?? 16, height: props.size ?? 16, fill: 'currentColor', 'aria-hidden': true,
      }, [
        h('path', {
          key: 'a',
          d: 'M17.5 2.5 9.8 10.2 5.6 7 3 8.3l4.4 3.7L3 15.7 5.6 17l4.2-3.2 7.7 7.7L22 20V4l-4.5-1.5zm0 4.1v10.8l-5.4-5.4 5.4-5.4z',
        }),
      ])
    }

    function BranchIcon(props) {
      return iconBase([
        h('circle', { key: 'a', cx: 6, cy: 5, r: 2 }),
        h('circle', { key: 'b', cx: 6, cy: 19, r: 2 }),
        h('circle', { key: 'c', cx: 18, cy: 8, r: 2 }),
        h('path', { key: 'd', d: 'M6 7v10M6 12a6 6 0 0 0 6-6h4' }),
      ], props)
    }

    function PlusIcon(props) {
      return iconBase([h('path', { key: 'a', d: 'M12 5v14M5 12h14' })], props)
    }

    function MoreIcon(props) {
      return h('svg', {
        viewBox: '0 0 24 24', width: props.size ?? 16, height: props.size ?? 16, fill: 'currentColor', 'aria-hidden': true,
      }, [
        h('circle', { key: 'a', cx: 5, cy: 12, r: 1.7 }),
        h('circle', { key: 'b', cx: 12, cy: 12, r: 1.7 }),
        h('circle', { key: 'c', cx: 19, cy: 12, r: 1.7 }),
      ])
    }

    function CloseIcon(props) {
      return iconBase([h('path', { key: 'a', d: 'M6 6l12 12M18 6 6 18' })], props)
    }

    function RefreshIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M20 11a8 8 0 1 0-2.3 5.7' }),
        h('path', { key: 'b', d: 'M20 5v6h-6' }),
      ], props)
    }

    function ArchiveIcon(props) {
      return iconBase([
        h('rect', { key: 'a', x: 3, y: 5, width: 18, height: 4, rx: 1 }),
        h('path', { key: 'b', d: 'M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M9 13h6' }),
      ], props)
    }

    function TrashIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6' }),
      ], props)
    }

    function EditIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M4 20h4L19 9l-4-4L4 16v4z' }),
        h('path', { key: 'b', d: 'M14 6l4 4' }),
      ], props)
    }

    function SyncIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M4 12a8 8 0 0 1 13.7-5.7M20 12a8 8 0 0 1-13.7 5.7' }),
        h('path', { key: 'b', d: 'M18 3v4h-4M6 21v-4h4' }),
      ], props)
    }

    function ExternalIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M14 4h6v6M20 4l-9 9' }),
        h('path', { key: 'b', d: 'M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5' }),
      ], props)
    }

    function CheckIcon(props) {
      return iconBase([h('path', { key: 'a', d: 'M5 12l5 5L20 7' })], props)
    }

    function GitMapIcon(props) {
      return iconBase([
        h('circle', { key: 'a', cx: 6, cy: 6, r: 2.4 }),
        h('circle', { key: 'b', cx: 18, cy: 7, r: 2.4 }),
        h('circle', { key: 'c', cx: 12, cy: 18, r: 2.4 }),
        h('path', { key: 'd', d: 'M8.2 7.2 15.6 7.8M7.2 8.3l3.9 7.6M16.4 9.2l-3.1 6.6' }),
      ], props)
    }

    function CloudIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.3 9.4 4.5 4.5 0 0 0 7 18z' }),
      ], props)
    }

    function LinkIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M10 13a4 4 0 0 0 5.7.4l3-3a4 4 0 1 0-5.7-5.7l-1.5 1.5' }),
        h('path', { key: 'b', d: 'M14 11a4 4 0 0 0-5.7-.4l-3 3a4 4 0 1 0 5.7 5.7l1.5-1.5' }),
      ], props)
    }

    function RecoverIcon(props) {
      return iconBase([
        h('path', { key: 'a', d: 'M4 12a8 8 0 1 0 2.3-5.7' }),
        h('path', { key: 'b', d: 'M4 5v6h6' }),
        h('path', { key: 'c', d: 'M12 8v4l3 2' }),
      ], props)
    }

    /* ------------------------------------------------------------------ */
    /* Primitive UI                                                       */
    /* ------------------------------------------------------------------ */

    function IconButton({ label, onClick, children, className = '', disabled = false, title }) {
      return h('button', {
        type: 'button',
        className: `wc-icon-btn ${className}`,
        'aria-label': label,
        title: title ?? label,
        disabled,
        onClick: event => { event.stopPropagation(); onClick?.(event) },
      }, children)
    }

    function TextButton({ children, onClick, tone = 'default', disabled = false, className = '', title }) {
      return h('button', {
        type: 'button',
        className: `wc-btn wc-btn-${tone} ${className}`,
        title,
        disabled,
        onClick: event => { event.stopPropagation(); onClick?.(event) },
      }, children)
    }

    function Spinner({ size = 14 }) {
      const dimension = `${size}px`
      return h('span', {
        className: 'wc-spinner',
        role: 'status',
        'aria-hidden': true,
        style: { width: dimension, height: dimension, borderWidth: size >= 24 ? '3px' : size <= 12 ? '1.5px' : '2px' },
      })
    }

    function Hint({ text, children, align = 'left', up = false }) {
      if (text === undefined || text === null || text === '') return children
      return h('span', { className: `wc-hint wc-hint-${align} ${up ? 'wc-hint-up' : ''}` },
        children,
        h('span', { className: 'wc-hint-bubble', role: 'tooltip' }, text),
      )
    }

    function FixedHint({ tip, className, label, children, onClick, active }) {
      const [position, setPosition] = React.useState(null)
      const ref = React.useRef(null)
      const show = () => {
        if (tip === undefined || tip === null || tip === '') return
        const rect = ref.current?.getBoundingClientRect()
        if (rect === undefined) return
        const width = Math.max(120, Math.min(260, window.innerWidth - 24))
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 12))
        setPosition({ left, top: rect.bottom + 6, width })
      }
      const hide = () => setPosition(null)
      const activate = event => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onClick?.(event)
      }
      return h(React.Fragment, null,
        h('div', {
          ref,
          className: `${className} ${onClick ? 'wc-gitmap-card-clickable' : ''} ${active ? 'wc-gitmap-card-active' : ''}`,
          'aria-label': label,
          role: onClick ? 'button' : undefined,
          tabIndex: onClick ? 0 : undefined,
          onClick,
          onKeyDown: onClick ? activate : undefined,
          onMouseEnter: show,
          onMouseLeave: hide,
        }, children),
        position === null ? null : h(Portal, null,
          h('div', {
            className: 'wc-hint-bubble wc-hint-fixed',
            role: 'tooltip',
            style: { left: `${position.left}px`, top: `${position.top}px`, width: `${position.width}px` },
          }, tip),
        ),
      )
    }

    function Modal({ open, title, description, children, footer, onClose }) {
      React.useEffect(() => {
        if (!open) return
        const onKey = event => { if (event.key === 'Escape') onClose?.() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [open, onClose])
      if (!open) return null
      return h(Portal, null,
        h('div', { className: 'wc-modal-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget) onClose?.() } },
          h('div', { className: 'wc-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
            h('div', { className: 'wc-modal-head' },
              h('div', null,
                h('div', { className: 'wc-modal-title' }, title),
                description ? h('div', { className: 'wc-modal-desc' }, description) : null,
              ),
              h(IconButton, { label: 'Close', onClick: onClose }, h(CloseIcon, { size: 14 })),
            ),
            h('div', { className: 'wc-modal-body' }, children),
            footer ? h('div', { className: 'wc-modal-foot' }, footer) : null,
          ),
        ),
      )
    }

    function Toast({ t }) {
      const toast = useStore(toastStore)
      React.useEffect(() => {
        if (toast === null) return
        const timer = setTimeout(() => { toastStore.set(current => current?.seq === toast.seq ? null : current) }, 4_000)
        return () => clearTimeout(timer)
      }, [toast])
      if (toast === null) return null
      return h('div', { className: `wc-toast wc-toast-${toast.tone}`, role: 'status' }, toast.text)
    }

    function VscodeMissing({ t }) {
      const missing = useStore(vscodeMissingStore)
      return h(Modal, {
        open: missing.open,
        title: t('modal.vscodeMissing'),
        description: t('modal.vscodeMissingDesc'),
        onClose: () => vscodeMissingStore.set({ open: false, message: '' }),
        footer: h(TextButton, {
          tone: 'primary',
          onClick: () => { window.open('https://code.visualstudio.com/', '_blank', 'noopener,noreferrer') },
        }, t('modal.vscodeDownload')),
      }, missing.message ? h('div', { className: 'wc-modal-note' }, missing.message) : null)
    }

    function TaskDeleteDialog({ t, open, sessionId, title, taskDeleteInfo, deleteTask, onClose, onDeleted }) {
      const [state, setState] = React.useState({ loading: false, info: null, error: null, force: false, busy: false })
      React.useEffect(() => {
        if (!open || !sessionId) return
        let cancelled = false
        setState({ loading: true, info: null, error: null, force: false, busy: false })
        void taskDeleteInfo(sessionId).then(info => {
          if (!cancelled) setState(current => ({ ...current, loading: false, info }))
        }).catch(error => {
          if (!cancelled) setState(current => ({ ...current, loading: false, error: String(error?.message ?? error) }))
        })
        return () => { cancelled = true }
      }, [open, sessionId])
      const info = state.info
      const requiresForce = info?.requiresForce === true
      const canConfirm = info?.canDelete === true && (!requiresForce || state.force) && state.busy !== true
      const confirm = () => {
        if (!canConfirm) return
        setState(current => ({ ...current, busy: true, error: null }))
        void deleteTask(sessionId, { force: state.force }).then(result => {
          onDeleted?.(result)
        }).catch(error => {
          setState(current => ({ ...current, busy: false, error: String(error?.message ?? error) }))
        })
      }
      const warnings = []
      if (info?.branch?.mergedIntoDefault === false) {
        warnings.push(t('modal.deleteTaskUnmerged', { n: info.branch.aheadCount, branch: info.branch.defaultBranch }))
      }
      if (info?.worktree?.dirty === true) warnings.push(t('modal.deleteTaskDirty'))
      if ((info?.branch?.sharedBy?.length ?? 0) > 0) warnings.push(t('modal.deleteTaskShared'))
      if (info?.branch?.isDefault === true) warnings.push(t('modal.deleteTaskDefault'))
      if (info?.session?.fileDeleteSupported === false) warnings.push(t('modal.deleteTaskSessionUnsupported'))
      const blockers = info?.blockers ?? []
      return h(Modal, {
        open,
        title: t('modal.deleteTask'),
        description: t('modal.deleteTaskDesc', { name: title ?? '' }),
        onClose,
        footer: h(React.Fragment, null,
          h(TextButton, { onClick: onClose, disabled: state.busy === true }, t('modal.cancel')),
          h(TextButton, { tone: 'danger', onClick: confirm, disabled: !canConfirm },
            state.busy === true ? h(Spinner, { size: 12 }) : null,
            t('modal.deleteTaskConfirm')),
        ),
      },
        state.loading ? h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskLoading')) : null,
        state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
        info ? h(React.Fragment, null,
          h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskSession', { id: info.task?.sessionId ?? sessionId })),
          h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskBranch', { branch: info.branch?.name || '—' })),
          h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskWorktree', { path: info.worktree?.path || '—' })),
          blockers.length > 0
            ? h('div', { className: 'wc-banner wc-banner-error' }, t('modal.deleteTaskBlocked', { message: blockers.map(item => item.message ?? item.code).join('; ') }))
            : null,
          warnings.length > 0
            ? h('div', { className: 'wc-modal-warning' }, warnings.map((line, index) => h('div', { key: index }, line)))
            : null,
          requiresForce
            ? h('label', { className: 'wc-checkbox' },
              h('input', { type: 'checkbox', checked: state.force, onChange: event => setState(current => ({ ...current, force: event.target.checked })) }),
              t('modal.deleteTaskForce'))
            : null,
        ) : null,
      )
    }

    function CleanupDialog({ t, open, workspaceId, title, cleanupWorkspace, onClose, onDone }) {
      const [state, setState] = React.useState({ loading: false, info: null, error: null, force: false, busy: false })
      React.useEffect(() => {
        if (!open || !workspaceId) return
        let cancelled = false
        setState({ loading: true, info: null, error: null, force: false, busy: false })
        void cleanupWorkspace(workspaceId, { dryRun: true }).then(info => {
          if (!cancelled) setState(current => ({ ...current, loading: false, info }))
        }).catch(error => {
          if (!cancelled) setState(current => ({ ...current, loading: false, error: String(error?.message ?? error) }))
        })
        return () => { cancelled = true }
      }, [open, workspaceId])
      const info = state.info
      const tasks = info?.tasks ?? []
      const summary = info?.summary ?? {}
      const forceNeeded = (summary.blocked ?? 0) > 0 || tasks.some(task => task.requiresForce === true)
      const canConfirm = info !== null && state.busy !== true
      const confirm = () => {
        if (!canConfirm) return
        setState(current => ({ ...current, busy: true, error: null }))
        void cleanupWorkspace(workspaceId, { force: state.force }).then(result => {
          onDone?.(result)
        }).catch(error => {
          setState(current => ({ ...current, busy: false, error: String(error?.message ?? error) }))
        })
      }
      return h(Modal, {
        open,
        title: t('modal.cleanupArchived'),
        description: t('modal.cleanupArchivedDesc', { name: title ?? '', n: summary.total ?? 0 }),
        onClose,
        footer: h(React.Fragment, null,
          h(TextButton, { onClick: onClose, disabled: state.busy === true }, t('modal.cancel')),
          h(TextButton, { tone: 'danger', onClick: confirm, disabled: !canConfirm },
            state.busy === true ? h(Spinner, { size: 12 }) : null,
            t('modal.cleanupArchivedConfirm')),
        ),
      },
        state.loading ? h('div', { className: 'wc-modal-note' }, t('modal.deleteTaskLoading')) : null,
        state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
        info ? h(React.Fragment, null,
          h('div', { className: 'wc-modal-note' }, t('modal.cleanupArchivedSummary', {
            total: summary.total ?? 0,
            deletable: summary.deletable ?? 0,
            blocked: summary.blocked ?? 0,
          })),
          h('div', { className: 'wc-modal-list' }, tasks.slice(0, 20).map(task => h('div', {
            key: task.sessionId,
            className: 'wc-modal-list-row',
          }, h('span', { className: 'wc-modal-list-branch' }, task.branch || task.sessionId), task.canDelete === false ? h('span', { className: 'wc-badge wc-badge-error' }, t('modal.cleanupArchivedBlocked')) : null))),
          forceNeeded
            ? h('label', { className: 'wc-checkbox' },
              h('input', { type: 'checkbox', checked: state.force, onChange: event => setState(current => ({ ...current, force: event.target.checked })) }),
              t('modal.cleanupArchivedForce'))
            : null,
        ) : null,
      )
    }

    function CloudDeleteDialog({ t, open, workspaceId, title, taskCount, deleteCloudWorkspace, onClose, onDone }) {
      const [state, setState] = React.useState({ busy: null, error: null })
      React.useEffect(() => {
        if (open) setState({ busy: null, error: null })
      }, [open, workspaceId])
      const run = mode => {
        setState({ busy: mode, error: null })
        void deleteCloudWorkspace(workspaceId, mode).then(result => {
          onDone?.(mode, result)
        }).catch(error => {
          setState({ busy: null, error: String(error?.message ?? error) })
        })
      }
      const disabled = state.busy !== null
      return h(Modal, {
        open,
        title: t('modal.deleteCloudWorkspace'),
        description: t('modal.deleteCloudWorkspaceDesc'),
        onClose: disabled ? undefined : onClose,
        footer: h(TextButton, { onClick: onClose, disabled }, t('modal.cancel')),
      },
        taskCount !== undefined && taskCount !== null ? h('div', { className: 'wc-modal-note' }, t('modal.deleteCloudWorkspaceTasks', { n: taskCount })) : null,
        state.error ? h('div', { className: 'wc-banner wc-banner-error' }, state.error) : null,
        h('div', { className: 'wc-modal-option' },
          h('div', { className: 'wc-modal-option-title' }, t('modal.deleteCloudWorkspaceRevert')),
          h('div', { className: 'wc-modal-option-desc' }, t('modal.deleteCloudWorkspaceRevertDesc')),
          h(TextButton, { tone: 'primary', disabled, onClick: () => run('revert') },
            state.busy === 'revert' ? h(Spinner, { size: 12 }) : null,
            t('modal.deleteCloudWorkspaceRevert')),
        ),
        h('div', { className: 'wc-modal-option' },
          h('div', { className: 'wc-modal-option-title' }, t('modal.deleteCloudWorkspaceCleanup')),
          h('div', { className: 'wc-modal-option-desc' }, t('modal.deleteCloudWorkspaceCleanupDesc')),
          h('div', { className: 'wc-modal-option-desc' }, t('modal.deleteCloudWorkspaceCleanupForce')),
          h(TextButton, { tone: 'danger', disabled, onClick: () => run('cleanup') },
            state.busy === 'cleanup' ? h(Spinner, { size: 12 }) : null,
            t('modal.deleteCloudWorkspaceCleanup')),
        ),
        h('div', { className: 'wc-modal-note' }, t('modal.deleteCloudWorkspaceRepoRetained')),
      )
    }

    function EmptyState({ t, onAdd }) {
      return h('div', { className: 'wc-empty' },
        h('div', { className: 'wc-empty-icon' }, h(CalendarIcon, { size: 28 })),
        h('div', { className: 'wc-empty-title' }, t('browser.empty')),
        h('div', { className: 'wc-empty-hint' }, t('browser.emptyHint')),
        onAdd ? h(TextButton, { tone: 'primary', onClick: onAdd }, h(PlusIcon, { size: 14 }), t('browser.add')) : null,
      )
    }

    /* ------------------------------------------------------------------ */
    /* Workspace browser                                                  */
    /* ------------------------------------------------------------------ */

    function repoStatusLabel(t, host) {
      if (host === undefined) return t('workspace.repoPending')
      if (host.pathMissing) return t('workspace.missing')
      if (host.managed !== true) return t('browser.unmanagedHint')
      switch (host.repo?.status) {
        case 'ok': return host.repo.remoteUrl ? t('calendar.drawer.repoOk') : t('calendar.drawer.repoNone')
        case 'error': return t('workspace.repoError')
        case 'missing-path': return t('workspace.missing')
        default: return t('workspace.repoPending')
      }
    }

    function Portal({ children }) {
      if (typeof document === 'undefined' || ReactDOM === undefined || typeof ReactDOM.createPortal !== 'function') return children
      return ReactDOM.createPortal(children, document.body)
    }

    function cloudStatusOf(host) {
      if (host === undefined) return 'none'
      if (host.pathMissing || host.git?.exists === false) return 'missing'
      if (host.git?.remoteHost === 'github') return 'github'
      if (host.git?.remoteHost === 'gitlab') return 'gitlab'
      if (host.git?.remoteHost === 'other') return 'other'
      if (host.git?.hasGit === true) return 'local'
      return 'none'
    }

    function cloudStatusLabel(t, status) {
      switch (status) {
        case 'github': return t('gitmap.workspace.github')
        case 'gitlab': return t('gitmap.workspace.gitlab')
        case 'other': return t('gitmap.workspace.other')
        case 'local': return t('gitmap.workspace.local')
        case 'missing': return t('gitmap.workspace.missing')
        default: return t('gitmap.workspace.none')
      }
    }

    /**
     * The directory-flow occupant. It offers a regular or cloud workspace and,
     * for a cloud workspace without Git, links an existing cloud repository.
     * The same component serves the sidebar, the new-session hero, the reusable
     * workspace picker, and the GIT map's standalone recovery flow.
     */
    function CloudDirectoryFlow(props) {
      try {
        return CloudDirectoryFlowInner(props)
      } catch (error) {
        reportClientDiagnostic(`cloud-flow-render-error: ${String(error?.stack ?? error)}`)
        return h('div', { className: 'wc-banner wc-banner-error' }, String(error?.message ?? error))
      }
    }

    function CloudDirectoryFlowInner(props) {
      const {
        t, open, busy, onPicked, onCancel, onError,
        pickDirectory, inspectPath, prepareIntent, cloudRepos, createWorkspace, promoteWorkspace,
        standalone = false, presetRepo = null, onCreated, onClose,
      } = props
      const [step, setStep] = React.useState('type')
      const [mode, setMode] = React.useState('cloud')
      const [pathValue, setPathValue] = React.useState('')
      const [inspection, setInspection] = React.useState(null)
      const [repos, setRepos] = React.useState({ status: 'idle', items: [], error: null })
      const [repoQuery, setRepoQuery] = React.useState('')
      const [selectedRepo, setSelectedRepo] = React.useState(null)
      const [manualUrl, setManualUrl] = React.useState('')
      const [choice, setChoice] = React.useState('create')
      const [localBusy, setLocalBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const working = localBusy || busy === true

      React.useEffect(() => {
        if (!open) return
        setError(null)
        setPathValue('')
        setInspection(null)
        setRepos({ status: 'idle', items: [], error: null })
        setRepoQuery('')
        setManualUrl('')
        setSelectedRepo(presetRepo ?? null)
        if (presetRepo !== null && presetRepo !== undefined) {
          setMode('cloud')
          setChoice('repo')
          setStep('pick')
        } else {
          setMode('cloud')
          setChoice('create')
          setStep('type')
        }
      }, [open, presetRepo])

      React.useEffect(() => {
        if (step !== 'repos' || repos.status !== 'idle') return
        setRepos({ status: 'loading', items: [], error: null })
        void cloudRepos().then(result => {
          setRepos({ status: 'ready', items: result?.repos ?? [], error: result?.error ?? null })
        }).catch(cause => {
          setRepos({ status: 'ready', items: [], error: cause instanceof Error ? cause.message : String(cause) })
        })
      }, [step, repos.status, cloudRepos])

      if (!open) return null

      const close = () => {
        setError(null)
        if (standalone) onClose?.()
        else onCancel?.()
      }

      const pick = async (nextMode) => {
        setError(null)
        setLocalBusy(true)
        try {
          const picked = await pickDirectory()
          if (picked === null || picked === undefined || picked === '') {
            setStep('type')
            return
          }
          setPathValue(picked)
          if (nextMode === 'normal') {
            await finish({ mode: 'normal', path: picked }, picked)
            return
          }
          const info = await inspectPath({ path: picked })
          setInspection(info)
          if (presetRepo !== null && presetRepo !== undefined) {
            setSelectedRepo(presetRepo)
            setChoice(info?.hasGit === true && info?.remoteUrl ? 'adopt' : 'repo')
          } else if (info?.hasGit === true && info?.remoteUrl) {
            setChoice('adopt')
          } else if (info?.hasGit === true) {
            setChoice('create')
          } else {
            setChoice('create')
          }
          setStep('inspect')
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause)
          setError(message)
          onError?.(message)
          setStep('type')
        } finally {
          setLocalBusy(false)
        }
      }

      const finish = async (intent, target) => {
        setError(null)
        setLocalBusy(true)
        try {
          if (intent.mode === 'normal') {
            flowIntentStore.set(intent)
            if (standalone) {
              await prepareIntent(intent)
              const workspace = await createWorkspace({ path: target })
              onCreated?.(workspace)
              onClose?.()
            } else {
              await prepareIntent(intent)
              onPicked(target)
            }
            return
          }
          flowIntentStore.set(intent)
          if (standalone) {
            await prepareIntent(intent)
            const workspace = await createWorkspace({ path: target })
            await promoteWorkspace(workspace.workspaceId, intent)
            onCreated?.(workspace)
            onClose?.()
          } else {
            await prepareIntent(intent)
            onPicked(target)
          }
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause)
          setError(message)
          onError?.(message)
        } finally {
          setLocalBusy(false)
        }
      }

      const confirm = async () => {
        if (inspection === null) return
        const base = { mode: 'cloud', path: pathValue }
        const repoIntent = repo => ({
          ...base,
          create: false,
          localOnly: false,
          repoUrl: repo.cloneUrl ?? repo.url ?? '',
          repoFullName: repo.fullName ?? '',
          repoName: repo.name ?? '',
          origin: repo.createdByPlugin === true ? 'created' : 'adopted',
        })
        if (inspection.hasGit === true) {
          if (choice === 'adopt' && inspection.remoteUrl) {
            await finish({ ...base, create: false, localOnly: false, repoUrl: inspection.remoteUrl, origin: 'adopted' }, pathValue)
          } else if (choice === 'local') {
            await finish({ ...base, create: false, localOnly: true, origin: 'adopted' }, pathValue)
          } else if (choice === 'repo' && selectedRepo !== null) {
            await finish(repoIntent(selectedRepo), pathValue)
          } else {
            await finish({ ...base, create: true, localOnly: false, origin: 'created' }, pathValue)
          }
          return
        }
        if (choice === 'repo') {
          if (selectedRepo === null) {
            setStep('repos')
            return
          }
          await finish(repoIntent(selectedRepo), pathValue)
          return
        }
        if (choice === 'manual') {
          if (manualUrl.trim() === '') {
            setError(t('modal.linkRepoManual'))
            return
          }
          await finish({ ...base, create: false, localOnly: false, repoUrl: manualUrl.trim(), origin: 'adopted' }, pathValue)
          return
        }
        if (choice === 'local') {
          await finish({ ...base, create: false, localOnly: true, origin: 'adopted' }, pathValue)
          return
        }
        await finish({ ...base, create: true, localOnly: false, origin: 'created' }, pathValue)
      }

      const filteredRepos = repos.items.filter(repo => {
        const query = repoQuery.trim().toLowerCase()
        if (query === '') return true
        return `${repo.fullName} ${repo.name}`.toLowerCase().includes(query)
      })

      const option = (value, label, description) => h('button', {
        key: value,
        type: 'button',
        className: `wc-flow-option ${choice === value ? 'wc-flow-option-active' : ''}`,
        disabled: working,
        onClick: () => { setChoice(value); setError(null) },
      },
        h('span', { className: 'wc-flow-option-title' }, label),
        description ? h('span', { className: 'wc-flow-option-desc' }, description) : null,
      )

      const stepType = h('div', { className: 'wc-flow-step' },
        h('div', { className: 'wc-flow-step-title' }, t('flow.subtitle')),
        h('div', { className: 'wc-flow-options' },
          h('button', {
            type: 'button',
            className: `wc-flow-card ${mode === 'normal' ? 'wc-flow-card-active' : ''}`,
            disabled: working,
            onClick: () => setMode('normal'),
          },
            h('span', { className: 'wc-flow-card-icon' }, h(FolderIcon, { size: 20 })),
            h('span', { className: 'wc-flow-card-title' }, t('flow.normal')),
            h('span', { className: 'wc-flow-card-desc' }, t('flow.normalDesc')),
          ),
          h('button', {
            type: 'button',
            className: `wc-flow-card ${mode === 'cloud' ? 'wc-flow-card-active' : ''}`,
            disabled: working,
            onClick: () => setMode('cloud'),
          },
            h('span', { className: 'wc-flow-card-icon' }, h(CloudIcon, { size: 20 })),
            h('span', { className: 'wc-flow-card-title' }, t('flow.cloud')),
            h('span', { className: 'wc-flow-card-desc' }, t('flow.cloudDesc')),
          ),
        ),
      )

      const stepPick = h('div', { className: 'wc-flow-step' },
        h('div', { className: 'wc-flow-step-title' }, mode === 'normal' ? t('flow.normal') : t('flow.cloud')),
        h('div', { className: 'wc-flow-note' }, t('flow.choose')),
        h(TextButton, { tone: 'primary', disabled: working, onClick: () => { void pick(mode) } },
          h(FolderIcon, { size: 14 }), working ? t('flow.picking') : t('flow.choose')),
      )

      const inspectionView = inspection === null ? null : h('div', { className: 'wc-flow-inspect' },
        h('div', { className: 'wc-flow-kv' }, h('span', null, t('flow.inspectTitle')), h('span', { className: 'wc-flow-path' }, pathValue)),
        h('div', { className: 'wc-flow-kv' }, h('span', null, inspection.hasGit ? t('flow.hasGit') : t('flow.noGit')), h('span', null, inspection.empty ? t('flow.empty') : t('flow.nonEmpty'))),
        inspection.remoteUrl ? h('div', { className: 'wc-flow-kv' }, h('span', null, t('calendar.drawer.repo')), h('span', { className: 'wc-flow-path' }, inspection.remoteUrl)) : h('div', { className: 'wc-flow-note' }, t('flow.noRemote')),
      )

      const stepInspect = h('div', { className: 'wc-flow-step' },
        inspectionView,
        inspection?.hasGit === true
          ? h('div', { className: 'wc-flow-options' },
            inspection.remoteUrl
              ? option('adopt', t('flow.useExisting'), inspection.remoteUrl)
              : h(React.Fragment, null,
                selectedRepo ? option('repo', t('flow.useExisting'), `${selectedRepo.fullName ?? selectedRepo.name ?? ''}`) : null,
                option('create', t('flow.createNew')),
                option('local', t('flow.localOnly')),
              ),
          )
          : h('div', { className: 'wc-flow-options' },
            h('div', { className: 'wc-flow-section-title' }, t('flow.linkTitle')),
            h('div', { className: 'wc-flow-note' }, t('flow.linkDesc')),
            option('repo', t('flow.useExisting'), selectedRepo ? `${selectedRepo.fullName ?? selectedRepo.name ?? ''}` : t('flow.linkTitle')),
            option('manual', t('flow.manual')),
            option('create', t('flow.createNew')),
            option('local', t('flow.localOnly')),
          ),
      )

      const stepRepos = h('div', { className: 'wc-flow-step' },
        h('div', { className: 'wc-flow-step-title' }, t('flow.linkTitle')),
        h('input', {
          className: 'wc-input',
          type: 'search',
          value: repoQuery,
          placeholder: t('flow.repoSearch'),
          onChange: event => setRepoQuery(event.target.value),
        }),
        repos.status === 'loading' ? h('div', { className: 'wc-flow-note' }, t('flow.reposLoading')) : null,
        repos.error ? h('div', { className: 'wc-flow-error' }, t('flow.reposError', { message: repos.error })) : null,
        repos.status === 'ready' && filteredRepos.length === 0 ? h('div', { className: 'wc-flow-note' }, t('flow.reposEmpty')) : null,
        h('div', { className: 'wc-flow-repos' },
          filteredRepos.slice(0, 60).map(repo => h('button', {
            key: repo.fullName,
            type: 'button',
            className: `wc-flow-repo ${selectedRepo?.fullName === repo.fullName ? 'wc-flow-repo-active' : ''}`,
            onClick: () => { setSelectedRepo(repo); setChoice('repo'); setStep('inspect'); setError(null) },
          },
            h('span', { className: 'wc-flow-repo-name' }, repo.fullName),
            repo.private ? h('span', { className: 'wc-badge wc-badge-archived' }, t('gitmap.repo.private')) : null,
            repo.createdByPlugin ? h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.repo.plugin')) : null,
          )),
        ),
      )

      const stepManual = h('div', { className: 'wc-flow-step' },
        h('div', { className: 'wc-flow-step-title' }, t('flow.manual')),
        h('input', {
          className: 'wc-input',
          value: manualUrl,
          placeholder: 'https://github.com/owner/repo.git',
          onChange: event => setManualUrl(event.target.value),
        }),
      )

      const body = step === 'type' ? stepType
        : step === 'pick' ? stepPick
          : step === 'repos' ? stepRepos
            : step === 'manual' ? stepManual
              : stepInspect

      const footer = h(React.Fragment, null,
        h(TextButton, { onClick: close, disabled: working }, t('flow.cancel')),
        step !== 'type' && step !== 'pick' ? h(TextButton, { onClick: () => { setStep('type'); setError(null) }, disabled: working }, t('flow.back')) : null,
        step === 'type'
          ? h(TextButton, { tone: 'primary', disabled: working, onClick: () => setStep('pick') }, t('flow.next'))
          : step === 'pick'
            ? h(TextButton, { tone: 'primary', disabled: working, onClick: () => { void pick(mode) } }, t('flow.next'))
            : step === 'repos'
              ? h(TextButton, { tone: 'primary', disabled: working || selectedRepo === null, onClick: () => { setStep('inspect') } }, t('flow.next'))
              : step === 'manual'
                ? h(TextButton, { tone: 'primary', disabled: working || manualUrl.trim() === '', onClick: () => { setChoice('manual'); setStep('inspect') } }, t('flow.next'))
                : h(TextButton, { tone: 'primary', disabled: working, onClick: () => { void confirm() } },
                  working ? h(Spinner, { size: 12 }) : null,
                  working ? t('flow.preparing') : t('flow.confirm')),
      )

      return h(Portal, null,
        h('div', { className: 'wc-modal-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget && !working) close() } },
          h('div', { className: 'wc-modal wc-flow-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('flow.title') },
            h('div', { className: 'wc-modal-head' },
              h('div', null,
                h('div', { className: 'wc-modal-title' }, t('flow.title')),
                h('div', { className: 'wc-modal-desc' }, mode === 'normal' ? t('flow.normalDesc') : t('flow.cloudDesc')),
              ),
              h(IconButton, { label: t('flow.cancel'), onClick: close, disabled: working }, h(CloseIcon, { size: 14 })),
            ),
            h('div', { className: 'wc-modal-body' },
              body,
              error ? h('div', { className: 'wc-flow-error' }, error) : null,
              working ? h('div', { className: 'wc-flow-working' }, h(Spinner, { size: 16 }), h('span', null, standalone ? t('flow.creating') : t('flow.preparing'))) : null,
            ),
            h('div', { className: 'wc-modal-foot' }, footer),
          ),
        ),
      )
    }

    function LinkRepoModal({ t, open, workspace, repos, loading, error, busy, onConfirm, onClose }) {
      const [query, setQuery] = React.useState('')
      const [manual, setManual] = React.useState('')
      const [selected, setSelected] = React.useState(null)
      React.useEffect(() => {
        if (!open) return
        setQuery('')
        setManual('')
        setSelected(null)
      }, [open])
      if (!open) return null
      const filtered = (repos ?? []).filter(repo => {
        const value = query.trim().toLowerCase()
        if (value === '') return true
        return `${repo.fullName} ${repo.name}`.toLowerCase().includes(value)
      })
      const confirm = () => {
        if (manual.trim() !== '') {
          onConfirm({ url: manual.trim(), fullName: '', name: '', origin: 'adopted' })
          return
        }
        if (selected !== null) {
          onConfirm({
            url: selected.cloneUrl,
            fullName: selected.fullName,
            name: selected.name,
            origin: selected.createdByPlugin === true ? 'created' : 'adopted',
          })
        }
      }
      const canConfirm = !busy && (manual.trim() !== '' || selected !== null)
      const linkHasGit = workspace?.git?.hasGit ?? workspace?.hasGit
      const linkEmpty = workspace?.git?.empty ?? workspace?.empty
      return h(Portal, null,
        h('div', { className: 'wc-modal-backdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget && !busy) onClose?.() } },
          h('div', { className: 'wc-modal wc-flow-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('modal.linkRepo') },
            h('div', { className: 'wc-modal-head' },
              h('div', null,
                h('div', { className: 'wc-modal-title' }, t('modal.linkRepo')),
                h('div', { className: 'wc-modal-desc' }, t('modal.linkRepoDesc', { name: workspace?.title ?? '' })),
              ),
              h(IconButton, { label: t('modal.close'), onClick: onClose, disabled: busy }, h(CloseIcon, { size: 14 })),
            ),
            h('div', { className: 'wc-modal-body' },
              linkHasGit === true && linkEmpty === false ? h('div', { className: 'wc-banner' }, t('modal.linkRepoWarn')) : null,              h('input', {
                className: 'wc-input', type: 'search', value: query,
                placeholder: t('flow.repoSearch'),
                onChange: event => setQuery(event.target.value),
              }),
              loading ? h('div', { className: 'wc-flow-note' }, t('flow.reposLoading')) : null,
              error ? h('div', { className: 'wc-flow-error' }, t('flow.reposError', { message: error })) : null,
              !loading && filtered.length === 0 ? h('div', { className: 'wc-flow-note' }, t('modal.linkRepoNone')) : null,
              h('div', { className: 'wc-flow-repos' },
                filtered.slice(0, 80).map(repo => h('button', {
                  key: repo.fullName,
                  type: 'button',
                  className: `wc-flow-repo ${selected?.fullName === repo.fullName ? 'wc-flow-repo-active' : ''}`,
                  onClick: () => { setSelected(repo); setManual('') },
                },
                  h('span', { className: 'wc-flow-repo-name' }, repo.fullName),
                  repo.private ? h('span', { className: 'wc-badge wc-badge-archived' }, t('gitmap.repo.private')) : null,
                  repo.createdByPlugin ? h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.repo.plugin')) : null,
                )),
              ),
              h('div', { className: 'wc-flow-section-title' }, t('modal.linkRepoManual')),
              h('input', {
                className: 'wc-input', value: manual,
                placeholder: 'https://github.com/owner/repo.git',
                onChange: event => { setManual(event.target.value); setSelected(null) },
              }),
            ),
            h('div', { className: 'wc-modal-foot' },
              h(TextButton, { onClick: onClose, disabled: busy }, t('modal.cancel')),
              h(TextButton, { tone: 'primary', disabled: !canConfirm, onClick: confirm },
                busy ? h(Spinner, { size: 12 }) : null,
                busy ? t('modal.linkRepoBusy') : t('modal.linkRepoConfirm')),
            ),
          ),
        ),
      )
    }

    function WorkspaceBrowser(props) {
      try {
        return WorkspaceBrowserInner(props)
      } catch (error) {
        reportClientDiagnostic(`browser-render-error: renderSlot=${typeof props.renderSlot}; keys=${Object.keys(props).join(',')}; ${String(error?.stack ?? error)}`)
        return h('div', { className: 'wc-browser' },
          h('div', { className: 'wc-banner wc-banner-error' }, `${String(error?.message ?? error)}`),
        )
      }
    }

    function WorkspaceBrowserInner(props) {
      const {
        wide, expandSidebar, useWorkspaces, useSessions, useSessionStatus, usePanelInfo, useContextMenu,
        renderSlot, renderFactorySlot,
        useSectionScroller, useDirectoryFlow, t,
        openTask, startSession, createWorkspace, renameWorkspace, deleteWorkspace,
        archiveWorkspace, restoreWorkspace, syncWorkspace, syncStart, openVscode, selectCalendar, selectGitmap, refresh,
        promoteWorkspace, demoteWorkspace, linkWorkspace, cloudRepos,
        archiveTask, restoreTask,
        deleteTask, cleanupWorkspace, deleteCloudWorkspace, taskDeleteInfo,
        pickDirectory, inspectPath, prepareIntent,
      } = props
      // A replacing occupant of a single slot does not own the shipped entry's
      // child-slot declarations, so the renderer may not provide renderSlot.
      // Fall back to direct rendering for the parts this plugin owns.
      const renderSlotSafe = typeof renderSlot === 'function' ? renderSlot : () => null
      const contextMenu = typeof useContextMenu === 'function' ? useContextMenu() : undefined
      const sessionTriggerProps = (sessionId, displayTitle) => {
        const trigger = contextMenu?.getTriggerProps?.({ kind: 'session', value: { sessionId, displayTitle } })
        return trigger ?? {}
      }
      const workspaceSnapshot = useWorkspaces(snapshot => snapshot)
      const sessionList = useSessions(snapshot => snapshot)
      const sessionStatus = typeof useSessionStatus === 'function' ? useSessionStatus(snapshot => snapshot) : undefined
      const activePanel = usePanelInfo(info => info.activePanelId)
      const calendar = useStore(stateStore)
      const selection = useStore(selectionStore)
      const flowAvailable = useDirectoryFlow(occupied => occupied)
      const [query, setQuery] = React.useState('')
      const [browserTab, setBrowserTab] = React.useState('unarchived')
      const [expanded, setExpanded] = React.useState({})
      const [flow, setFlow] = React.useState({ open: false, busy: false })
      const [menu, setMenu] = React.useState(null)
      const [modal, setModal] = React.useState(null)
      const [branchTarget, setBranchTarget] = React.useState(null)
      const [linkTarget, setLinkTarget] = React.useState(null)
      const [linkRepos, setLinkRepos] = React.useState({ loading: false, items: [], error: null })
      const [busy, setBusy] = React.useState(null)
      const [syncPending, setSyncPending] = React.useState({})
      const [draft, setDraft] = React.useState('')
      const sectionScroller = useSectionScroller?.()
      const hostById = React.useMemo(() => {
        const map = new Map()
        for (const item of calendar.data?.workspaces ?? []) map.set(item.workspaceId, item)
        return map
      }, [calendar.data])
      const archivedSet = React.useMemo(() => new Set(workspaceSnapshot.archivedSessionIds), [workspaceSnapshot.archivedSessionIds])
      const currentSessionId = React.useMemo(() => {
        return Object.values(sessionList.byId).find(session => (session.retainedBy?.mainView ?? 0) > 0)?.id
      }, [sessionList.byId])
      React.useEffect(() => {
        if (currentSessionId === undefined) return
        const workspace = workspaceSnapshot.items.find(item => item.sessionIds.includes(currentSessionId))
        if (workspace === undefined) return
        setExpanded(current => current[workspace.workspaceId] ? current : { ...current, [workspace.workspaceId]: true })
      }, [currentSessionId, workspaceSnapshot.items])
      React.useEffect(() => {
        if (modal?.kind === 'rename') setDraft(modal.title)
        else if (modal?.kind === 'branch') setDraft(modal.branch ?? '')
        else setDraft('')
      }, [modal])

      const workspaces = workspaceSnapshot.items
      const normalizedQuery = query.trim().toLowerCase()
      const filtered = workspaces.filter(workspace => {
        if (normalizedQuery === '') return true
        if (workspace.title.toLowerCase().includes(normalizedQuery)) return true
        if (workspace.path.toLowerCase().includes(normalizedQuery)) return true
        return workspace.sessionIds.some(sessionId => {
          const summary = sessionList.byId[sessionId]
          return (summary?.displayTitle ?? '').toLowerCase().includes(normalizedQuery)
        })
      })
      const isWorkspaceArchived = workspace => {
        const host = hostById.get(workspace.workspaceId)
        return host?.archivedAt !== undefined && host?.archivedAt !== null
      }
      const unarchivedFiltered = filtered.filter(workspace => !isWorkspaceArchived(workspace))
      const archivedFiltered = filtered.filter(workspace => isWorkspaceArchived(workspace))
      const archivedTaskGroups = unarchivedFiltered.flatMap(workspace => {
        const host = hostById.get(workspace.workspaceId)
        const tasks = host?.tasks ?? workspace.sessionIds.map(sessionId => ({
          sessionId,
          createdAt: null,
          branch: null,
          archived: archivedSet.has(sessionId),
        }))
        const archived = tasks.filter(task => archivedSet.has(task.sessionId))
        return archived.length === 0 ? [] : [{ workspace, tasks: archived }]
      })

      const openWorkspaceModal = (kind, workspaceId, title) => setModal({ kind, workspaceId, title })
      const openTaskDeleteModal = (sessionId, title) => setModal({ kind: 'deleteTask', sessionId, title })
      const openCleanupModal = (workspaceId, title) => setModal({ kind: 'cleanup', workspaceId, title })
      const openCloudDeleteModal = (workspaceId, title, taskCount) => setModal({ kind: 'deleteCloudWorkspace', workspaceId, title, taskCount })
      const runAction = async (key, operation) => {
        setBusy(key)
        try { await operation() } finally { setBusy(current => current === key ? null : current) }
      }
      const handleAdd = () => {
        if (!flowAvailable) {
          notify(t('browser.add'), 'error')
          return
        }
        setFlow({ open: true, busy: false })
      }
      const flowOwner = {
        open: flow.open,
        busy: flow.busy,
        onPicked: path => {
          setFlow({ open: true, busy: true })
          const intent = flowIntentStore.getSnapshot()
          void createWorkspace({ path }).then(async workspace => {
            try {
              if (intent !== null && intent.mode === 'cloud') {
                await api('promote', {
                  workspaceId: workspace.workspaceId,
                  create: intent.create ? '1' : undefined,
                  localOnly: intent.localOnly ? '1' : undefined,
                  repoUrl: intent.repoUrl ?? undefined,
                  repoFullName: intent.repoFullName ?? undefined,
                  repoName: intent.repoName ?? undefined,
                  origin: intent.origin ?? undefined,
                })
              } else {
                await api('ensure', { workspaceId: workspace.workspaceId })
              }
            } catch (error) { showError(error, `${t('toast.addFailed')}: `) }
            flowIntentStore.set(null)
            setFlow({ open: false, busy: false })
            notify(t('toast.added'))
            void refresh()
          }).catch(error => {
            flowIntentStore.set(null)
            setFlow({ open: false, busy: false })
            showError(error, `${t('toast.addFailed')}: `)
          })
        },
        onCancel: () => setFlow({ open: false, busy: false }),
        onError: message => {
          setFlow({ open: false, busy: false })
          notify(`${t('toast.addFailed')}: ${message}`, 'error')
        },
      }

      const runPromote = async (workspaceId, intent) => {
        await runAction(`promote:${workspaceId}`, async () => {
          try {
            const result = await promoteWorkspace(workspaceId, intent)
            setModal(null)
            notify(t('toast.promoted'))
            if (result?.error) notify(`${t('toast.promoteFailed', { message: result.error })}`, 'error')
            void refresh()
          } catch (error) { showError(error, `${t('toast.promoteFailed')}: `) }
        })
      }

      const runDemote = async workspaceId => {
        await runAction(`demote:${workspaceId}`, async () => {
          try {
            const result = await demoteWorkspace(workspaceId, { deleteRepo: true })
            setModal(null)
            if (result?.deleteError) notify(t('toast.repoDeleteFailed', { message: result.deleteError }), 'error')
            else notify(t('toast.demoted'))
            void refresh()
          } catch (error) { showError(error, `${t('toast.demoteFailed')}: `) }
        })
      }

      const openLink = workspace => {
        const host = hostById.get(workspace.workspaceId)
        setLinkTarget(host ?? workspace)
        setLinkRepos({ loading: true, items: [], error: null })
        void cloudRepos().then(result => {
          setLinkRepos({ loading: false, items: result?.repos ?? [], error: result?.error ?? null })
        }).catch(error => {
          setLinkRepos({ loading: false, items: [], error: error instanceof Error ? error.message : String(error) })
        })
      }

      const runLink = async repo => {
        if (linkTarget === null) return
        await runAction(`link:${linkTarget.workspaceId}`, async () => {
          try {
            await linkWorkspace(linkTarget.workspaceId, repo)
            setLinkTarget(null)
            notify(t('toast.linked'))
            void refresh()
          } catch (error) { showError(error, `${t('toast.linkFailed')}: `) }
        })
      }

      const modalHost = modal === null ? undefined : hostById.get(modal.workspaceId)
      const modalRemote = modalHost?.git?.remoteUrl

      const handleVscode = async params => {
        try {
          await openVscode(params)
          notify(t('toast.vscodeOpened'))
        } catch (error) {
          if (error?.code === 'vscode-not-installed') {
            vscodeMissingStore.set({ open: true, message: error.message })
          } else {
            showError(error, `${t('toast.vscodeFailed')}: `)
          }
        }
      }

      const renderTask = (workspace, sessionId, hostTask) => {
        const summary = sessionList.byId[sessionId]
        const title = summary?.displayTitle || summary?.title || t('task.untitled')
        const archived = archivedSet.has(sessionId)
        const managed = hostById.get(workspace.workspaceId)?.managed === true
        const status = sessionStatus?.get(sessionId)
        const running = status?.running === true || (status?.running === undefined && summary?.running === true)
        const completedUnread = status?.completionUnread === true
        const pending = status?.pendingInteraction !== undefined && status?.pendingInteraction !== null
        const leading = archived
          ? null
          : pending
            ? h('span', { className: 'wc-dot wc-dot-pending', title: t('task.statusPending') })
            : running
              ? h('span', { className: 'wc-dot wc-dot-running', title: t('task.statusRunning') })
              : completedUnread
                ? h('span', { className: 'wc-dot wc-dot-done', title: t('task.statusDone') })
                : renderSlotSafe('sidebar.session.row.leading', { sessionId })
        return h('div', {
          key: sessionId,
          ...sessionTriggerProps(sessionId, title),
          className: `wc-task ${archived ? 'wc-task-archived' : ''}`,
          role: 'treeitem',
          'aria-selected': currentSessionId === sessionId,
          onClick: () => { void openTask(sessionId, archived) },
        },
          h('span', { className: 'wc-task-leading' }, leading),
          h('span', { className: 'wc-task-title' }, title),
          h('span', { className: 'wc-task-trailing' }, renderSlotSafe('sidebar.session.row.trailing', { sessionId })),
          h('span', { className: 'wc-task-actions', onClick: event => { event.stopPropagation() } },
            renderFactorySlot('contextMenu.button', {
              target: { kind: 'session', value: { sessionId, displayTitle: title } },
              label: t('task.menu'),
              className: 'wc-icon-btn',
            }),
            typeof renderSlot === 'function'
              ? renderSlot('sidebar.workspaces.session.row.action', { sessionId, displayTitle: title })
              : h(React.Fragment, null,
                h(IconButton, {
                  label: archived ? t('calendar.drawer.restoreTask') : t('calendar.drawer.archiveTask'),
                  onClick: () => {
                    const operation = archived ? restoreTask(sessionId) : archiveTask(sessionId)
                    void operation.then(() => {
                      notify(t(archived ? 'toast.taskRestored' : 'toast.taskArchived'))
                      void refresh()
                    }).catch(error => showError(error))
                  },
                }, h(ArchiveIcon, { size: 15 })),
                h(IconButton, {
                  label: `${t('task.vscode')}: ${title}`,
                  onClick: () => { void handleVscode({ sessionId }) },
                }, h(VscodeIcon, { size: 15 })),
              ),
            archived && managed
              ? h(IconButton, {
                label: t('task.delete'),
                onClick: () => openTaskDeleteModal(sessionId, title),
              }, h(TrashIcon, { size: 15 }))
              : null,
          ),
          h('span', { className: 'wc-task-hover' }, renderSlotSafe('sidebar.session.row.hover', { sessionId })),
        )
      }

      const renderWorkspace = (workspace, taskMode = 'unarchived') => {
        const host = hostById.get(workspace.workspaceId)
        const expandedHere = expanded[workspace.workspaceId] ?? false
        const workspaceArchived = host?.archivedAt !== undefined && host?.archivedAt !== null
        const syncing = syncPending[workspace.workspaceId] === true || (host?.background ?? []).some(task => task.kind === 'sync' && (task.status === 'queued' || task.status === 'running'))
        const rawTasks = (host?.tasks ?? workspace.sessionIds.map(sessionId => ({
          sessionId,
          createdAt: null,
          branch: null,
          archived: archivedSet.has(sessionId),
        }))).filter(task => {
          const archived = archivedSet.has(task.sessionId)
          if (taskMode === 'all') return true
          if (taskMode === 'archived') return archived
          return !archived
        })
        // Running tasks stay pinned at the top; the rest follow the latest
        // activity time, matching the shipped browser instead of creation time.
        const tasks = rawTasks.map(task => {
          const summary = sessionList.byId[task.sessionId]
          const status = sessionStatus?.get(task.sessionId)
          const running = status?.running === true || (status?.running === undefined && summary?.running === true)
          const updatedAt = summary?.updatedAt ?? task.updatedAt ?? task.createdAt ?? null
          const updatedMs = typeof updatedAt === 'number' ? updatedAt : (Date.parse(updatedAt) || 0)
          return { ...task, running, updatedMs }
        }).sort((left, right) => {
          if (left.running !== right.running) return left.running ? -1 : 1
          return right.updatedMs - left.updatedMs
        })
        const archived = workspaceArchived
        return h('div', { key: workspace.workspaceId, className: 'wc-workspace' },
          h('div', {
            className: `wc-workspace-row ${expandedHere ? 'wc-workspace-open' : ''} ${syncing ? 'wc-workspace-syncing' : ''}`,
            role: 'treeitem',
            'aria-expanded': expandedHere,
            onClick: () => setExpanded(current => ({ ...current, [workspace.workspaceId]: !expandedHere })),
          },
            h(IconButton, {
              label: expandedHere ? t('workspace.collapse') : t('workspace.expand'),
              onClick: () => setExpanded(current => ({ ...current, [workspace.workspaceId]: !expandedHere })),
            }, h(ChevronIcon, { size: 14, open: expandedHere })),
            h('span', { className: 'wc-folder' }, h(FolderIcon, { size: 15 })),
            h('span', { className: 'wc-workspace-title' }, workspace.title),
            archived ? h('span', { className: 'wc-badge wc-badge-archived' }, t('workspace.archived')) : null,
            host?.pathMissing ? h('span', { className: 'wc-badge wc-badge-error' }, t('workspace.missing')) : null,
            h('span', { className: 'wc-workspace-actions', onClick: event => { event.stopPropagation() } },
              h(IconButton, {
                label: t('workspace.newTask'),
                onClick: () => startSession(workspace.workspaceId),
              }, h(PlusIcon, { size: 15 })),
              h(IconButton, {
                label: t('workspace.vscode'),
                onClick: () => { void handleVscode({ workspaceId: workspace.workspaceId }) },
              }, h(VscodeIcon, { size: 15 })),
              h(IconButton, {
                label: t('workspace.menu'),
                onClick: () => setMenu(menu === workspace.workspaceId ? null : workspace.workspaceId),
              }, h(MoreIcon, { size: 15 })),
            ),
          ),
          menu === workspace.workspaceId ? h(React.Fragment, null,
            h('div', { className: 'wc-menu-backdrop', onClick: () => setMenu(null) }),
            h('div', { className: 'wc-menu', role: 'menu', onClick: event => event.stopPropagation() },
              h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('rename', workspace.workspaceId, workspace.title) } },
                h(EditIcon, { size: 14 }), t('workspace.rename')),
              h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); void handleVscode({ workspaceId: workspace.workspaceId }) } },
                h(VscodeIcon, { size: 14 }), t('workspace.vscode')),
              archived
                ? h('button', {
                  type: 'button', className: 'wc-menu-item', disabled: busy === `restore:${workspace.workspaceId}`,
                  onClick: () => {
                    setMenu(null)
                    void runAction(`restore:${workspace.workspaceId}`, async () => {
                      try {
                        const result = await restoreWorkspace(workspace.workspaceId)
                        if (result.failures?.length > 0) notify(t('toast.restoreFailed', { n: result.failures.length }), 'error')
                        else notify(t('toast.restored'))
                        void refresh()
                      } catch (error) { showError(error) }
                    })
                  },
                }, h(ArchiveIcon, { size: 14 }), t('workspace.restore'))
                : h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('archive', workspace.workspaceId, workspace.title) } },
                  h(ArchiveIcon, { size: 14 }), t('workspace.archive')),
              h('button', {
                type: 'button', className: 'wc-menu-item', disabled: syncing,
                onClick: () => {
                  setMenu(null)
                  setSyncPending(current => ({ ...current, [workspace.workspaceId]: true }))
                  window.setTimeout(() => {
                    setSyncPending(current => {
                      const next = { ...current }
                      delete next[workspace.workspaceId]
                      return next
                    })
                  }, 6_000)
                  void syncStart(workspace.workspaceId).then(result => {
                    notify(result?.alreadyRunning ? t('toast.syncAlreadyRunning') : t('toast.syncStarted'))
                    void refresh()
                  }).catch(error => {
                    setSyncPending(current => {
                      const next = { ...current }
                      delete next[workspace.workspaceId]
                      return next
                    })
                    showError(error, `${t('toast.syncFailed')}: `)
                  })
                },
              }, h(SyncIcon, { size: 14 }), t('workspace.sync')),
              host?.managed === true
                ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('demote', workspace.workspaceId, workspace.title) } },
                  h(CloudIcon, { size: 14 }), t('browser.demote'))
                : h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openWorkspaceModal('promote', workspace.workspaceId, workspace.title) } },
                  h(CloudIcon, { size: 14 }), t('browser.promote')),
              host?.git?.remoteUrl === null || host?.git?.remoteUrl === undefined
                ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openLink(workspace) } },
                  h(LinkIcon, { size: 14 }), t('browser.linkRepo'))
                : null,
              host?.managed === true && (host?.tasks ?? []).some(task => task.archivedAt !== undefined && task.archivedAt !== null)
                ? h('button', { type: 'button', className: 'wc-menu-item', onClick: () => { setMenu(null); openCleanupModal(workspace.workspaceId, workspace.title) } },
                  h(ArchiveIcon, { size: 14 }), t('browser.cleanupArchived'))
                : null,
              h('button', {
                type: 'button', className: 'wc-menu-item wc-menu-danger',
                onClick: () => {
                  setMenu(null)
                  if (host?.managed === true) openCloudDeleteModal(workspace.workspaceId, workspace.title, host.tasks?.length ?? 0)
                  else openWorkspaceModal('delete', workspace.workspaceId, workspace.title)
                },
              },
                h(TrashIcon, { size: 14 }), t('workspace.delete')),
            ),
          ) : null,
          expandedHere ? h('div', { className: 'wc-tasks', role: 'group' },
            tasks.length === 0
              ? h('div', { className: 'wc-tasks-empty' }, t('calendar.drawer.noTasks'))
              : tasks.map(task => renderTask(workspace, task.sessionId, task)),
          ) : null,
        )
      }

      if (!wide) {
        return h('div', { className: 'wc-rail' },
          h(IconButton, { label: t('browser.rail.calendar'), onClick: () => selectCalendar(null), className: 'wc-rail-btn' }, h(CalendarIcon, { size: 20 })),
          h(IconButton, { label: t('browser.rail.gitmap'), onClick: () => selectGitmap(null), className: 'wc-rail-btn' }, h(GitMapIcon, { size: 20 })),
          h(IconButton, { label: t('browser.rail.add'), onClick: () => { expandSidebar(); handleAdd() }, className: 'wc-rail-btn' }, h(PlusIcon, { size: 20 })),
          h(IconButton, { label: t('browser.rail.expand'), onClick: () => expandSidebar(), className: 'wc-rail-btn' }, h(FolderIcon, { size: 20 })),
        )
      }

      return h('div', { className: 'wc-browser' },
        h('div', { className: 'wc-browser-head' },
          h('div', { className: 'wc-browser-head-row' },
            h('div', { className: 'wc-browser-title' }, t('browser.title')),
            h('span', { className: 'wc-browser-count' }, workspaces.length),
            h('span', { className: 'wc-spacer' }),
            h(IconButton, { label: t('browser.calendar'), onClick: () => selectCalendar(null) }, h(CalendarIcon, { size: 15 })),
            h(IconButton, { label: t('browser.gitmap'), onClick: () => selectGitmap(null) }, h(GitMapIcon, { size: 15 })),
            h(IconButton, { label: t('browser.add'), onClick: handleAdd, disabled: !flowAvailable }, h(PlusIcon, { size: 15 })),
            h(IconButton, { label: t('common.refresh'), onClick: () => { void refresh(); notify(t('toast.refreshed')) } }, h(RefreshIcon, { size: 15 })),
          ),
          h('input', {
            className: 'wc-search',
            type: 'search',
            value: query,
            placeholder: t('browser.search'),
            'aria-label': t('browser.search'),
            onChange: event => setQuery(event.target.value),
          }),
          h('div', { className: 'wc-browser-tabs', role: 'tablist', 'aria-label': t('browser.title') },
            h('button', {
              type: 'button',
              role: 'tab',
              'aria-selected': browserTab === 'unarchived',
              className: `wc-browser-tab wc-browser-tab-unarchived ${browserTab === 'unarchived' ? 'wc-browser-tab-active' : ''}`,
              onClick: () => setBrowserTab('unarchived'),
            }, t('browser.unarchived')),
            h('button', {
              type: 'button',
              role: 'tab',
              'aria-selected': browserTab === 'archived',
              className: `wc-browser-tab wc-browser-tab-archived ${browserTab === 'archived' ? 'wc-browser-tab-active' : ''}`,
              onClick: () => setBrowserTab('archived'),
            }, t('browser.archived')),
          ),
          calendar.error ? h('div', { className: 'wc-banner wc-banner-error' }, `${t('common.error')}: ${calendar.error}`) : null,
          !flowAvailable ? h('div', { className: 'wc-banner' }, t('browser.noPicker')) : null,
        ),
        h('div', { className: 'wc-browser-scroll', ref: sectionScroller?.bindScrollerRef },
          filtered.length === 0
            ? h(EmptyState, { t, onAdd: flowAvailable ? handleAdd : undefined })
            : browserTab === 'unarchived'
              ? h('div', { className: 'wc-browser-section' },
                unarchivedFiltered.length === 0
                  ? h('div', { className: 'wc-browser-section-empty' }, t('browser.noUnarchived'))
                  : unarchivedFiltered.map(workspace => renderWorkspace(workspace, 'unarchived')),
              )
              : h(React.Fragment, null,
                archivedFiltered.length > 0
                  ? h('div', { className: 'wc-browser-section' },
                    archivedFiltered.map(workspace => renderWorkspace(workspace, 'all')),
                  )
                  : null,
                archivedTaskGroups.length > 0
                  ? h('div', { className: 'wc-browser-section' },
                    archivedTaskGroups.map(group => renderWorkspace(group.workspace, 'archived')),
                  )
                  : null,
                archivedFiltered.length === 0 && archivedTaskGroups.length === 0
                  ? h('div', { className: 'wc-browser-section-empty' }, t('browser.noArchived'))
                  : null,
              ),
          h(CloudDirectoryFlow, {
            t,
            ...flowOwner,
            pickDirectory,
            inspectPath,
            prepareIntent,
            cloudRepos,
            createWorkspace,
            promoteWorkspace,
            standalone: false,
          }),
        ),
        h(Toast, { t }),
        h(VscodeMissing, { t }),
        h(Modal, {
          open: modal?.kind === 'rename',
          title: t('modal.renameWorkspace'),
          onClose: () => setModal(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
            h(TextButton, {
              tone: 'primary',
              disabled: draft.trim() === '' || busy === 'rename',
              onClick: () => {
                const workspaceId = modal.workspaceId
                const title = draft.trim()
                void runAction('rename', async () => {
                  try { await renameWorkspace(workspaceId, title); setModal(null); notify(t('toast.renamed')) } catch (error) { showError(error) }
                })
              },
            }, t('common.save')),
          ),
        }, h('input', {
          className: 'wc-input', value: draft, autoFocus: true, 'aria-label': t('modal.workspaceName'),
          onChange: event => setDraft(event.target.value),
          onKeyDown: event => {
            if (event.key !== 'Enter' || draft.trim() === '') return
            const workspaceId = modal.workspaceId
            const title = draft.trim()
            void runAction('rename', async () => {
              try { await renameWorkspace(workspaceId, title); setModal(null); notify(t('toast.renamed')) } catch (error) { showError(error) }
            })
          },
        })),
        h(Modal, {
          open: modal?.kind === 'delete',
          title: t('modal.deleteWorkspace'),
          description: t('modal.deleteDesc', { name: modal?.title ?? '' }),
          onClose: () => setModal(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
            h(TextButton, {
              tone: 'danger',
              disabled: busy === 'delete',
              onClick: () => {
                const workspaceId = modal.workspaceId
                void runAction('delete', async () => {
                  try { await deleteWorkspace(workspaceId); setModal(null); notify(t('toast.deleted')) } catch (error) { showError(error) }
                })
              },
            }, t('common.delete')),
          ),
        }),
        h(TaskDeleteDialog, {
          t,
          open: modal?.kind === 'deleteTask',
          sessionId: modal?.sessionId,
          title: modal?.title,
          taskDeleteInfo,
          deleteTask,
          onClose: () => setModal(null),
          onDeleted: result => {
            setModal(null)
            const pending = []
            if (result?.remotePending) pending.push(t('toast.remoteCleanupPending'))
            if (result?.sessionDeletePending) pending.push(t('toast.sessionDeletePending'))
            if (pending.length > 0) notify(t('toast.taskDeletePartial', { message: pending.join(' / ') }), 'error')
            else notify(t('toast.taskDeleted'))
            void refresh()
          },
        }),
        h(CleanupDialog, {
          t,
          open: modal?.kind === 'cleanup',
          workspaceId: modal?.workspaceId,
          title: modal?.title,
          cleanupWorkspace,
          onClose: () => setModal(null),
          onDone: result => {
            setModal(null)
            const summary = result?.summary ?? {}
            if ((summary.failed ?? 0) > 0) notify(t('toast.cleanupPartial', { n: summary.failed }), 'error')
            else notify(t('toast.cleanupDone', { n: summary.deleted ?? 0 }))
            void refresh()
          },
        }),
        h(CloudDeleteDialog, {
          t,
          open: modal?.kind === 'deleteCloudWorkspace',
          workspaceId: modal?.workspaceId,
          title: modal?.title,
          taskCount: modal?.taskCount,
          deleteCloudWorkspace,
          onClose: () => setModal(null),
          onDone: () => {
            setModal(null)
            notify(t('toast.workspaceDeleted'))
            void refresh()
          },
        }),
        h(Modal, {
          open: modal?.kind === 'archive',
          title: t('modal.archiveWorkspace'),
          description: t('modal.archiveDesc', { name: modal?.title ?? '' }),
          onClose: () => setModal(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
            h(TextButton, {
              tone: 'primary',
              disabled: busy === 'archive',
              onClick: () => {
                const workspaceId = modal.workspaceId
                void runAction('archive', async () => {
                  try {
                    const result = await archiveWorkspace(workspaceId)
                    setModal(null)
                    if (result.failures?.length > 0) notify(t('toast.archiveFailed', { n: result.failures.length }), 'error')
                    else notify(t('toast.archived'))
                    void refresh()
                  } catch (error) { showError(error) }
                })
              },
            }, t('modal.confirm')),
          ),
        }),
        h(Modal, {
          open: modal?.kind === 'promote',
          title: t('modal.promoteWorkspace'),
          description: t('modal.promoteDesc', { name: modal?.title ?? '' }),
          onClose: () => setModal(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
            modalRemote
              ? h(TextButton, {
                tone: 'primary',
                disabled: busy === `promote:${modal?.workspaceId}`,
                onClick: () => { void runPromote(modal.workspaceId, { create: false, localOnly: false, origin: 'adopted', repoUrl: modalRemote }) },
              },
                busy === `promote:${modal?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                busy === `promote:${modal?.workspaceId}` ? t('modal.promoting') : t('modal.promoteAdopt'))
              : null,
            !modalRemote && calendar.data?.config?.githubConfigured
              ? h(TextButton, {
                tone: 'primary',
                disabled: busy === `promote:${modal?.workspaceId}`,
                onClick: () => { void runPromote(modal.workspaceId, { create: true, origin: 'created' }) },
              },
                busy === `promote:${modal?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                busy === `promote:${modal?.workspaceId}` ? t('modal.promoting') : t('modal.promoteCreate'))
              : null,
            !modalRemote
              ? h(TextButton, {
                tone: calendar.data?.config?.githubConfigured ? 'default' : 'primary',
                disabled: busy === `promote:${modal?.workspaceId}`,
                onClick: () => { void runPromote(modal.workspaceId, { create: false, localOnly: true, origin: 'adopted' }) },
              },
                busy === `promote:${modal?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
                busy === `promote:${modal?.workspaceId}` ? t('modal.promoting') : t('modal.promoteLocal'))
              : null,
          ),
        }, !modalRemote && !calendar.data?.config?.githubConfigured ? h('div', { className: 'wc-modal-note' }, t('modal.promoteNoToken')) : null),
        h(Modal, {
          open: modal?.kind === 'demote',
          title: t('modal.demoteWorkspace'),
          description: t('modal.demoteDesc', { name: modal?.title ?? '' }),
          onClose: () => setModal(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setModal(null) }, t('modal.cancel')),
            h(TextButton, {
              tone: 'danger',
              disabled: busy === `demote:${modal?.workspaceId}`,
              onClick: () => { void runDemote(modal.workspaceId) },
            }, t('modal.confirm')),
          ),
        }),
        h(LinkRepoModal, {
          t,
          open: linkTarget !== null,
          workspace: linkTarget,
          repos: linkRepos.items,
          loading: linkRepos.loading,
          error: linkRepos.error,
          busy: linkTarget !== null && busy === `link:${linkTarget.workspaceId}`,
          onConfirm: repo => { void runLink(repo) },
          onClose: () => setLinkTarget(null),
        }),
        h(Modal, {
          open: branchTarget !== null,
          title: t('task.branch'),
          description: branchTarget?.displayTitle ?? '',
          onClose: () => setBranchTarget(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setBranchTarget(null) }, t('modal.cancel')),
            h(TextButton, {
              tone: 'primary',
              disabled: draft.trim() === '' || busy === 'branch',
              onClick: () => {
                const target = branchTarget
                const branch = draft.trim()
                void runAction('branch', async () => {
                  try {
                    await props.assignBranch(target.sessionId, branch)
                    setBranchTarget(null)
                    notify(t('toast.branchUpdated'))
                    void refresh()
                  } catch (error) { showError(error, `${t('toast.branchFailed')}: `) }
                })
              },
            }, t('task.branchApply')),
          ),
        }, h('input', {
          className: 'wc-input', value: draft, autoFocus: true, list: 'wc-branches',
          placeholder: t('task.branchPlaceholder'), 'aria-label': t('task.branch'),
          onChange: event => setDraft(event.target.value),
          onKeyDown: event => {
            if (event.key !== 'Enter' || draft.trim() === '') return
            const target = branchTarget
            const branch = draft.trim()
            void runAction('branch', async () => {
              try {
                await props.assignBranch(target.sessionId, branch)
                setBranchTarget(null)
                notify(t('toast.branchUpdated'))
                void refresh()
              } catch (error) { showError(error, `${t('toast.branchFailed')}: `) }
            })
          },
        }), h('datalist', { id: 'wc-branches' },
          ((hostById.get(workspaces.find(item => item.sessionIds.includes(branchTarget?.sessionId))?.workspaceId)?.branches) ?? []).map(branch => h('option', { key: branch, value: branch })),
        )),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Calendar panel                                                     */
    /* ------------------------------------------------------------------ */

    function TaskCard({ t, session, task, onOpen, onVscode, onBranch, onArchive, onRestore, onDelete }) {
      const [draft, setDraft] = React.useState(task.branch ?? '')
      React.useEffect(() => { setDraft(task.branch ?? '') }, [task.branch])
      const title = session?.displayTitle || session?.title || t('task.untitled')
      const listId = `wc-branch-list-${task.sessionId}`
      const apply = () => {
        const branch = draft.trim()
        if (branch === '' || branch === task.branch) return
        onBranch(task.sessionId, branch)
      }
      return h('div', { className: `wc-drawer-task ${task.archived ? 'wc-drawer-task-archived' : ''}` },
        h('div', { className: 'wc-drawer-task-head' },
          h('div', { className: 'wc-drawer-task-title' }, title),
          task.archived ? h('span', { className: 'wc-badge wc-badge-archived' }, t('calendar.drawer.archivedBadge')) : null,
        ),
        h('div', { className: 'wc-drawer-task-meta' },
          h('span', null, t('calendar.drawer.createdAt', { time: formatDateTime(task.createdAt) })),
          session?.running ? h('span', { className: 'wc-running' }, '●') : null,
        ),
        h('div', { className: 'wc-drawer-task-branch' },
          h('label', { className: 'wc-branch-label' }, t('calendar.drawer.branch')),
          h('input', {
            className: 'wc-input wc-input-small', value: draft, list: listId,
            placeholder: t('task.branchPlaceholder'),
            onChange: event => setDraft(event.target.value),
            onBlur: apply,
            onKeyDown: event => {
              if (event.key === 'Enter') { event.preventDefault(); apply() }
            },
          }),
          h('datalist', { id: listId }, (task.branches ?? []).map(branch => h('option', { key: branch, value: branch }))),
        ),
        h('div', { className: 'wc-drawer-task-actions' },
          h(TextButton, { tone: 'primary', onClick: () => onOpen(task.sessionId, task.archived) }, t('calendar.drawer.openChat')),
          h(TextButton, { tone: 'default', onClick: () => onVscode({ sessionId: task.sessionId }) }, h(VscodeIcon, { size: 14 }), t('calendar.drawer.vscode')),
          task.archived
            ? h(TextButton, { tone: 'default', onClick: () => onRestore(task.sessionId) }, h(ArchiveIcon, { size: 14 }), t('calendar.drawer.restoreTask'))
            : h(TextButton, { tone: 'default', onClick: () => onArchive(task.sessionId) }, h(ArchiveIcon, { size: 14 }), t('calendar.drawer.archiveTask')),
          task.archived
            ? h(TextButton, { tone: 'danger', onClick: () => onDelete?.(task.sessionId) }, h(TrashIcon, { size: 14 }), t('calendar.drawer.deleteTask'))
            : null,
        ),
        task.error ? h('div', { className: 'wc-drawer-task-error' }, task.error) : null,
      )
    }

    function CalendarPanel(props) {
      const {
        useWorkspaces, useSessions, t,
        openTask, openVscode, archiveWorkspace, restoreWorkspace, syncWorkspace, syncStart, refresh, selectCalendar,
        startSession, archiveTask, restoreTask, assignBranch, deleteTask, taskDeleteInfo,
      } = props
      const calendar = useStore(stateStore)
      const selection = useStore(selectionStore)
      const workspaceSnapshot = useWorkspaces(snapshot => snapshot)
      const sessionList = useSessions(snapshot => snapshot)
      const [month, setMonth] = React.useState(() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1) })
      const [filter, setFilter] = React.useState('unarchived')
      const [busy, setBusy] = React.useState(null)
      const [syncPending, setSyncPending] = React.useState(false)
      const [deleteTarget, setDeleteTarget] = React.useState(null)
      const hostById = React.useMemo(() => {
        const map = new Map()
        for (const item of calendar.data?.workspaces ?? []) map.set(item.workspaceId, item)
        return map
      }, [calendar.data])
      const dayNames = [t('calendar.weekday.sun'), t('calendar.weekday.mon'), t('calendar.weekday.tue'), t('calendar.weekday.wed'), t('calendar.weekday.thu'), t('calendar.weekday.fri'), t('calendar.weekday.sat')]
      const now = new Date()
      const selectedHost = selection.workspaceId === null ? undefined : hostById.get(selection.workspaceId)
      const syncTasks = (selectedHost?.background ?? []).filter(task => task.kind === 'sync' && (task.status === 'queued' || task.status === 'running'))
      const syncing = syncPending || syncTasks.length > 0
      const syncTask = syncTasks[0]
      React.useEffect(() => {
        if (selection.workspaceId !== null && calendar.data !== null && selectedHost === undefined) {
          selectionStore.set({ workspaceId: null })
        }
      }, [selection.workspaceId, calendar.data, selectedHost])
      React.useEffect(() => { void refresh() }, [])
      const monthLabel = `${month.getFullYear()}-${pad2(month.getMonth() + 1)}`
      const filtered = workspaceSnapshot.items.filter(workspace => {
        const host = hostById.get(workspace.workspaceId)
        if (host === undefined) return false
        if (host.managed !== true) return false
        const archived = host.archivedAt !== undefined && host.archivedAt !== null
        if (filter === 'unarchived') return !archived
        if (filter === 'archived') return archived
        return true
      })
      const days = daysInMonth(month.getFullYear(), month.getMonth())
      const firstDay = new Date(month.getFullYear(), month.getMonth(), 1).getDay()
      const cells = []
      for (let index = 0; index < firstDay; index += 1) cells.push(null)
      for (let day = 1; day <= days; day += 1) cells.push(new Date(month.getFullYear(), month.getMonth(), day))
      while (cells.length % 7 !== 0) cells.push(null)
      const weeks = []
      for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7))
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      const dayWorkspaces = day => {
        const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
        const end = start + 86_400_000
        return filtered.filter(workspace => {
          const host = hostById.get(workspace.workspaceId)
          if (host === undefined) return false
          const created = new Date(host.createdAt).getTime()
          if (Number.isNaN(created)) return false
          const archived = host.archivedAt !== undefined && host.archivedAt !== null
          if (!archived) {
            // An unarchived workspace's lifetime ends now, so it appears only
            // in today's cell; tomorrow it moves to tomorrow's cell.
            return start <= todayStart && todayStart < end
          }
          const finish = new Date(host.archivedAt).getTime()
          if (Number.isNaN(finish)) return false
          return created < end && finish >= start
        })
      }
      const drawer = selectedHost !== undefined ? h('div', { className: 'wc-drawer-backdrop', onClick: () => selectionStore.set({ workspaceId: null }) },
        h('aside', { className: 'wc-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('calendar.drawer.title'), onClick: event => event.stopPropagation() },
          h('div', { className: 'wc-drawer-head' },
            h('div', null,
              h('div', { className: 'wc-drawer-title' }, selectedHost.title),
              h('div', { className: 'wc-drawer-sub' }, selectedHost.path),
            ),
            h(IconButton, { label: t('calendar.drawer.close'), onClick: () => selectionStore.set({ workspaceId: null }) }, h(CloseIcon, { size: 16 })),
          ),
          h('div', { className: 'wc-drawer-section' },
            h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.created')), h('span', null, formatDateTime(selectedHost.createdAt))),
            h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.archived')), h('span', null, selectedHost.archivedAt ? formatDateTime(selectedHost.archivedAt) : t('common.none'))),
            h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.defaultEnd')), h('span', null, formatDateTime(selectedHost.defaultArchiveAt))),
            h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.repo')), h('span', { className: 'wc-drawer-repo' }, selectedHost.repo?.remoteUrl ?? t('calendar.drawer.repoNone'))),
            h('div', { className: 'wc-drawer-kv' }, h('span', null, t('calendar.drawer.status')), h('span', { className: selectedHost.repo?.status === 'error' ? 'wc-error' : '' }, repoStatusLabel(t, selectedHost))),
            selectedHost.pathMissing ? h('div', { className: 'wc-banner wc-banner-error' }, t('calendar.drawer.pathMissing')) : null,
            selectedHost.repo?.error ? h('div', { className: 'wc-banner wc-banner-error' }, t('calendar.drawer.repoError', { message: selectedHost.repo.error })) : null,
          ),
          h('div', { className: 'wc-drawer-actions' },
            h(TextButton, { tone: 'primary', onClick: () => { startSession(selectedHost.workspaceId); void refresh() } }, h(PlusIcon, { size: 14 }), t('calendar.drawer.newTask')),
            h(TextButton, { tone: 'default', onClick: () => { void openVscode({ workspaceId: selectedHost.workspaceId }).then(() => notify(t('toast.vscodeOpened'))).catch(error => { if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message }); else showError(error, `${t('toast.vscodeFailed')}: `) }) } }, h(VscodeIcon, { size: 14 }), t('calendar.drawer.openVscode')),
            h(TextButton, {
              tone: 'default', disabled: busy === 'archive',
              onClick: () => {
                const archived = selectedHost.archivedAt !== undefined && selectedHost.archivedAt !== null
                setBusy('archive')
                void (archived ? restoreWorkspace(selectedHost.workspaceId) : archiveWorkspace(selectedHost.workspaceId)).then(result => {
                  if (result.failures?.length > 0) notify(t(archived ? 'toast.restoreFailed' : 'toast.archiveFailed', { n: result.failures.length }), 'error')
                  else notify(t(archived ? 'toast.restored' : 'toast.archived'))
                  void refresh()
                }).catch(error => showError(error)).finally(() => setBusy(null))
              },
            }, h(ArchiveIcon, { size: 14 }), t(selectedHost.archivedAt ? 'calendar.drawer.restore' : 'calendar.drawer.archive')),
            h(TextButton, {
              tone: 'default', disabled: syncing,
              onClick: () => {
                setSyncPending(true)
                window.setTimeout(() => setSyncPending(false), 6_000)
                void syncStart(selectedHost.workspaceId).then(result => {
                  notify(result?.alreadyRunning ? t('toast.syncAlreadyRunning') : t('toast.syncStarted'))
                  void refresh()
                }).catch(error => {
                  setSyncPending(false)
                  showError(error, `${t('toast.syncFailed')}: `)
                })
              },
            }, syncing ? h(Spinner, { size: 14 }) : h(SyncIcon, { size: 14 }), syncing ? t('calendar.drawer.syncing') : t('calendar.drawer.sync')),
          ),
          syncing ? h('div', { className: 'wc-drawer-sync-progress' },
            h('div', { className: 'wc-progress' },
              h('div', {
                className: 'wc-progress-fill',
                style: { width: syncTask?.progress?.total > 0 ? `${Math.round((syncTask.progress.done / syncTask.progress.total) * 100)}%` : '8%' },
              }),
            ),
            h('div', { className: 'wc-modal-note' }, t('calendar.drawer.syncProgress', {
              done: syncTask?.progress?.done ?? 0,
              total: syncTask?.progress?.total ?? 0,
            })),
          ) : null,
          h('div', { className: 'wc-drawer-section' },
            h('div', { className: 'wc-drawer-section-title' }, t('calendar.drawer.tasks')),
            (selectedHost.tasks ?? []).length === 0
              ? h('div', { className: 'wc-tasks-empty' }, t('calendar.drawer.noTasks'))
              : (selectedHost.tasks ?? []).map(task => h(TaskCard, {
                key: task.sessionId,
                t,
                session: sessionList.byId[task.sessionId],
                task: { ...task, branches: selectedHost.branches ?? [] },
                onOpen: openTask,
                onVscode: params => { void openVscode(params).then(() => notify(t('toast.vscodeOpened'))).catch(error => { if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message }); else showError(error, `${t('toast.vscodeFailed')}: `) }) },
                onBranch: (sessionId, branch) => {
                  void assignBranch(sessionId, branch).then(() => { notify(t('toast.branchUpdated')); void refresh() }).catch(error => showError(error, `${t('toast.branchFailed')}: `))
                },
                onArchive: sessionId => { void archiveTask(sessionId).then(() => { notify(t('toast.taskArchived')); void refresh() }).catch(error => showError(error)) },
                onRestore: sessionId => { void restoreTask(sessionId).then(() => { notify(t('toast.taskRestored')); void refresh() }).catch(error => showError(error)) },
                onDelete: sessionId => setDeleteTarget({
                  sessionId,
                  title: sessionList.byId[sessionId]?.displayTitle || sessionList.byId[sessionId]?.title || t('task.untitled'),
                }),
              })),
          ),
        ),
      ) : null
      return h('div', { className: 'wc-calendar' },
        h('div', { className: 'wc-calendar-head' },
          h('div', null,
            h('div', { className: 'wc-calendar-title' }, t('calendar.title')),
            h('div', { className: 'wc-calendar-sub' }, t('calendar.subtitle')),
          ),
          h('div', { className: 'wc-calendar-controls' },
            h('div', { className: 'wc-calendar-filter', role: 'group', 'aria-label': t('calendar.filter.label') },
              ['unarchived', 'archived', 'all'].map(value => h('button', {
                key: value, type: 'button',
                className: `wc-filter-btn ${filter === value ? 'wc-filter-btn-active' : ''}`,
                onClick: () => setFilter(value),
              }, t(`calendar.filter.${value}`))),
            ),
            h(IconButton, { label: t('calendar.prev'), onClick: () => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1)) }, h(ChevronIcon, { size: 16, direction: 'left' })),
            h('div', { className: 'wc-calendar-month' }, monthLabel),
            h(IconButton, { label: t('calendar.next'), onClick: () => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1)) }, h(ChevronIcon, { size: 16, direction: 'right' })),
            h(TextButton, { tone: 'default', onClick: () => setMonth(new Date(now.getFullYear(), now.getMonth(), 1)) }, t('calendar.today')),
            h(TextButton, { tone: 'default', onClick: () => { void refresh(); notify(t('toast.refreshed')) } }, h(RefreshIcon, { size: 14 }), t('calendar.refresh')),
          ),
        ),
        h('div', { className: 'wc-calendar-legend' },
          h('span', { className: 'wc-legend-note' }, t('calendar.legend.managed')),
          calendar.data?.config?.workRoot ? h('span', { className: 'wc-legend-note' }, `workRoot: ${calendar.data.config.workRoot}`) : null,
          calendar.data?.config?.githubConfigured ? h('span', { className: 'wc-legend-note' }, t('calendar.githubConfigured')) : h('span', { className: 'wc-legend-note' }, t('calendar.githubTokenMissing')),
        ),
        calendar.status === 'loading' ? h('div', { className: 'wc-banner' }, t('calendar.loading')) : null,
        calendar.error ? h('div', { className: 'wc-banner wc-banner-error' },
          `${t('calendar.error', { message: calendar.error })} `,
          h('button', { type: 'button', className: 'wc-link', onClick: () => { void refresh() } }, t('calendar.retry')),
        ) : null,
        h('div', { className: 'wc-calendar-scroll' },
          h('div', { className: 'wc-month-grid' },
            h('div', { className: 'wc-month-weekdays' },
              dayNames.map((name, index) => h('div', { key: index, className: 'wc-month-weekday' }, name)),
            ),
            weeks.map((week, weekIndex) => h('div', { key: weekIndex, className: 'wc-month-week' },
              week.map((day, dayIndex) => {
                if (day === null) return h('div', { key: dayIndex, className: 'wc-month-day wc-month-day-empty' })
                const items = dayWorkspaces(day)
                const weekend = day.getDay() === 0 || day.getDay() === 6
                const today = sameDay(day, now)
                return h('div', { key: dayIndex, className: `wc-month-day ${weekend ? 'wc-month-day-weekend' : ''} ${today ? 'wc-month-day-today' : ''}` },
                  h('div', { className: 'wc-month-day-head' },
                    h('span', { className: 'wc-month-day-number' }, String(day.getDate())),
                  ),
                  h('div', { className: 'wc-month-day-items' },
                    items.slice(0, 6).map(workspace => {
                      const host = hostById.get(workspace.workspaceId)
                      const archived = host.archivedAt !== undefined && host.archivedAt !== null
                      const colorIndex = Number.isInteger(host.color) ? host.color : 0
                      const hue = (colorIndex * 137.508) % 360
                      const saturation = 55 + (colorIndex % 5) * 8
                      const lightness = 45 + (Math.floor(colorIndex / 5) % 5) * 6
                      const ageDays = Math.max(0, Math.floor((now.getTime() - new Date(host.createdAt).getTime()) / 86_400_000))
                      return h('button', {
                        key: workspace.workspaceId,
                        type: 'button',
                        className: `wc-cal-chip ${archived ? 'wc-cal-chip-archived' : ''}`,
                        title: workspace.title,
                        style: { background: `hsl(${hue} ${saturation}% ${lightness}% / 0.12)` },
                        onClick: () => selectionStore.set({ workspaceId: workspace.workspaceId }),
                      },
                        h('span', { className: 'wc-cal-dot', style: { background: `hsl(${hue} ${saturation}% ${lightness}%)` } }),
                        h('span', { className: 'wc-cal-chip-title' }, workspace.title),
                        h('span', { className: 'wc-cal-chip-count' }, archived
                          ? String(host.tasks?.length ?? workspace.sessionIds.length)
                          : t('calendar.createdDaysAgo', { n: ageDays })),
                      )
                    }),
                    items.length > 6 ? h('div', { className: 'wc-cal-more' }, `+${items.length - 6}`) : null,
                  ),
                )
              }),
            )),
            filtered.length === 0 ? h('div', { className: 'wc-timeline-empty' }, t('calendar.noWorkspaces')) : null,
          ),
        ),
        drawer,
        h(TaskDeleteDialog, {
          t,
          open: deleteTarget !== null,
          sessionId: deleteTarget?.sessionId,
          title: deleteTarget?.title,
          taskDeleteInfo,
          deleteTask,
          onClose: () => setDeleteTarget(null),
          onDeleted: result => {
            setDeleteTarget(null)
            const pending = []
            if (result?.remotePending) pending.push(t('toast.remoteCleanupPending'))
            if (result?.sessionDeletePending) pending.push(t('toast.sessionDeletePending'))
            if (pending.length > 0) notify(t('toast.taskDeletePartial', { message: pending.join(' / ') }), 'error')
            else notify(t('toast.taskDeleted'))
            void refresh()
          },
        }),
        h(Toast, { t }),
        h(VscodeMissing, { t }),
      )
    }

    /* ------------------------------------------------------------------ */
    /* GIT map panel                                                      */
    /* ------------------------------------------------------------------ */

    function GitMapPanel(props) {
      try {
        return GitMapPanelInner(props)
      } catch (error) {
        reportClientDiagnostic(`gitmap-render-error: ${String(error?.stack ?? error)}`)
        return h('div', { className: 'wc-gitmap' },
          h('div', { className: 'wc-banner wc-banner-error' }, String(error?.message ?? error)),
        )
      }
    }

    function GitMapPanelInner(props) {
      const { t, useWorkspaces, useSessions, openVscode, startSession, pickDirectory, createWorkspace, syncStart, cancelBackgroundTask } = props
      const [state, setState] = React.useState(() => gitmapSnapshotCache.data === null
        ? { status: 'loading', data: null, error: null }
        : { status: 'ready', data: gitmapSnapshotCache.data, error: null })
      const [filter, setFilter] = React.useState('managed')
      const [query, setQuery] = React.useState('')
      const [repoQuery, setRepoQuery] = React.useState('')
      const [repoResults, setRepoResults] = React.useState({ status: 'idle', items: [], error: null })
      const [activeCard, setActiveCard] = React.useState(null)
      const repoFilter = activeCard === 'orphanRepos' ? 'orphan' : null
      const [repoMenu, setRepoMenu] = React.useState(null)
      const [workspaceMenu, setWorkspaceMenu] = React.useState(null)
      const [busy, setBusy] = React.useState(null)
      const [linkTarget, setLinkTarget] = React.useState(null)
      const [linkRepos, setLinkRepos] = React.useState({ loading: false, items: [], error: null })
      const [repoLink, setRepoLink] = React.useState(null)
      const [repoLinkWorkspace, setRepoLinkWorkspace] = React.useState(null)
      const [flow, setFlow] = React.useState({ open: false, presetRepo: null })
      const [confirm, setConfirm] = React.useState(null)
      const [expandedWorkspace, setExpandedWorkspace] = React.useState(null)
      const [syncPending, setSyncPending] = React.useState({})
      const pluginState = useStore(stateStore)
      const backgroundById = React.useMemo(() => {
        const map = new Map()
        for (const item of pluginState.data?.workspaces ?? []) map.set(item.workspaceId, item.background ?? [])
        return map
      }, [pluginState.data])

      const load = React.useCallback(async (refresh = false) => {
        setState(current => ({ status: current.data === null ? 'loading' : 'ready', data: current.data, error: null }))
        try {
          const data = await api('gitmap', refresh ? { refresh: 1 } : {})
          gitmapSnapshotCache.data = data
          setState({ status: 'ready', data, error: null })
        } catch (error) {
          setState(current => ({ status: current.data === null ? 'error' : 'ready', data: current.data, error: error instanceof Error ? error.message : String(error) }))
        }
      }, [])

      React.useEffect(() => {
        void load()
        const timer = setInterval(() => { void load() }, 60_000)
        return () => clearInterval(timer)
      }, [load])

      React.useEffect(() => {
        const value = repoQuery.trim()
        if (value === '') {
          setRepoResults({ status: 'idle', items: [], error: null })
          return undefined
        }
        let cancelled = false
        const timer = setTimeout(() => {
          setRepoResults(current => ({ status: 'loading', items: current.items, error: null }))
          void api('search', { q: value }).then(result => {
            if (cancelled) return
            setRepoResults({ status: 'ready', items: result?.repos ?? [], error: result?.error ?? null })
          }).catch(error => {
            if (cancelled) return
            setRepoResults({ status: 'ready', items: [], error: error instanceof Error ? error.message : String(error) })
          })
        }, 450)
        return () => { cancelled = true; clearTimeout(timer) }
      }, [repoQuery])

      React.useEffect(() => {
        if (repoFilter === null) return undefined
        let cancelled = false
        setRepoResults({ status: 'loading', items: [], error: null })
        void api('repos').then(result => {
          if (cancelled) return
          const byFullName = new Map()
          for (const workspace of state.data?.workspaces ?? []) {
            if (typeof workspace.repoFullName === 'string' && workspace.repoFullName !== '') byFullName.set(workspace.repoFullName, workspace)
          }
          const filtered = (result?.repos ?? []).map(repo => {
            const linked = byFullName.get(repo.fullName)
            return { ...repo, workspaceId: linked?.workspaceId ?? null, workspaceTitle: linked?.title ?? null, orphan: linked === undefined }
          }).filter(repo => repoFilter === 'plugin'
            ? repo.createdByPlugin === true
            : repo.orphan && (repo.createdByPlugin || repo.markerOrigin !== null))
          setRepoResults({ status: 'ready', items: filtered, error: result?.error ?? null })
        }).catch(error => {
          if (cancelled) return
          setRepoResults({ status: 'ready', items: [], error: error instanceof Error ? error.message : String(error) })
        })
        return () => { cancelled = true }
      }, [repoFilter])

      const prepareIntent = input => api('prepare', {
        path: input.path,
        mode: input.mode,
        create: input.create ? '1' : undefined,
        localOnly: input.localOnly ? '1' : undefined,
        repoUrl: input.repoUrl,
        repoFullName: input.repoFullName,
        repoName: input.repoName,
        origin: input.origin,
      })

      const promote = async (workspaceId, intent) => {
        setBusy(`promote:${workspaceId}`)
        try {
          await api('promote', {
            workspaceId,
            create: intent.create ? '1' : undefined,
            localOnly: intent.localOnly ? '1' : undefined,
            repoUrl: intent.repoUrl,
            repoFullName: intent.repoFullName,
            repoName: intent.repoName,
            origin: intent.origin,
          })
          notify(t('toast.promoted'))
          await load(true)
        } catch (error) {
          showError(error, `${t('toast.promoteFailed')}: `)
        } finally {
          setBusy(null)
        }
      }

      const demote = async workspaceId => {
        setBusy(`demote:${workspaceId}`)
        try {
          const result = await api('demote', { workspaceId })
          if (result?.deleteError) notify(t('toast.repoDeleteFailed', { message: result.deleteError }), 'error')
          else notify(t('toast.demoted'))
          setConfirm(null)
          await load(true)
        } catch (error) {
          showError(error, `${t('toast.demoteFailed')}: `)
        } finally {
          setBusy(null)
        }
      }

      const link = async (workspaceId, repo) => {
        setBusy(`link:${workspaceId}`)
        try {
          await api('link', {
            workspaceId,
            repoUrl: repo.cloneUrl ?? repo.url,
            repoFullName: repo.fullName ?? '',
            repoName: repo.name ?? '',
            origin: repo.createdByPlugin === true ? 'created' : 'adopted',
          })
          notify(t('toast.linked'))
          setLinkTarget(null)
          setRepoLink(null)
          setRepoLinkWorkspace(null)
          await load(true)
        } catch (error) {
          showError(error, `${t('toast.linkFailed')}: `)
        } finally {
          setBusy(null)
        }
      }

      const sync = async workspaceId => {
        setSyncPending(current => ({ ...current, [workspaceId]: true }))
        window.setTimeout(() => {
          setSyncPending(current => {
            const next = { ...current }
            delete next[workspaceId]
            return next
          })
        }, 6_000)
        try {
          const result = await syncStart(workspaceId)
          notify(result?.alreadyRunning ? t('toast.syncAlreadyRunning') : t('toast.syncStarted'))
          await load(true)
        } catch (error) {
          setSyncPending(current => {
            const next = { ...current }
            delete next[workspaceId]
            return next
          })
          showError(error, `${t('toast.syncFailed')}: `)
        }
      }

      const openLink = workspace => {
        setLinkTarget(workspace)
        setLinkRepos({ loading: true, items: [], error: null })
        void api('repos').then(result => {
          setLinkRepos({ loading: false, items: result?.repos ?? [], error: result?.error ?? null })
        }).catch(error => {
          setLinkRepos({ loading: false, items: [], error: error instanceof Error ? error.message : String(error) })
        })
      }

      const data = state.data
      const workspaces = data?.workspaces ?? []
      const summary = data?.summary ?? {}
      const normalizedQuery = query.trim().toLowerCase()
      const workspaceMatches = item => {
        if (normalizedQuery === '') return true
        return `${item.title} ${item.path} ${item.repoFullName ?? ''}`.toLowerCase().includes(normalizedQuery)
      }
      const filteredWorkspaces = workspaces.filter(item => {
        if (!workspaceMatches(item)) return false
        const status = cloudStatusOf(item)
        if (filter === 'all') return true
        if (filter === 'managed') return item.managed === true
        if (filter === 'plugin') return item.createdByPlugin === true || item.markerOrigin === 'created'
        return status === filter
      })
      const linkCandidates = workspaces.filter(item => item.hasGit !== true || item.remoteUrl === null || item.remoteUrl === undefined)

      const selectCard = value => {
        if (activeCard === value) {
          setActiveCard(null)
          setRepoMenu(null)
          setWorkspaceMenu(null)
          if (value === 'orphanRepos') {
            setRepoQuery('')
            setRepoResults({ status: 'idle', items: [], error: null })
          } else {
            setFilter('managed')
          }
          return
        }
        setActiveCard(value)
        setRepoMenu(null)
        setWorkspaceMenu(null)
        setRepoQuery('')
        if (value === 'github' || value === 'gitlab' || value === 'local' || value === 'none') {
          setFilter(value)
          setRepoResults({ status: 'idle', items: [], error: null })
        } else if (value === 'pluginRepos') {
          setFilter('plugin')
          setRepoResults({ status: 'idle', items: [], error: null })
        } else if (value === 'orphanRepos') {
          setFilter('managed')
          setRepoResults({ status: 'loading', items: [], error: null })
        }
      }

      const summaryCard = (key, value, tone, tip, onClick, active) => h(FixedHint, {
        key,
        tip,
        className: `wc-gitmap-card wc-gitmap-card-${tone}`,
        label: t(`gitmap.summary.${key}`),
        onClick,
        active,
      },
        h('div', { className: 'wc-gitmap-card-value' }, String(value ?? 0)),
        h('div', { className: 'wc-gitmap-card-label' }, t(`gitmap.summary.${key}`)),
      )

      const backgroundLabel = task => task.kind === 'sync'
        ? t('gitmap.background.sync')
        : task.kind === 'remote-cleanup'
          ? t('gitmap.background.remoteCleanup')
          : t('gitmap.background.sessionCleanup')

      const backgroundStatus = task => t(`gitmap.background.${task.status}`)

      const cancelBackground = task => {
        void cancelBackgroundTask(task.id).then(() => {
          notify(t('toast.backgroundCancelled'))
          setSyncPending(current => {
            const next = { ...current }
            delete next[task.workspaceId]
            return next
          })
          void load(true)
        }).catch(error => showError(error, `${t('toast.backgroundCancelFailed')}: `))
      }

      const backgroundTaskRow = task => {
        const total = task.progress?.total ?? 0
        const done = task.progress?.done ?? 0
        const percent = total > 0 ? Math.round((done / total) * 100) : 0
        const cancelable = task.cancelable === true && (task.status === 'queued' || task.status === 'running')
        return h('div', { key: task.id, className: 'wc-gitmap-sub-row' },
          h('div', { className: 'wc-gitmap-sub-main' },
            h('div', { className: 'wc-gitmap-sub-title' },
              backgroundLabel(task),
              h('span', { className: `wc-badge ${task.status === 'failed' ? 'wc-badge-error' : task.status === 'done' ? 'wc-badge-cloud' : 'wc-badge-archived'}` }, backgroundStatus(task)),
            ),
            task.detail?.branch ? h('div', { className: 'wc-gitmap-sub-detail' }, t('gitmap.background.branch', { branch: task.detail.branch })) : null,
            task.detail?.sessionId ? h('div', { className: 'wc-gitmap-sub-detail' }, t('gitmap.background.session', { id: task.detail.sessionId })) : null,
            task.kind === 'sync' ? h('div', { className: 'wc-progress' },
              h('div', { className: 'wc-progress-fill', style: { width: `${percent}%` } }),
            ) : null,
            task.kind === 'sync' ? h('div', { className: 'wc-modal-note' }, t('gitmap.background.progress', { done, total })) : null,
            task.nextRetryAt ? h('div', { className: 'wc-modal-note' }, t('gitmap.background.nextRetry', { time: formatDateTime(task.nextRetryAt) })) : null,
            task.error ? h('div', { className: 'wc-error' }, task.error) : null,
          ),
          cancelable ? h(TextButton, {
            tone: 'default',
            onClick: event => { event.stopPropagation(); cancelBackground(task) },
          }, t('gitmap.background.cancel')) : null,
        )
      }

      const backgroundPanel = item => {
        const tasks = backgroundById.get(item.workspaceId) ?? []
        return h('div', { className: 'wc-gitmap-background', onClick: event => event.stopPropagation() },
          h('div', { className: 'wc-gitmap-sub-head' },
            t('gitmap.background.title'),
            h('span', { className: 'wc-gitmap-sub-count' }, String(tasks.length)),
          ),
          tasks.length === 0
            ? h('div', { className: 'wc-gitmap-sub-empty' }, t('gitmap.background.empty'))
            : tasks.map(backgroundTaskRow),
        )
      }

      const workspaceRow = item => {
        const status = cloudStatusOf(item)
        const managed = item.managed === true
        const workspaceBusy = typeof busy === 'string' && busy.endsWith(`:${item.workspaceId}`)
        const background = backgroundById.get(item.workspaceId) ?? []
        const backgroundActive = background.some(task => task.status === 'queued' || task.status === 'running')
        const syncing = backgroundActive || syncPending[item.workspaceId] === true
        const expanded = expandedWorkspace === item.workspaceId
        const repoUrl = item.webUrl ?? (item.repoFullName && item.remoteHost === 'github'
          ? `https://github.com/${item.repoFullName}`
          : item.remoteUrl)
        return h(React.Fragment, { key: item.workspaceId },
          h('div', {
            className: `wc-gitmap-row ${syncing ? 'wc-gitmap-row-busy' : ''} ${expanded ? 'wc-gitmap-row-expanded' : ''}`,
            role: 'button',
            tabIndex: 0,
            'aria-expanded': expanded,
            onClick: () => setExpandedWorkspace(current => current === item.workspaceId ? null : item.workspaceId),
            onKeyDown: event => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              setExpandedWorkspace(current => current === item.workspaceId ? null : item.workspaceId)
            },
          },
          h('div', { className: 'wc-gitmap-row-main' },
            h('div', { className: 'wc-gitmap-row-title' },
              item.title,
              managed ? h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.workspace.managed')) : h('span', { className: 'wc-badge wc-badge-regular' }, t('gitmap.workspace.regular')),
              h('span', { className: `wc-cloud-status wc-cloud-status-${status}` }, cloudStatusLabel(t, status)),
            ),
            h('div', { className: 'wc-gitmap-row-sub' }, item.path),
            h('div', { className: 'wc-gitmap-row-meta' },
              item.repoFullName ? h('span', { className: 'wc-gitmap-repo' }, item.repoFullName) : null,
              item.remoteHost === 'gitlab' ? h('span', { className: 'wc-badge wc-badge-gitlab' }, 'GitLab') : null,
              h('span', null, t('gitmap.workspace.tasks', { n: item.taskCount ?? 0 })),
              item.gitError ? h('span', { className: 'wc-error' }, item.gitError) : null,
            ),
          ),
          h('div', { className: 'wc-gitmap-row-actions' },
            h('span', { className: 'wc-gitmap-expand', 'aria-hidden': true }, expanded ? '▾' : '▸'),
            h(IconButton, {
              label: t('gitmap.workspace.menu'),
              disabled: workspaceBusy,
              onClick: event => {
                event.stopPropagation()
                setRepoMenu(null)
                setWorkspaceMenu(workspaceMenu === item.workspaceId ? null : item.workspaceId)
              },
            }, workspaceBusy ? h(Spinner, { size: 14 }) : h(MoreIcon, { size: 15 })),
            workspaceMenu === item.workspaceId ? h(React.Fragment, null,
              h('div', { className: 'wc-menu-backdrop', onClick: event => { event.stopPropagation(); setWorkspaceMenu(null) } }),
              h('div', { className: 'wc-menu', role: 'menu', onClick: event => event.stopPropagation() },
                managed
                  ? h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    disabled: workspaceBusy,
                    onClick: () => { setWorkspaceMenu(null); void sync(item.workspaceId) },
                  }, h(SyncIcon, { size: 14 }), t('gitmap.workspace.sync'))
                  : h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    disabled: workspaceBusy,
                    onClick: () => {
                      setWorkspaceMenu(null)
                      if (item.remoteUrl) void promote(item.workspaceId, { create: false, origin: 'adopted', repoUrl: item.remoteUrl })
                      else if (data?.config?.githubConfigured) void promote(item.workspaceId, { create: true, origin: 'created' })
                      else void promote(item.workspaceId, { create: false, localOnly: true, origin: 'adopted' })
                    },
                  }, h(CloudIcon, { size: 14 }), t('gitmap.workspace.promote')),
                managed
                  ? h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    disabled: workspaceBusy,
                    onClick: () => { setWorkspaceMenu(null); setConfirm({ workspaceId: item.workspaceId, title: item.title }) },
                  }, h(CloudIcon, { size: 14 }), t('gitmap.workspace.demote'))
                  : null,
                item.hasGit !== true || !item.remoteUrl
                  ? h('button', {
                    type: 'button',
                    className: 'wc-menu-item',
                    title: t('gitmap.repo.linkTip'),
                    disabled: workspaceBusy,
                    onClick: () => { setWorkspaceMenu(null); openLink(item) },
                  }, h(LinkIcon, { size: 14 }), t('gitmap.workspace.link'))
                  : null,
                repoUrl ? h('button', {
                  type: 'button',
                  className: 'wc-menu-item',
                  disabled: workspaceBusy,
                  onClick: () => { setWorkspaceMenu(null); window.open(repoUrl, '_blank', 'noopener,noreferrer') },
                }, h(ExternalIcon, { size: 14 }), t('gitmap.workspace.openRepo')) : null,
                h('button', {
                  type: 'button',
                  className: 'wc-menu-item',
                  disabled: workspaceBusy,
                  onClick: () => {
                    setWorkspaceMenu(null)
                    void openVscode({ workspaceId: item.workspaceId }).then(() => notify(t('toast.vscodeOpened'))).catch(error => {
                      if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message })
                      else showError(error, `${t('toast.vscodeFailed')}: `)
                    })
                  },
                }, h(VscodeIcon, { size: 14 }), t('gitmap.openVscode')),
              ),
            ) : null,
          ),
        ),
          expanded ? backgroundPanel(item) : null,
        )
      }

      const repoRow = repo => h('div', { key: repo.fullName, className: 'wc-gitmap-row' },
        h('div', { className: 'wc-gitmap-row-main' },
          h('div', { className: 'wc-gitmap-row-title' },
            repo.fullName,
            repo.private ? h('span', { className: 'wc-badge wc-badge-archived' }, t('gitmap.repo.private')) : null,
            repo.createdByPlugin
              ? h(Hint, { text: t('gitmap.repo.pluginTip') }, h('span', { className: 'wc-badge wc-badge-cloud' }, t('gitmap.repo.plugin')))
              : null,
            repo.markerOrigin === 'adopted' ? h('span', { className: 'wc-badge wc-badge-regular' }, t('gitmap.repo.adopted')) : null,
          ),
          h('div', { className: 'wc-gitmap-row-sub' },
            repo.workspaceTitle
              ? t('gitmap.repo.linked', { name: repo.workspaceTitle })
              : h(Hint, { text: t('gitmap.repo.orphanTip') }, h('span', { className: 'wc-gitmap-orphan' }, t('gitmap.repo.orphan'))),
            repo.previousWorkspaceTitle && !repo.workspaceTitle ? ` · ${t('gitmap.repo.previous', { name: repo.previousWorkspaceTitle })}` : '',
          ),
          h('div', { className: 'wc-gitmap-row-meta' },
            repo.updatedAt ? h('span', null, t('gitmap.repo.updated', { time: formatDateTime(repo.updatedAt) })) : null,
          ),
        ),
        h('div', { className: 'wc-gitmap-row-actions' },
          h(IconButton, {
            label: t('gitmap.repo.menu'),
            onClick: event => {
              event.stopPropagation()
              setWorkspaceMenu(null)
              setRepoMenu(repoMenu?.fullName === repo.fullName ? null : repo)
            },
          }, h(MoreIcon, { size: 15 })),
          repoMenu?.fullName === repo.fullName ? h(React.Fragment, null,
            h('div', { className: 'wc-menu-backdrop', onClick: () => setRepoMenu(null) }),
            h('div', { className: 'wc-menu', role: 'menu', onClick: event => event.stopPropagation() },
              h('button', {
                type: 'button',
                className: 'wc-menu-item',
                onClick: () => { setRepoMenu(null); window.open(repo.htmlUrl, '_blank', 'noopener,noreferrer') },
              }, h(ExternalIcon, { size: 14 }), t('gitmap.repo.open')),
              repo.orphan
                ? h('button', {
                  type: 'button',
                  className: 'wc-menu-item',
                  title: t('gitmap.repo.linkTip'),
                  onClick: () => { setRepoMenu(null); setRepoLink(repo) },
                }, h(LinkIcon, { size: 14 }), t('gitmap.repo.link'))
                : null,
              repo.orphan
                ? h('button', {
                  type: 'button',
                  className: 'wc-menu-item',
                  title: t('gitmap.repo.recoverTip'),
                  onClick: () => { setRepoMenu(null); setFlow({ open: true, presetRepo: repo }) },
                }, h(RecoverIcon, { size: 14 }), t('gitmap.repo.recover'))
                : null,
            ),
          ) : null,
        ),
      )

      const initialLoading = state.status === 'loading' && state.data === null
      return h('div', { className: 'wc-gitmap' },
        h('div', { className: 'wc-gitmap-head' },
          h('div', null,
            h('div', { className: 'wc-gitmap-title' }, t('gitmap.title')),
            h('div', { className: 'wc-gitmap-sub' }, t('gitmap.subtitle')),
          ),
          h('div', { className: 'wc-gitmap-controls' },
            h(TextButton, { tone: 'default', onClick: () => { void load(true); notify(t('toast.gitmapRefreshed')) } }, h(RefreshIcon, { size: 14 }), t('gitmap.refresh')),
            h(TextButton, { tone: 'primary', onClick: () => setFlow({ open: true, presetRepo: null }) }, h(PlusIcon, { size: 14 }), t('gitmap.addCloud')),
          ),
        ),
        initialLoading
          ? h('div', { className: 'wc-gitmap-loading', role: 'status', 'aria-live': 'polite' },
            h(Spinner, { size: 24 }),
            h('div', { className: 'wc-gitmap-loading-title' }, t('gitmap.loading')),
            h('div', { className: 'wc-gitmap-loading-hint' }, t('gitmap.loadingHint')),
          )
          : h(React.Fragment, null,
        state.error ? h('div', { className: 'wc-banner wc-banner-error' },
          `${t('gitmap.error', { message: state.error })} `,
          h('button', { type: 'button', className: 'wc-link', onClick: () => { void load(true) } }, t('gitmap.retry')),
        ) : null,
        h('div', { className: 'wc-gitmap-summary' },
          summaryCard('github', summary.githubCloud, 'github', undefined, () => selectCard('github'), activeCard === 'github'),
          summaryCard('gitlab', summary.gitlabCloud, 'gitlab', undefined, () => selectCard('gitlab'), activeCard === 'gitlab'),
          summaryCard('local', summary.localGit, 'local', undefined, () => selectCard('local'), activeCard === 'local'),
          summaryCard('none', summary.noGit, 'none', undefined, () => selectCard('none'), activeCard === 'none'),
          summaryCard('pluginRepos', summary.pluginRepos, 'plugin', t('gitmap.summary.pluginReposTip'), () => selectCard('pluginRepos'), activeCard === 'pluginRepos'),
          summaryCard('orphanRepos', summary.orphanRepos, 'orphan', t('gitmap.summary.orphanReposTip'), () => selectCard('orphanRepos'), activeCard === 'orphanRepos'),
        ),
        h('div', { className: 'wc-gitmap-toolbar' },
          h('div', { className: 'wc-calendar-filter', role: 'group', 'aria-label': t('gitmap.filter.label') },
            ['managed', 'github', 'gitlab', 'local', 'none', 'all'].map(value => h('button', {
              key: value, type: 'button',
              className: `wc-filter-btn ${filter === value ? 'wc-filter-btn-active' : ''}`,
              onClick: () => {
                setFilter(value)
                setActiveCard(null)
                setRepoQuery('')
                setRepoResults({ status: 'idle', items: [], error: null })
                setRepoMenu(null)
                setWorkspaceMenu(null)
              },
            }, t(`gitmap.filter.${value}`))),
          ),
          h('input', {
            className: 'wc-search wc-gitmap-search',
            type: 'search',
            value: query,
            placeholder: t('browser.search'),
            onChange: event => setQuery(event.target.value),
          }),
        ),
        data?.reposError ? h('div', { className: 'wc-banner' }, data.reposError === 'GitHub token is not configured' ? t('gitmap.repo.noToken') : t('gitmap.repo.catalogError', { message: data.reposError })) : null,
        h('div', { className: 'wc-gitmap-scroll' },
          activeCard === 'orphanRepos' ? null : h('div', { className: 'wc-gitmap-section' },
            h('div', { className: 'wc-gitmap-section-title' }, t('gitmap.tab.workspaces')),
            filteredWorkspaces.length === 0
              ? h('div', { className: 'wc-timeline-empty' }, t('gitmap.noWorkspaces'))
              : filteredWorkspaces.map(workspaceRow),
          ),
          h('div', { className: 'wc-gitmap-section' },
            h('div', { className: 'wc-gitmap-section-title' }, t('gitmap.tab.search')),
            h('div', { className: 'wc-gitmap-searchbar' },
              h('input', {
                className: 'wc-search wc-gitmap-repo-search',
                type: 'search',
                value: repoQuery,
                placeholder: t('gitmap.repo.searchPlaceholder'),
                disabled: data?.config?.githubConfigured !== true,
                onChange: event => {
                  setRepoQuery(event.target.value)
                  setActiveCard(null)
                  setRepoMenu(null)
                  setWorkspaceMenu(null)
                },
              }),
              repoResults.status === 'loading'
                ? h('span', { className: 'wc-gitmap-search-status' }, h(Spinner, { size: 14 }), t('gitmap.repo.searchLoading'))
                : null,
            ),
            repoFilter !== null
              ? h('div', { className: 'wc-gitmap-filter-note' },
                h('span', null, t('gitmap.repo.filterOrphan')),
                h('button', { type: 'button', className: 'wc-link', onClick: () => selectCard('orphanRepos') }, t('gitmap.repo.filterClear')),
              )
              : null,
            data?.config?.githubConfigured !== true
              ? h('div', { className: 'wc-gitmap-hint' }, t('gitmap.repo.noToken'))
              : repoResults.status === 'idle'
                ? h('div', { className: 'wc-gitmap-hint' }, t('gitmap.repo.searchHint'))
                : null,
            repoResults.error
              ? h('div', { className: 'wc-banner wc-banner-error' }, t('gitmap.repo.searchError', { message: repoResults.error }))
              : null,
            repoResults.status === 'ready' && repoResults.error === null && repoResults.items.length === 0
              ? h('div', { className: 'wc-gitmap-hint' }, t('gitmap.repo.searchEmpty'))
              : null,
            repoResults.items.length > 0
              ? h('div', { className: 'wc-gitmap-results' }, repoResults.items.map(repoRow))
              : null,
          ),
        ),
          ),
        h(Modal, {
          open: confirm !== null,
          title: t('modal.demoteWorkspace'),
          description: t('modal.demoteDesc', { name: confirm?.title ?? '' }),
          onClose: () => setConfirm(null),
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => setConfirm(null) }, t('modal.cancel')),
            h(TextButton, { tone: 'danger', disabled: busy === `demote:${confirm?.workspaceId}`, onClick: () => { void demote(confirm.workspaceId) } },
              busy === `demote:${confirm?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
              busy === `demote:${confirm?.workspaceId}` ? t('gitmap.workspace.demoting') : t('modal.confirm')),
          ),
        }),
        h(Modal, {
          open: repoLink !== null,
          title: t('gitmap.link.title'),
          description: t('gitmap.link.desc', { repo: repoLink?.fullName ?? '' }),
          onClose: () => { setRepoLink(null); setRepoLinkWorkspace(null) },
          footer: h(React.Fragment, null,
            h(TextButton, { onClick: () => { setRepoLink(null); setRepoLinkWorkspace(null) } }, t('modal.cancel')),
            h(TextButton, {
              tone: 'primary',
              disabled: repoLinkWorkspace === null || busy === `link:${repoLinkWorkspace?.workspaceId}`,
              onClick: () => { if (repoLinkWorkspace !== null) void link(repoLinkWorkspace.workspaceId, repoLink) },
            }, busy === `link:${repoLinkWorkspace?.workspaceId}` ? h(Spinner, { size: 12 }) : null,
              busy === `link:${repoLinkWorkspace?.workspaceId}` ? t('modal.linkRepoBusy') : t('gitmap.link.confirm')),
          ),
        }, linkCandidates.length === 0
          ? h('div', { className: 'wc-flow-note' }, t('gitmap.link.empty'))
          : h('div', { className: 'wc-flow-repos' },
            linkCandidates.map(item => h('button', {
              key: item.workspaceId,
              type: 'button',
              className: `wc-flow-repo ${repoLinkWorkspace?.workspaceId === item.workspaceId ? 'wc-flow-repo-active' : ''}`,
              onClick: () => setRepoLinkWorkspace(item),
            },
              h('span', { className: 'wc-flow-repo-name' }, item.title),
              h('span', { className: 'wc-flow-repo-path' }, item.path),
            )),
          )),
        h(LinkRepoModal, {
          t,
          open: linkTarget !== null,
          workspace: linkTarget,
          repos: linkRepos.items,
          loading: linkRepos.loading,
          error: linkRepos.error,
          busy: linkTarget !== null && busy === `link:${linkTarget.workspaceId}`,
          onConfirm: repo => { if (linkTarget !== null) void link(linkTarget.workspaceId, repo) },
          onClose: () => setLinkTarget(null),
        }),
        h(CloudDirectoryFlow, {
          t,
          open: flow.open,
          busy: false,
          standalone: true,
          presetRepo: flow.presetRepo,
          onPicked: () => {},
          onCancel: () => setFlow({ open: false, presetRepo: null }),
          onError: message => notify(message, 'error'),
          pickDirectory,
          inspectPath: input => api('inspect', { path: input.path }),
          prepareIntent,
          cloudRepos: () => api('repos'),
          createWorkspace,
          promoteWorkspace: (workspaceId, intent) => api('promote', {
            workspaceId,
            create: intent.create ? '1' : undefined,
            localOnly: intent.localOnly ? '1' : undefined,
            repoUrl: intent.repoUrl,
            repoFullName: intent.repoFullName,
            repoName: intent.repoName,
            origin: intent.origin,
          }),
          onCreated: workspace => {
            void load(true)
            if (workspace?.workspaceId !== undefined && startSession !== undefined) startSession(workspace.workspaceId)
          },
          onClose: () => setFlow({ open: false, presetRepo: null }),
        }),
        h(Toast, { t }),
        h(VscodeMissing, { t }),
      )
    }

    /* ------------------------------------------------------------------ */
    /* Plugin configuration form                                          */
    /* ------------------------------------------------------------------ */

    function ConfigForm(props) {
      const { t, loadConfig, saveConfig, view } = props
      const [state, setState] = React.useState({ status: 'loading', values: null, error: null, saving: false, saved: false })
      const [tokenDraft, setTokenDraft] = React.useState('')
      const [clearToken, setClearToken] = React.useState(false)
      const fileRef = React.useRef(null)
      React.useEffect(() => {
        let cancelled = false
        void loadConfig()
          .then(config => {
            if (!cancelled) setState({ status: 'ready', values: config, error: null, saving: false, saved: false })
          })
          .catch(error => {
            if (!cancelled) setState({ status: 'error', values: null, error: error instanceof Error ? error.message : String(error), saving: false, saved: false })
          })
        return () => { cancelled = true }
      }, [])
      const values = state.values
      if (view === 'summary') {
        return h('span', { className: 'wc-config-summary' },
          values === null
            ? t('config.loading')
            : `${values.defaultArchiveDays ?? 90} ${t('config.days')} · ${values.workRoot || t('config.defaultRoot')}`)
      }
      if (state.status === 'loading') return h('div', { className: 'wc-config' }, t('config.loading'))
      if (state.status === 'error') return h('div', { className: 'wc-config wc-config-error' }, `${t('config.error')}: ${state.error}`)
      const update = (key, value) => setState(current => ({ ...current, values: { ...current.values, [key]: value }, saved: false }))
      const save = () => {
        setState(current => ({ ...current, saving: true, error: null, saved: false }))
        void saveConfig({ ...values, githubToken: tokenDraft, clearGithubToken: clearToken }).then(next => {
          setTokenDraft('')
          setClearToken(false)
          setState({ status: 'ready', values: next, error: null, saving: false, saved: true })
        }).catch(error => {
          setState(current => ({ ...current, saving: false, error: error instanceof Error ? error.message : String(error) }))
        })
      }
      const exportConfig = () => {
        void fetch(`${API}/config/export`, { cache: 'no-store' }).then(async response => {
          const data = await response.json()
          if (!response.ok || data?.ok === false) throw new Error(data?.error?.message ?? `HTTP ${response.status}`)
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
          const url = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = url
          link.download = 'workspace-calendar-config.json'
          document.body.appendChild(link)
          link.click()
          link.remove()
          URL.revokeObjectURL(url)
          notify(t('toast.exported'))
        }).catch(error => showError(error, `${t('config.exportFailed')}: `))
      }
      const importFile = event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file === undefined) return
        const reader = new FileReader()
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result ?? '{}'))
            void fetch(`${API}/config/import`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(parsed),
            }).then(async response => {
              const data = await response.json().catch(() => undefined)
              if (!response.ok || data?.ok === false) throw new Error(data?.error?.message ?? `HTTP ${response.status}`)
              setState({ status: 'ready', values: data.config, error: null, saving: false, saved: true })
              notify(t('toast.imported'))
            }).catch(error => showError(error, `${t('config.importFailed')}: `))
          } catch (error) {
            showError(error, `${t('config.importFailed')}: `)
          }
        }
        reader.readAsText(file)
      }
      const textField = (key, label, placeholder, type = 'text') => h('label', { key, className: 'wc-config-row' },
        h('span', { className: 'wc-config-label' }, label),
        h('input', {
          className: 'wc-input',
          type,
          value: values[key] ?? '',
          placeholder,
          onChange: event => update(key, event.target.value),
        }),
      )
      const numberField = (key, label) => h('label', { key, className: 'wc-config-row' },
        h('span', { className: 'wc-config-label' }, label),
        h('input', {
          className: 'wc-input',
          type: 'number',
          min: 1,
          max: 3650,
          value: values[key] ?? 90,
          onChange: event => update(key, event.target.value === '' ? '' : Number(event.target.value)),
        }),
      )
      const checkField = (key, label) => h('label', { key, className: 'wc-config-check' },
        h('input', {
          type: 'checkbox',
          checked: Boolean(values[key]),
          onChange: event => update(key, event.target.checked),
        }),
        h('span', null, label),
      )
      return h('div', { className: 'wc-config' },
        h('div', { className: 'wc-config-title' }, t('config.title')),
        textField('workRoot', t('config.workRoot'), t('config.workRootPlaceholder')),
        textField('proxy', t('config.proxy'), t('config.proxyPlaceholder')),
        textField('githubOwner', t('config.githubOwner'), t('config.githubOwnerPlaceholder')),
        h('label', { className: 'wc-config-row' },
          h('span', { className: 'wc-config-label' }, t('config.githubToken')),
          h('input', {
            className: 'wc-input',
            type: 'password',
            value: tokenDraft,
            placeholder: values.githubTokenSet ? t('config.tokenSet') : t('config.githubTokenPlaceholder'),
            onChange: event => setTokenDraft(event.target.value),
          }),
          h('label', { className: 'wc-config-check' },
            h('input', { type: 'checkbox', checked: clearToken, onChange: event => setClearToken(event.target.checked) }),
            h('span', null, t('config.clearToken')),
          ),
        ),
        checkField('githubPrivate', t('config.githubPrivate')),
        numberField('defaultArchiveDays', t('config.defaultArchiveDays')),
        checkField('autoPush', t('config.autoPush')),
        textField('vscodeCommand', t('config.vscodeCommand'), 'code'),
        h('div', { className: 'wc-config-actions' },
          h(TextButton, { tone: 'primary', disabled: state.saving, onClick: save }, state.saving ? t('config.saving') : t('config.save')),
          h(TextButton, { onClick: exportConfig }, t('config.export')),
          h(TextButton, { onClick: () => fileRef.current?.click() }, t('config.import')),
          h('input', { ref: fileRef, type: 'file', accept: 'application/json,.json', style: { display: 'none' }, onChange: importFile }),
          state.saved ? h('span', { className: 'wc-config-saved' }, t('config.saved')) : null,
        ),
        state.error ? h('div', { className: 'wc-config-error' }, `${t('config.error')}: ${state.error}`) : null,
      )
    }

    /* ------------------------------------------------------------------ */
    /* Slot components                                                    */
    /* ------------------------------------------------------------------ */

    function CalendarPanelIcon({ size = 16 }) {
      return h(CalendarIcon, { size })
    }

    function GitMapPanelIcon({ size = 16 }) {
      return h(GitMapIcon, { size })
    }

    function VscodeRowButton(props) {
      const { sessionId, displayTitle, openVscode, t } = props
      return h(IconButton, {
        label: `${t('task.vscode')}: ${displayTitle ?? sessionId}`,
        onClick: () => {
          void openVscode({ sessionId }).then(() => notify(t('toast.vscodeOpened'))).catch(error => {
            if (error?.code === 'vscode-not-installed') vscodeMissingStore.set({ open: true, message: error.message })
            else showError(error, `${t('toast.vscodeFailed')}: `)
          })
        },
      }, h(VscodeIcon, { size: 15 }))
    }

    /* ------------------------------------------------------------------ */
    /* Styles                                                             */
    /* ------------------------------------------------------------------ */

    const CSS = `
      .wc-browser, .wc-calendar { color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.4; }
      .wc-browser { display: flex; flex-direction: column; height: 100%; min-height: 0; }
      .wc-browser-head { padding: 8px 10px 6px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .wc-browser-head-row { display: flex; align-items: center; gap: 6px; }
      .wc-browser-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .wc-browser-count { font-size: 10px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border-radius: 999px; padding: 0 6px; }
      .wc-spacer { flex: 1; }
      .wc-search { margin-top: 6px; width: 100%; box-sizing: border-box; height: 26px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 0 8px; font-size: 12px; outline: none; }
      .wc-search:focus { border-color: var(--dsw-alias-brand-primary); }
      .wc-browser-tabs { display: flex; gap: 6px; margin-top: 8px; }
      .wc-browser-tab { flex: 1 1 0; height: 28px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: .86; outline: none; transition: background-color .18s ease, color .18s ease, border-color .18s ease, opacity .18s ease; }
      .wc-browser-tab:focus, .wc-browser-tab:focus-visible { outline: none; }
      .wc-browser-tab:hover { opacity: 1; }
      .wc-browser .wc-browser-tabs .wc-browser-tab { background: var(--dsw-alias-bg-layer-2) !important; color: var(--dsw-alias-label-secondary) !important; border-color: var(--dsw-alias-border-l1) !important; }
      .wc-browser .wc-browser-tabs .wc-browser-tab-active { background: var(--dsw-alias-brand-primary) !important; color: var(--dsw-alias-bg-base) !important; border-color: var(--dsw-alias-brand-primary) !important; opacity: 1; font-weight: 600; }
      .wc-browser-scroll { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 4px 0 12px; min-height: 0; }
      .wc-browser-section { margin-bottom: 8px; }
      .wc-browser-section-title { padding: 6px 10px 4px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
      .wc-browser-section-empty { padding: 4px 10px 8px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .wc-workspace { margin: 2px 6px; border-radius: 7px; }
      .wc-workspace-row { display: flex; align-items: center; gap: 4px; min-height: 30px; padding: 2px 4px; border-radius: 6px; cursor: pointer; }
      .wc-workspace-row:hover { background: var(--dsw-alias-bg-layer-2); }
      .wc-workspace-open { background: var(--dsw-alias-bg-layer-1); }
      .wc-workspace-title { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 550; }
      .wc-workspace-created { flex: 0 0 auto; font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .wc-workspace-count { flex: 0 0 auto; font-size: 10px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .wc-workspace-actions { display: flex; align-items: center; gap: 1px; margin-left: auto; opacity: 0; transition: opacity .12s; }
      .wc-workspace-row:hover .wc-workspace-actions, .wc-workspace-open .wc-workspace-actions { opacity: 1; }
      .wc-folder { display: inline-flex; color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
      .wc-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
      .wc-icon-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
      .wc-icon-btn:disabled { opacity: .45; cursor: default; }
      .wc-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 26px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12px; cursor: pointer; white-space: nowrap; }
      .wc-btn:hover { background: var(--dsw-alias-bg-layer-2); }
      .wc-btn:disabled { opacity: .5; cursor: default; }
      .wc-btn-primary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
      .wc-btn-primary:hover { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); filter: brightness(1.05); }
      .wc-btn-danger { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .wc-spinner { display: inline-block; flex: 0 0 auto; border-style: solid; border-color: currentColor; border-top-color: transparent; border-radius: 50%; animation: wc-spin .7s linear infinite; box-sizing: border-box; vertical-align: middle; }
      @keyframes wc-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      .wc-hint { position: relative; display: inline-flex; align-items: center; }
      .wc-hint-bubble { position: absolute; top: calc(100% + 6px); left: 0; z-index: 80; width: max-content; max-width: 260px; padding: 7px 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary); font-size: 11px; line-height: 1.45; box-shadow: 0 8px 24px rgba(0,0,0,.18); opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .12s, visibility .12s; white-space: normal; text-align: left; }
      .wc-hint:hover .wc-hint-bubble, .wc-hint:focus-within .wc-hint-bubble { opacity: 1; visibility: visible; }
      .wc-hint-right .wc-hint-bubble { left: auto; right: 0; }
      .wc-hint-up .wc-hint-bubble { top: auto; bottom: calc(100% + 6px); }
      .wc-hint-fixed { position: fixed; top: auto; left: auto; opacity: 1; visibility: visible; }
      .wc-tasks { margin: 0 0 2px 18px; border-left: 1px solid var(--dsw-alias-border-l1); padding-left: 4px; }
      .wc-task { display: flex; align-items: center; gap: 4px; min-height: 28px; padding: 2px 4px; border-radius: 5px; cursor: pointer; position: relative; }
      .wc-task:hover { background: var(--dsw-alias-bg-layer-2); }
      .wc-task-archived { opacity: .62; }
      .wc-task-leading { display: inline-flex; width: 14px; flex: 0 0 auto; }
      .wc-dot { width: 6px; height: 6px; border-radius: 999px; display: inline-block; flex: 0 0 auto; }
      .wc-dot-running { background: var(--dsw-alias-state-success-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-success-primary) 20%, transparent); animation: wc-dot-blink 1.2s ease-in-out infinite; }
      .wc-dot-done { background: var(--dsw-alias-state-success-primary); }
      .wc-dot-pending { background: var(--dsw-alias-state-warn-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-warn-primary) 20%, transparent); }
      @keyframes wc-dot-blink { 0%, 100% { opacity: 1; } 50% { opacity: .3; } }
      .wc-task-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
      .wc-branch-chip { display: inline-flex; align-items: center; gap: 3px; max-width: 96px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; height: 18px; padding: 0 5px; border-radius: 4px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 10px; cursor: pointer; flex: 0 0 auto; }
      .wc-branch-chip:hover { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
      .wc-task-trailing { display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; }
      .wc-task-actions { display: inline-flex; align-items: center; gap: 1px; opacity: 0; transition: opacity .12s; }
      .wc-task:hover .wc-task-actions { opacity: 1; }
      .wc-task-hover { display: none; position: absolute; left: 20px; top: calc(100% + 2px); z-index: 20; min-width: 180px; max-width: 280px; padding: 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-overlay); box-shadow: 0 8px 24px rgba(0,0,0,.18); }
      .wc-task:hover .wc-task-hover { display: block; }
      .wc-task-hover:empty { display: none !important; }
      .wc-tasks-empty, .wc-empty { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .wc-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 30px 16px; text-align: center; }
      .wc-empty-icon { color: var(--dsw-alias-label-secondary); }
      .wc-empty-title { font-weight: 600; color: var(--dsw-alias-label-primary); }
      .wc-empty-hint { max-width: 240px; }
      .wc-badge { display: inline-flex; align-items: center; height: 16px; padding: 0 5px; border-radius: 4px; font-size: 9px; white-space: nowrap; flex: 0 0 auto; }
      .wc-badge-archived { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
      .wc-badge-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, transparent); color: var(--dsw-alias-state-error-primary); }
      .wc-banner { margin: 6px 10px; padding: 6px 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; }
      .wc-banner-error { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); }
      .wc-menu-backdrop { position: fixed; inset: 0; z-index: 40; }
      .wc-menu { position: absolute; right: 8px; top: 30px; z-index: 41; min-width: 170px; padding: 4px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-overlay); box-shadow: 0 10px 30px rgba(0,0,0,.2); }
      .wc-workspace { position: relative; }
      .wc-menu-item { display: flex; align-items: center; gap: 7px; width: 100%; height: 28px; padding: 0 8px; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-primary); font-size: 12px; text-align: left; cursor: pointer; }
      .wc-menu-item:hover { background: var(--dsw-alias-bg-layer-2); }
      .wc-menu-item:disabled { opacity: .5; cursor: default; }
      .wc-menu-danger { color: var(--dsw-alias-state-error-primary); }
      .wc-modal-backdrop { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.35); padding: 20px; }
      .wc-modal { width: min(420px, 100%); max-height: 80vh; overflow: auto; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-overlay); box-shadow: 0 20px 60px rgba(0,0,0,.28); }
      .wc-modal-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 14px 14px 8px; }
      .wc-modal-title { font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .wc-modal-desc { margin-top: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .wc-modal-body { padding: 4px 14px 12px; }
      .wc-modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 14px 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
      .wc-modal-note { font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .wc-modal-warning { margin-top: 8px; padding: 8px 10px; border-radius: 6px; background: color-mix(in srgb, var(--dsw-alias-state-warning-primary) 10%, transparent); color: var(--dsw-alias-state-warning-primary); font-size: 11px; line-height: 1.5; }
      .wc-checkbox { display: flex; align-items: flex-start; gap: 8px; margin-top: 10px; font-size: 12px; color: var(--dsw-alias-label-primary); }
      .wc-checkbox input { margin: 2px 0 0; }
      .wc-modal-option { display: flex; flex-direction: column; gap: 6px; padding: 12px; margin-bottom: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; }
      .wc-modal-option-title { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .wc-modal-option-desc { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .wc-modal-list { margin-top: 8px; max-height: 220px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; }
      .wc-modal-list-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); font-size: 11px; }
      .wc-modal-list-row:last-child { border-bottom: none; }
      .wc-modal-list-branch { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); }
      .wc-input { width: 100%; box-sizing: border-box; height: 30px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 0 9px; font-size: 12px; outline: none; }
      .wc-input:focus { border-color: var(--dsw-alias-brand-primary); }
      .wc-input-small { height: 24px; font-size: 11px; padding: 0 6px; }
      .wc-toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 1100; max-width: 70vw; padding: 8px 14px; border-radius: 8px; background: var(--dsw-alias-bg-overlay); border: 1px solid var(--dsw-alias-border-l2); box-shadow: 0 10px 30px rgba(0,0,0,.22); color: var(--dsw-alias-label-primary); font-size: 12px; }
      .wc-toast-error { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
      .wc-rail { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 0; }
      .wc-rail-btn { width: 36px; height: 36px; }
      .wc-calendar { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--dsw-alias-bg-base); padding: 18px 20px 0; box-sizing: border-box; }
      .wc-calendar-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding-bottom: 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .wc-calendar-title { font-size: 18px; font-weight: 650; }
      .wc-calendar-sub { margin-top: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .wc-calendar-controls { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
      .wc-calendar-month { min-width: 76px; text-align: center; font-size: 13px; font-weight: 600; }
      .wc-calendar-legend { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding: 10px 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .wc-legend { display: inline-flex; align-items: center; gap: 5px; }
      .wc-legend::before { content: ''; width: 14px; height: 6px; border-radius: 3px; display: inline-block; }
      .wc-legend-active::before { background: var(--dsw-alias-brand-primary); }
      .wc-legend-archived::before { background: var(--dsw-alias-state-idle-primary); }
      .wc-legend-note { color: var(--dsw-alias-label-secondary); }
      .wc-calendar-scroll { flex: 1; overflow: auto; min-height: 0; padding-bottom: 18px; }
      .wc-month-grid { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); min-width: 760px; }
      .wc-month-weekdays { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); background: var(--dsw-alias-bg-layer-2); border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .wc-month-weekday { padding: 8px 10px; text-align: center; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
      .wc-month-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
      .wc-month-day { min-height: 118px; padding: 6px; border-right: 1px solid var(--dsw-alias-border-l1); border-bottom: 1px solid var(--dsw-alias-border-l1); display: flex; flex-direction: column; gap: 4px; }
      .wc-month-day:nth-child(7n) { border-right: 0; }
      .wc-month-day-empty { background: var(--dsw-alias-bg-layer-2); opacity: .55; }
      .wc-month-day-weekend { background: color-mix(in srgb, var(--dsw-alias-label-secondary) 4%, transparent); }
      .wc-month-day-today { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-bg-layer-1)); box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent); }
      .wc-month-day-today .wc-month-day-number { color: var(--dsw-alias-state-error-primary); font-weight: 700; }
      .wc-month-day-head { display: flex; align-items: center; justify-content: space-between; }
      .wc-month-day-number { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
      .wc-month-day-items { display: flex; flex-direction: column; gap: 3px; overflow: hidden; }
      .wc-cal-chip { display: flex; align-items: center; gap: 5px; width: 100%; padding: 3px 5px; border: 0; border-radius: 5px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 10px; text-align: left; cursor: pointer; }
      .wc-cal-chip:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
      .wc-cal-chip-archived { opacity: .6; }
      .wc-cal-dot { width: 6px; height: 6px; border-radius: 999px; flex: 0 0 auto; }
      .wc-cal-dot-0 { background: #4f46e5; }
      .wc-cal-dot-1 { background: #0ea5e9; }
      .wc-cal-dot-2 { background: #10b981; }
      .wc-cal-dot-3 { background: #f59e0b; }
      .wc-cal-dot-4 { background: #ef4444; }
      .wc-cal-dot-5 { background: #8b5cf6; }
      .wc-cal-chip-title { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .wc-cal-chip-count { flex: 0 0 auto; opacity: .6; font-size: 9px; }
      .wc-cal-more { font-size: 9px; color: var(--dsw-alias-label-secondary); }
      .wc-calendar-filter { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); }
      .wc-filter-btn { border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 11px; padding: 4px 9px; border-radius: 5px; cursor: pointer; }
      .wc-filter-btn-active { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-weight: 600; }
      .wc-timeline { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
      .wc-timeline-header { display: flex; align-items: stretch; background: var(--dsw-alias-bg-layer-2); border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .wc-timeline-header-label { width: 220px; flex: 0 0 220px; padding: 8px 10px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); position: sticky; left: 0; background: var(--dsw-alias-bg-layer-2); z-index: 2; }
      .wc-timeline-days { flex: 1; display: flex; min-width: 0; }
      .wc-day-head { flex: 1 1 0; min-width: 0; padding: 8px 0; text-align: center; font-size: 10px; color: var(--dsw-alias-label-secondary); border-left: 1px solid var(--dsw-alias-border-l1); }
      .wc-day-head-weekend { background: color-mix(in srgb, var(--dsw-alias-label-secondary) 5%, transparent); }
      .wc-timeline-row { display: flex; align-items: stretch; min-height: 46px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .wc-timeline-row:last-child { border-bottom: 0; }
      .wc-timeline-label { width: 220px; flex: 0 0 220px; padding: 6px 10px; border: 0; background: var(--dsw-alias-bg-layer-1); color: inherit; text-align: left; cursor: pointer; position: sticky; left: 0; z-index: 2; display: flex; flex-direction: column; justify-content: center; gap: 2px; }
      .wc-timeline-label:hover { background: var(--dsw-alias-bg-layer-2); }
      .wc-timeline-label-title { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .wc-timeline-label-sub { font-size: 10px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .wc-timeline-days { position: relative; flex: 1; display: flex; min-width: 0; }
      .wc-day { flex: 1 1 0; min-width: 0; border-left: 1px solid var(--dsw-alias-border-l1); display: flex; justify-content: center; align-items: flex-start; padding-top: 3px; }
      .wc-day-weekend { background: color-mix(in srgb, var(--dsw-alias-label-secondary) 5%, transparent); }
      .wc-day-today { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent); }
      .wc-day-number { font-size: 9px; color: var(--dsw-alias-label-secondary); opacity: .75; }
      .wc-bar { position: absolute; top: 9px; height: 22px; border: 0; border-radius: 5px; display: flex; align-items: center; gap: 6px; padding: 0 6px; overflow: hidden; cursor: pointer; font-size: 10px; color: var(--dsw-alias-bg-base); box-shadow: 0 1px 0 rgba(0,0,0,.08); }
      .wc-bar-active { background: var(--dsw-alias-brand-primary); }
      .wc-bar-archived { background: var(--dsw-alias-state-idle-primary); color: var(--dsw-alias-label-primary); }
      .wc-bar-clipped-left { border-top-left-radius: 2px; border-bottom-left-radius: 2px; }
      .wc-bar-clipped-right { border-top-right-radius: 2px; border-bottom-right-radius: 2px; }
      .wc-bar-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
      .wc-bar-count { margin-left: auto; opacity: .8; font-size: 9px; }
      .wc-timeline-empty { padding: 28px; text-align: center; color: var(--dsw-alias-label-secondary); }
      .wc-timeline-outside { padding: 8px 10px; font-size: 11px; color: var(--dsw-alias-label-secondary); border-top: 1px solid var(--dsw-alias-border-l1); }
      .wc-drawer-backdrop { position: fixed; inset: 0; z-index: 900; background: rgba(0,0,0,.22); display: flex; justify-content: flex-end; }
      .wc-drawer { width: min(380px, 92vw); height: 100%; overflow-y: auto; background: var(--dsw-alias-bg-overlay); border-left: 1px solid var(--dsw-alias-border-l2); box-shadow: -12px 0 40px rgba(0,0,0,.2); padding: 16px; box-sizing: border-box; }
      .wc-drawer-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .wc-drawer-title { font-size: 15px; font-weight: 650; }
      .wc-drawer-sub { margin-top: 3px; font-size: 10px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
      .wc-drawer-section { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
      .wc-drawer-kv { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; font-size: 11px; }
      .wc-drawer-kv > span:first-child { color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
      .wc-drawer-kv > span:last-child { text-align: right; word-break: break-all; }
      .wc-drawer-repo { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .wc-drawer-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 12px; }
      .wc-drawer-section-title { font-size: 12px; font-weight: 650; margin-bottom: 8px; }
      .wc-drawer-task { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 8px; margin-bottom: 8px; background: var(--dsw-alias-bg-layer-1); }
      .wc-drawer-task-archived { opacity: .7; }
      .wc-drawer-task-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .wc-drawer-task-title { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .wc-drawer-task-meta { display: flex; align-items: center; gap: 8px; margin-top: 4px; font-size: 10px; color: var(--dsw-alias-label-secondary); }
      .wc-running { color: var(--dsw-alias-state-success-primary); }
      .wc-drawer-task-branch { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
      .wc-branch-label { font-size: 10px; color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
      .wc-drawer-task-actions { display: flex; gap: 6px; margin-top: 8px; }
      .wc-drawer-task-error { margin-top: 6px; font-size: 10px; color: var(--dsw-alias-state-error-primary); }
      .wc-error { color: var(--dsw-alias-state-error-primary); }
      .wc-link { border: 0; background: transparent; color: var(--dsw-alias-brand-primary); cursor: pointer; font-size: inherit; padding: 0; }
      .wc-config { display: flex; flex-direction: column; gap: 10px; font-size: 12px; color: var(--dsw-alias-label-primary); }
      .wc-config-summary { font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .wc-config-title { font-weight: 600; }
      .wc-config-row { display: flex; flex-direction: column; gap: 4px; }
      .wc-config-label { color: var(--dsw-alias-label-secondary); font-size: 11px; }
      .wc-config-check { display: flex; align-items: center; gap: 6px; font-size: 12px; }
      .wc-config-actions { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
      .wc-config-saved { color: var(--dsw-alias-state-success-primary); font-size: 11px; }
      .wc-config-error { color: var(--dsw-alias-state-error-primary); font-size: 11px; }
      .wc-badge-cloud { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); color: var(--dsw-alias-brand-primary); }
      .wc-badge-regular { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
      .wc-badge-gitlab { background: color-mix(in srgb, #fc6d26 16%, transparent); color: #fc6d26; }
      .wc-cloud-status { font-size: 9px; white-space: nowrap; flex: 0 0 auto; padding: 0 4px; border-radius: 4px; }
      .wc-cloud-status-github { color: var(--dsw-alias-brand-primary); }
      .wc-cloud-status-gitlab { color: #fc6d26; }
      .wc-cloud-status-other { color: var(--dsw-alias-label-secondary); }
      .wc-cloud-status-local { color: var(--dsw-alias-state-idle-primary); }
      .wc-cloud-status-none { color: var(--dsw-alias-label-secondary); opacity: .8; }
      .wc-cloud-status-missing { color: var(--dsw-alias-state-error-primary); }
      .wc-flow-modal { width: min(560px, 100%); }
      .wc-flow-step { display: flex; flex-direction: column; gap: 10px; }
      .wc-flow-step-title { font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .wc-flow-options { display: flex; flex-direction: column; gap: 6px; }
      .wc-flow-card { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; width: 100%; padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; }
      .wc-flow-card:hover { border-color: var(--dsw-alias-brand-primary); }
      .wc-flow-card-active { border-color: var(--dsw-alias-brand-primary); box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary); }
      .wc-flow-card-icon { color: var(--dsw-alias-brand-primary); }
      .wc-flow-card-title { font-size: 13px; font-weight: 600; }
      .wc-flow-card-desc { font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .wc-flow-option { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; }
      .wc-flow-option:hover { border-color: var(--dsw-alias-brand-primary); }
      .wc-flow-option-active { border-color: var(--dsw-alias-brand-primary); box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary); }
      .wc-flow-option-title { font-size: 12px; font-weight: 600; }
      .wc-flow-option-desc { font-size: 10px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
      .wc-flow-note { font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .wc-flow-error { font-size: 11px; color: var(--dsw-alias-state-error-primary); }
      .wc-flow-working { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .wc-flow-inspect { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); }
      .wc-flow-kv { display: flex; justify-content: space-between; gap: 12px; font-size: 11px; }
      .wc-flow-kv > span:first-child { color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
      .wc-flow-path { word-break: break-all; text-align: right; }
      .wc-flow-section-title { margin-top: 6px; font-size: 12px; font-weight: 600; }
      .wc-flow-repos { display: flex; flex-direction: column; gap: 3px; max-height: 260px; overflow-y: auto; }
      .wc-flow-repo { display: flex; align-items: center; gap: 6px; width: 100%; padding: 6px 8px; border: 1px solid transparent; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; }
      .wc-flow-repo:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
      .wc-flow-repo-active { border-color: var(--dsw-alias-brand-primary); }
      .wc-flow-repo-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
      .wc-flow-repo-path { flex: 0 0 auto; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; color: var(--dsw-alias-label-secondary); }
      .wc-gitmap { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--dsw-alias-bg-base); padding: 18px 20px 0; box-sizing: border-box; color: var(--dsw-alias-label-primary); font-size: 12px; }
      .wc-gitmap-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding-bottom: 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .wc-gitmap-title { font-size: 18px; font-weight: 650; }
      .wc-gitmap-sub { margin-top: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .wc-gitmap-loading { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 260px; padding: 24px; color: var(--dsw-alias-label-secondary); }
      .wc-gitmap-loading-title { font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .wc-gitmap-loading-hint { font-size: 11px; text-align: center; }
      .wc-gitmap-controls { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
      .wc-gitmap-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; padding: 12px 0; }
      .wc-gitmap-card { padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); }
      .wc-gitmap-card-value { font-size: 22px; font-weight: 650; }
      .wc-gitmap-card-label { margin-top: 2px; font-size: 10px; color: var(--dsw-alias-label-secondary); }
      .wc-gitmap-card-github .wc-gitmap-card-value { color: var(--dsw-alias-brand-primary); }
      .wc-gitmap-card-gitlab .wc-gitmap-card-value { color: #fc6d26; }
      .wc-gitmap-card-local .wc-gitmap-card-value { color: var(--dsw-alias-state-idle-primary); }
      .wc-gitmap-card-none .wc-gitmap-card-value { color: var(--dsw-alias-label-secondary); }
      .wc-gitmap-card-plugin .wc-gitmap-card-value { color: var(--dsw-alias-state-success-primary); }
      .wc-gitmap-card-orphan .wc-gitmap-card-value { color: var(--dsw-alias-state-warn-primary); }
      .wc-gitmap-card-clickable { cursor: pointer; }
      .wc-gitmap-card-active { border-color: var(--dsw-alias-brand-primary); box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary); }
      .wc-gitmap-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-bottom: 8px; }
      .wc-gitmap-search { width: 220px; margin-top: 0; }
      .wc-gitmap-searchbar { display: flex; align-items: center; gap: 8px; }
      .wc-gitmap-repo-search { flex: 1 1 auto; width: auto; min-width: 200px; margin-top: 0; }
      .wc-gitmap-search-status { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
      .wc-gitmap-hint { padding: 4px 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .wc-gitmap-filter-note { display: flex; align-items: center; gap: 8px; padding: 4px 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .wc-gitmap-orphan { color: var(--dsw-alias-state-warn-primary); }
      .wc-gitmap-scroll { flex: 1; overflow: auto; min-height: 0; padding-bottom: 18px; }
      .wc-gitmap-section { margin-bottom: 16px; }
      .wc-gitmap-section-title { margin: 4px 0 8px; font-size: 13px; font-weight: 650; }
      .wc-gitmap-row { position: relative; display: flex; align-items: flex-start; gap: 12px; padding: 10px; margin-bottom: 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); }
      .wc-gitmap-row-main { flex: 1 1 auto; min-width: 0; }
      .wc-gitmap-row-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13px; font-weight: 600; }
      .wc-gitmap-row-sub { margin-top: 3px; font-size: 10px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
      .wc-gitmap-row-meta { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 5px; font-size: 10px; color: var(--dsw-alias-label-secondary); }
      .wc-gitmap-repo { color: var(--dsw-alias-brand-primary); }
      .wc-gitmap-row-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; justify-content: flex-end; flex: 0 0 auto; max-width: 48%; }
      @keyframes wc-flow { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
      .wc-workspace-syncing { position: relative; overflow: hidden; }
      .wc-workspace-syncing::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent) 50%, transparent 100%); background-size: 200% 100%; animation: wc-flow 1.4s linear infinite; pointer-events: none; }
      .wc-gitmap-row-busy { overflow: hidden; }
      .wc-gitmap-row-busy::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent) 50%, transparent 100%); background-size: 200% 100%; animation: wc-flow 1.4s linear infinite; pointer-events: none; }
      .wc-gitmap-expand { font-size: 10px; color: var(--dsw-alias-label-secondary); }
      .wc-progress { height: 4px; margin-top: 6px; border-radius: 2px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
      .wc-progress-fill { height: 100%; background: var(--dsw-alias-brand-primary); transition: width .2s ease; }
      .wc-drawer-sync-progress { margin-top: 8px; }
      .wc-gitmap-background { margin: 0 0 6px 10px; padding: 8px 10px; border-left: 2px solid var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent); border-radius: 0 6px 6px 0; }
      .wc-gitmap-sub-head { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; }
      .wc-gitmap-sub-count { font-size: 10px; color: var(--dsw-alias-label-secondary); font-weight: 500; }
      .wc-gitmap-sub-empty { margin-top: 6px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .wc-gitmap-sub-row { display: flex; align-items: flex-start; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1); }
      .wc-gitmap-sub-main { flex: 1 1 auto; min-width: 0; }
      .wc-gitmap-sub-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; font-weight: 550; }
      .wc-gitmap-sub-detail { margin-top: 3px; font-size: 10px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
      @media (max-width: 900px) {
        .wc-workspace-created, .wc-workspace-count { display: none; }
        .wc-calendar { padding: 12px 12px 0; }
        .wc-calendar-head { flex-direction: column; }
        .wc-calendar-controls { justify-content: flex-start; }
        .wc-gitmap { padding: 12px 12px 0; }
        .wc-gitmap-head { flex-direction: column; }
        .wc-gitmap-row { flex-direction: column; }
        .wc-gitmap-row-actions { max-width: 100%; justify-content: flex-start; }
        .wc-gitmap-search { width: 100%; }
      }
    `

    /* ------------------------------------------------------------------ */
    /* Plugin registration                                                */
    /* ------------------------------------------------------------------ */

    reportClientDiagnostic('factory-ok')

    return {
      inject: ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace', 'layout'],
      apply(ctx) {
        try {
        reportClientDiagnostic('apply-start')
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'workspace-calendar: dictionaries')
        const t = ctx.locale.bind(NS)

        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-dsh-workspace-calendar', '')
          style.textContent = CSS
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'workspace-calendar: styles')

        const refresh = () => refreshState()
        const openTask = async (sessionId, archived) => {
          try {
            if (archived) await ctx.workspaces.unarchiveSession(sessionId)
          } catch (error) {
            showError(error)
          }
          ctx.layout.selectPanel(null)
          ctx.uiWorkspace.openSession(sessionId)
        }
        const openVscode = async params => {
          const result = await api('open', params)
          return result
        }
        const assignBranch = async (sessionId, branch) => api('branch', { sessionId, branch })
        const archiveWorkspace = async workspaceId => api('archive', { workspaceId })
        const restoreWorkspace = async workspaceId => api('restore', { workspaceId })
        const syncWorkspace = async workspaceId => api('sync', { workspaceId })
        const syncStart = workspaceId => api('sync-start', { workspaceId })
        const cancelBackgroundTask = taskId => api('background-cancel', { taskId })
        const taskDeleteInfo = sessionId => api('task-delete', { sessionId, dryRun: '1' })
        const deleteTask = (sessionId, options = {}) => api('task-delete', {
          sessionId,
          force: options.force ? '1' : undefined,
        })
        const cleanupWorkspace = (workspaceId, options = {}) => api('cleanup', {
          workspaceId,
          scope: 'archived',
          force: options.force ? '1' : undefined,
          dryRun: options.dryRun ? '1' : undefined,
        })
        const deleteCloudWorkspace = async (workspaceId, mode) => {
          if (mode === 'revert') {
            await demoteWorkspace(workspaceId, { deleteRepo: false })
            await ctx.workspaces.delete(workspaceId)
            return { mode, deleted: true }
          }
          if (mode === 'cleanup') {
            const archive = await archiveWorkspace(workspaceId)
            if ((archive?.failures?.length ?? 0) > 0) {
              throw new Error(`archive failed for ${archive.failures.length} task(s)`)
            }
            const cleanup = await cleanupWorkspace(workspaceId, { force: true })
            if ((cleanup?.summary?.failed ?? 0) > 0) {
              throw new Error(`cleanup failed for ${cleanup.summary.failed} task(s)`)
            }
            await ctx.workspaces.delete(workspaceId)
            return { mode, deleted: true, cleanup }
          }
          throw new Error(`unknown workspace delete mode: ${mode}`)
        }
        const loadConfig = async () => {
          const result = await api('config')
          return result.config
        }
        const saveConfig = async values => {
          const response = await fetch(`${API}/config`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(values),
          })
          let body
          try { body = await response.json() } catch { body = undefined }
          if (!response.ok || body?.ok === false) {
            const error = new Error(body?.error?.message ?? `HTTP ${response.status}`)
            error.code = body?.error?.code ?? `http-${response.status}`
            throw error
          }
          return body.config
        }
        const selectCalendar = workspaceId => {
          if (workspaceId !== undefined && workspaceId !== null) selectionStore.set({ workspaceId })
          ctx.layout.selectPanel(PANEL_ID)
        }
        const selectGitmap = workspaceId => {
          if (workspaceId !== undefined && workspaceId !== null) selectionStore.set({ workspaceId })
          ctx.layout.selectPanel(GITMAP_PANEL_ID)
        }
        const promoteWorkspace = (workspaceId, intent = {}) => api('promote', {
          workspaceId,
          create: intent.create ? '1' : undefined,
          localOnly: intent.localOnly ? '1' : undefined,
          repoUrl: intent.repoUrl,
          repoFullName: intent.repoFullName,
          repoName: intent.repoName,
          origin: intent.origin,
        })
        const demoteWorkspace = (workspaceId, options = {}) => api('demote', {
          workspaceId,
          deleteRepo: options.deleteRepo === false ? '0' : undefined,
        })
        const linkWorkspace = (workspaceId, repo) => api('link', {
          workspaceId,
          repoUrl: repo.cloneUrl ?? repo.url,
          repoFullName: repo.fullName,
          repoName: repo.name,
          origin: repo.origin ?? (repo.createdByPlugin === true ? 'created' : 'adopted'),
        })
        const cloudRepos = () => api('repos')
        const pickDirectory = () => ctx.uiWorkspace.pickDirectory()
        const inspectPath = input => api('inspect', { path: input.path })
        const prepareIntent = intent => api('prepare', {
          path: intent.path,
          mode: intent.mode,
          create: intent.create ? '1' : undefined,
          localOnly: intent.localOnly ? '1' : undefined,
          repoUrl: intent.repoUrl,
          repoFullName: intent.repoFullName,
          repoName: intent.repoName,
          origin: intent.origin,
        })

        const flowSource = {
          getSnapshot: () => ctx.slots.entries('sidebar.workspaces.directoryFlow').length > 0,
          subscribe: listener => ctx.slots.subscribe('sidebar.workspaces.directoryFlow', listener),
        }

        const browserInjected = () => ({
          openTask,
          startSession: workspaceId => { ctx.uiWorkspace.startSession(workspaceId) },
          createWorkspace: input => ctx.workspaces.create(input),
          renameWorkspace: (workspaceId, title) => ctx.workspaces.rename(workspaceId, title),
          deleteWorkspace: workspaceId => ctx.workspaces.delete(workspaceId),
          archiveWorkspace,
          restoreWorkspace,
          archiveTask: async sessionId => { await ctx.workspaces.archiveSession(sessionId, { stopActivity: true }) },
          restoreTask: async sessionId => { await ctx.workspaces.unarchiveSession(sessionId) },
          deleteTask,
          cleanupWorkspace,
          deleteCloudWorkspace,
          taskDeleteInfo,
          syncWorkspace,
          syncStart,
          openVscode,
          selectCalendar,
          selectGitmap,
          refresh,
          assignBranch,
          promoteWorkspace,
          demoteWorkspace,
          linkWorkspace,
          cloudRepos,
          pickDirectory,
          inspectPath,
          prepareIntent,
          hooks: { directoryFlow: flowSource },
        })

        // Register this first so the runner's per-package priority counter has
        // moved on before the browser replaces the shipped occupant. The
        // dynamic runner assigns priorities from 0 downward; registering the
        // browser first would collide with the shipped occupant at 0.
        ctx.slots.inject('sidebar.workspaces.session.row.action', () => ctx.slots.register({
          name: 'sidebar.workspaces.session.row.action',
          id: 'workspace-calendar.vscode',
          order: 300,
          locale: NS,
          inject: () => ({ openVscode }),
        }, VscodeRowButton))

        // The shipped ui-workspace entry already declares the browser's child
        // slots (directoryFlow, session row action, leading/trailing/hover).
        // A replacing occupant must not declare them again: the slot core
        // rejects an already-declared child slot instead of transferring it.
        ctx.slots.inject('sidebar.workspaces', () => ctx.slots.register({
          name: 'sidebar.workspaces',
          priority: -1,
          locale: NS,
          inject: browserInjected,
        }, WorkspaceBrowser))

        // Replace the shipped directory picker occupant so the add-workspace
        // interaction offers a regular or a cloud workspace. The same occupant
        // serves the sidebar, the new-session hero, and the reusable picker.
        const directoryFlowInjected = () => ({
          pickDirectory,
          inspectPath,
          prepareIntent,
          cloudRepos,
          createWorkspace: input => ctx.workspaces.create(input),
          promoteWorkspace,
        })
        for (const slotName of ['sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow', 'workspace.picker.directoryFlow']) {
          ctx.slots.inject(slotName, () => ctx.slots.register({
            name: slotName,
            priority: -1,
            locale: NS,
            inject: directoryFlowInjected,
          }, CloudDirectoryFlow))
        }

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 15,
          locale: NS,
          label: () => t('panel.title'),
        }, CalendarPanelIcon))

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: GITMAP_PANEL_ID,
          order: 16,
          locale: NS,
          label: () => t('panel.gitmap'),
        }, GitMapPanelIcon))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: GITMAP_PANEL_ID,
          locale: NS,
          inject: () => ({
            openVscode,
            startSession: workspaceId => { ctx.uiWorkspace.startSession(workspaceId) },
            pickDirectory,
            createWorkspace: input => ctx.workspaces.create(input),
            syncStart,
            cancelBackgroundTask,
            refresh,
          }),
        }, GitMapPanel))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({
            openTask,
            openVscode,
            archiveWorkspace,
            restoreWorkspace,
            syncWorkspace,
            syncStart,
            assignBranch,
            refresh,
            selectCalendar,
            startSession: workspaceId => { ctx.uiWorkspace.startSession(workspaceId) },
            archiveTask: async sessionId => { await ctx.workspaces.archiveSession(sessionId, { stopActivity: true }) },
            restoreTask: async sessionId => { await ctx.workspaces.unarchiveSession(sessionId) },
            deleteTask,
            taskDeleteInfo,
          }),
        }, CalendarPanel))

        // The Plugin Manager renders plugins.row.config only for rows whose
        // bundle registers a component for the exact `<package>#<row>` key.
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          key: `${PLUGIN_NAME}#workspace-calendar`,
          locale: NS,
          inject: () => ({ loadConfig, saveConfig }),
        }, ConfigForm))

        startPolling()
        ctx.effect(() => () => { stopPolling() }, 'workspace-calendar: polling')
        reportClientDiagnostic('apply-ok')
        } catch (error) {
          reportClientDiagnostic(`apply-error: ${String(error?.stack ?? error)}`)
          throw error
        }
      },
    }
  },
})
