/**
 * 云·大肥鱼工作区 — Host half.
 *
 * Owns the durable plugin state (cloud-workspace membership, workspace
 * lifetime, branch assignment, archive times), Git/GitHub automation, and the
 * HTTP endpoints the Client half reads. The Client half replaces the workspace
 * browser and adds the calendar and GIT map panels.
 *
 * Only workspaces explicitly promoted to a cloud workspace receive Git
 * automation, generated docs, a cloud marker, and calendar tracking. A regular
 * workspace registered through the shipped flow is left untouched.
 */
import { promises as fs } from 'node:fs'
import { existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'

const execFileAsync = promisify(execFile)
const dshRequire = createRequire(path.join(process.env.DSH_INSTALL_DIR ?? process.cwd(), 'package.json'))
const z = dshRequire('@deepseek-ai/schemastery')
const STATE_VERSION = 2
const ROUTE_PREFIX = '/api/workspace-calendar'
const GIT_TIMEOUT_MS = 120_000
const GITHUB_TIMEOUT_MS = 20_000
const PREPARE_GATE_TIMEOUT_MS = 10_000
const PREPARE_RETRY_BASE_MS = 60_000
const PREPARE_RETRY_MAX_MS = 15 * 60_000
const BRANCH_NAMING_TIMEOUT_MS = 8_000
const BRANCH_NAMING_RETRY_MS = 60_000
const BRANCH_SUMMARY_MAX_CHARS = 20
const MAX_BUFFER = 16 * 1024 * 1024
const MARKER_FILE = '.dsh-cloud.json'
const MARKER_TOKEN = 'dsh-cloud-workspace'
const PLUGIN_NAME = 'dsh-dafeiyu-workspace'
const AGENTS_CLOUD_NOTE_PATTERN = new RegExp(`<!-- ${MARKER_TOKEN}: managed by [^>]+ -->`)
const AGENTS_CLOUD_NOTE_REMOVAL = new RegExp(`\\n?${AGENTS_CLOUD_NOTE_PATTERN.source}\\n?`, 'g')
const PUSH_NOTE_TOKEN = 'dsh-git-push-note'
const PENDING_TTL_MS = 15 * 60_000
const GIT_INFO_TTL_MS = 15_000
const REPO_CACHE_TTL_MS = 120_000
const GITMAP_CACHE_TTL_MS = 10_000
const MAX_GITHUB_PAGES = 3

/** Plugin configuration shown in Plugin Manager. */
export const Config = z.object({
  /** Base directory for branch worktrees. Cloned repositories are placed in the workspace's registered directory. Empty uses `$DSH_HOME/workspace-calendar`. */
  workRoot: z.string().default(''),
  /** HTTP(S) proxy for git operations, e.g. `http://127.0.0.1:7897`. Empty uses direct access. */
  proxy: z.string().default(''),
  /** GitHub token used to create repositories and push. Empty falls back to GITHUB_TOKEN or GH_TOKEN. */
  githubToken: z.string().default(''),
  /** GitHub account or organization that owns new repositories. Empty uses the token's user. */
  githubOwner: z.string().default(''),
  /** Whether newly created GitHub repositories are private. Existing remotes are never changed. */
  githubPrivate: z.boolean().default(true),
  /** Default workspace lifetime in days when no archive time exists. */
  defaultArchiveDays: z.natural().min(1).max(3650).default(90),
  /** Push repositories after archive or an explicit sync. */
  autoPush: z.boolean().default(true),
  /** Command used to launch VS Code. */
  vscodeCommand: z.string().default('code'),
  /** Wait for task worktree preparation before the first model turn of a session. */
  prepareGate: z.boolean().default(true),
})

/** Required Host services. */
export const inject = ['webServer', 'workspaceRegistry', 'sessionPersistence', 'configEditor']

/** Run a child process and capture bounded output. */
async function run(command, args, options = {}) {
  try {
    const { env: extraEnv, ...rest } = options
    const { stdout, stderr } = await execFileAsync(command, args, {
      windowsHide: true,
      maxBuffer: MAX_BUFFER,
      timeout: GIT_TIMEOUT_MS,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GCM_INTERACTIVE: 'never',
        ...(extraEnv ?? {}),
      },
      ...rest,
    })
    return { ok: true, out: String(stdout ?? '').trim(), err: String(stderr ?? '').trim() }
  } catch (error) {
    return {
      ok: false,
      out: String(error?.stdout ?? '').trim(),
      err: String(error?.stderr ?? error?.message ?? error).trim(),
      code: typeof error?.code === 'number' ? error.code : undefined,
    }
  }
}

/** Active HTTP(S) proxy for git child processes, set by the plugin runtime. */
let activeProxy = ''

/** Run Git in a directory, applying the configured proxy when present. */
function git(cwd, args, options = {}) {
  const prefix = activeProxy === ''
    ? []
    : ['-c', `http.proxy=${activeProxy}`, '-c', `https.proxy=${activeProxy}`]
  return run('git', [...prefix, ...args], { cwd, ...options })
}

/** Resolve the repository root containing a workspace directory. */
async function repositoryRoot(directory) {
  const result = await git(directory, ['rev-parse', '--show-toplevel'])
  return result.ok && result.out !== '' ? result.out : directory
}

/** Throw a readable error when a Git command fails. */
function gitOrThrow(result, context) {
  if (!result.ok) throw new Error(`${context}: ${result.err || result.out || 'git failed'}`)
  return result.out
}

/** Compare two paths on the current platform. */
function samePath(left, right) {
  const a = path.resolve(left)
  const b = path.resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

/** Normalize a directory path for maps and pending intents. */
function pathKey(directory) {
  const resolved = path.resolve(String(directory ?? ''))
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/** Slug suitable for repository and directory names. */
function slugify(input) {
  const value = String(input ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return value || 'workspace'
}

/** Branch name generated for a task before its summary is known. */
function generatedBranch(sessionId) {
  const raw = String(sessionId)
    .replace(/^session-/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 12)
    .toLowerCase()
  return `task-${raw || randomUUID().slice(0, 8)}`
}

/** ASCII slug for an AI-generated branch summary, at most 20 characters. */
function branchSummarySlug(input) {
  let value = String(input ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (value.length > BRANCH_SUMMARY_MAX_CHARS) {
    const cut = value.slice(0, BRANCH_SUMMARY_MAX_CHARS)
    const boundary = cut.lastIndexOf('-')
    value = boundary > 0 ? cut.slice(0, boundary) : cut
    value = value.replace(/-+$/g, '')
  }
  return value
}

/** First eligible human text message from a session log. */
function firstUserMessageText(session) {
  if (session === undefined || session === null || typeof session.snapshotEvents !== 'function') return ''
  let events
  try { events = session.snapshotEvents() } catch { return '' }
  for (const event of events) {
    if (event?.type !== 'user/message') continue
    if (event.data?.source?.kind !== 'user') continue
    const content = Array.isArray(event.data.content) ? event.data.content : []
    const text = content
      .filter(block => block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
      .map(block => block.text)
      .join('\n')
      .trim()
    if (text !== '') return text
  }
  return ''
}

/** Validate a partial plugin configuration update. */
function normalizeConfigPatch(input) {
  const patch = {}
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('configuration update must be an object')
  }
  if (typeof input.workRoot === 'string') patch.workRoot = input.workRoot.trim()
  if (typeof input.proxy === 'string') patch.proxy = input.proxy.trim()
  // githubToken is handled separately through the credential store.
  if (typeof input.githubOwner === 'string') patch.githubOwner = input.githubOwner.trim()
  if (typeof input.githubPrivate === 'boolean') patch.githubPrivate = input.githubPrivate
  if (typeof input.autoPush === 'boolean') patch.autoPush = input.autoPush
  if (typeof input.prepareGate === 'boolean') patch.prepareGate = input.prepareGate
  if (typeof input.vscodeCommand === 'string') patch.vscodeCommand = input.vscodeCommand.trim() || 'code'
  if (input.defaultArchiveDays !== undefined) {
    const days = Number(input.defaultArchiveDays)
    if (!Number.isFinite(days)) throw new Error('defaultArchiveDays must be a number')
    const rounded = Math.round(days)
    if (rounded < 1 || rounded > 3650) throw new Error('defaultArchiveDays must be between 1 and 3650')
    patch.defaultArchiveDays = rounded
  }
  return patch
}

/** ISO date string plus days. */
function addDays(iso, days) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return new Date(Date.now() + days * 86_400_000).toISOString()
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString()
}

/** Whether a directory is empty. */
async function isDirectoryEmpty(directory) {
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true })
    return entries.length === 0
  } catch {
    return false
  }
}

/** Parse a Git remote URL into its host, provider kind, and repository name. */
function parseRemoteInfo(input) {
  const raw = String(input ?? '').trim()
  if (raw === '') return undefined
  let host = ''
  let pathPart = ''
  try {
    if (/^(https?|ssh|git):\/\//i.test(raw)) {
      const url = new URL(raw)
      host = url.hostname
      pathPart = url.pathname
    } else {
      const match = /^(?:[^@/\s]+@)?([^:/\s]+)[:/](.+)$/.exec(raw)
      if (match === null) return undefined
      host = match[1]
      pathPart = match[2]
    }
  } catch {
    return undefined
  }
  pathPart = pathPart.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/i, '')
  if (pathPart === '') return undefined
  const segments = pathPart.split('/').filter(Boolean)
  const repo = segments.at(-1) ?? ''
  const kind = /(^|\.)github\.com$/i.test(host) ? 'github' : (/gitlab/i.test(host) ? 'gitlab' : 'other')
  const owner = kind === 'github' ? (segments[0] ?? '') : segments.slice(0, -1).join('/')
  const fullName = kind === 'github' ? `${owner}/${repo}` : pathPart
  const webUrl = kind === 'github'
    ? `https://github.com/${fullName}`
    : `https://${host}/${fullName}`
  return { host, kind, owner, repo, fullName, webUrl }
}

/** Marker payload written into every cloud workspace repository. */
function markerPayload(workspace, record) {
  return {
    plugin: PLUGIN_NAME,
    kind: MARKER_TOKEN,
    version: 1,
    workspaceId: String(workspace.id),
    workspaceTitle: workspace.title,
    origin: record.markerOrigin === 'created' ? 'created' : 'adopted',
    createdAt: workspace.createdAt,
  }
}

/** Guidance appended to every generated AGENTS.md about pushes and credentials. */
const AGENTS_PUSH_NOTE = [
  '## Git push and credentials',
  '',
  "- The plugin's GitHub token lives in the DSH credential store, not in the system Git credential manager.",
  '- Prefer the plugin sync action (GIT map or workspace menu → 同步) or let the plugin push; it applies the token as a transient HTTP header.',
  '- A raw `git push`, `git fetch`, or `git ls-remote` in a shell uses the system Git credential helper and may pop a GitHub login dialog or fail with "could not read Username". That does not mean the plugin token is missing.',
  '- If a manual push is required, configure Git credentials or use the plugin sync action instead.',
  '',
  `<!-- ${PUSH_NOTE_TOKEN} -->`,
  '',
].join('\n')

/** Parse `git worktree list --porcelain`. */
function parseWorktrees(output) {
  const entries = []
  let current
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) {
      current = { path: line.slice('worktree '.length) }
    } else if (current !== undefined && line.startsWith('branch ')) {
      current.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '')
      entries.push(current)
      current = undefined
    } else if (current !== undefined && line.startsWith('detached')) {
      entries.push({ ...current, branch: undefined })
      current = undefined
    }
  }
  if (current !== undefined) entries.push(current)
  return entries
}

/** JSON response helper. */
function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** Error JSON helper. */
function errorJson(error, status = 500) {
  const code = error?.code ?? (error instanceof Error ? 'workspace-calendar/error' : 'workspace-calendar/unknown')
  return json({ ok: false, error: { code, message: error instanceof Error ? error.message : String(error) } }, status)
}

/** Build a cleanup error with a stable code and HTTP status. */
function cleanupError(code, message, status = 500) {
  const error = new Error(message)
  error.code = `workspace-calendar/${code}`
  error.status = status
  return error
}

/** Create the Host runtime. */
function createRuntime(ctx, config) {
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const workRoot = path.resolve(config.workRoot && config.workRoot.trim() !== ''
    ? config.workRoot
    : path.join(dshHome, 'workspace-calendar'))
  const proxy = (config.proxy || '').trim()
  activeProxy = proxy
  const stateFile = path.join(dshHome, 'workspace-calendar', 'state.json')
  const githubOwner = (config.githubOwner || '').trim()
  const defaultArchiveDays = Number.isFinite(config.defaultArchiveDays) ? config.defaultArchiveDays : 90
  const autoPush = config.autoPush !== false
  const vscodeCommand = (config.vscodeCommand || 'code').trim() || 'code'

  let state
  let stateLoading
  let saveChain = Promise.resolve()
  let tickRunning = false
  let stopped = false
  let clientError = null
  let githubTokenLogin = ''
  let configMigration = null
  const ensureAttempts = new Map()
  const preparationJobs = new Map()
  const preparationMeta = new Map()
  const preparationRetryAt = new Map()
  const branchNamingRetryAt = new Map()
  const workspaceChains = new Map()
  const repoSetup = new Map()
  const vscodeCache = { at: 0, value: null }
  const gitInfoCache = new Map()
  const repoCache = new Map()
  const searchCache = new Map()
  const repoSummaryCache = { at: 0, pluginRepos: 0, orphanRepos: 0, linkedRepos: 0 }
  let repoSummaryInFlight = false
  const gitmapCache = { at: 0, data: null }
  const cleanupLocks = new Map()
  const cleanupRetryAt = new Map()
  const defaultBranchCache = new Map()
  const repoRootCache = new Map()
  const remoteBranchCache = new Map()
  const backgroundTasks = new Map()
  const cleanupRunning = new Set()
  const cancelledCleanup = new Set()
  let cleanupRetryRunning = false

  async function ensureStateLoaded() {
    if (state !== undefined) return state
    if (stateLoading !== undefined) return stateLoading
    stateLoading = (async () => {
      await fs.mkdir(path.dirname(stateFile), { recursive: true })
      try {
        const parsed = JSON.parse(await fs.readFile(stateFile, 'utf8'))
        if (parsed !== null && typeof parsed === 'object' && parsed.workspaces !== null && typeof parsed.workspaces === 'object') {
          state = parsed
        } else {
          state = { version: STATE_VERSION, workspaces: {}, pending: {} }
        }
      } catch (error) {
        if (error?.code !== 'ENOENT') {
          ctx.logger.warn(`workspace-calendar: state file unreadable, starting fresh: ${String(error)}`)
        }
        state = { version: STATE_VERSION, workspaces: {}, pending: {} }
      }
      if (!state.workspaces) state.workspaces = {}
      if (!state.pending || typeof state.pending !== 'object') state.pending = {}
      let recordsChanged = false
      for (const record of Object.values(state.workspaces)) {
        if (record.markerReady === undefined) {
          record.markerReady = false
          recordsChanged = true
        }
        if (record.originChecked === undefined) {
          record.originChecked = false
          recordsChanged = true
        }
        if (record.pushNoteReady === undefined) {
          record.pushNoteReady = false
          recordsChanged = true
        }
        for (const task of Object.values(record.tasks ?? {})) {
          if (task.deletedAt === undefined) {
            task.deletedAt = null
            recordsChanged = true
          }
          if (task.cleanup === undefined) {
            task.cleanup = null
            recordsChanged = true
          }
          if (task.prepare === undefined) {
            task.prepare = null
            recordsChanged = true
          } else if (task.prepare !== null && task.prepare.status === 'running') {
            // In-flight jobs do not survive a plugin restart; let the next tick retry.
            task.prepare.status = 'queued'
            recordsChanged = true
          }
        }
      }
      if (state.version !== STATE_VERSION) {
        // Legacy records were created by the pre-cloud plugin, which managed
        // every workspace. Keep them managed so existing calendars survive.
        for (const record of Object.values(state.workspaces)) {
          if (typeof record.managed !== 'boolean') record.managed = true
          if (record.markerOrigin === undefined) record.markerOrigin = record.remoteUrl ? 'adopted' : null
          if (record.createdByPlugin === undefined) record.createdByPlugin = false
          if (record.repoFullName === undefined) record.repoFullName = null
          if (record.remoteHost === undefined) record.remoteHost = null
          if (record.createRemote === undefined) record.createRemote = true
          if (record.localOnly === undefined) record.localOnly = false
          if (record.linkUrl === undefined) record.linkUrl = null
          if (record.linkFullName === undefined) record.linkFullName = null
        }
        state.version = STATE_VERSION
        recordsChanged = true
      }
      if (recordsChanged) await saveState()
      return state
    })()
    return stateLoading
  }

  async function saveState() {
    await fs.mkdir(path.dirname(stateFile), { recursive: true })
    const temporary = `${stateFile}.tmp-${randomUUID()}`
    await fs.writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
    await fs.rename(temporary, stateFile)
  }

  /** Serialize state mutation and persist only when the value changed. */
  function withState(mutate) {
    const run = saveChain.then(async () => {
      await ensureStateLoaded()
      const before = JSON.stringify(state)
      const result = await mutate(state)
      const after = JSON.stringify(state)
      if (after !== before) await saveState()
      return result
    })
    saveChain = run.then(() => {}, () => {})
    return run
  }

  /** Serialize Git worktree work per workspace without blocking the caller. */
  function withWorkspaceChain(workspaceId, operation) {
    const key = String(workspaceId)
    const run = (workspaceChains.get(key) ?? Promise.resolve()).then(operation)
    workspaceChains.set(key, run.then(() => {}, () => {}))
    return run
  }

  /** Smallest unused color index in the 0..499 workspace palette. */
  function assignWorkspaceColor(st) {
    const used = new Set(Object.values(st.workspaces)
      .map(item => item.color)
      .filter(value => Number.isInteger(value) && value >= 0 && value < 500))
    let color = 0
    while (used.has(color) && color < 499) color += 1
    return color
  }

  function ensureWorkspaceRecord(st, workspace, managed = false) {
    const id = String(workspace.id)
    let record = st.workspaces[id]
    if (record === undefined) {
      record = {
        workspaceId: id,
        title: workspace.title,
        path: workspace.path,
        createdAt: workspace.createdAt,
        archivedAt: null,
        managed,
        repoName: slugify(workspace.title),
        remoteUrl: null,
        remoteHost: null,
        repoFullName: null,
        createdByPlugin: false,
        markerOrigin: null,
        createRemote: false,
        localOnly: false,
        linkUrl: null,
        linkFullName: null,
        gitStatus: managed ? 'pending' : 'unmanaged',
        gitError: null,
        docsReady: false,
        markerReady: false,
        originChecked: false,
        pushNoteReady: false,
        color: assignWorkspaceColor(st),
        tasks: {},
      }
      st.workspaces[id] = record
    } else {
      if (record.tasks === undefined || record.tasks === null) record.tasks = {}
      if (record.title !== workspace.title) record.title = workspace.title
      if (record.path !== workspace.path) record.path = workspace.path
      if (record.createdAt === undefined || record.createdAt === null) record.createdAt = workspace.createdAt
      if (record.repoName === undefined || record.repoName === null) record.repoName = slugify(workspace.title)
      if (!Number.isInteger(record.color) || record.color < 0 || record.color >= 500) record.color = assignWorkspaceColor(st)
      if (typeof record.managed !== 'boolean') record.managed = managed
      if (managed) record.managed = true
    }
    return record
  }

  function ensureTaskRecord(st, workspace, sessionId, header) {
    const record = ensureWorkspaceRecord(st, workspace, true)
    const id = String(sessionId)
    let task = record.tasks[id]
    if (task === undefined) {
      task = {
        sessionId: id,
        branch: generatedBranch(id),
        worktreePath: null,
        createdAt: header !== undefined && header !== null
          ? new Date(header.createdAt).toISOString()
          : new Date().toISOString(),
        archivedAt: null,
        deletedAt: null,
        cleanup: null,
        prepare: null,
        branchNaming: 'summary',
        error: null,
        goal: '',
        autoBranch: true,
      }
      record.tasks[id] = task
    }
    if (task.branch === undefined || task.branch === null || task.branch === '') task.branch = generatedBranch(id)
    if (task.goal === undefined || task.goal === null) task.goal = ''
    if (task.autoBranch === undefined || task.autoBranch === null) task.autoBranch = true
    if (task.deletedAt === undefined) task.deletedAt = null
    if (task.cleanup === undefined) task.cleanup = null
    if (task.prepare === undefined) task.prepare = null
    if (header !== undefined && header !== null && (task.createdAt === undefined || task.createdAt === null)) {
      task.createdAt = new Date(header.createdAt).toISOString()
    }
    return task
  }

  /** Find the managed workspace containing a directory. */
  function workspaceForPath(directory) {
    if (directory === undefined || directory === null || directory === '') return undefined
    let target
    try {
      target = path.resolve(directory)
    } catch {
      return undefined
    }
    const normalized = process.platform === 'win32' ? target.toLowerCase() : target
    let best
    for (const workspace of ctx.workspaceRegistry.list()) {
      const candidate = path.resolve(workspace.path)
      const candidateNormalized = process.platform === 'win32' ? candidate.toLowerCase() : candidate
      if (normalized === candidateNormalized || normalized.startsWith(`${candidateNormalized}${path.sep}`)) {
        if (best === undefined || candidate.length > best.path.length) best = workspace
      }
    }
    return best
  }

  /** Read one session header without opening the session. */
  async function sessionHeader(sessionId) {
    try {
      const snapshot = await ctx.sessionPersistence.stat(sessionId)
      return snapshot?.header
    } catch {
      return undefined
    }
  }

  /** Resolve the GitHub token from the credential store, then config/env fallbacks. */
  async function resolveGithubToken() {
    const credentials = ctx.get('credentials')
    if (credentials !== undefined) {
      try {
        const record = await credentials.readRecord('workspace-calendar/github-token')
        if (record !== undefined && record.kind === 'api-key' && typeof record.key === 'string' && record.key !== '') {
          return record.key
        }
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: credential read failed: ${String(error)}`)
      }
    }
    return (config.githubToken || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim()
  }

  /** GitHub REST request. */
  async function githubRequest(pathname, init = {}) {
    const token = await resolveGithubToken()
    if (token === '') {
      const error = new Error('GitHub token is not configured; set it in the plugin configuration or GITHUB_TOKEN')
      error.code = 'github-not-configured'
      throw error
    }
    const timeout = AbortSignal.timeout(GITHUB_TIMEOUT_MS)
    const signal = init.signal === undefined
      ? timeout
      : (typeof AbortSignal.any === 'function' ? AbortSignal.any([init.signal, timeout]) : init.signal)
    const response = await fetch(`https://api.github.com${pathname}`, {
      ...init,
      signal,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'user-agent': 'dsh-workspace-calendar',
        ...(init.headers ?? {}),
      },
    })
    const text = await response.text()
    let body
    try {
      body = text === '' ? undefined : JSON.parse(text)
    } catch {
      body = text
    }
    return { status: response.status, ok: response.ok, body }
  }

  /** Resolve the GitHub owner and whether the token may create repositories there. */
  async function githubOwnerInfo() {
    const user = await githubRequest('/user')
    if (!user.ok || user.body === undefined || typeof user.body.login !== 'string') {
      throw new Error(`GitHub user lookup failed (${user.status})`)
    }
    const tokenLogin = user.body.login
    githubTokenLogin = tokenLogin
    const owner = githubOwner || tokenLogin
    if (owner.toLowerCase() === tokenLogin.toLowerCase()) {
      return { owner, tokenLogin, organization: false, canCreate: true }
    }
    const info = await githubRequest(`/users/${encodeURIComponent(owner)}`)
    if (!info.ok || info.body === undefined) {
      throw new Error(`GitHub account lookup failed for ${owner} (${info.status})`)
    }
    const organization = info.body.type === 'Organization'
    return { owner, tokenLogin, organization, canCreate: organization }
  }

  /** Git HTTPS auth header. GitHub's git endpoint expects Basic user:token. */
  function gitAuthHeader(token) {
    const user = githubOwner || githubTokenLogin
    if (user === '') return `Authorization: Bearer ${token}`
    return `Authorization: Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`
  }

  /** GitHub git arguments carrying the token for clone/fetch/push. */
  function githubAuthArgs(token, kind) {
    if (token === '' || kind !== 'github') return []
    return ['-c', `http.extraheader=${gitAuthHeader(token)}`]
  }

  /** Find or create a GitHub repository for one workspace. */
  async function ensureGithubRepository(record, options = {}) {
    const { owner, organization, canCreate } = await githubOwnerInfo()
    const baseName = slugify(options.name || record.repoName || record.title)
    const candidates = [baseName, `${baseName}-${String(record.workspaceId).slice(0, 8)}`]
    const taken = new Set(Object.values(state.workspaces)
      .filter(item => item.workspaceId !== String(record.workspaceId) && item.managed === true && typeof item.repoFullName === 'string')
      .map(item => item.repoFullName))
    for (const name of candidates) {
      const fullName = `${owner}/${name}`
      const existing = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
      if (existing.ok && existing.body !== undefined) {
        if (taken.has(fullName) && name !== candidates[candidates.length - 1]) continue
        const marker = await detectRepoMarker(owner, name).catch(() => undefined)
        return {
          owner,
          name,
          fullName,
          cloneUrl: String(existing.body.clone_url),
          htmlUrl: String(existing.body.html_url),
          created: false,
          markerOrigin: marker?.origin === 'created' ? 'created' : 'adopted',
        }
      }
      if (existing.status !== 404) {
        throw new Error(`GitHub repository lookup failed (${existing.status}): ${JSON.stringify(existing.body)}`)
      }
      if (!canCreate) {
        throw new Error(`GitHub repository ${owner}/${name} does not exist and the token cannot create it under ${owner}`)
      }
      const createPath = organization
        ? `/orgs/${encodeURIComponent(owner)}/repos`
        : '/user/repos'
      const created = await githubRequest(createPath, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          private: config.githubPrivate !== false,
          description: `云·大肥鱼工作区 ${record.title}`,
          auto_init: false,
        }),
      })
      if (created.ok && created.body !== undefined) {
        return {
          owner,
          name,
          fullName,
          cloneUrl: String(created.body.clone_url),
          htmlUrl: String(created.body.html_url),
          created: true,
          markerOrigin: 'created',
        }
      }
      if (created.status === 422) {
        const raced = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
        if (raced.ok && raced.body !== undefined) {
          return {
            owner,
            name,
            fullName,
            cloneUrl: String(raced.body.clone_url),
            htmlUrl: String(raced.body.html_url),
            created: false,
            markerOrigin: 'adopted',
          }
        }
      }
      if (name === candidates[candidates.length - 1]) {
        throw new Error(`GitHub repository creation failed (${created.status}): ${JSON.stringify(created.body)}`)
      }
    }
    throw new Error('GitHub repository creation failed')
  }

  /** Return the configured remote URL, if any. */
  async function remoteUrl(directory) {
    const remotes = await git(directory, ['remote', '-v'])
    if (!remotes.ok) return undefined
    for (const line of remotes.out.split(/\r?\n/)) {
      const match = /^(\S+)\s+(\S+)\s+\((fetch|push)\)$/.exec(line.trim())
      if (match !== null) return match[2]
    }
    return undefined
  }

  /** Add or replace origin. */
  async function setOrigin(directory, url) {
    const existing = await remoteUrl(directory)
    if (existing === undefined) {
      gitOrThrow(await git(directory, ['remote', 'add', 'origin', url]), 'git remote add origin')
    } else {
      gitOrThrow(await git(directory, ['remote', 'set-url', 'origin', url]), 'git remote set-url origin')
    }
  }

  /** Ensure a local Git identity so an initial commit can succeed. */
  async function ensureIdentity(directory) {
    const name = await git(directory, ['config', 'user.name'])
    if (!name.ok || name.out === '') {
      await git(directory, ['config', 'user.name', 'DeepSeek Harness'])
    }
    const email = await git(directory, ['config', 'user.email'])
    if (!email.ok || email.out === '') {
      await git(directory, ['config', 'user.email', 'dsh@localhost'])
    }
  }

  /** Create the local repository and an initial commit. */
  async function initializeRepository(directory) {
    let initialized = await git(directory, ['init', '-b', 'main'])
    if (!initialized.ok) {
      initialized = await git(directory, ['init'])
      if (!initialized.ok) throw new Error(`git init failed: ${initialized.err}`)
      await git(directory, ['symbolic-ref', 'HEAD', 'refs/heads/main'])
    }
    const ignoreFile = path.join(directory, '.gitignore')
    if (!existsSync(ignoreFile)) {
      await fs.writeFile(ignoreFile, [
        'node_modules/',
        '.env',
        '.DSH/',
        'dist/',
        'build/',
        '.venv/',
        '__pycache__/',
        '*.log',
        '',
      ].join('\n'), 'utf8')
    }
    await ensureIdentity(directory)
    const added = await git(directory, ['add', '-A'])
    if (added.ok) {
      const commit = await git(directory, ['commit', '-m', 'Initial commit'])
      if (!commit.ok && !/nothing to commit|no changes added/i.test(commit.err)) {
        throw new Error(`git commit failed: ${commit.err}`)
      }
    }
    const branch = await git(directory, ['branch', '--show-current'])
    return branch.ok && branch.out !== '' ? branch.out : 'main'
  }

  /** Push a branch with the token as a transient HTTP header when applicable. */
  async function pushBranch(directory, branch, token) {
    const remote = await remoteUrl(directory)
    if (remote === undefined) return { ok: false, error: 'no remote configured' }
    const info = parseRemoteInfo(remote)
    const args = ['push', '-u', 'origin', branch]
    if (token !== '' && info?.kind === 'github') {
      if (githubTokenLogin === '' && githubOwner === '') {
        try { await githubOwnerInfo() } catch { /* fall back to Bearer */ }
      }
      const auth = `http.extraheader=${gitAuthHeader(token)}`
      const result = await git(directory, ['-c', auth, ...args])
      if (result.ok) return { ok: true }
      const fallback = await git(directory, ['-c', auth, 'push', '-u', 'origin', 'HEAD'])
      if (fallback.ok) return { ok: true }
      return { ok: false, error: fallback.err || result.err }
    }
    const result = await git(directory, args)
    return result.ok ? { ok: true } : { ok: false, error: result.err }
  }

  /** Clone a known remote into an empty workspace directory. */
  async function cloneRepository(directory, url, token) {
    const info = parseRemoteInfo(url)
    const auth = githubAuthArgs(token, info?.kind)
    const clone = await git(directory, [...auth, 'clone', '--origin', 'origin', url, '.'])
    if (!clone.ok) throw new Error(`git clone failed: ${clone.err}`)
  }

  /** Adopt an existing remote repository into a workspace directory. */
  async function adoptRepository(directory, url, record, token) {
    const info = parseRemoteInfo(url)
    const empty = await isDirectoryEmpty(directory)
    if (empty) {
      await cloneRepository(directory, url, token)
    } else {
      const initialized = await git(directory, ['init'])
      if (!initialized.ok) throw new Error(`git init failed: ${initialized.err}`)
      await git(directory, ['symbolic-ref', 'HEAD', 'refs/heads/main'])
      await setOrigin(directory, url)
      const fetch = await git(directory, [...githubAuthArgs(token, info?.kind), 'fetch', 'origin'])
      if (!fetch.ok) throw new Error(`git fetch failed: ${fetch.err}`)
      let branch = 'main'
      const head = await git(directory, ['remote', 'show', 'origin'])
      if (head.ok) {
        const match = /HEAD branch:\s*(\S+)/.exec(head.out)
        if (match !== null) branch = match[1]
      }
      const checkout = await git(directory, ['checkout', '-B', branch, '--track', `origin/${branch}`])
      if (!checkout.ok) {
        const forced = await git(directory, ['checkout', '-f', '-B', branch, `origin/${branch}`])
        if (!forced.ok) throw new Error(`git checkout failed: ${forced.err || checkout.err}`)
      }
    }
    record.remoteUrl = url
    record.remoteHost = info?.kind ?? null
    record.repoFullName = info?.fullName ?? record.repoFullName ?? null
    record.repoName = info?.repo ?? record.repoName ?? null
    if (!record.markerOrigin) record.markerOrigin = 'adopted'
  }

  /** Generate and commit README.md, AGENTS.md, and the cloud marker once per repository. */
  async function ensureWorkspaceDocs(directory, workspace, record, goal = '') {
    const root = await repositoryRoot(directory)
    const readmePath = path.join(root, 'README.md')
    const agentsPath = path.join(root, 'AGENTS.md')
    const markerPath = path.join(root, MARKER_FILE)
    const title = workspace.title || path.basename(directory)
    const createdAt = workspace.createdAt || new Date().toISOString()
    const remote = record.remoteUrl || 'not configured'
    const about = [
      '## About this project',
      '',
      `${title} is a 云·大肥鱼工作区 (cloud workspace) managed as a Git repository by the workspace-calendar plugin. Each task is a branch; the plugin provides a calendar for browsing workspace lifetimes and a GIT map for cloud-repository status.`,
      '',
    ].join('\n')
    const goalSection = [
      '## Branch goal',
      '',
      goal || '',
      '',
    ].join('\n')
    const cloudSection = [
      '## Cloud workspace',
      '',
      'This workspace is a 云·大肥鱼工作区 managed by the workspace-calendar plugin. The plugin tracks it in the calendar and keeps its repository synchronized with the configured cloud remote. The `.dsh-cloud.json` marker identifies repositories created or adopted by the plugin.',
      '',
    ].join('\n')
    const agentsCloudNote = `<!-- ${MARKER_TOKEN}: managed by ${PLUGIN_NAME} -->`
    const hasReadme = existsSync(readmePath)
    const hasAgents = existsSync(agentsPath)
    let changed = false
    if (hasReadme) {
      const current = await fs.readFile(readmePath, 'utf8')
      let next = current.replace(/^- Workspace path: .*$/m, '').replace(/\n{3,}/g, '\n\n')
      if (!/^## About this project$/m.test(next)) {
        next = /^## Tasks and branches$/m.test(next)
          ? next.replace(/^## Tasks and branches$/m, `${about}\n## Tasks and branches`)
          : `${next.trimEnd()}\n\n${about}`
      }
      if (!/^## Branch goal$/m.test(next)) {
        next = /^## Tasks and branches$/m.test(next)
          ? next.replace(/^## Tasks and branches$/m, `${goalSection}\n## Tasks and branches`)
          : `${next.trimEnd()}\n\n${goalSection}`
      }
      if (record.managed === true && !/^## Cloud workspace$/m.test(next)) {
        next = `${next.trimEnd()}\n\n${cloudSection}`
      }
      if (next !== current) {
        await fs.writeFile(readmePath, next, 'utf8')
        changed = true
      }
    }
    if (!hasReadme) {
      await fs.writeFile(readmePath, [
        `# ${title}`,
        '',
        `${title} is a 云·大肥鱼工作区 (cloud workspace) managed as a Git repository by the workspace-calendar plugin.`,
        '',
        `- Created: ${createdAt}`,
        `- Remote: ${remote}`,
        '',
        about,
        goalSection,
        '## Tasks and branches',
        '',
        'This workspace is one Git repository. Each task is a separate Git branch; multiple tasks may share a branch. The plugin creates a worktree for a task when its agent starts, when it is opened in VS Code, or when it is explicitly opened.',
        '',
        '## Calendar',
        '',
        'The workspace calendar panel shows this workspace from its creation time to its archive time, or to the configured default lifetime when no archive time exists. Open the panel from the left navigation to browse workspaces and tasks.',
        '',
        cloudSection,
        '## Notes',
        '',
        'This file is generated once by the plugin. Edit it freely; the plugin will not overwrite an existing file.',
        '',
      ].join('\n'), 'utf8')
      changed = true
    }
    if (!hasAgents) {
      await fs.writeFile(agentsPath, [
        `# Agent instructions for ${title}`,
        '',
        'This workspace is one Git repository. Tasks are Git branches, not separate repositories.',
        '',
        '- Work on the branch assigned to the task by the workspace-calendar plugin. Do not switch branches or create a new repository unless the task requires it.',
        "- Use the task's worktree as the working directory. Keep changes scoped to the workspace.",
        '- Do not rewrite README.md or AGENTS.md unless the task requires it; the plugin generates them once.',
        '- Keep the repository history readable: commit coherent changes with descriptive messages.',
        "- The workspace calendar panel lists tasks and their branches; use it to open a task's conversation or VS Code worktree.",
        '',
        '## Cloud workspace',
        '',
        'This workspace is a 云·大肥鱼工作区 managed by the workspace-calendar plugin. The GIT map panel lists its cloud-repository status.',
        '',
        agentsCloudNote,
        '',
        AGENTS_PUSH_NOTE,
        '',
        'This file is generated once by the plugin. Edit it freely; the plugin will not overwrite an existing file.',
        '',
      ].join('\n'), 'utf8')
      changed = true
    } else if (record.managed === true) {
      const current = await fs.readFile(agentsPath, 'utf8')
      let next = current
      if (!AGENTS_CLOUD_NOTE_PATTERN.test(next)) {
        next = `${next.trimEnd()}\n\n${agentsCloudNote}\n`
      } else if (!next.includes(agentsCloudNote)) {
        next = next.replace(AGENTS_CLOUD_NOTE_PATTERN, agentsCloudNote)
      }
      if (!next.includes(PUSH_NOTE_TOKEN)) {
        next = `${next.trimEnd()}\n\n${AGENTS_PUSH_NOTE}\n`
      }
      if (next !== current) {
        await fs.writeFile(agentsPath, next, 'utf8')
        changed = true
      }
    }
    if (record.managed === true) {
      const nextMarker = `${JSON.stringify(markerPayload(workspace, record), null, 2)}\n`
      const currentMarker = existsSync(markerPath) ? await fs.readFile(markerPath, 'utf8') : undefined
      if (currentMarker !== nextMarker) {
        await fs.writeFile(markerPath, nextMarker, 'utf8')
        changed = true
      }
    } else if (existsSync(markerPath)) {
      await fs.rm(markerPath, { force: true })
      changed = true
    }
    if (!changed) {
      if (record.managed === true) record.pushNoteReady = true
      return false
    }
    await ensureIdentity(root)
    const paths = ['README.md', 'AGENTS.md']
    if (existsSync(markerPath)) paths.push(MARKER_FILE)
    const added = await git(root, ['add', ...paths])
    if (!added.ok) throw new Error(`git add workspace docs failed: ${added.err}`)
    const commit = await git(root, ['commit', '-m', 'Update cloud workspace metadata'])
    if (!commit.ok && !/nothing to commit|no changes added/i.test(commit.err)) {
      throw new Error(`git commit workspace docs failed: ${commit.err}`)
    }
    if (record.managed === true) record.pushNoteReady = true
    return true
  }

  /** Remove the cloud marker and generated cloud sections from a demoted workspace. */
  async function removeCloudDocs(directory) {
    const root = await repositoryRoot(directory)
    const markerPath = path.join(root, MARKER_FILE)
    let changed = false
    if (existsSync(markerPath)) {
      await fs.rm(markerPath, { force: true })
      changed = true
    }
    const readmePath = path.join(root, 'README.md')
    if (existsSync(readmePath)) {
      const current = await fs.readFile(readmePath, 'utf8')
      const next = current.replace(/\n## Cloud workspace\n[\s\S]*?(?=\n## |\n*$)/, '\n').replace(/\n{3,}/g, '\n\n')
      if (next !== current) {
        await fs.writeFile(readmePath, next, 'utf8')
        changed = true
      }
    }
    const agentsPath = path.join(root, 'AGENTS.md')
    if (existsSync(agentsPath)) {
      const current = await fs.readFile(agentsPath, 'utf8')
      const next = current.replace(AGENTS_CLOUD_NOTE_REMOVAL, '\n')
      if (next !== current) {
        await fs.writeFile(agentsPath, next, 'utf8')
        changed = true
      }
    }
    if (!changed) return false
    await ensureIdentity(root)
    await git(root, ['add', '-A', '--', 'README.md', 'AGENTS.md', MARKER_FILE])
    const commit = await git(root, ['commit', '-m', 'Remove cloud workspace metadata'])
    if (!commit.ok && !/nothing to commit|no changes added/i.test(commit.err)) {
      throw new Error(`git commit failed: ${commit.err}`)
    }
    return true
  }

  /** Live Git facts for one workspace directory, cached briefly. */
  async function workspaceGitInfo(directory, options = {}) {
    const key = pathKey(directory)
    if (options.fresh !== true) {
      const cached = gitInfoCache.get(key)
      if (cached !== undefined && Date.now() - cached.at < GIT_INFO_TTL_MS) return cached.value
    }
    const value = {
      exists: existsSync(directory),
      empty: false,
      hasGit: false,
      root: null,
      remoteUrl: null,
      remoteHost: null,
      repoFullName: null,
      repoName: null,
      branch: null,
    }
    if (value.exists) {
      value.empty = await isDirectoryEmpty(directory)
      const hasGit = await git(directory, ['rev-parse', '--git-dir'])
      if (hasGit.ok) {
        value.hasGit = true
        value.root = await repositoryRoot(directory)
        value.remoteUrl = (await remoteUrl(directory)) ?? null
        const info = parseRemoteInfo(value.remoteUrl)
        if (info !== undefined) {
          value.remoteHost = info.kind
          value.repoFullName = info.fullName
          value.repoName = info.repo
        }
        const branch = await git(directory, ['rev-parse', '--abbrev-ref', 'HEAD'])
        if (branch.ok && branch.out !== '') value.branch = branch.out
      }
    }
    gitInfoCache.set(key, { at: Date.now(), value })
    return value
  }

  /** Ensure one managed workspace has a Git repository, docs, marker, and remote. */
  function ensureWorkspaceRepository(workspaceId) {
    const key = String(workspaceId)
    const running = repoSetup.get(key)
    if (running !== undefined) return running
    const run = runEnsureWorkspaceRepository(key).finally(() => { repoSetup.delete(key) })
    repoSetup.set(key, run)
    return run
  }

  /** Run one repository setup; every concurrent caller awaits the same promise. */
  async function runEnsureWorkspaceRepository(workspaceId) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) return
    await ensureStateLoaded()
    const id = String(workspace.id)
    const record = state.workspaces[id]
    if (record === undefined || record.managed !== true) return
    const directory = workspace.path
    if (!existsSync(directory)) {
      await withState(st => {
        const current = st.workspaces[id]
        if (current !== undefined) {
          current.gitStatus = 'missing-path'
          current.gitError = `workspace directory is missing: ${directory}`
        }
      })
      return
    }
    try {
      const token = await resolveGithubToken()
      const hasGit = await git(directory, ['rev-parse', '--git-dir'])
      if (!hasGit.ok) {
        if (record.linkUrl) {
          await adoptRepository(directory, record.linkUrl, record, token)
        } else if (record.remoteUrl && await isDirectoryEmpty(directory)) {
          await cloneRepository(directory, record.remoteUrl, token)
        } else {
          await initializeRepository(directory)
        }
      }
      const existingRemote = await remoteUrl(directory)
      if (existingRemote === undefined && record.linkUrl) {
        await setOrigin(directory, record.linkUrl)
      }
      let remoteCreated = false
      let currentRemote = await remoteUrl(directory)
      if (currentRemote === undefined && record.createRemote === true && record.localOnly !== true && token !== '') {
        const repository = await ensureGithubRepository(record)
        await setOrigin(directory, repository.cloneUrl)
        record.remoteUrl = repository.cloneUrl
        record.remoteHost = 'github'
        record.repoName = repository.name
        record.repoFullName = repository.fullName
        const createdByPlugin = repository.created === true || repository.markerOrigin === 'created'
        record.createdByPlugin = createdByPlugin
        record.markerOrigin = createdByPlugin ? 'created' : (record.markerOrigin ?? 'adopted')
        remoteCreated = true
        currentRemote = repository.cloneUrl
      }
      if (currentRemote !== undefined) {
        record.remoteUrl = currentRemote
        const info = parseRemoteInfo(currentRemote)
        if (info !== undefined) {
          record.remoteHost = info.kind
          record.repoFullName = info.fullName
          record.repoName = info.repo
        }
      }
      if (record.originChecked !== true) {
        const remoteInfo = parseRemoteInfo(record.remoteUrl)
        if (remoteInfo?.kind === 'github' && typeof record.repoFullName === 'string' && record.repoFullName.includes('/') && token !== '' && record.markerOrigin !== 'created') {
          const [owner, name] = record.repoFullName.split('/')
          try {
            const repo = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
            const description = String(repo.body?.description ?? '')
            if (repo.ok && /DeepSeek Harness workspace|云·大肥鱼工作区/i.test(description)) {
              record.createdByPlugin = true
              record.markerOrigin = 'created'
            }
            record.originChecked = true
          } catch (error) {
            ctx.logger.warn(`workspace-calendar: repository origin check failed: ${String(error)}`)
          }
        } else if (remoteInfo?.kind !== 'github' || token !== '' || record.markerOrigin === 'created') {
          record.originChecked = true
        }
      }
      const docsChanged = await ensureWorkspaceDocs(directory, workspace, record)
      if ((remoteCreated || docsChanged) && autoPush && currentRemote !== undefined) {
        const branchResult = await git(directory, ['branch', '--show-current'])
        const branch = branchResult.ok && branchResult.out !== '' ? branchResult.out : 'main'
        const pushed = await pushBranch(directory, branch, token)
        if (!pushed.ok) ctx.logger.warn(`workspace-calendar: docs push failed: ${pushed.error}`)
      }
      await withState(st => {
        const current = st.workspaces[id]
        if (current !== undefined) {
          current.gitStatus = 'ok'
          current.gitError = null
          current.docsReady = true
          current.markerReady = true
          current.originChecked = record.originChecked === true
          current.pushNoteReady = record.pushNoteReady === true
          current.managed = true
          if (record.remoteUrl !== undefined && record.remoteUrl !== null) current.remoteUrl = record.remoteUrl
          if (record.remoteHost !== undefined && record.remoteHost !== null) current.remoteHost = record.remoteHost
          if (record.repoName !== undefined && record.repoName !== null) current.repoName = record.repoName
          if (record.repoFullName !== undefined && record.repoFullName !== null) current.repoFullName = record.repoFullName
          if (record.markerOrigin !== undefined && record.markerOrigin !== null) current.markerOrigin = record.markerOrigin
          if (record.createdByPlugin !== undefined) current.createdByPlugin = record.createdByPlugin
          if (record.linkUrl !== undefined) current.linkUrl = record.linkUrl
          if (record.linkFullName !== undefined) current.linkFullName = record.linkFullName
        }
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await withState(st => {
        const current = st.workspaces[id]
        if (current !== undefined) {
          current.gitStatus = 'error'
          current.gitError = message
        }
      })
      ctx.logger.warn(`workspace-calendar: repository setup failed for ${workspace.title}: ${message}`)
    }
  }

  /** Schedule one repository setup without overlapping attempts. */
  function scheduleEnsure(workspaceId) {
    const id = String(workspaceId)
    ensureAttempts.set(id, Date.now())
    void ensureWorkspaceRepository(id)
      .catch(error => { ctx.logger.warn(`workspace-calendar: ensure failed: ${String(error)}`) })
  }

  /** Rename generated task branches to readable slugs from live session titles. */
  /** Ask the session's model for a short English branch summary. */
  async function summarizeBranchName(agent, text) {
    const llm = ctx.get('llm')
    if (llm === undefined || typeof llm.stream !== 'function') return ''
    const header = agent.session?.requestHeader?.()
    const config = header?.config
    const titleSnapshot = ctx.get('sessionTitle')?.get(agent.session)
    const sourceRoute = titleSnapshot?.source
    const provider = config?.provider ?? agent.options?.provider ?? sourceRoute?.provider
    const model = config?.model ?? agent.options?.model ?? sourceRoute?.model?.model
    if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') return ''
    const system = [
      'You name Git branches for an AI coding session.',
      'Summarize the user request in English for a branch name.',
      'Use at most 20 characters, lowercase words separated by hyphens.',
      'Return only the summary, without quotes, punctuation, or explanation.',
    ].join('\n')
    const messages = [{
      role: 'user',
      content: [{ type: 'text', text: String(text ?? '').slice(0, 4000) }],
    }]
    let output = ''
    let finish
    try {
      const signal = AbortSignal.timeout(BRANCH_NAMING_TIMEOUT_MS)
      for await (const chunk of llm.stream({
        provider,
        model,
        system,
        messages,
        maxTokens: 64,
        sessionId: agent.session.id,
        signal,
      })) {
        if (chunk.type === 'text-delta') output += chunk.text
        else if (chunk.type === 'finish') finish = chunk.reason
      }
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: branch summary failed for ${agent.id}: ${String(error)}`)
      return ''
    }
    if (finish !== undefined && finish.kind !== 'stop' && finish.kind !== 'max-tokens') return ''
    return output
  }

  /** Rename new task branches to task-<English summary of the first prompt>. */
  async function autoNameTaskBranches(workspaces) {
    const agents = ctx.get('agents')
    const sessionTitle = ctx.get('sessionTitle')
    if (agents === undefined || sessionTitle === undefined) return
    for (const workspace of workspaces) {
      const record = state.workspaces[String(workspace.id)]
      if (record === undefined || record.managed !== true) continue
      for (const [sessionId, task] of Object.entries(record.tasks ?? {})) {
        if (task.deletedAt) continue
        if (task.autoBranch === false) continue
        // Only tasks created with the summary naming scheme; existing
        // branches keep their names.
        if (task.branchNaming !== 'summary') continue
        if (task.branch !== generatedBranch(sessionId)) continue
        const retryAt = branchNamingRetryAt.get(sessionId)
        if (retryAt !== undefined && Date.now() < retryAt) continue
        const agent = agents.get(sessionId)
        if (agent === undefined) continue
        let title
        try { title = sessionTitle.get(agent.session)?.title } catch { title = undefined }
        if (typeof title !== 'string' || title === '') continue
        await withState(st => {
          const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
          if (current !== undefined) current.goal = title
        })
        const firstText = firstUserMessageText(agent.session) || title
        const summary = await summarizeBranchName(agent, firstText)
        const slug = branchSummarySlug(summary) || branchSummarySlug(title)
        if (slug === '') {
          branchNamingRetryAt.set(sessionId, Date.now() + BRANCH_NAMING_RETRY_MS)
          continue
        }
        const target = `task-${slug}`
        if (target === task.branch) {
          await withState(st => {
            const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
            if (current !== undefined) current.autoBranch = false
          })
          branchNamingRetryAt.delete(sessionId)
          continue
        }
        const branches = await listBranches(workspace.path)
        if (branches.includes(target)) {
          await withState(st => {
            const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
            if (current !== undefined) {
              current.branch = target
              current.worktreePath = null
              current.autoBranch = false
            }
          })
          branchNamingRetryAt.delete(sessionId)
          continue
        }
        const renamed = await git(workspace.path, ['branch', '-m', task.branch, target])
        if (!renamed.ok) {
          ctx.logger.warn(`workspace-calendar: branch rename failed for ${sessionId}: ${renamed.err || renamed.out || 'git failed'}`)
          branchNamingRetryAt.set(sessionId, Date.now() + BRANCH_NAMING_RETRY_MS)
          continue
        }
        await withState(st => {
          const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
          if (current !== undefined) {
            current.branch = target
            current.autoBranch = false
          }
        })
        branchNamingRetryAt.delete(sessionId)
        const token = await resolveGithubToken()
        if (token !== '' && autoPush) {
          const pushed = await pushBranch(workspace.path, target, token)
          if (!pushed.ok) ctx.logger.warn(`workspace-calendar: readable branch push failed: ${pushed.error}`)
          const remote = await remoteUrl(workspace.path)
          if (remote !== undefined && /github\.com/i.test(remote)) {
            const auth = `http.extraheader=${gitAuthHeader(token)}`
            await git(workspace.path, ['-c', auth, 'push', 'origin', '--delete', task.branch])
          }
        }
      }
    }
  }

  /** Promote a workspace to a cloud workspace and start its repository setup. */
  async function promoteWorkspace(workspaceId, intent = {}) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    const id = String(workspace.id)
    await withState(st => {
      const record = ensureWorkspaceRecord(st, workspace, true)
      record.managed = true
      record.gitStatus = 'pending'
      record.gitError = null
      record.createRemote = intent.create === true
      record.localOnly = intent.localOnly === true
      if (typeof intent.repoUrl === 'string' && intent.repoUrl !== '') record.linkUrl = intent.repoUrl
      if (typeof intent.repoFullName === 'string' && intent.repoFullName !== '') record.linkFullName = intent.repoFullName
      if (typeof intent.repoName === 'string' && intent.repoName !== '') record.repoName = slugify(intent.repoName)
      if (intent.origin === 'created' || intent.origin === 'adopted') record.markerOrigin = intent.origin
      else if (!record.markerOrigin) record.markerOrigin = 'adopted'
      if (typeof intent.repoUrl === 'string' && intent.repoUrl !== '') {
        const info = parseRemoteInfo(intent.repoUrl)
        if (info !== undefined) {
          record.remoteHost = info.kind
          record.repoFullName = info.fullName
          record.repoName = info.repo
        }
      }
      delete st.pending[pathKey(workspace.path)]
    })
    await ensureWorkspaceRepository(id)
    const record = state.workspaces[id]
    return { ok: true, workspaceId: id, managed: true, gitStatus: record?.gitStatus ?? 'pending', error: record?.gitError ?? null }
  }

  /** Demote a cloud workspace back to a regular workspace. */
  async function demoteWorkspace(workspaceId, options = {}) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    await ensureStateLoaded()
    const id = String(workspace.id)
    const record = state.workspaces[id]
    if (record === undefined || record.managed !== true) {
      return { ok: true, workspaceId: id, managed: false, deleted: false, deleteError: null }
    }
    const directory = workspace.path
    const deleteRepo = options.deleteRepo !== false
    const repoFullName = record.repoFullName
    let deleted = false
    let deleteError = null
    const token = await resolveGithubToken()
    if (deleteRepo && record.createdByPlugin === true && typeof repoFullName === 'string' && repoFullName.includes('/') && token !== '') {
      const shared = Object.values(state.workspaces).some(item => item.workspaceId !== id && item.managed === true && item.repoFullName === repoFullName)
      if (!shared) {
        const [owner, name] = repoFullName.split('/')
        try {
          const response = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, { method: 'DELETE' })
          if (response.ok || response.status === 404) deleted = true
          else deleteError = `GitHub ${response.status}: ${JSON.stringify(response.body)}`
        } catch (error) {
          deleteError = String(error?.message ?? error)
        }
      }
    }
    if (existsSync(directory)) {
      const remote = await remoteUrl(directory)
      if (remote !== undefined) {
        await git(directory, ['remote', 'remove', 'origin'])
      }
      try {
        await removeCloudDocs(directory)
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: removing cloud docs failed: ${String(error)}`)
      }
    }
    await withState(st => {
      const current = st.workspaces[id]
      if (current !== undefined) {
        current.managed = false
        current.gitStatus = 'unmanaged'
        current.gitError = null
        current.remoteUrl = null
        current.remoteHost = null
        current.repoFullName = null
        current.createdByPlugin = false
        current.markerOrigin = null
        current.createRemote = false
        current.localOnly = false
        current.linkUrl = null
        current.linkFullName = null
        current.docsReady = false
      }
    })
    gitInfoCache.delete(pathKey(directory))
    return { ok: true, workspaceId: id, managed: false, deleted, deleteError }
  }

  /** Link an existing cloud repository to a workspace and promote it. */
  async function linkWorkspace(workspaceId, repo) {
    const url = String(repo.url ?? '').trim()
    if (url === '') throw new Error('repository URL is required')
    const info = parseRemoteInfo(url)
    return promoteWorkspace(workspaceId, {
      create: false,
      repoUrl: url,
      repoFullName: repo.fullName ?? info?.fullName ?? '',
      repoName: repo.name ?? info?.repo ?? '',
      origin: repo.origin === 'created' ? 'created' : 'adopted',
    })
  }

  /** Remember the intent of an in-flight directory-flow addition. */
  async function prepareIntent(input) {
    const rawPath = String(input.path ?? '').trim()
    if (rawPath === '') throw new Error('path is required')
    let directory = path.resolve(rawPath)
    try { directory = await fs.realpath(directory) } catch { /* keep the resolved path */ }
    const intent = {
      path: directory,
      mode: input.mode === 'normal' ? 'normal' : 'cloud',
      create: input.create === true,
      localOnly: input.localOnly === true,
      repoUrl: typeof input.repoUrl === 'string' && input.repoUrl !== '' ? input.repoUrl : null,
      repoFullName: typeof input.repoFullName === 'string' && input.repoFullName !== '' ? input.repoFullName : null,
      repoName: typeof input.repoName === 'string' && input.repoName !== '' ? input.repoName : null,
      origin: input.origin === 'created' ? 'created' : 'adopted',
      at: Date.now(),
    }
    await withState(st => {
      if (!st.pending || typeof st.pending !== 'object') st.pending = {}
      st.pending[pathKey(intent.path)] = intent
    })
    return { ok: true, intent }
  }

  /** Inspect a directory before creating a cloud workspace. */
  async function inspectPath(input) {
    const directory = path.resolve(String(input.path ?? '').trim())
    const exists = existsSync(directory)
    if (!exists) return { ok: true, path: directory, exists: false, directory: false, empty: false, hasGit: false }
    let isDirectory = false
    try {
      const stat = await fs.stat(directory)
      isDirectory = stat.isDirectory()
    } catch { /* keep false */ }
    const empty = isDirectory ? await isDirectoryEmpty(directory) : false
    const info = isDirectory ? await workspaceGitInfo(directory, { fresh: true }) : { hasGit: false }
    return {
      ok: true,
      path: directory,
      exists,
      directory: isDirectory,
      empty,
      hasGit: info.hasGit === true,
      root: info.root ?? null,
      remoteUrl: info.remoteUrl ?? null,
      remoteHost: info.remoteHost ?? null,
      repoFullName: info.repoFullName ?? null,
      repoName: info.repoName ?? null,
      branch: info.branch ?? null,
    }
  }

  /** Detect whether a GitHub repository carries the plugin marker. */
  async function detectRepoMarker(owner, name) {
    const marker = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${encodeURIComponent(MARKER_FILE)}`)
    if (marker.ok && marker.body !== undefined && typeof marker.body.content === 'string' && marker.body.content !== '') {
      try {
        const text = Buffer.from(marker.body.content, 'base64').toString('utf8')
        const parsed = JSON.parse(text)
        if (parsed !== null && typeof parsed === 'object') {
          return {
            source: 'marker',
            origin: parsed.origin === 'created' ? 'created' : 'adopted',
            workspaceId: typeof parsed.workspaceId === 'string' ? parsed.workspaceId : null,
            workspaceTitle: typeof parsed.workspaceTitle === 'string' ? parsed.workspaceTitle : null,
          }
        }
      } catch { /* fall through to AGENTS.md */ }
    }
    const agents = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/AGENTS.md`)
    if (agents.ok && agents.body !== undefined && typeof agents.body.content === 'string' && agents.body.content !== '') {
      try {
        const text = Buffer.from(agents.body.content, 'base64').toString('utf8')
        if (text.includes(MARKER_TOKEN) || /generated once by the plugin/i.test(text) && /workspace calendar plugin/i.test(text)) {
          return { source: 'agents.md', origin: 'created', workspaceId: null, workspaceTitle: null }
        }
      } catch { /* not a plugin repository */ }
    }
    return undefined
  }

  /** List GitHub repositories under the configured owner and detect plugin markers. */
  async function listGithubRepos(owner, organization, refresh, knownFullNames = new Set()) {
    const cacheKey = `${owner}:${organization}`
    const cached = repoCache.get(cacheKey)
    if (refresh !== true && cached !== undefined && Date.now() - cached.at < REPO_CACHE_TTL_MS) return cached.repos
    const raw = []
    for (let page = 1; page <= MAX_GITHUB_PAGES; page += 1) {
      const pathname = organization
        ? `/orgs/${encodeURIComponent(owner)}/repos?per_page=100&page=${page}&sort=updated`
        : (owner.toLowerCase() === githubTokenLogin.toLowerCase()
          ? `/user/repos?affiliation=owner&per_page=100&page=${page}&sort=updated`
          : `/users/${encodeURIComponent(owner)}/repos?per_page=100&page=${page}&sort=updated`)
      const response = await githubRequest(pathname)
      if (!response.ok || !Array.isArray(response.body)) {
        throw new Error(`GitHub repository listing failed (${response.status})`)
      }
      raw.push(...response.body)
      if (response.body.length < 100) break
    }
    const repos = []
    for (let index = 0; index < raw.length; index += 4) {
      const slice = raw.slice(index, index + 4)
      await Promise.all(slice.map(async repo => {
        const fullName = String(repo.full_name ?? `${owner}/${repo.name}`)
        const description = typeof repo.description === 'string' ? repo.description : ''
        // The plugin writes a recognizable description when it creates a
        // repository. Check the marker only for those repositories and for
        // repositories already linked to a local workspace; a large account
        // would otherwise cost two API requests per repository.
        const candidate = knownFullNames.has(fullName)
          || /DeepSeek Harness workspace|云·大肥鱼工作区/i.test(description)
        let marker
        if (candidate && typeof repo.size === 'number' && repo.size > 0) {
          try { marker = await detectRepoMarker(owner, repo.name) } catch { marker = undefined }
        }
        repos.push({
          name: String(repo.name),
          fullName,
          owner: String(repo.owner?.login ?? owner),
          description,
          private: repo.private === true,
          htmlUrl: String(repo.html_url ?? ''),
          cloneUrl: String(repo.clone_url ?? ''),
          defaultBranch: typeof repo.default_branch === 'string' ? repo.default_branch : null,
          updatedAt: typeof repo.updated_at === 'string' ? repo.updated_at : null,
          pushedAt: typeof repo.pushed_at === 'string' ? repo.pushed_at : null,
          createdByPlugin: marker?.origin === 'created' || marker?.source === 'agents.md',
          markerOrigin: marker?.origin ?? null,
          markerSource: marker?.source ?? null,
          markerWorkspaceId: marker?.workspaceId ?? null,
          markerWorkspaceTitle: marker?.workspaceTitle ?? null,
        })
      }))
    }
    repos.sort((left, right) => String(right.pushedAt ?? right.updatedAt ?? '').localeCompare(String(left.pushedAt ?? left.updatedAt ?? '')))
    repoCache.set(cacheKey, { at: Date.now(), repos })
    return repos
  }

  /** Index local workspaces by the cloud repository they point at. */
  async function workspaceRepoIndex() {
    const map = new Map()
    for (const workspace of ctx.workspaceRegistry.list()) {
      const id = String(workspace.id)
      const record = state.workspaces[id]
      const managed = record?.managed === true
      const gitInfo = await workspaceGitInfo(workspace.path)
      const repoFullName = managed ? (record?.repoFullName ?? gitInfo.repoFullName) : gitInfo.repoFullName
      if (typeof repoFullName === 'string' && repoFullName !== '') {
        map.set(repoFullName, {
          workspaceId: id,
          title: workspace.title,
          createdByPlugin: managed ? (record?.createdByPlugin === true || record?.markerOrigin === 'created') : false,
        })
      }
    }
    return map
  }

  /** Search GitHub repositories under the configured owner and annotate local links. */
  async function searchGithubRepos(rawQuery, owner, organization) {
    const query = rawQuery.trim()
    if (query === '') return []
    const cacheKey = `${owner}:${organization}:${query.toLowerCase()}`
    const cached = searchCache.get(cacheKey)
    if (cached !== undefined && Date.now() - cached.at < 30_000) return cached.repos
    const qualifier = query.includes('/')
      ? `repo:${query}`
      : `${query} ${organization ? `org:${owner}` : `user:${owner}`}`
    const response = await githubRequest(`/search/repositories?q=${encodeURIComponent(qualifier)}&per_page=30&sort=updated&order=desc`)
    if (!response.ok || response.body === undefined || !Array.isArray(response.body.items)) {
      throw new Error(`GitHub repository search failed (${response.status})`)
    }
    const known = await workspaceRepoIndex()
    const knownFullNames = new Set(known.keys())
    const repos = []
    const raw = response.body.items
    for (let index = 0; index < raw.length; index += 4) {
      const slice = raw.slice(index, index + 4)
      await Promise.all(slice.map(async repo => {
        const fullName = String(repo.full_name ?? `${repo.owner?.login ?? owner}/${repo.name}`)
        const description = typeof repo.description === 'string' ? repo.description : ''
        const local = known.get(fullName)
        // The plugin writes a recognizable description when it creates a
        // repository, so only those results need the marker check.
        const candidate = local !== undefined || /DeepSeek Harness workspace|云·大肥鱼工作区/i.test(description)
        let marker
        if (candidate && typeof repo.size === 'number' && repo.size > 0) {
          try { marker = await detectRepoMarker(repo.owner?.login ?? owner, repo.name) } catch { marker = undefined }
        }
        repos.push({
          name: String(repo.name),
          fullName,
          owner: String(repo.owner?.login ?? owner),
          description,
          private: repo.private === true,
          htmlUrl: String(repo.html_url ?? ''),
          cloneUrl: String(repo.clone_url ?? ''),
          defaultBranch: typeof repo.default_branch === 'string' ? repo.default_branch : null,
          updatedAt: typeof repo.updated_at === 'string' ? repo.updated_at : null,
          pushedAt: typeof repo.pushed_at === 'string' ? repo.pushed_at : null,
          createdByPlugin: marker?.origin === 'created' || marker?.source === 'agents.md' || local?.createdByPlugin === true,
          markerOrigin: marker?.origin ?? (local?.createdByPlugin === true ? 'created' : null),
          markerSource: marker?.source ?? null,
          markerWorkspaceId: marker?.workspaceId ?? null,
          markerWorkspaceTitle: marker?.workspaceTitle ?? null,
          workspaceId: local?.workspaceId ?? null,
          workspaceTitle: local?.title ?? null,
          previousWorkspaceTitle: null,
          orphan: local === undefined,
        })
      }))
    }
    const previous = new Map()
    for (const record of Object.values(state.workspaces)) {
      if (ctx.workspaceRegistry.get(record.workspaceId) === undefined && typeof record.repoFullName === 'string') {
        previous.set(record.repoFullName, record.title)
      }
    }
    for (const repo of repos) {
      repo.previousWorkspaceTitle = previous.get(repo.fullName) ?? null
    }
    repos.sort((left, right) => String(right.pushedAt ?? right.updatedAt ?? '').localeCompare(String(left.pushedAt ?? left.updatedAt ?? '')))
    searchCache.set(cacheKey, { at: Date.now(), repos })
    return repos
  }

  /** Refresh GitHub repository counts in the background without blocking the GIT map. */
  async function refreshRepoSummary() {
    if (repoSummaryInFlight) return
    repoSummaryInFlight = true
    try {
      const token = await resolveGithubToken()
      if (token === '') return
      const { owner, organization } = await githubOwnerInfo()
      const known = await workspaceRepoIndex()
      const knownFullNames = new Set(known.keys())
      for (const record of Object.values(state.workspaces)) if (typeof record.repoFullName === 'string' && record.repoFullName !== '') knownFullNames.add(record.repoFullName)
      const repos = await listGithubRepos(owner, organization, true, knownFullNames)
      let pluginRepos = 0
      let orphanRepos = 0
      let linkedRepos = 0
      for (const repo of repos) {
        const linked = known.get(repo.fullName)
        if (linked !== undefined) {
          linkedRepos += 1
          if (linked.createdByPlugin === true) repo.createdByPlugin = true
        }
        if (repo.createdByPlugin) pluginRepos += 1
        if (linked === undefined && (repo.createdByPlugin || repo.markerOrigin !== null)) orphanRepos += 1
      }
      repoSummaryCache.at = Date.now()
      repoSummaryCache.pluginRepos = pluginRepos
      repoSummaryCache.orphanRepos = orphanRepos
      repoSummaryCache.linkedRepos = linkedRepos
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: repository summary refresh failed: ${String(error)}`)
    } finally {
      repoSummaryInFlight = false
    }
  }

  /** Poll workspaces and sessions, assigning branches and archive times. */
  async function tick() {
    if (stopped || tickRunning) return
    tickRunning = true
    try {
      await ensureStateLoaded()
      const workspaces = ctx.workspaceRegistry.list()
      const archived = new Set(ctx.workspaceRegistry.archivedSessionIds.map(String))
      const snapshots = await ctx.sessionPersistence.list()
      const headers = new Map(snapshots.map(snapshot => [String(snapshot.header.id), snapshot.header]))
      const now = new Date().toISOString()
      await withState(st => {
        if (!st.pending || typeof st.pending !== 'object') st.pending = {}
        for (const [key, intent] of Object.entries(st.pending)) {
          if (Date.now() - Number(intent.at ?? 0) > PENDING_TTL_MS) delete st.pending[key]
        }
        for (const workspace of workspaces) {
          const id = String(workspace.id)
          const key = pathKey(workspace.path)
          const intent = st.pending[key]
          let record = st.workspaces[id]
          if (intent !== undefined && intent.mode === 'cloud') {
            record = ensureWorkspaceRecord(st, workspace, true)
            record.managed = true
            record.gitStatus = 'pending'
            record.gitError = null
            record.createRemote = intent.create === true
            record.localOnly = intent.localOnly === true
            record.linkUrl = intent.repoUrl ?? null
            record.linkFullName = intent.repoFullName ?? null
            if (intent.repoName) record.repoName = slugify(intent.repoName)
            if (intent.origin === 'created') record.markerOrigin = 'created'
            else if (!record.markerOrigin) record.markerOrigin = 'adopted'
            if (intent.repoUrl) {
              const info = parseRemoteInfo(intent.repoUrl)
              if (info !== undefined) {
                record.remoteHost = info.kind
                record.repoFullName = info.fullName
                record.repoName = info.repo
              }
            }
            delete st.pending[key]
          } else if (intent !== undefined) {
            delete st.pending[key]
          }
          if (record === undefined || record.managed !== true) continue
          if (record.title !== workspace.title) record.title = workspace.title
          if (record.path !== workspace.path) record.path = workspace.path
          for (const sessionId of workspace.sessionIds) {
            const sid = String(sessionId)
            const header = headers.get(sid)
            const task = ensureTaskRecord(st, workspace, sid, header)
            if (task.deletedAt) continue
            if (archived.has(sid)) {
              if (task.archivedAt === undefined || task.archivedAt === null) task.archivedAt = now
            } else if (task.archivedAt !== undefined && task.archivedAt !== null) {
              task.archivedAt = null
            }
          }
          const tasks = Object.values(record.tasks).filter(task => !task.deletedAt)
          const allArchived = tasks.length > 0 && tasks.every(task => task.archivedAt)
          if (allArchived) {
            const latest = tasks.map(task => task.archivedAt).sort().at(-1)
            if (record.archivedAt !== latest) record.archivedAt = latest
          } else if (tasks.length > 0) {
            record.archivedAt = null
          }
        }
      })
      const managedWorkspaces = workspaces.filter(workspace => state.workspaces[String(workspace.id)]?.managed === true)
      await autoNameTaskBranches(managedWorkspaces)
      await retryPendingCleanups()
      pruneBackgroundTasks()
      for (const workspace of workspaces) {
        const record = state.workspaces[String(workspace.id)]
        if (record === undefined || record.managed !== true) continue
        const needs = record.gitStatus === 'pending' || record.gitStatus === 'error' || record.gitStatus === 'missing-path' || record.docsReady !== true || record.markerReady !== true || record.originChecked !== true || record.pushNoteReady !== true
        if (!needs) continue
        const last = ensureAttempts.get(String(workspace.id)) ?? 0
        if (Date.now() - last >= 60_000) scheduleEnsure(workspace.id)
      }
      // Safety net: recover sessions whose agent/created event was missed
      // (plugin reload, failed background job) without blocking anything.
      const agents = ctx.get('agents')
      if (agents !== undefined) {
        for (const agent of agents.list()) {
          const header = agent.session?.header
          if (header === undefined || header === null || header.origin === 'subagent') continue
          const workspace = workspaceForPath(header.cwd)
          if (workspace === undefined) continue
          const record = state.workspaces[String(workspace.id)]
          if (record?.managed !== true) continue
          const task = record.tasks?.[String(agent.id)]
          if (task !== undefined && (task.deletedAt || task.archivedAt)) continue
          // Do not reset a live agent's working directory on every tick; only
          // re-prepare tasks that are not ready yet or whose worktree vanished.
          if (task?.prepare?.status === 'ready' && typeof task.worktreePath === 'string' && existsSync(task.worktreePath)) continue
          // A cancelled preparation stays cancelled until an explicit retry.
          if (task?.prepare?.status === 'cancelled') continue
          void prepareSession(agent).catch(error => {
            ctx.logger.warn(`workspace-calendar: tick preparation failed for ${agent.id}: ${String(error)}`)
          })
        }
      }
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: poll failed: ${String(error)}`)
    } finally {
      tickRunning = false
    }
  }

  /** List branches of a repository. */
  async function listBranches(directory) {
    const result = await git(directory, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])
    if (!result.ok) return []
    return result.out.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  }

  /** Locate the task record for a session across workspaces. */
  function findTask(sessionId) {
    const id = String(sessionId)
    for (const record of Object.values(state.workspaces)) {
      if (record.tasks?.[id] !== undefined) return { record, task: record.tasks[id] }
    }
    return undefined
  }

  /** Ensure a branch worktree exists and return its path. */
  async function ensureWorktree(workspace, record, task) {
    const directory = workspace.path
    const branch = task.branch
    const head = await git(directory, ['rev-parse', '--verify', 'HEAD'])
    if (!head.ok) {
      await ensureIdentity(directory)
      await git(directory, ['add', '-A'])
      const commit = await git(directory, ['commit', '--allow-empty', '-m', 'Initial commit'])
      if (!commit.ok) throw new Error(`git commit failed: ${commit.err || commit.out || 'git failed'}`)
    }
    const root = await repositoryRoot(directory)
    const relative = path.relative(root, directory)
    const nested = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
    const inWorktree = target => nested ? path.join(target, relative) : target
    const ensureTarget = async target => {
      const resolved = inWorktree(target)
      if (nested) await fs.mkdir(resolved, { recursive: true })
      return resolved
    }
    const ensureDocs = async target => {
      try {
        await ensureWorkspaceDocs(target, workspace, record, task.goal || '')
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: workspace docs failed for ${target}: ${String(error)}`)
      }
    }
    const worktrees = await git(directory, ['worktree', 'list', '--porcelain'])
    if (worktrees.ok) {
      const entries = parseWorktrees(worktrees.out)
      const existing = entries.find(entry => entry.branch === branch)
      if (existing !== undefined) {
        task.worktreePath = await ensureTarget(existing.path)
        await ensureDocs(existing.path)
        return task.worktreePath
      }
    }
    const current = await git(directory, ['rev-parse', '--abbrev-ref', 'HEAD'])
    if (current.ok && current.out === branch) {
      task.worktreePath = directory
      await ensureDocs(directory)
      return directory
    }
    const pool = path.join(workRoot, 'worktrees', slugify(path.basename(root)))
    await fs.mkdir(pool, { recursive: true })
    let target = path.join(pool, slugify(branch))
    if (existsSync(target)) {
      const existing = await git(target, ['rev-parse', '--abbrev-ref', 'HEAD'])
      if (!existing.ok || existing.out !== branch) target = `${target}-${randomUUID().slice(0, 4)}`
    }
    const branchExists = await git(directory, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])
    const added = branchExists.ok
      ? await git(directory, ['worktree', 'add', target, branch])
      : await git(directory, ['worktree', 'add', '-b', branch, target, 'HEAD'])
    if (!added.ok) {
      if (/already checked out|already exists/i.test(added.err)) {
        const retry = await git(directory, ['worktree', 'list', '--porcelain'])
        const entries = retry.ok ? parseWorktrees(retry.out) : []
        const existing = entries.find(entry => entry.branch === branch)
        if (existing !== undefined) {
          task.worktreePath = await ensureTarget(existing.path)
          await ensureDocs(existing.path)
          return task.worktreePath
        }
      }
      throw new Error(`git worktree add failed: ${added.err || added.out || 'git failed'}`)
    }
    task.worktreePath = await ensureTarget(target)
    await ensureDocs(target)
    return task.worktreePath
  }

  /** Ensure a task's worktree, updating state. */
  async function ensureTaskWorktree(workspaceId, sessionId) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) return undefined
    await ensureStateLoaded()
    const record = state.workspaces[String(workspaceId)]
    if (record === undefined || record.managed !== true) return undefined
    let task
    await withState(st => {
      const current = st.workspaces[String(workspaceId)]
      if (current === undefined || current.managed !== true) return
      task = ensureTaskRecord(st, workspace, sessionId, undefined)
    })
    if (task === undefined) return undefined
    if (task.deletedAt) return task.worktreePath ?? workspace.path
    return withWorkspaceChain(workspaceId, async () => {
      const current = state.workspaces[String(workspaceId)]
      if (current === undefined || current.managed !== true) return undefined
      if (current.gitStatus !== 'ok') await ensureWorkspaceRepository(workspaceId)
      const refreshed = state.workspaces[String(workspaceId)]
      if (refreshed === undefined || refreshed.managed !== true) return undefined
      const currentTask = refreshed.tasks?.[String(sessionId)]
      if (currentTask === undefined) return undefined
      if (currentTask.deletedAt) return currentTask.worktreePath ?? workspace.path
      try {
        const worktree = await ensureWorktree(workspace, refreshed, currentTask)
        await withState(st => {
          const target = st.workspaces[String(workspaceId)]?.tasks?.[String(sessionId)]
          if (target !== undefined) {
            target.worktreePath = worktree
            target.error = null
          }
        })
        return worktree
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        await withState(st => {
          const target = st.workspaces[String(workspaceId)]?.tasks?.[String(sessionId)]
          if (target !== undefined) target.error = message
        })
        ctx.logger.warn(`workspace-calendar: worktree failed for ${sessionId}: ${message}`)
        return undefined
      }
    })
  }

  /**
   * Enqueue (or join) background preparation for a live agent or a freshly
   * created session: repository, task worktree, and working directory.
   * Never blocks the caller.
   */
  function prepareSession(target) {
    const sessionId = target?.session?.id !== undefined
      ? String(target.session.id)
      : (target?.id === undefined ? undefined : String(target.id))
    const header = target?.session?.header ?? target?.header
    if (sessionId === undefined || header === undefined || header === null || header.origin === 'subagent') return Promise.resolve()
    const inFlight = preparationJobs.get(sessionId)
    if (inFlight !== undefined) return inFlight
    if (state === undefined) return Promise.resolve()
    const workspace = workspaceForPath(header.cwd)
    if (workspace === undefined) return Promise.resolve()
    const workspaceId = String(workspace.id)
    const record = state.workspaces?.[workspaceId]
    const pending = state.pending?.[pathKey(workspace.path)]
    if (record?.managed !== true && pending?.mode !== 'cloud') return Promise.resolve()
    const task = record?.tasks?.[sessionId]
    if (task?.prepare?.status === 'cancelled') return Promise.resolve()
    if (task?.prepare?.status === 'ready' && typeof task.worktreePath === 'string' && existsSync(task.worktreePath)) {
      const live = ctx.get('agents')?.get(sessionId)
      return live === undefined ? Promise.resolve() : enterWorktree(live, task.worktreePath)
    }
    const retryAt = preparationRetryAt.get(sessionId)
    if (retryAt !== undefined && Date.now() < retryAt) return Promise.resolve()
    const meta = {
      workspaceId,
      startedAt: new Date().toISOString(),
      status: 'running',
      cancelRequested: false,
    }
    preparationMeta.set(sessionId, meta)
    const run = runPreparation(sessionId, workspace, header, meta).finally(() => {
      preparationJobs.delete(sessionId)
      if (preparationMeta.get(sessionId) === meta) preparationMeta.delete(sessionId)
    })
    preparationJobs.set(sessionId, run)
    return run
  }

  /** Throw a cancellation marker when the user cancelled this preparation. */
  function throwIfPreparationCancelled(meta) {
    if (meta?.cancelRequested === true) {
      const error = new Error('preparation cancelled')
      error.code = 'prepare-cancelled'
      throw error
    }
  }

  /** Prepare one task session in the background: repository, worktree, and cwd. */
  async function runPreparation(sessionId, workspace, header, meta) {
    const workspaceId = String(workspace.id)
    try {
      if (stopped) return
      throwIfPreparationCancelled(meta)
      await ensureStateLoaded()
      throwIfPreparationCancelled(meta)
      const liveWorkspace = ctx.workspaceRegistry.get(workspaceId)
      if (liveWorkspace === undefined) return
      if (!existsSync(liveWorkspace.path)) {
        throw new Error(`workspace directory is missing: ${liveWorkspace.path}`)
      }
      const intent = state.pending?.[pathKey(liveWorkspace.path)]
      if (intent !== undefined && intent.mode === 'cloud') {
        await promoteWorkspace(workspaceId, intent)
        const promoted = state.workspaces?.[workspaceId]
        if (promoted !== undefined && promoted.gitStatus !== 'ok') {
          throw new Error(promoted.gitError ?? 'repository setup failed')
        }
        throwIfPreparationCancelled(meta)
      }
      let record = state.workspaces?.[workspaceId]
      if (record === undefined || record.managed !== true) return
      let task
      await withState(st => {
        const current = st.workspaces[workspaceId]
        if (current === undefined || current.managed !== true) return
        task = ensureTaskRecord(st, liveWorkspace, sessionId, header)
        task.prepare = {
          status: 'running',
          startedAt: meta?.startedAt ?? new Date().toISOString(),
          finishedAt: null,
          error: null,
          attempts: Number.isInteger(task.prepare?.attempts) ? task.prepare.attempts : 0,
          retryAt: null,
        }
      })
      if (task === undefined) return
      if (task.deletedAt) {
        await markPreparationReady(workspaceId, sessionId, undefined, meta)
        return
      }
      throwIfPreparationCancelled(meta)
      let worktree = task.worktreePath
      if (typeof worktree !== 'string' || worktree === '' || !existsSync(worktree)) {
        if (record.gitStatus !== 'ok') {
          await ensureWorkspaceRepository(workspaceId)
          record = state.workspaces?.[workspaceId]
          if (record === undefined || record.gitStatus !== 'ok') {
            throw new Error(record?.gitError ?? 'repository setup failed')
          }
        }
        throwIfPreparationCancelled(meta)
        worktree = await ensureTaskWorktree(workspaceId, sessionId)
        throwIfPreparationCancelled(meta)
      }
      if (worktree === undefined || worktree === null || worktree === '') {
        throw new Error(task.error ?? 'worktree preparation failed')
      }
      if (stopped) return
      throwIfPreparationCancelled(meta)
      const liveAgent = ctx.get('agents')?.get(sessionId)
      if (liveAgent !== undefined) await enterWorktree(liveAgent, worktree)
      await markPreparationReady(workspaceId, sessionId, worktree, meta)
      preparationRetryAt.delete(sessionId)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (error?.code === 'prepare-cancelled') {
        await markPreparationCancelled(workspaceId, sessionId)
        return
      }
      await markPreparationFailed(workspaceId, sessionId, message, workspace, header)
      ctx.logger.warn(`workspace-calendar: preparation failed for ${sessionId}: ${message}`)
    }
  }

  /** Enter a task worktree for a live agent; failures are logged, not thrown. */
  async function enterWorktree(agent, worktree) {
    const workingDirectory = ctx.get('workingDirectory')
    if (workingDirectory === undefined) return
    try {
      await workingDirectory.set(agent, worktree)
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: could not enter worktree for ${agent.id}: ${String(error)}`)
    }
  }

  /** Mark a task's background preparation as ready, unless it was cancelled. */
  async function markPreparationReady(workspaceId, sessionId, worktree, meta) {
    if (meta?.cancelRequested === true) {
      await markPreparationCancelled(workspaceId, sessionId)
      return
    }
    await withState(st => {
      const task = st.workspaces[String(workspaceId)]?.tasks?.[String(sessionId)]
      if (task === undefined) return
      if (typeof worktree === 'string' && worktree !== '') task.worktreePath = worktree
      task.error = null
      task.prepare = {
        status: 'ready',
        startedAt: task.prepare?.startedAt ?? null,
        finishedAt: new Date().toISOString(),
        error: null,
        attempts: Number.isInteger(task.prepare?.attempts) ? task.prepare.attempts : 0,
        retryAt: null,
      }
    })
  }

  /** Mark a task's background preparation as cancelled by the user. */
  async function markPreparationCancelled(workspaceId, sessionId) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) return
    await withState(st => {
      const current = st.workspaces[String(workspaceId)]
      if (current === undefined || current.managed !== true) return
      const task = ensureTaskRecord(st, workspace, sessionId, undefined)
      task.prepare = {
        status: 'cancelled',
        startedAt: task.prepare?.startedAt ?? null,
        finishedAt: new Date().toISOString(),
        error: null,
        attempts: Number.isInteger(task.prepare?.attempts) ? task.prepare.attempts : 0,
        retryAt: null,
      }
    })
  }

  /** Record a failed preparation attempt and schedule a bounded retry. */
  async function markPreparationFailed(workspaceId, sessionId, message, workspace, header) {
    const now = Date.now()
    const existing = state.workspaces?.[String(workspaceId)]?.tasks?.[String(sessionId)]?.prepare
    const attempts = Number.isInteger(existing?.attempts) ? existing.attempts + 1 : 1
    const delay = Math.min(PREPARE_RETRY_BASE_MS * (2 ** (attempts - 1)), PREPARE_RETRY_MAX_MS)
    preparationRetryAt.set(String(sessionId), now + delay)
    await withState(st => {
      const current = st.workspaces[String(workspaceId)]
      if (current === undefined || current.managed !== true) return
      const task = ensureTaskRecord(st, workspace, sessionId, header)
      task.error = message
      task.prepare = {
        status: 'failed',
        startedAt: existing?.startedAt ?? null,
        finishedAt: new Date(now).toISOString(),
        error: message,
        attempts,
        retryAt: new Date(now + delay).toISOString(),
      }
    })
  }

  /** Resolve with whether the promise settled before the timeout. */
  function waitForPromise(promise, timeoutMs) {
    return new Promise(resolve => {
      let settled = false
      const finish = value => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      }
      const timer = setTimeout(() => finish(false), timeoutMs)
      promise.then(() => finish(true), () => finish(false))
    })
  }

  /** Hold the first model turn until this session's task worktree is ready. */
  async function waitForPreparationGate(agent) {
    const header = agent.session?.header
    if (header === undefined || header === null || header.origin === 'subagent') return
    const workspace = workspaceForPath(header.cwd)
    if (workspace === undefined) return
    const record = state.workspaces?.[String(workspace.id)]
    const pending = state.pending?.[pathKey(workspace.path)]
    if (record?.managed !== true && pending?.mode !== 'cloud') return
    const task = record?.tasks?.[String(agent.id)]
    if (task?.prepare?.status === 'ready' && typeof task.worktreePath === 'string' && existsSync(task.worktreePath)) return
    const settled = await waitForPromise(prepareSession(agent), PREPARE_GATE_TIMEOUT_MS)
    if (!settled) ctx.logger.warn(`workspace-calendar: preparation gate timed out for ${agent.id}`)
  }

  /** Assign a branch to a task and switch a live agent into its worktree. */
  async function assignBranch(sessionId, branch) {
    await ensureStateLoaded()
    const found = findTask(sessionId)
    if (found === undefined) throw new Error(`unknown task: ${sessionId}`)
    if (found.task.deletedAt) throw cleanupError('task-deleted', 'task has been deleted', 400)
    const trimmed = String(branch ?? '').trim()
    if (trimmed === '') throw new Error('branch name must not be empty')
    const workspace = ctx.workspaceRegistry.get(found.record.workspaceId)
    if (workspace === undefined) throw new Error('workspace is no longer registered')
    const check = await git(workspace.path, ['check-ref-format', '--branch', trimmed])
    if (!check.ok) throw new Error(`invalid branch name: ${trimmed}`)
    await withState(st => {
      const target = st.workspaces[String(workspace.id)]?.tasks?.[String(sessionId)]
      if (target !== undefined) {
        target.branch = trimmed
        target.worktreePath = null
        target.error = null
        target.autoBranch = false
      }
    })
    if (found.record.managed !== true) return trimmed
    const worktree = await ensureTaskWorktree(workspace.id, sessionId)
    if (worktree !== undefined) {
      const agents = ctx.get('agents')
      const agent = agents?.get(sessionId)
      const workingDirectory = ctx.get('workingDirectory')
      if (agent !== undefined && workingDirectory !== undefined) {
        try {
          await workingDirectory.set(agent, worktree)
        } catch (error) {
          ctx.logger.warn(`workspace-calendar: could not enter worktree for ${sessionId}: ${String(error)}`)
        }
      }
    }
    return worktree ?? trimmed
  }

  /** Candidate VS Code launcher commands for this platform. */
  function vscodeCandidates() {
    const base = vscodeCommand
    if (process.platform === 'win32') {
      const list = []
      if (/\.(cmd|exe|bat)$/i.test(base)) list.push(base)
      else list.push(`${base}.cmd`, `${base}.exe`, base)
      list.push('code.cmd', 'code.exe', 'code')
      return [...new Set(list)]
    }
    if (process.platform === 'darwin') {
      const list = [base, 'code']
      const names = ['Visual Studio Code', 'Visual Studio Code - Insiders', 'VSCodium']
      for (const name of names) {
        list.push(`/Applications/${name}.app/Contents/Resources/app/bin/code`)
        list.push(path.join(os.homedir(), 'Applications', `${name}.app`, 'Contents', 'Resources', 'app', 'bin', 'code'))
      }
      return [...new Set(list)]
    }
    return [...new Set([base, 'code'])]
  }

  /** macOS app bundles that can open a folder in VS Code without the `code` shell command. */
  function macVscodeApps() {
    return [
      { name: 'Visual Studio Code', bundleId: 'com.microsoft.VSCode' },
      { name: 'Visual Studio Code - Insiders', bundleId: 'com.microsoft.VSCodeInsiders' },
      { name: 'VSCodium', bundleId: 'com.vscodium' },
    ]
  }

  /** Resolve a launch strategy: a `code`-like binary, or macOS `open -a`. */
  async function resolveVscode() {
    if (Date.now() - vscodeCache.at < 60_000) return vscodeCache.value
    let resolved = null
    for (const command of vscodeCandidates()) {
      const result = await run(command, ['--version'], {
        timeout: 5_000,
        shell: process.platform === 'win32' || /\.(cmd|bat)$/i.test(command),
      })
      if (result.ok) { resolved = { kind: 'binary', command }; break }
    }
    if (resolved === null && process.platform === 'darwin') {
      for (const app of macVscodeApps()) {
        if (existsSync(`/Applications/${app.name}.app`) || existsSync(path.join(os.homedir(), 'Applications', `${app.name}.app`))) {
          resolved = { kind: 'open', app: app.name }
          break
        }
      }
      if (resolved === null) {
        // LaunchServices can find an app installed outside the usual folders.
        for (const app of macVscodeApps()) {
          const found = await run('/usr/bin/mdfind', [`kMDItemCFBundleIdentifier == '${app.bundleId}'`], { timeout: 5_000 })
          if (found.ok && found.out !== '') {
            resolved = { kind: 'open', app: app.name }
            break
          }
        }
      }
    }
    vscodeCache.at = Date.now()
    vscodeCache.value = resolved
    return resolved
  }

  /** Check whether VS Code is installed. */
  async function checkVscode() {
    return (await resolveVscode()) !== null
  }

  /** Launch VS Code on a directory. */
  async function openVscode(target) {
    const resolved = await resolveVscode()
    if (resolved === null) {
      const error = new Error('VS Code is not installed or could not be found. Install Visual Studio Code, or set the VS Code command in the plugin configuration. On macOS you can also run “Shell Command: Install ‘code’ command in PATH” from the VS Code Command Palette.')
      error.code = 'vscode-not-installed'
      throw error
    }
    if (resolved.kind === 'open') {
      const child = spawn('open', ['-a', resolved.app, target], { detached: true, stdio: 'ignore' })
      child.unref()
      return target
    }
    const command = process.platform === 'win32' && !/\.(cmd|exe|bat)$/i.test(resolved.command)
      ? `${resolved.command}.cmd`
      : resolved.command
    const child = spawn(command, ['--reuse-window', target], {
      detached: true,
      stdio: 'ignore',
      shell: process.platform === 'win32' || /\.(cmd|bat)$/i.test(command),
    })
    child.unref()
    return target
  }

  /** Open a task or workspace in VS Code. */
  async function openTarget(sessionId, workspaceId) {
    await ensureStateLoaded()
    if (sessionId !== undefined && sessionId !== null && sessionId !== '') {
      const found = findTask(sessionId)
      if (found === undefined) {
        // A regular workspace has no task record; open its session directory.
        const header = await sessionHeader(sessionId)
        const workspace = header !== undefined ? workspaceForPath(header.cwd) : undefined
        const target = workspace?.path ?? header?.cwd
        if (target === undefined || target === null || target === '' || !existsSync(target)) {
          throw new Error(`unknown task: ${sessionId}`)
        }
        return { path: await openVscode(target), sessionId: String(sessionId), branch: null }
      }
      const workspace = ctx.workspaceRegistry.get(found.record.workspaceId)
      if (found.task.deletedAt) {
        const target = found.record.path ?? workspace?.path
        if (target === undefined || target === null || target === '' || !existsSync(target)) {
          throw new Error(`directory is missing: ${target}`)
        }
        return { path: await openVscode(target), sessionId: String(sessionId), branch: found.task.branch }
      }
      if (workspace === undefined) throw new Error('workspace is no longer registered')
      const worktree = found.record.managed === true ? await ensureTaskWorktree(workspace.id, sessionId) : undefined
      const target = worktree ?? found.record.path ?? workspace.path
      if (!existsSync(target)) throw new Error(`directory is missing: ${target}`)
      return { path: await openVscode(target), sessionId: String(sessionId), branch: found.task.branch }
    }
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    if (!existsSync(workspace.path)) throw new Error(`directory is missing: ${workspace.path}`)
    return { path: await openVscode(workspace.path), workspaceId: String(workspace.id) }
  }

  /** Push every branch of a workspace. */
  async function syncWorkspace(workspaceId, options = {}) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    const branches = await listBranches(workspace.path)
    const token = await resolveGithubToken()
    const results = []
    let cancelled = false
    options.onProgress?.(0, branches.length)
    for (const branch of branches) {
      if (options.shouldCancel?.() === true) {
        cancelled = true
        break
      }
      results.push({ branch, ...(await pushBranch(workspace.path, branch, token)) })
      options.onProgress?.(results.length, branches.length)
    }
    if (!cancelled && state.workspaces[String(workspace.id)]?.managed === true) {
      await withState(st => {
        const record = st.workspaces[String(workspace.id)]
        if (record !== undefined) {
          record.gitStatus = results.every(item => item.ok || item.skipped) ? 'ok' : 'error'
          record.gitError = results.every(item => item.ok || item.skipped) ? null : (results.find(item => !item.ok)?.error ?? null)
        }
      })
    }
    return { workspaceId: String(workspace.id), branches: results, cancelled }
  }

  /** Remove finished background tasks after a short visibility window. */
  function pruneBackgroundTasks() {
    const now = Date.now()
    for (const [id, task] of backgroundTasks) {
      if (task.finishedAt === undefined || task.finishedAt === null) continue
      if (now - Date.parse(task.finishedAt) > 120_000) backgroundTasks.delete(id)
    }
  }

  /** Start a background sync task and return immediately. */
  async function startSyncTask(workspaceId) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw cleanupError('unknown-workspace', `unknown workspace: ${workspaceId}`, 404)
    const record = state.workspaces[String(workspace.id)]
    if (record?.managed !== true) throw cleanupError('workspace-not-managed', 'workspace is not a cloud workspace', 400)
    if (!existsSync(workspace.path)) throw cleanupError('workspace-path-missing', `workspace path is missing: ${workspace.path}`, 400)
    const active = [...backgroundTasks.values()].find(task => task.kind === 'sync' && String(task.workspaceId) === String(workspace.id) && (task.status === 'queued' || task.status === 'running'))
    if (active !== undefined) return { ok: true, taskId: active.id, alreadyRunning: true }
    const id = `sync:${workspace.id}:${randomUUID()}`
    const now = new Date().toISOString()
    const task = {
      id,
      kind: 'sync',
      workspaceId: String(workspace.id),
      title: workspace.title,
      status: 'queued',
      progress: { done: 0, total: 0 },
      startedAt: null,
      updatedAt: now,
      finishedAt: null,
      cancelRequested: false,
      cancelable: true,
      error: null,
    }
    backgroundTasks.set(id, task)
    void runSyncTask(workspace, task)
    return { ok: true, taskId: id, alreadyRunning: false }
  }

  /** Run a background sync task with progress and cancellation checks. */
  async function runSyncTask(workspace, task) {
    const now = () => new Date().toISOString()
    if (task.cancelRequested) {
      task.status = 'cancelled'
      task.finishedAt = now()
      task.updatedAt = task.finishedAt
      task.cancelable = false
      return
    }
    task.status = 'running'
    task.startedAt = now()
    task.updatedAt = task.startedAt
    try {
      const result = await syncWorkspace(workspace.id, {
        shouldCancel: () => task.cancelRequested === true,
        onProgress: (done, total) => {
          task.progress = { done, total }
          task.updatedAt = now()
        },
      })
      if (task.cancelRequested) {
        task.status = 'cancelled'
        task.error = null
      } else {
        const failures = (result.branches ?? []).filter(item => item.ok !== true && item.skipped !== true)
        task.status = failures.length > 0 ? 'failed' : 'done'
        task.error = failures.length > 0 ? (failures[0].error ?? 'sync failed') : null
      }
    } catch (error) {
      task.status = task.cancelRequested ? 'cancelled' : 'failed'
      task.error = task.cancelRequested ? null : String(error?.message ?? error)
    } finally {
      task.finishedAt = now()
      task.updatedAt = task.finishedAt
      task.cancelable = false
      pruneBackgroundTasks()
    }
  }

  /** Cancel one visible background task. */
  async function cancelBackgroundTask(taskId) {
    const id = String(taskId ?? '')
    if (id === '') throw cleanupError('unknown-background-task', 'taskId is required', 400)
    const syncTask = backgroundTasks.get(id)
    if (syncTask !== undefined) {
      syncTask.cancelRequested = true
      if (syncTask.status === 'queued' || syncTask.status === 'running') {
        syncTask.status = 'cancelled'
        syncTask.finishedAt = new Date().toISOString()
        syncTask.updatedAt = syncTask.finishedAt
        syncTask.cancelable = false
      }
      return { ok: true, taskId: id, cancelled: true }
    }
    if (id.startsWith('cleanup:')) {
      const [, workspaceId, sessionId, kind] = id.split(':')
      cancelledCleanup.add(id)
      await withState(st => {
        const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
        if (target?.cleanup === undefined || target.cleanup === null) return
        if (kind === 'remote') target.cleanup.remotePending = null
        if (kind === 'session') target.cleanup.sessionDeletePending = null
      })
      return { ok: true, taskId: id, cancelled: true }
    }
    if (id.startsWith('prepare:')) {
      const [, workspaceId, sessionId] = id.split(':')
      const meta = preparationMeta.get(sessionId)
      if (meta !== undefined) {
        meta.cancelRequested = true
        meta.status = 'cancelled'
      }
      preparationRetryAt.delete(sessionId)
      const workspace = ctx.workspaceRegistry.get(workspaceId)
      if (workspace !== undefined) {
        await withState(st => {
          const current = st.workspaces[workspaceId]
          if (current === undefined || current.managed !== true) return
          const task = ensureTaskRecord(st, workspace, sessionId, undefined)
          task.prepare = {
            ...(task.prepare ?? {}),
            status: 'cancelled',
            error: null,
            retryAt: null,
            finishedAt: new Date().toISOString(),
          }
        })
      }
      return { ok: true, taskId: id, cancelled: true }
    }
    throw cleanupError('unknown-background-task', `unknown background task: ${id}`, 404)
  }

  /** Visible background tasks for one workspace. */
  function backgroundTaskPayload(workspaceId) {
    pruneBackgroundTasks()
    const tasks = []
    for (const task of backgroundTasks.values()) {
      if (String(task.workspaceId) !== String(workspaceId)) continue
      tasks.push({ ...task })
    }
    const record = state.workspaces[String(workspaceId)]
    for (const [sessionId, task] of Object.entries(record?.tasks ?? {})) {
      const prep = task.prepare
      if (prep === undefined || prep === null || prep.status === 'ready' || task.deletedAt) continue
      const meta = preparationMeta.get(sessionId)
      const running = meta !== undefined && meta.status === 'running'
      const status = running
        ? 'running'
        : prep.status === 'failed'
          ? 'failed'
          : prep.status === 'cancelled'
            ? 'cancelled'
            : 'queued'
      tasks.push({
        id: `prepare:${workspaceId}:${sessionId}`,
        kind: 'prepare',
        workspaceId: String(workspaceId),
        title: task.branch ?? sessionId,
        status,
        progress: { done: running ? 1 : 0, total: 2 },
        startedAt: prep.startedAt ?? null,
        updatedAt: prep.finishedAt ?? prep.startedAt ?? null,
        finishedAt: prep.status === 'failed' || prep.status === 'cancelled' ? (prep.finishedAt ?? null) : null,
        cancelable: running,
        retryable: !running,
        error: prep.error ?? null,
        nextRetryAt: prep.retryAt ?? null,
        detail: { branch: task.branch ?? null, sessionId },
      })
    }
    for (const [sessionId, task] of Object.entries(record?.tasks ?? {})) {
      if (!task.deletedAt || task.cleanup === undefined || task.cleanup === null) continue
      if (task.cleanup.remotePending) {
        const id = `cleanup:${workspaceId}:${sessionId}:remote`
        tasks.push({
          id,
          kind: 'remote-cleanup',
          workspaceId: String(workspaceId),
          title: task.branch ?? sessionId,
          status: cleanupRunning.has(id) ? 'running' : 'queued',
          progress: { done: 0, total: 1 },
          startedAt: task.cleanup.remotePending.at ?? null,
          updatedAt: task.cleanup.remotePending.at ?? null,
          finishedAt: null,
          cancelable: true,
          error: task.cleanup.remotePending.lastError ?? null,
          nextRetryAt: cleanupRetryAt.get(`${workspaceId}:${sessionId}`) ?? null,
          detail: { branch: task.branch ?? null, sessionId },
        })
      }
      if (task.cleanup.sessionDeletePending) {
        const id = `cleanup:${workspaceId}:${sessionId}:session`
        tasks.push({
          id,
          kind: 'session-cleanup',
          workspaceId: String(workspaceId),
          title: task.branch ?? sessionId,
          status: cleanupRunning.has(id) ? 'running' : 'queued',
          progress: { done: 0, total: 1 },
          startedAt: task.cleanup.sessionDeletePending.at ?? null,
          updatedAt: task.cleanup.sessionDeletePending.at ?? null,
          finishedAt: null,
          cancelable: true,
          error: task.cleanup.sessionDeletePending.lastError ?? null,
          nextRetryAt: cleanupRetryAt.get(`${workspaceId}:${sessionId}`) ?? null,
          detail: { branch: task.branch ?? null, sessionId },
        })
      }
    }
    return tasks
  }

  /** Clear a failed or cancelled preparation and enqueue it again. */
  async function retryPreparation(sessionId) {
    await ensureStateLoaded()
    const found = findTask(sessionId)
    if (found === undefined) throw cleanupError('unknown-task', `unknown task: ${sessionId}`, 404)
    const workspace = ctx.workspaceRegistry.get(found.record.workspaceId)
    if (workspace === undefined) throw cleanupError('workspace-not-registered', 'workspace is no longer registered', 404)
    const id = String(sessionId)
    preparationRetryAt.delete(id)
    await withState(st => {
      const task = st.workspaces[String(workspace.id)]?.tasks?.[id]
      if (task === undefined) return
      task.prepare = {
        ...(task.prepare ?? {}),
        status: 'queued',
        error: null,
        retryAt: null,
        finishedAt: null,
      }
    })
    const agent = ctx.get('agents')?.get(id)
    let queued = false
    if (agent !== undefined) {
      queued = true
      void prepareSession(agent).catch(error => {
        ctx.logger.warn(`workspace-calendar: retry preparation failed for ${id}: ${String(error)}`)
      })
    } else {
      const header = await sessionHeader(id)
      if (header !== undefined && header !== null) {
        queued = true
        void prepareSession({ id, header }).catch(error => {
          ctx.logger.warn(`workspace-calendar: retry preparation failed for ${id}: ${String(error)}`)
        })
      }
    }
    return { ok: true, sessionId: id, queued }
  }

  /** Serialize cleanup work for one workspace. */
  function withWorkspaceCleanupLock(workspaceId, operation) {
    const key = String(workspaceId)
    const previous = cleanupLocks.get(key) ?? Promise.resolve()
    const run = previous.then(() => operation())
    const tail = run.then(() => undefined, () => undefined)
    cleanupLocks.set(key, tail)
    void tail.finally(() => {
      if (cleanupLocks.get(key) === tail) cleanupLocks.delete(key)
    })
    return run
  }

  /** Cached repository root for a workspace directory. */
  async function cachedRepositoryRoot(directory) {
    const key = pathKey(directory)
    const cached = repoRootCache.get(key)
    if (cached !== undefined && Date.now() - cached.at < 60_000) return cached.value
    const root = await repositoryRoot(directory)
    repoRootCache.set(key, { at: Date.now(), value: root })
    return root
  }

  /** Whether a local branch exists. */
  async function branchExists(directory, branch) {
    if (branch === undefined || branch === null || branch === '') return false
    const result = await git(directory, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])
    return result.ok
  }

  /** Default branch for a workspace repository. */
  async function detectDefaultBranch(directory) {
    const key = pathKey(directory)
    const cached = defaultBranchCache.get(key)
    if (cached !== undefined && Date.now() - cached.at < 60_000) return cached.value
    let branch = ''
    const symbolic = await git(directory, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
    if (symbolic.ok && symbolic.out !== '') branch = symbolic.out.replace(/^origin\//, '')
    if (branch === '') {
      const token = await resolveGithubToken()
      const remote = await remoteUrl(directory)
      const info = remote === undefined ? undefined : parseRemoteInfo(remote)
      if (token !== '' && info?.kind === 'github' && githubTokenLogin === '' && githubOwner === '') {
        try { await githubOwnerInfo() } catch { /* fall back to Bearer */ }
      }
      const auth = githubAuthArgs(token, info?.kind)
      const remoteHead = await git(directory, [...auth, 'ls-remote', '--symref', 'origin', 'HEAD'])
      if (remoteHead.ok) {
        const match = /^ref:\s+refs\/heads\/(\S+)\s+HEAD/m.exec(remoteHead.out)
        if (match !== null) branch = match[1]
      }
    }
    if (branch === '') {
      for (const candidate of ['main', 'master']) {
        if (await branchExists(directory, candidate)) {
          branch = candidate
          break
        }
      }
    }
    if (branch === '') {
      const current = await git(directory, ['branch', '--show-current'])
      if (current.ok && current.out !== '') branch = current.out
    }
    if (branch === '') branch = 'main'
    defaultBranchCache.set(key, { at: Date.now(), value: branch })
    return branch
  }

  /** Merge and ahead facts for a branch. */
  async function branchMergeInfo(directory, branch, defaultBranch) {
    if (branch === '' || branch === defaultBranch) return { merged: true, ahead: 0 }
    const merged = await git(directory, ['merge-base', '--is-ancestor', branch, defaultBranch])
    const ahead = await git(directory, ['rev-list', '--count', `${defaultBranch}..${branch}`])
    return { merged: merged.ok, ahead: ahead.ok ? (Number(ahead.out) || 0) : 0 }
  }

  /** Whether a worktree has uncommitted changes. */
  async function worktreeIsDirty(directory) {
    if (!existsSync(directory)) return false
    const result = await git(directory, ['status', '--porcelain'])
    return result.ok && result.out !== ''
  }

  /** Whether a remote branch exists. */
  async function remoteBranchExistsAt(directory, branch) {
    const key = `${pathKey(directory)}::${branch}`
    const cached = remoteBranchCache.get(key)
    if (cached !== undefined && Date.now() - cached.at < 30_000) return cached.value
    const remote = await remoteUrl(directory)
    if (remote === undefined) {
      const value = { exists: false, remote: undefined, info: undefined }
      remoteBranchCache.set(key, { at: Date.now(), value })
      return value
    }
    const info = parseRemoteInfo(remote)
    const token = await resolveGithubToken()
    if (token !== '' && info?.kind === 'github' && githubTokenLogin === '' && githubOwner === '') {
      try { await githubOwnerInfo() } catch { /* fall back to Bearer */ }
    }
    const auth = githubAuthArgs(token, info?.kind)
    const result = await git(directory, [...auth, 'ls-remote', '--heads', 'origin', branch])
    const value = result.ok
      ? { exists: result.out !== '', remote, info }
      : { exists: null, remote, info, error: result.err }
    remoteBranchCache.set(key, { at: Date.now(), value })
    return value
  }

  /** All remote branch names, or null when the remote cannot be queried. */
  async function remoteBranchNamesAt(directory) {
    const remote = await remoteUrl(directory)
    if (remote === undefined) return new Set()
    const info = parseRemoteInfo(remote)
    const token = await resolveGithubToken()
    if (token !== '' && info?.kind === 'github' && githubTokenLogin === '' && githubOwner === '') {
      try { await githubOwnerInfo() } catch { /* fall back to Bearer */ }
    }
    const auth = githubAuthArgs(token, info?.kind)
    const result = await git(directory, [...auth, 'ls-remote', '--heads', 'origin'])
    if (!result.ok) return null
    const branches = new Set()
    for (const line of result.out.split(/\r?\n/)) {
      const match = /^[0-9a-f]+\s+refs\/heads\/(.+)$/.exec(line.trim())
      if (match !== null) branches.add(match[1])
    }
    return branches
  }

  /** Branch references across managed workspaces in the same repository. */
  async function collectBranchRefs(workspaceId, workspacePath, branch, excludeSessionId) {
    const root = await cachedRepositoryRoot(workspacePath)
    const refs = []
    for (const [id, record] of Object.entries(state.workspaces)) {
      if (record.managed !== true) continue
      const registered = ctx.workspaceRegistry.get(id)
      const directory = registered?.path ?? record.path
      if (directory === undefined || directory === null || directory === '' || !existsSync(directory)) continue
      if (String(id) !== String(workspaceId)) {
        const otherRoot = await cachedRepositoryRoot(directory)
        if (!samePath(otherRoot, root)) continue
      }
      for (const [sessionId, task] of Object.entries(record.tasks ?? {})) {
        if (String(sessionId) === String(excludeSessionId)) continue
        if (task.deletedAt) continue
        if (task.branch !== branch) continue
        refs.push({ workspaceId: id, sessionId, worktreePath: task.worktreePath ?? null })
      }
    }
    return refs
  }

  /** Session facts for cleanup previews. */
  async function inspectSession(sessionId) {
    const sessions = ctx.get('sessions')
    let live = false
    try { live = sessions?.get(sessionId) !== undefined } catch { /* ignore */ }
    let fileExists = false
    let filePath = null
    let fileDeleteSupported = false
    let error = null
    try {
      const snapshot = await ctx.sessionPersistence.stat(sessionId)
      const header = snapshot?.header
      if (header !== undefined && header !== null) {
        const locate = ctx.sessionPersistence.locate
        if (typeof locate === 'function') {
          fileDeleteSupported = true
          const located = locate.call(ctx.sessionPersistence, { id: sessionId, cwd: header.cwd })
          filePath = located?.path ?? null
          fileExists = filePath !== null && existsSync(filePath)
        }
      } else {
        fileDeleteSupported = true
      }
    } catch (caught) {
      if (String(caught?.name ?? '').includes('NotFound')) {
        fileDeleteSupported = true
      } else {
        error = String(caught?.message ?? caught)
      }
    }
    return { live, fileExists, filePath, fileDeleteSupported, error }
  }

  /** Inspect one task before deletion. */
  async function inspectCleanup(workspaceId, sessionId, options = {}) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw cleanupError('unknown-workspace', `unknown workspace: ${workspaceId}`, 404)
    const record = state.workspaces[String(workspace.id)]
    if (record?.managed !== true) throw cleanupError('workspace-not-managed', 'workspace is not a cloud workspace', 400)
    const task = record.tasks?.[String(sessionId)]
    if (task === undefined) throw cleanupError('unknown-task', `unknown task: ${sessionId}`, 404)
    const archived = task.archivedAt !== undefined && task.archivedAt !== null
    const pathMissing = !existsSync(workspace.path)
    const branch = typeof task.branch === 'string' ? task.branch : ''
    const defaultBranch = pathMissing ? 'main' : await detectDefaultBranch(workspace.path)
    const existsLocal = branch !== '' && !pathMissing ? await branchExists(workspace.path, branch) : false
    const mergeInfo = existsLocal ? await branchMergeInfo(workspace.path, branch, defaultBranch) : { merged: true, ahead: 0 }
    const refs = branch !== '' ? await collectBranchRefs(workspace.id, workspace.path, branch, sessionId) : []
    const sharedBy = refs.map(ref => String(ref.sessionId))
    const isDefault = branch !== '' && branch === defaultBranch
    let entries = []
    if (!pathMissing) {
      const worktrees = await git(workspace.path, ['worktree', 'list', '--porcelain'])
      entries = worktrees.ok ? parseWorktrees(worktrees.out) : []
    }
    const branchEntry = entries.find(entry => entry.branch === branch)
    const worktreePath = branchEntry?.path !== undefined
      ? path.resolve(branchEntry.path)
      : (task.worktreePath !== undefined && task.worktreePath !== null && task.worktreePath !== ''
        ? path.resolve(task.worktreePath)
        : null)
    const isMainWorktree = worktreePath !== null && samePath(worktreePath, workspace.path)
    const worktreeExists = worktreePath !== null && existsSync(worktreePath)
    const dirty = worktreeExists ? await worktreeIsDirty(worktreePath) : false
    const worktreeSharedBy = worktreePath === null
      ? []
      : refs.filter(ref => ref.worktreePath !== null && samePath(ref.worktreePath, worktreePath)).map(ref => String(ref.sessionId))
    const otherCheckouts = entries.filter(entry => entry.branch === branch && (worktreePath === null || !samePath(entry.path, worktreePath)))
    const blockers = []
    const warnings = []
    if (!archived) blockers.push({ code: 'task-not-archived', message: 'task is not archived' })
    if (pathMissing) blockers.push({ code: 'workspace-path-missing', message: `workspace path is missing: ${workspace.path}` })
    if (!isDefault && sharedBy.length === 0 && existsLocal && otherCheckouts.length > 0) {
      const nonMain = otherCheckouts.filter(entry => !samePath(entry.path, workspace.path))
      if (nonMain.length > 0) {
        blockers.push({ code: 'branch-checked-out', message: `branch is checked out in ${nonMain.map(entry => entry.path).join(', ')}` })
      } else if (dirty) {
        blockers.push({ code: 'branch-checked-out-main-dirty', message: 'branch is checked out in the main workspace and the workspace has uncommitted changes' })
      }
    }
    const willDeleteBranch = existsLocal && !isDefault && sharedBy.length === 0
    const willRemoveWorktree = worktreePath !== null && !isMainWorktree && worktreeSharedBy.length === 0
    const requiresForce = (willRemoveWorktree && dirty) || (willDeleteBranch && !mergeInfo.merged)
    if (dirty) warnings.push({ code: 'worktree-dirty', message: 'worktree has uncommitted changes' })
    if (!mergeInfo.merged) warnings.push({ code: 'branch-unmerged', message: `branch has ${mergeInfo.ahead} unmerged commit(s)`, ahead: mergeInfo.ahead })
    if (sharedBy.length > 0) warnings.push({ code: 'branch-shared', message: 'branch is shared by another task', sharedBy })
    if (isDefault) warnings.push({ code: 'branch-is-default', message: `branch is the default branch (${defaultBranch})` })
    const remote = pathMissing ? undefined : await remoteUrl(workspace.path)
    const remoteInfo = remote === undefined ? undefined : parseRemoteInfo(remote)
    const token = await resolveGithubToken()
    if (token === '' && remoteInfo?.kind === 'github') warnings.push({ code: 'remote-token-missing', message: 'GitHub token is not configured; remote branch deletion may fail' })
    let existsRemote = null
    if (options.skipRemoteCheck !== true && remote !== undefined && branch !== '') {
      const remoteCheck = await remoteBranchExistsAt(workspace.path, branch)
      existsRemote = remoteCheck.exists
    }
    const session = await inspectSession(sessionId)
    if (!session.fileDeleteSupported) warnings.push({ code: 'session-file-delete-unsupported', message: 'session file deletion is not supported by this backend' })
    return {
      ok: true,
      dryRun: true,
      task: {
        sessionId: String(sessionId),
        title: task.goal || task.branch || String(sessionId),
        archivedAt: task.archivedAt ?? null,
        branch,
        worktreePath,
      },
      session,
      branch: {
        name: branch,
        defaultBranch,
        existsLocal,
        existsRemote,
        isDefault,
        sharedBy,
        otherCheckouts: otherCheckouts.map(entry => entry.path),
        mergedIntoDefault: mergeInfo.merged,
        aheadCount: mergeInfo.ahead,
      },
      worktree: {
        path: worktreePath,
        exists: worktreeExists,
        dirty,
        isMainWorktree,
        sharedBy: worktreeSharedBy,
      },
      remote: {
        url: remote ?? null,
        host: remoteInfo?.kind ?? null,
        tokenConfigured: token !== '',
      },
      blockers,
      warnings,
      requiresForce,
      canDelete: blockers.length === 0,
    }
  }

  /** Remove a task worktree when it is safe to do so. */
  async function removeTaskWorktree(workspace, info, force) {
    if (info.worktree.path === null || info.worktree.sharedBy.length > 0 || info.worktree.isMainWorktree) {
      return { removed: false, skipped: true }
    }
    if (!info.worktree.exists) {
      await git(workspace.path, ['worktree', 'prune'])
      return { removed: false, skipped: true }
    }
    if (info.worktree.dirty && !force) {
      throw cleanupError('worktree-dirty', 'worktree has uncommitted changes; pass force to discard them', 400)
    }
    const args = ['worktree', 'remove', ...(force ? ['--force'] : []), info.worktree.path]
    let result = await git(workspace.path, args)
    if (!result.ok) {
      await git(workspace.path, ['worktree', 'prune'])
      result = await git(workspace.path, args)
    }
    if (!result.ok) {
      await git(workspace.path, ['worktree', 'unlock', info.worktree.path])
      result = await git(workspace.path, args)
    }
    if (!result.ok && /not a working tree|is not a working tree/i.test(result.err) && existsSync(info.worktree.path)) {
      await fs.rm(info.worktree.path, { recursive: true, force: true })
      return { removed: true }
    }
    if (!result.ok) throw cleanupError('worktree-remove-failed', `git worktree remove failed: ${result.err || result.out}`, 500)
    return { removed: true }
  }

  /** Delete a local task branch when it is safe to do so. */
  async function deleteTaskBranch(workspace, info, force) {
    if (info.branch.name === '' || info.branch.isDefault || info.branch.sharedBy.length > 0 || !info.branch.existsLocal) {
      return { deleted: false, skipped: true }
    }
    const nonMain = info.branch.otherCheckouts.filter(entry => !samePath(entry, workspace.path))
    if (nonMain.length > 0) {
      throw cleanupError('branch-checked-out', `branch is checked out in ${nonMain.join(', ')}`, 400)
    }
    if (info.branch.otherCheckouts.some(entry => samePath(entry, workspace.path))) {
      if (info.worktree.dirty) {
        throw cleanupError('branch-checked-out-main-dirty', 'branch is checked out in the main workspace and the workspace has uncommitted changes', 400)
      }
      const checkout = await git(workspace.path, ['checkout', info.branch.defaultBranch])
      if (!checkout.ok) throw cleanupError('git-failed', `git checkout ${info.branch.defaultBranch} failed: ${checkout.err || checkout.out}`, 500)
    }
    const flag = force || !info.branch.mergedIntoDefault ? '-D' : '-d'
    const result = await git(workspace.path, ['branch', flag, info.branch.name])
    if (!result.ok) {
      if (flag === '-d' && /not fully merged/i.test(result.err)) {
        throw cleanupError('branch-unmerged', `branch ${info.branch.name} is not fully merged; pass force to delete it`, 400)
      }
      throw cleanupError('git-failed', `git branch ${flag} ${info.branch.name} failed: ${result.err || result.out}`, 500)
    }
    return { deleted: true }
  }

  /** Delete a remote branch at a directory. */
  async function deleteRemoteBranchAt(directory, branch) {
    if (branch === undefined || branch === null || branch === '') return { deleted: true, skipped: true }
    const cacheKey = `${pathKey(directory)}::${branch}`
    const remote = await remoteUrl(directory)
    if (remote === undefined) {
      remoteBranchCache.delete(cacheKey)
      return { deleted: true, skipped: true }
    }
    const info = parseRemoteInfo(remote)
    const token = await resolveGithubToken()
    if (token !== '' && info?.kind === 'github' && githubTokenLogin === '' && githubOwner === '') {
      try { await githubOwnerInfo() } catch { /* fall back to Bearer */ }
    }
    const auth = githubAuthArgs(token, info?.kind)
    const result = await git(directory, [...auth, 'push', 'origin', '--delete', branch])
    if (result.ok) {
      remoteBranchCache.delete(cacheKey)
      return { deleted: true }
    }
    if (/remote ref does not exist|unable to delete/i.test(result.err)) {
      remoteBranchCache.delete(cacheKey)
      return { deleted: true, skipped: true }
    }
    return { deleted: false, error: result.err || result.out }
  }

  /** Delete a task remote branch when it is safe to do so. */
  async function deleteTaskRemoteBranch(workspace, info, remoteBranches) {
    if (info.branch.name === '' || info.branch.isDefault || info.branch.sharedBy.length > 0) {
      return { deleted: false, skipped: true }
    }
    if (remoteBranches instanceof Set && !remoteBranches.has(info.branch.name)) {
      return { deleted: true, skipped: true }
    }
    const result = await deleteRemoteBranchAt(workspace.path, info.branch.name)
    if (result.deleted) return result
    return {
      deleted: false,
      pending: {
        branch: info.branch.name,
        at: new Date().toISOString(),
        attempts: 1,
        lastError: result.error ?? 'remote branch deletion failed',
      },
    }
  }

  /** Delete a session and its persisted log when possible. */
  async function deleteSessionRecord(sessionId) {
    const sessions = ctx.get('sessions')
    let live = false
    if (sessions !== undefined) {
      try {
        const session = sessions.get(sessionId)
        if (session !== undefined) {
          live = true
          const entry = sessions.liveEntryFor(session)
          if (entry !== undefined) sessions.detachEntered(entry)
        }
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: session detach failed for ${sessionId}: ${String(error)}`)
      }
    }
    let fileDeleted = false
    let filePath = null
    let pending = null
    let warning = null
    try {
      const snapshot = await ctx.sessionPersistence.stat(sessionId)
      const header = snapshot?.header
      if (header === undefined || header === null) {
        fileDeleted = true
      } else {
        const locate = ctx.sessionPersistence.locate
        if (typeof locate === 'function') {
          const located = locate.call(ctx.sessionPersistence, { id: sessionId, cwd: header.cwd })
          filePath = located?.path ?? null
          if (filePath !== null) {
            try {
              await fs.rm(filePath, { force: true })
              fileDeleted = true
            } catch (error) {
              pending = {
                at: new Date().toISOString(),
                attempts: 1,
                filePath,
                lastError: String(error?.message ?? error),
              }
            }
          } else {
            warning = 'session-file-path-unavailable'
          }
        } else {
          warning = 'session-file-delete-unsupported'
        }
      }
    } catch (error) {
      if (String(error?.name ?? '').includes('NotFound')) {
        fileDeleted = true
      } else {
        pending = {
          at: new Date().toISOString(),
          attempts: 1,
          filePath,
          lastError: String(error?.message ?? error),
        }
      }
    }
    try { ctx.emit('api-session/removed', sessionId) } catch (error) {
      ctx.logger.warn(`workspace-calendar: api-session/removed failed for ${sessionId}: ${String(error)}`)
    }
    return { live, fileDeleted, filePath, pending, warning }
  }

  /** Delete one archived task: session, worktree, local branch, and remote branch. */
  async function deleteTask(sessionId, options = {}) {
    await ensureStateLoaded()
    const found = findTask(sessionId)
    if (found === undefined) throw cleanupError('unknown-task', `unknown task: ${sessionId}`, 404)
    const workspace = ctx.workspaceRegistry.get(found.record.workspaceId)
    if (workspace === undefined) throw cleanupError('unknown-workspace', `unknown workspace: ${found.record.workspaceId}`, 404)
    if (found.record.managed !== true) throw cleanupError('workspace-not-managed', 'workspace is not a cloud workspace', 400)
    if (found.task.deletedAt) return { ok: true, sessionId: String(sessionId), alreadyDeleted: true }
    if (options.dryRun === true) {
      return inspectCleanup(workspace.id, sessionId, { skipRemoteCheck: options.skipRemoteCheck === true })
    }
    if (options.skipRemoteCheck !== true) {
      const info = await inspectCleanup(workspace.id, sessionId)
      if (!info.canDelete) {
        const blocker = info.blockers[0]
        throw cleanupError(blocker.code, blocker.message, blocker.code === 'unknown-task' ? 404 : 400)
      }
      if (info.requiresForce && options.force !== true) {
        const warning = info.warnings.find(item => item.code === 'worktree-dirty' || item.code === 'branch-unmerged')
        throw cleanupError(warning?.code ?? 'force-required', warning?.message ?? 'force is required', 400)
      }
    }
    return withWorkspaceCleanupLock(workspace.id, async () => {
      const currentInfo = await inspectCleanup(workspace.id, sessionId, { skipRemoteCheck: options.skipRemoteCheck === true })
      if (!currentInfo.canDelete) {
        const blocker = currentInfo.blockers[0]
        throw cleanupError(blocker.code, blocker.message, 400)
      }
      if (currentInfo.requiresForce && options.force !== true) {
        const warning = currentInfo.warnings.find(item => item.code === 'worktree-dirty' || item.code === 'branch-unmerged')
        throw cleanupError(warning?.code ?? 'force-required', warning?.message ?? 'force is required', 400)
      }
      try {
        await ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: could not stop task ${sessionId}: ${String(error)}`)
      }
      const worktreeResult = await removeTaskWorktree(workspace, currentInfo, options.force === true)
      const remoteResult = await deleteTaskRemoteBranch(workspace, currentInfo, options.remoteBranches)
      const localResult = await deleteTaskBranch(workspace, currentInfo, options.force === true)
      const sessionResult = await deleteSessionRecord(sessionId)
      const now = new Date().toISOString()
      await withState(st => {
        const target = st.workspaces[String(workspace.id)]?.tasks?.[String(sessionId)]
        if (target !== undefined) {
          target.deletedAt = now
          target.cleanup = {
            at: now,
            branch: currentInfo.task.branch,
            worktreePath: currentInfo.task.worktreePath,
            localBranchDeletedAt: localResult.deleted ? now : null,
            remoteBranchDeletedAt: remoteResult.deleted ? now : null,
            sessionDeletedAt: sessionResult.fileDeleted ? now : null,
            sessionFileDeleted: sessionResult.fileDeleted === true,
            remotePending: remoteResult.pending ?? null,
            sessionDeletePending: sessionResult.pending ?? null,
            warnings: currentInfo.warnings.map(item => item.code),
          }
        }
      })
      return {
        ok: true,
        sessionId: String(sessionId),
        branch: currentInfo.task.branch,
        deletedAt: now,
        worktreeRemoved: worktreeResult.removed === true,
        localBranchDeleted: localResult.deleted === true,
        remoteBranchDeleted: remoteResult.deleted === true,
        remotePending: remoteResult.pending !== undefined && remoteResult.pending !== null,
        sessionDeleted: sessionResult.fileDeleted === true,
        sessionFileDeleted: sessionResult.fileDeleted === true,
        sessionDeletePending: sessionResult.pending !== undefined && sessionResult.pending !== null,
        warnings: currentInfo.warnings.map(item => item.code),
      }
    })
  }

  /** Clean every archived task of one workspace. */
  async function cleanupWorkspace(workspaceId, options = {}) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw cleanupError('unknown-workspace', `unknown workspace: ${workspaceId}`, 404)
    const record = state.workspaces[String(workspace.id)]
    if (record?.managed !== true) throw cleanupError('workspace-not-managed', 'workspace is not a cloud workspace', 400)
    const candidates = []
    const seen = new Set()
    for (const sessionId of workspace.sessionIds) {
      const task = record.tasks?.[String(sessionId)]
      if (task === undefined || task.deletedAt) continue
      if (task.archivedAt === undefined || task.archivedAt === null) continue
      candidates.push(task)
      seen.add(String(sessionId))
    }
    for (const task of Object.values(record.tasks ?? {})) {
      if (task.deletedAt || !task.archivedAt || seen.has(String(task.sessionId))) continue
      candidates.push(task)
    }
    const tasks = []
    let deletable = 0
    let blocked = 0
    if (options.dryRun === true) {
      for (const task of candidates) {
        try {
          const info = await inspectCleanup(workspace.id, task.sessionId, { skipRemoteCheck: true })
          if (info.canDelete) deletable += 1
          else blocked += 1
          tasks.push({
            sessionId: String(task.sessionId),
            branch: task.branch ?? null,
            canDelete: info.canDelete,
            requiresForce: info.requiresForce,
            blockers: info.blockers,
            warnings: info.warnings,
          })
        } catch (error) {
          blocked += 1
          tasks.push({
            sessionId: String(task.sessionId),
            branch: task.branch ?? null,
            canDelete: false,
            error: String(error?.message ?? error),
          })
        }
      }
      return {
        ok: true,
        workspaceId: String(workspace.id),
        dryRun: true,
        summary: {
          total: candidates.length,
          deletable,
          blocked,
          deleted: 0,
          failed: 0,
          branchesDeleted: 0,
          sessionsDeleted: 0,
          remotePending: 0,
          sessionDeletePending: 0,
        },
        tasks,
      }
    }
    const remoteBranches = await remoteBranchNamesAt(workspace.path)
    for (const task of candidates) {
      try {
        const result = await deleteTask(task.sessionId, {
          force: options.force === true,
          skipRemoteCheck: true,
          remoteBranches,
        })
        tasks.push({ sessionId: String(task.sessionId), branch: task.branch ?? null, status: 'deleted', ...result })
      } catch (error) {
        tasks.push({
          sessionId: String(task.sessionId),
          branch: task.branch ?? null,
          status: 'failed',
          error: String(error?.message ?? error),
          code: error?.code ?? null,
        })
      }
    }
    const deleted = tasks.filter(item => item.status === 'deleted').length
    const failed = tasks.filter(item => item.status === 'failed').length
    return {
      ok: true,
      workspaceId: String(workspace.id),
      dryRun: false,
      summary: {
        total: candidates.length,
        deleted,
        failed,
        skipped: 0,
        branchesDeleted: tasks.filter(item => item.localBranchDeleted === true || item.remoteBranchDeleted === true).length,
        sessionsDeleted: tasks.filter(item => item.sessionDeleted === true).length,
        remotePending: tasks.filter(item => item.remotePending === true).length,
        sessionDeletePending: tasks.filter(item => item.sessionDeletePending === true).length,
      },
      tasks,
    }
  }

  /** Retry remote branch and session-file cleanup in the background. */
  async function retryPendingCleanups() {
    if (cleanupRetryRunning) return
    cleanupRetryRunning = true
    try {
      await ensureStateLoaded()
      const now = Date.now()
      for (const [workspaceId, record] of Object.entries(state.workspaces)) {
        if (record.managed !== true) continue
        for (const [sessionId, task] of Object.entries(record.tasks ?? {})) {
          if (!task.deletedAt || task.cleanup === null || task.cleanup === undefined) continue
          const pendingRemote = task.cleanup.remotePending ?? null
          const pendingSession = task.cleanup.sessionDeletePending ?? null
          if (pendingRemote === null && pendingSession === null) continue
          const key = `${workspaceId}:${sessionId}`
          const nextAt = cleanupRetryAt.get(key) ?? 0
          if (now < nextAt) continue
          const directory = record.path
          if (directory === undefined || directory === null || !existsSync(directory)) {
            cleanupRetryAt.set(key, now + 6 * 60 * 60_000)
            continue
          }
          const remoteTaskId = `cleanup:${workspaceId}:${sessionId}:remote`
          const sessionTaskId = `cleanup:${workspaceId}:${sessionId}:session`
          let remoteDone = pendingRemote === null
          let remoteDeleted = false
          let sessionDone = pendingSession === null
          let sessionFileDeleted = false
          if (pendingRemote !== null) {
            if (cancelledCleanup.has(remoteTaskId)) {
              await withState(st => {
                const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                if (target?.cleanup) target.cleanup.remotePending = null
              })
              remoteDone = true
            } else {
              cleanupRunning.add(remoteTaskId)
              try {
                const defaultBranch = await detectDefaultBranch(directory)
                const refs = task.branch ? await collectBranchRefs(workspaceId, directory, task.branch, sessionId) : []
                if (refs.length > 0 || task.branch === defaultBranch) {
                  remoteDone = true
                } else {
                  const result = await deleteRemoteBranchAt(directory, task.branch)
                  if (result.deleted) {
                    remoteDone = true
                    remoteDeleted = true
                  } else if (cancelledCleanup.has(remoteTaskId)) {
                    remoteDone = true
                    await withState(st => {
                      const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                      if (target?.cleanup) target.cleanup.remotePending = null
                    })
                  } else {
                    const attempts = (pendingRemote.attempts ?? 0) + 1
                    await withState(st => {
                      const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                      if (target?.cleanup?.remotePending) {
                        target.cleanup.remotePending.attempts = attempts
                        target.cleanup.remotePending.lastError = result.error ?? 'remote branch deletion failed'
                        target.cleanup.remotePending.at = new Date().toISOString()
                      }
                    })
                  }
                }
              } finally {
                cleanupRunning.delete(remoteTaskId)
              }
            }
          }
          if (pendingSession !== null) {
            if (cancelledCleanup.has(sessionTaskId)) {
              await withState(st => {
                const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                if (target?.cleanup) target.cleanup.sessionDeletePending = null
              })
              sessionDone = true
            } else {
              cleanupRunning.add(sessionTaskId)
              try {
                const result = await deleteSessionRecord(sessionId)
                if (result.fileDeleted) {
                  sessionDone = true
                  sessionFileDeleted = true
                } else if (cancelledCleanup.has(sessionTaskId)) {
                  sessionDone = true
                  await withState(st => {
                    const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                    if (target?.cleanup) target.cleanup.sessionDeletePending = null
                  })
                } else if (result.pending !== null && result.pending !== undefined) {
                  await withState(st => {
                    const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
                    if (target?.cleanup) {
                      target.cleanup.sessionDeletePending = {
                        ...result.pending,
                        attempts: (pendingSession.attempts ?? 0) + 1,
                      }
                    }
                  })
                } else {
                  sessionDone = true
                }
              } finally {
                cleanupRunning.delete(sessionTaskId)
              }
            }
          }
          await withState(st => {
            const target = st.workspaces[workspaceId]?.tasks?.[sessionId]
            if (target === undefined || !target.cleanup) return
            if (remoteDone) {
              target.cleanup.remotePending = null
              if (remoteDeleted) target.cleanup.remoteBranchDeletedAt = new Date().toISOString()
            }
            if (sessionDone) {
              target.cleanup.sessionDeletePending = null
              target.cleanup.sessionFileDeleted = sessionFileDeleted
              target.cleanup.sessionDeletedAt = sessionFileDeleted ? new Date().toISOString() : null
            }
          })
          if (!remoteDone || !sessionDone) {
            const attempts = Math.max(
              pendingRemote?.attempts ?? 0,
              pendingSession?.attempts ?? 0,
            ) + 1
            const steps = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000]
            const delay = steps[Math.min(Math.max(attempts - 1, 0), steps.length - 1)]
            cleanupRetryAt.set(key, now + delay)
          } else {
            cleanupRetryAt.delete(key)
          }
          cancelledCleanup.delete(remoteTaskId)
          cancelledCleanup.delete(sessionTaskId)
        }
      }
    } finally {
      cleanupRetryRunning = false
    }
  }

  /** Archive every task of a workspace and record its archive time. */
  async function archiveWorkspace(workspaceId) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    const now = new Date().toISOString()
    const failures = []
    for (const sessionId of workspace.sessionIds) {
      const existing = state.workspaces[String(workspace.id)]?.tasks?.[String(sessionId)]
      if (existing?.deletedAt) continue
      try {
        await ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
      } catch (error) {
        if (error?.name !== 'WorkspaceUnknownSessionError') {
          failures.push({ sessionId: String(sessionId), error: String(error) })
        }
      }
    }
    await withState(st => {
      const record = ensureWorkspaceRecord(st, workspace, false)
      record.archivedAt = now
      for (const task of Object.values(record.tasks ?? {})) {
        if (task.deletedAt) continue
        if (task.archivedAt === undefined || task.archivedAt === null) task.archivedAt = now
      }
    })
    let pushed
    const token = await resolveGithubToken()
    if (autoPush && token !== '') {
      try { pushed = await syncWorkspace(workspaceId) } catch (error) { pushed = { error: String(error) } }
    }
    return { workspaceId: String(workspace.id), archivedAt: now, failures, pushed }
  }

  /** Restore every archived task of a workspace and clear its archive time. */
  async function unarchiveWorkspace(workspaceId) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    const failures = []
    for (const sessionId of workspace.sessionIds) {
      const existing = state.workspaces[String(workspace.id)]?.tasks?.[String(sessionId)]
      if (existing?.deletedAt) continue
      try {
        await ctx.workspaceRegistry.unarchiveSession(sessionId)
      } catch (error) {
        failures.push({ sessionId: String(sessionId), error: String(error) })
      }
    }
    await withState(st => {
      const record = st.workspaces[String(workspace.id)]
      if (record !== undefined) {
        record.archivedAt = null
        for (const task of Object.values(record.tasks ?? {})) {
          if (!task.deletedAt) task.archivedAt = null
        }
      }
    })
    return { workspaceId: String(workspace.id), archivedAt: null, failures }
  }

  /** Build the Client-facing workspace state. */
  async function statePayload() {
    await ensureStateLoaded()
    const workspaces = ctx.workspaceRegistry.list()
    const snapshots = await ctx.sessionPersistence.list()
    const headers = new Map(snapshots.map(snapshot => [String(snapshot.header.id), snapshot.header]))
    const archived = new Set(ctx.workspaceRegistry.archivedSessionIds.map(String))
    const vscodeInstalled = await checkVscode()
    const items = await Promise.all(workspaces.map(async workspace => {
      const id = String(workspace.id)
      const record = state.workspaces[id]
      const managed = record?.managed === true
      const gitInfo = await workspaceGitInfo(workspace.path)
      const branches = managed && existsSync(workspace.path) ? await listBranches(workspace.path) : []
      const tasks = workspace.sessionIds.map(sessionId => {
        const sid = String(sessionId)
        const header = headers.get(sid)
        const task = managed ? record?.tasks?.[sid] : undefined
        if (task?.deletedAt) return null
        return {
          sessionId: sid,
          createdAt: header !== undefined ? new Date(header.createdAt).toISOString() : (task?.createdAt ?? null),
          cwd: header?.cwd ?? null,
          branch: task?.branch ?? null,
          worktreePath: task?.worktreePath ?? null,
          archived: archived.has(sid),
          archivedAt: task?.archivedAt ?? null,
          prepare: task?.prepare ?? null,
          error: task?.error ?? null,
        }
      }).filter(Boolean).sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
      const taskRecords = Object.values(record?.tasks ?? {})
      const cleanup = {
        pendingRemote: taskRecords.filter(task => task.cleanup?.remotePending).length,
        pendingSession: taskRecords.filter(task => task.cleanup?.sessionDeletePending).length,
      }
      return {
        workspaceId: id,
        title: workspace.title,
        path: workspace.path,
        createdAt: workspace.createdAt,
        color: Number.isInteger(record?.color) ? record.color : 0,
        managed,
        archivedAt: record?.archivedAt ?? null,
        defaultArchiveAt: addDays(workspace.createdAt, defaultArchiveDays),
        pathMissing: !existsSync(workspace.path),
        git: {
          exists: gitInfo.exists,
          empty: gitInfo.empty,
          hasGit: gitInfo.hasGit,
          root: gitInfo.root,
          remoteUrl: gitInfo.remoteUrl,
          remoteHost: gitInfo.remoteHost,
          repoFullName: gitInfo.repoFullName,
          repoName: gitInfo.repoName,
          branch: gitInfo.branch,
        },
        repo: {
          repoName: record?.repoName ?? gitInfo.repoName ?? slugify(workspace.title),
          remoteUrl: managed ? (record?.remoteUrl ?? gitInfo.remoteUrl) : gitInfo.remoteUrl,
          remoteHost: managed ? (record?.remoteHost ?? gitInfo.remoteHost) : gitInfo.remoteHost,
          repoFullName: managed ? (record?.repoFullName ?? gitInfo.repoFullName) : gitInfo.repoFullName,
          createdByPlugin: managed ? record?.createdByPlugin === true : false,
          markerOrigin: managed ? (record?.markerOrigin ?? null) : null,
          status: managed ? (record?.gitStatus ?? 'pending') : 'unmanaged',
          error: managed ? (record?.gitError ?? null) : null,
        },
        branches,
        tasks,
        cleanup,
        background: backgroundTaskPayload(id),
      }
    }))
    const token = await resolveGithubToken()
    return {
      ok: true,
      now: new Date().toISOString(),
      config: {
        workRoot,
        proxy,
        defaultArchiveDays,
        githubConfigured: token !== '',
        githubOwner,
        githubPrivate: config.githubPrivate !== false,
        autoPush,
        vscodeCommand,
      },
      vscodeInstalled,
      workspaces: items,
    }
  }

  /** Build the GIT map payload: workspace Git facts plus GitHub repositories. */
  async function gitmapPayload(refresh) {
    await ensureStateLoaded()
    if (refresh !== true && gitmapCache.data !== null && Date.now() - gitmapCache.at < GITMAP_CACHE_TTL_MS) return gitmapCache.data
    const workspaces = ctx.workspaceRegistry.list()
    const items = await Promise.all(workspaces.map(async workspace => {
      const id = String(workspace.id)
      const record = state.workspaces[id]
      const managed = record?.managed === true
      const gitInfo = await workspaceGitInfo(workspace.path)
      const repoFullName = managed ? (record?.repoFullName ?? gitInfo.repoFullName) : gitInfo.repoFullName
      const repoName = managed ? (record?.repoName ?? gitInfo.repoName) : gitInfo.repoName
      const remoteUrl = managed ? (record?.remoteUrl ?? gitInfo.remoteUrl) : gitInfo.remoteUrl
      const remoteHost = managed ? (record?.remoteHost ?? gitInfo.remoteHost) : gitInfo.remoteHost
      const remoteInfo = parseRemoteInfo(remoteUrl)
      return {
        workspaceId: id,
        title: workspace.title,
        path: workspace.path,
        createdAt: workspace.createdAt,
        archivedAt: record?.archivedAt ?? null,
        managed,
        color: Number.isInteger(record?.color) ? record.color : 0,
        exists: gitInfo.exists,
        empty: gitInfo.empty,
        hasGit: gitInfo.hasGit,
        root: gitInfo.root,
        remoteUrl,
        webUrl: remoteInfo?.webUrl ?? remoteUrl,
        remoteHost,
        repoFullName,
        repoName,
        branch: gitInfo.branch,
        createdByPlugin: managed ? record?.createdByPlugin === true : false,
        markerOrigin: managed ? (record?.markerOrigin ?? null) : null,
        gitStatus: managed ? (record?.gitStatus ?? 'pending') : 'unmanaged',
        gitError: managed ? (record?.gitError ?? null) : null,
        git: {
          exists: gitInfo.exists,
          empty: gitInfo.empty,
          hasGit: gitInfo.hasGit,
          root: gitInfo.root,
          remoteUrl,
          remoteHost,
          repoFullName,
          repoName,
          branch: gitInfo.branch,
        },
        taskCount: workspace.sessionIds.filter(sessionId => !record?.tasks?.[String(sessionId)]?.deletedAt).length,
      }
    }))
    const summary = {
      workspaces: items.length,
      managed: items.filter(item => item.managed).length,
      githubCloud: items.filter(item => item.remoteHost === 'github').length,
      gitlabCloud: items.filter(item => item.remoteHost === 'gitlab').length,
      otherCloud: items.filter(item => item.remoteHost === 'other').length,
      localGit: items.filter(item => item.hasGit && item.remoteHost === null).length,
      noGit: items.filter(item => !item.hasGit && item.exists).length,
      missing: items.filter(item => !item.exists).length,
      pluginRepos: 0,
      orphanRepos: 0,
      linkedRepos: 0,
    }
    let reposError = null
    const token = await resolveGithubToken()
    if (token === '') {
      reposError = 'GitHub token is not configured'
    } else if (repoSummaryCache.at === 0 || Date.now() - repoSummaryCache.at > REPO_CACHE_TTL_MS || refresh === true) {
      // Refresh the remote counts off the request path; the GIT map uses the
      // local records until the background refresh completes.
      void refreshRepoSummary()
    }
    const pluginNames = new Set()
    const orphanNames = new Set()
    const linkedNames = new Set()
    for (const item of items) if (typeof item.repoFullName === 'string' && item.repoFullName !== '') linkedNames.add(item.repoFullName)
    for (const record of Object.values(state.workspaces)) {
      if (typeof record.repoFullName !== 'string' || record.repoFullName === '') continue
      const createdByPlugin = record.createdByPlugin === true || record.markerOrigin === 'created'
      if (createdByPlugin) pluginNames.add(record.repoFullName)
      if (ctx.workspaceRegistry.get(record.workspaceId) === undefined && (createdByPlugin || record.markerOrigin !== null)) {
        orphanNames.add(record.repoFullName)
      }
    }
    if (repoSummaryCache.at > 0) {
      summary.pluginRepos = repoSummaryCache.pluginRepos
      summary.orphanRepos = repoSummaryCache.orphanRepos
      summary.linkedRepos = repoSummaryCache.linkedRepos
    } else {
      summary.pluginRepos = pluginNames.size
      summary.orphanRepos = orphanNames.size
      summary.linkedRepos = linkedNames.size
    }
    const payload = {
      ok: true,
      now: new Date().toISOString(),
      config: {
        githubConfigured: token !== '',
        githubOwner,
        githubPrivate: config.githubPrivate !== false,
        autoPush,
      },
      summary,
      workspaces: items,
      repos: [],
      reposError,
    }
    gitmapCache.at = Date.now()
    gitmapCache.data = payload
    return payload
  }

  /** Return the GitHub repository catalog for the directory flow. */
  async function reposPayload(refresh) {
    await ensureStateLoaded()
    const token = await resolveGithubToken()
    if (token === '') {
      return { ok: true, configured: false, owner: githubOwner, repos: [], error: 'GitHub token is not configured' }
    }
    try {
      const { owner, organization } = await githubOwnerInfo()
      const knownFullNames = new Set()
      for (const record of Object.values(state.workspaces)) if (typeof record.repoFullName === 'string' && record.repoFullName !== '') knownFullNames.add(record.repoFullName)
      const repos = await listGithubRepos(owner, organization, refresh, knownFullNames)
      return { ok: true, configured: true, owner, repos, error: null }
    } catch (error) {
      return { ok: true, configured: true, owner: githubOwner, repos: [], error: String(error?.message ?? error) }
    }
  }

  /** Current resolved configuration, safe to show in the config form. */
  async function publicConfig() {
    const credentials = ctx.get('credentials')
    let githubTokenSet = false
    if (credentials !== undefined) {
      try {
        const info = await credentials.describeRecord('workspace-calendar/github-token')
        githubTokenSet = info?.configured === true
      } catch { /* the fallback below still answers */ }
    }
    if (!githubTokenSet) githubTokenSet = (await resolveGithubToken()) !== ''
    return {
      workRoot: config.workRoot ?? '',
      proxy,
      githubOwner,
      githubPrivate: config.githubPrivate !== false,
      defaultArchiveDays,
      autoPush,
      prepareGate: config.prepareGate !== false,
      vscodeCommand,
      githubTokenSet,
    }
  }

  /** Read or update the plugin configuration. The token lives in the credential store. */
  async function handleConfig(req, res) {
    try {
      if (req.method === 'GET') {
        await migrateConfigToken()
        const config = await publicConfig()
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: true, config, githubConfigured: config.githubTokenSet, migration: configMigration }))
        return
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: false, error: { message: 'method not allowed' } }))
        return
      }
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const input = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
      const credentials = ctx.get('credentials')
      const newToken = typeof input.githubToken === 'string' ? input.githubToken.trim() : ''
      if (newToken !== '' && credentials !== undefined) {
        await credentials.modifyRecord('workspace-calendar/github-token', async () => ({ kind: 'api-key', key: newToken }))
      }
      if (input.clearGithubToken === true && credentials !== undefined) {
        await credentials.deleteRecord('workspace-calendar/github-token')
      }
      const patch = normalizeConfigPatch(input)
      if (Object.keys(patch).length > 0) {
        const editor = ctx.get('configEditor')
        const entry = ctx.fiber.entry
        if (editor === undefined || entry === undefined) {
          throw new Error('Configuration cannot be saved in this profile')
        }
        await editor.edit(entry, current => ({ ...(current ?? {}), ...patch, githubToken: '' }))
      }
      const config = await publicConfig()
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true, config, githubConfigured: config.githubTokenSet }))
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: { message: String(error?.message ?? error) } }))
    }
  }

  /** Export the non-secret plugin configuration. */
  async function handleExport(req, res) {
    try {
      const config = await publicConfig()
      const exported = {
        version: 1,
        plugin: PLUGIN_NAME,
        exportedAt: new Date().toISOString(),
        config: {
          workRoot: config.workRoot,
          proxy: config.proxy,
          githubOwner: config.githubOwner,
          githubPrivate: config.githubPrivate,
          defaultArchiveDays: config.defaultArchiveDays,
          autoPush: config.autoPush,
          prepareGate: config.prepareGate,
          vscodeCommand: config.vscodeCommand,
        },
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(exported))
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: { message: String(error?.message ?? error) } }))
    }
  }

  /** Import the non-secret plugin configuration; the token is never imported. */
  async function handleImport(req, res) {
    try {
      if (req.method !== 'POST') {
        res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: false, error: { message: 'method not allowed' } }))
        return
      }
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const input = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
      const source = input !== null && typeof input === 'object' && input.config !== null && typeof input.config === 'object'
        ? input.config
        : input
      const patch = normalizeConfigPatch(source)
      if (Object.keys(patch).length > 0) {
        const editor = ctx.get('configEditor')
        const entry = ctx.fiber.entry
        if (editor === undefined || entry === undefined) {
          throw new Error('Configuration cannot be saved in this profile')
        }
        await editor.edit(entry, current => ({ ...(current ?? {}), ...patch, githubToken: '' }))
      }
      const config = await publicConfig()
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true, config, githubConfigured: config.githubTokenSet }))
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: { message: String(error?.message ?? error) } }))
    }
  }

  /** Read one Client diagnostic body. */
  async function handleClientError(req, res) {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const message = Buffer.concat(chunks).toString('utf8').slice(0, 8000) || 'unknown client error'
    clientError = { message, at: new Date().toISOString() }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ ok: true, clientError }))
  }

  /** Handle one Client API request. */
  async function handleApi(action, request) {
    try {
      const url = new URL(request.url)
      const query = url.searchParams
      switch (action) {
        case 'health':
          return json({ ok: true, now: new Date().toISOString(), clientError })
        case 'debug': {
          const clientModules = ctx.get('clientModules')
          return json({
            ok: true,
            clientError,
            migration: configMigration,
            preparation: {
              inFlight: [...preparationMeta.entries()].map(([sessionId, meta]) => ({
                sessionId,
                workspaceId: meta.workspaceId,
                status: meta.status,
                startedAt: meta.startedAt,
              })),
              retryAt: Object.fromEntries(preparationRetryAt),
            },
            graph: clientModules?.graph?.(),
            clientPath: clientModules?.clientPath?.(PLUGIN_NAME),
          })
        }
        case 'client-error': {
          const message = (await request.text()).slice(0, 8000) || 'unknown client error'
          clientError = { message, at: new Date().toISOString() }
          return json({ ok: true, clientError })
        }
        case 'state':
          return json(await statePayload())
        case 'gitmap':
          return json(await gitmapPayload(query.get('refresh') === '1'))
        case 'repos':
          return json(await reposPayload(query.get('refresh') === '1'))
        case 'search': {
          const q = query.get('q') ?? ''
          const token = await resolveGithubToken()
          if (token === '') {
            return json({ ok: true, configured: false, owner: githubOwner, repos: [], error: 'GitHub token is not configured' })
          }
          try {
            const { owner, organization } = await githubOwnerInfo()
            const repos = await searchGithubRepos(q, owner, organization)
            return json({ ok: true, configured: true, owner, repos, error: null })
          } catch (error) {
            return json({ ok: true, configured: true, owner: githubOwner, repos: [], error: String(error?.message ?? error) })
          }
        }
        case 'inspect': {
          const target = query.get('path')
          if (target === null) throw new Error('path is required')
          return json(await inspectPath({ path: target }))
        }
        case 'prepare': {
          const target = query.get('path')
          if (target === null) throw new Error('path is required')
          return json(await prepareIntent({
            path: target,
            mode: query.get('mode') ?? 'cloud',
            create: query.get('create') === '1',
            localOnly: query.get('localOnly') === '1',
            repoUrl: query.get('repoUrl') ?? '',
            repoFullName: query.get('repoFullName') ?? '',
            repoName: query.get('repoName') ?? '',
            origin: query.get('origin') ?? 'adopted',
          }))
        }
        case 'promote': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          return json(await promoteWorkspace(workspaceId, {
            create: query.get('create') === '1',
            localOnly: query.get('localOnly') === '1',
            repoUrl: query.get('repoUrl') ?? '',
            repoFullName: query.get('repoFullName') ?? '',
            repoName: query.get('repoName') ?? '',
            origin: query.get('origin') ?? 'adopted',
          }))
        }
        case 'demote': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          return json(await demoteWorkspace(workspaceId, { deleteRepo: query.get('deleteRepo') !== '0' }))
        }
        case 'link': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          const repoUrl = query.get('repoUrl')
          if (repoUrl === null || repoUrl === '') throw new Error('repoUrl is required')
          return json(await linkWorkspace(workspaceId, {
            url: repoUrl,
            fullName: query.get('repoFullName') ?? '',
            name: query.get('repoName') ?? '',
            origin: query.get('origin') ?? 'adopted',
          }))
        }
        case 'ensure': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          await ensureWorkspaceRepository(workspaceId)
          return json(await statePayload())
        }
        case 'open': {
          const sessionId = query.get('sessionId') ?? undefined
          const workspaceId = query.get('workspaceId') ?? undefined
          if (sessionId === undefined && workspaceId === undefined) throw new Error('sessionId or workspaceId is required')
          const result = await openTarget(sessionId, workspaceId)
          return json({ ok: true, ...result, vscodeInstalled: true })
        }
        case 'branch': {
          const sessionId = query.get('sessionId')
          const branch = query.get('branch')
          if (sessionId === null || branch === null) throw new Error('sessionId and branch are required')
          const worktree = await assignBranch(sessionId, branch)
          return json({ ok: true, sessionId, branch, worktree })
        }
        case 'archive': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          const result = await archiveWorkspace(workspaceId)
          return json({ ok: true, ...result })
        }
        case 'restore': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          const result = await unarchiveWorkspace(workspaceId)
          return json({ ok: true, ...result })
        }
        case 'sync': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null) throw new Error('workspaceId is required')
          return json({ ok: true, ...(await syncWorkspace(workspaceId)) })
        }
        case 'sync-start': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null || workspaceId === '') throw new Error('workspaceId is required')
          return json(await startSyncTask(workspaceId))
        }
        case 'background-cancel': {
          const taskId = query.get('taskId')
          if (taskId === null || taskId === '') throw new Error('taskId is required')
          return json(await cancelBackgroundTask(taskId))
        }
        case 'prepare-retry': {
          const sessionId = query.get('sessionId')
          if (sessionId === null || sessionId === '') throw new Error('sessionId is required')
          return json(await retryPreparation(sessionId))
        }
        case 'task-delete': {
          const sessionId = query.get('sessionId')
          if (sessionId === null || sessionId === '') throw new Error('sessionId is required')
          return json(await deleteTask(sessionId, {
            dryRun: query.get('dryRun') === '1',
            force: query.get('force') === '1',
          }))
        }
        case 'session-delete': {
          const sessionId = query.get('sessionId')
          if (sessionId === null || sessionId === '') throw new Error('sessionId is required')
          return json({ ok: true, sessionId, ...(await deleteSessionRecord(sessionId)) })
        }
        case 'cleanup': {
          const workspaceId = query.get('workspaceId')
          if (workspaceId === null || workspaceId === '') throw new Error('workspaceId is required')
          const scope = query.get('scope') ?? 'archived'
          if (scope !== 'archived') throw new Error(`unsupported cleanup scope: ${scope}`)
          return json(await cleanupWorkspace(workspaceId, {
            dryRun: query.get('dryRun') === '1',
            force: query.get('force') === '1',
          }))
        }
        default:
          return errorJson(new Error(`unknown action: ${action}`), 404)
      }
    } catch (error) {
      const status = error?.status ?? (error?.code === 'vscode-not-installed' || error?.code === 'github-not-configured' ? 400 : 500)
      return errorJson(error, status)
    }
  }

  /** Move a legacy plaintext config token into the credential store and clear it. */
  async function migrateConfigToken() {
    const credentials = ctx.get('credentials')
    const configToken = (config.githubToken || '').trim()
    if (credentials === undefined || configToken === '') return
    configMigration = { at: new Date().toISOString(), status: 'started', hasConfigToken: true }
    try {
      const record = await credentials.readRecord('workspace-calendar/github-token')
      const stored = record !== undefined && record.kind === 'api-key' && typeof record.key === 'string' ? record.key : ''
      if (stored === '') {
        await credentials.modifyRecord('workspace-calendar/github-token', async () => ({ kind: 'api-key', key: configToken }))
      }
      const editor = ctx.get('configEditor')
      const entry = ctx.fiber.entry
      if (editor !== undefined && entry !== undefined) {
        let cleared = false
        let attempts = 0
        for (let attempt = 0; attempt < 6; attempt += 1) {
          attempts = attempt + 1
          try {
            await editor.edit(entry, current => ({ ...(current ?? {}), githubToken: '' }))
            cleared = true
            break
          } catch (error) {
            if (!/HMR transactions cannot be nested/i.test(String(error)) || attempt === 5) throw error
            await new Promise(resolve => setTimeout(resolve, 1500))
          }
        }
        configMigration = { ...configMigration, status: cleared ? 'ok' : 'pending', attempts }
      } else {
        configMigration = { ...configMigration, status: 'unavailable', editor: editor !== undefined, entry: entry !== undefined }
      }
    } catch (error) {
      configMigration = { ...configMigration, status: 'error', message: String(error?.message ?? error) }
      ctx.logger.warn(`workspace-calendar: config token migration failed: ${String(error)}`)
    }
  }

  /** Start timers, listeners, and routes. */
  async function start() {
    await ensureStateLoaded()
    ctx.effect(() => {
      const timer = setInterval(() => { void tick() }, 4_000)
      void tick()
      return () => { clearInterval(timer) }
    }, 'workspace-calendar: poll')
    ctx.effect(() => ctx.on('agent/created', ({ agent }) => {
      // Creation listeners are serial and awaited by session.create: enqueue the
      // repository/worktree preparation and return immediately.
      try {
        if (agent === undefined || agent === null) return
        void prepareSession(agent).catch(error => {
          ctx.logger.warn(`workspace-calendar: agent/created handler failed: ${String(error)}`)
        })
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: agent/created handler failed: ${String(error)}`)
      }
    }), 'workspace-calendar: agent/created')
    ctx.effect(() => ctx.on('session/created', session => {
      // session/created is synchronous and not awaited; start repository and
      // worktree preparation before the agent exists so the first turn can
      // enter the worktree without blocking session creation.
      try {
        if (session === undefined || session === null) return
        const header = session.header
        if (header === undefined || header === null || header.origin === 'subagent') return
        if (workspaceForPath(header.cwd) === undefined) return
        void prepareSession(session).catch(error => {
          ctx.logger.warn(`workspace-calendar: session/created prewarm failed: ${String(error)}`)
        })
      } catch (error) {
        ctx.logger.warn(`workspace-calendar: session/created prewarm failed: ${String(error)}`)
      }
    }), 'workspace-calendar: session/created prewarm')
    if (config.prepareGate !== false) {
      ctx.effect(() => ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
        try {
          const agent = context?.agent
          if (agent !== undefined) await waitForPreparationGate(agent)
        } catch (error) {
          ctx.logger.warn(`workspace-calendar: preparation gate failed: ${String(error)}`)
        }
        return next()
      }, { prepend: true }), 'workspace-calendar: preparation gate')
    }
    ctx.effect(() => ctx.on('workspace/session-archived', async ({ sessionId }) => {
      await ensureStateLoaded()
      await withState(st => {
        for (const record of Object.values(st.workspaces)) {
          const task = record.tasks?.[String(sessionId)]
          if (task !== undefined && (task.archivedAt === undefined || task.archivedAt === null)) {
            task.archivedAt = new Date().toISOString()
          }
        }
      })
    }), 'workspace-calendar: archive observer')
    ctx.effect(() => ctx.on('workspace/session-unarchiving', async ({ sessionId }) => {
      await ensureStateLoaded()
      await withState(st => {
        for (const record of Object.values(st.workspaces)) {
          const task = record.tasks?.[String(sessionId)]
          if (task !== undefined) task.archivedAt = null
        }
      })
    }), 'workspace-calendar: unarchive observer')
    for (const action of ['health', 'state', 'ensure', 'open', 'branch', 'archive', 'restore', 'sync', 'sync-start', 'background-cancel', 'prepare-retry', 'debug', 'gitmap', 'repos', 'search', 'inspect', 'prepare', 'promote', 'demote', 'link', 'task-delete', 'session-delete', 'cleanup']) {
      ctx.effect(() => ctx.webServer.register({
        kind: 'exact',
        path: `${ROUTE_PREFIX}/${action}`,
        resource: request => handleApi(action, request),
      }), `workspace-calendar: ${action} route`)
    }
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/client-error`,
      handler: handleClientError,
    }), 'workspace-calendar: client-error route')
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/config`,
      handler: handleConfig,
    }), 'workspace-calendar: config route')
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/config/export`,
      handler: handleExport,
    }), 'workspace-calendar: config export route')
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}/config/import`,
      handler: handleImport,
    }), 'workspace-calendar: config import route')
  }

  /** Stop the runtime. */
  function stop() {
    stopped = true
  }

  return { start, stop, statePayload }
}

/** Host plugin entry point. */
export function apply(ctx, config) {
  const resolved = Config(config ?? {})
  const runtime = createRuntime(ctx, resolved)
  ctx.effect(() => {
    void runtime.start().catch(error => {
      ctx.logger.error(`workspace-calendar: start failed: ${String(error)}`)
    })
    return () => { runtime.stop() }
  }, 'workspace-calendar: runtime')
}
