/**
 * Git workspace calendar — Host half.
 *
 * Owns the durable plugin state (workspace lifetime, branch assignment, archive
 * times), Git/GitHub automation, and the HTTP endpoints the Client half reads.
 * The Client half replaces the workspace browser and adds the calendar panel.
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
const STATE_VERSION = 1
const ROUTE_PREFIX = '/api/workspace-calendar'
const GIT_TIMEOUT_MS = 120_000
const MAX_BUFFER = 16 * 1024 * 1024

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

/** Readable branch slug that keeps Unicode letters and numbers. */
function branchSlug(input) {
  return String(input ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_.-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

/** Branch name generated for a task. */
function generatedBranch(sessionId) {
  const raw = String(sessionId)
    .replace(/^session-/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 12)
    .toLowerCase()
  return `task/${raw || randomUUID().slice(0, 8)}`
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

/** Whether a directory is empty apart from DSH bookkeeping. */
async function isDirectoryEmpty(directory) {
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true })
    return entries.length === 0
  } catch {
    return false
  }
}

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
  const ensureInFlight = new Set()
  const ensureAttempts = new Map()
  const vscodeCache = { at: 0, value: false }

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
          state = { version: STATE_VERSION, workspaces: {} }
        }
      } catch (error) {
        if (error?.code !== 'ENOENT') {
          ctx.logger.warn(`workspace-calendar: state file unreadable, starting fresh: ${String(error)}`)
        }
        state = { version: STATE_VERSION, workspaces: {} }
      }
      if (!state.workspaces) state.workspaces = {}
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

  /** Smallest unused color index in the 0..499 workspace palette. */
  function assignWorkspaceColor(st) {
    const used = new Set(Object.values(st.workspaces)
      .map(item => item.color)
      .filter(value => Number.isInteger(value) && value >= 0 && value < 500))
    let color = 0
    while (used.has(color) && color < 499) color += 1
    return color
  }

  function ensureWorkspaceRecord(st, workspace) {
    const id = String(workspace.id)
    let record = st.workspaces[id]
    if (record === undefined) {
      record = {
        workspaceId: id,
        title: workspace.title,
        path: workspace.path,
        createdAt: workspace.createdAt,
        archivedAt: null,
        repoName: slugify(workspace.title),
        remoteUrl: null,
        gitStatus: 'pending',
        gitError: null,
        docsReady: false,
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
    }
    return record
  }

  function ensureTaskRecord(st, workspace, sessionId, header) {
    const record = ensureWorkspaceRecord(st, workspace)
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
        error: null,
        goal: '',
        autoBranch: true,
      }
      record.tasks[id] = task
    }
    if (task.branch === undefined || task.branch === null || task.branch === '') task.branch = generatedBranch(id)
    if (task.goal === undefined || task.goal === null) task.goal = ''
    if (task.autoBranch === undefined || task.autoBranch === null) task.autoBranch = true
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
    const response = await fetch(`https://api.github.com${pathname}`, {
      ...init,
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

  /** Find or create a GitHub repository for one workspace. */
  async function ensureGithubRepository(record) {
    const { owner, organization, canCreate } = await githubOwnerInfo()
    const baseName = slugify(record.repoName || record.title)
    const candidates = [baseName, `${baseName}-${String(record.workspaceId).slice(0, 8)}`]
    for (const name of candidates) {
      const existing = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
      if (existing.ok && existing.body !== undefined) {
        return {
          owner,
          name,
          cloneUrl: String(existing.body.clone_url),
          htmlUrl: String(existing.body.html_url),
          created: false,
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
          description: `DeepSeek Harness workspace ${record.title}`,
          auto_init: false,
        }),
      })
      if (created.ok && created.body !== undefined) {
        return {
          owner,
          name,
          cloneUrl: String(created.body.clone_url),
          htmlUrl: String(created.body.html_url),
          created: true,
        }
      }
      if (created.status === 422) {
        const raced = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
        if (raced.ok && raced.body !== undefined) {
          return {
            owner,
            name,
            cloneUrl: String(raced.body.clone_url),
            htmlUrl: String(raced.body.html_url),
            created: false,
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

  /** Push a branch with the token as a transient HTTP header. */
  async function pushBranch(directory, branch, token) {
    const remote = await remoteUrl(directory)
    if (remote === undefined) return { ok: false, error: 'no remote configured' }
    if (!/github\.com/i.test(remote)) return { ok: true, skipped: true }
    const args = ['push', '-u', 'origin', branch]
    if (token !== '') {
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

  /** Clone a matching GitHub repository into an empty workspace directory. */
  async function cloneIfAvailable(directory, record) {
    const token = await resolveGithubToken()
    if (token === '') return false
    try {
      const { owner } = await githubOwnerInfo()
      const baseName = slugify(record.repoName || record.title)
      const candidates = [baseName, `${baseName}-${String(record.workspaceId).slice(0, 8)}`]
      for (const name of candidates) {
        const repo = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)
        if (!repo.ok || repo.body === undefined) continue
        const cloneUrl = String(repo.body.clone_url)
        const clone = await git(directory, [
          '-c', `http.extraheader=${gitAuthHeader(token)}`,
          'clone', '--origin', 'origin', cloneUrl, '.',
        ])
        if (!clone.ok) continue
        record.remoteUrl = cloneUrl
        record.repoName = name
        return true
      }
      return false
    } catch (error) {
      ctx.logger.warn(`workspace-calendar: clone lookup failed: ${String(error)}`)
      return false
    }
  }

  /** Generate and commit README.md and AGENTS.md once per workspace repository. */
  async function ensureWorkspaceDocs(directory, workspace, record, goal = '') {
    const root = await repositoryRoot(directory)
    const readmePath = path.join(root, 'README.md')
    const agentsPath = path.join(root, 'AGENTS.md')
    const title = workspace.title || path.basename(directory)
    const createdAt = workspace.createdAt || new Date().toISOString()
    const remote = record.remoteUrl || 'not configured'
    const about = [
      '## About this project',
      '',
      `${title} is a DeepSeek Harness workspace managed as a Git repository by the workspace calendar plugin. Each task is a branch; the plugin provides a calendar for browsing workspace lifetimes and tasks.`,
      '',
    ].join('\n')
    const goalSection = [
      '## Branch goal',
      '',
      goal || '',
      '',
    ].join('\n')
    const hasReadme = existsSync(readmePath)
    const hasAgents = existsSync(agentsPath)
    let readmeChanged = false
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
      if (next !== current) {
        await fs.writeFile(readmePath, next, 'utf8')
        readmeChanged = true
      }
    }
    if (hasReadme && hasAgents && !readmeChanged) return false
    if (!hasReadme) {
      await fs.writeFile(readmePath, [
        `# ${title}`,
        '',
        `${title} is a DeepSeek Harness workspace managed as a Git repository by the workspace calendar plugin.`,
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
        '## Notes',
        '',
        'This file is generated once by the plugin. Edit it freely; the plugin will not overwrite an existing file.',
        '',
      ].join('\n'), 'utf8')
    }
    if (!hasAgents) {
      await fs.writeFile(agentsPath, [
        `# Agent instructions for ${title}`,
        '',
        'This workspace is one Git repository. Tasks are Git branches, not separate repositories.',
        '',
        '- Work on the branch assigned to the task by the workspace calendar plugin. Do not switch branches or create a new repository unless the task requires it.',
        "- Use the task's worktree as the working directory. Keep changes scoped to the workspace.",
        '- Do not rewrite README.md or AGENTS.md unless the task requires it; the plugin generates them once.',
        '- Keep the repository history readable: commit coherent changes with descriptive messages.',
        "- The workspace calendar panel lists tasks and their branches; use it to open a task's conversation or VS Code worktree.",
        '',
        'This file is generated once by the plugin. Edit it freely; the plugin will not overwrite an existing file.',
        '',
      ].join('\n'), 'utf8')
    }
    await ensureIdentity(root)
    const added = await git(root, ['add', 'README.md', 'AGENTS.md'])
    if (!added.ok) throw new Error(`git add workspace docs failed: ${added.err}`)
    const commit = await git(root, ['commit', '-m', 'Add workspace README and AGENTS.md'])
    if (!commit.ok && !/nothing to commit|no changes added/i.test(commit.err)) {
      throw new Error(`git commit workspace docs failed: ${commit.err}`)
    }
    return true
  }

  /** Ensure one workspace has a Git repository and a remote. */
  async function ensureWorkspaceRepository(workspaceId) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) return
    await ensureStateLoaded()
    const id = String(workspace.id)
    let record
    await withState(st => { record = ensureWorkspaceRecord(st, workspace) })
    if (record === undefined) return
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
      const hasGit = await git(directory, ['rev-parse', '--git-dir'])
      if (hasGit.ok) {
        const root = await repositoryRoot(directory)
        if (!samePath(root, directory)) {
          const rootName = slugify(path.basename(root))
          if (rootName !== '' && record.repoName !== rootName) {
            await withState(st => {
              const current = st.workspaces[id]
              if (current !== undefined) current.repoName = rootName
            })
            record.repoName = rootName
          }
        }
      }
      const token = await resolveGithubToken()
      if (!hasGit.ok) {
        const empty = await isDirectoryEmpty(directory)
        const cloned = empty ? await cloneIfAvailable(directory, record) : false
        if (!cloned) {
          await initializeRepository(directory)
          if (token !== '') {
            const repository = await ensureGithubRepository(record)
            await setOrigin(directory, repository.cloneUrl)
            record.remoteUrl = repository.cloneUrl
            record.repoName = repository.name
          }
        }
      }
      const remote = await remoteUrl(directory)
      let remoteCreated = false
      if (remote === undefined && token !== '') {
        const repository = await ensureGithubRepository(record)
        await setOrigin(directory, repository.cloneUrl)
        record.remoteUrl = repository.cloneUrl
        record.repoName = repository.name
        remoteCreated = repository.created === true
      } else if (remote !== undefined) {
        record.remoteUrl = remote
      }
      const docsChanged = await ensureWorkspaceDocs(directory, workspace, record)
      if ((remoteCreated || docsChanged) && autoPush && token !== '' && record.remoteUrl !== null) {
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
          if (record.remoteUrl !== undefined && record.remoteUrl !== null) current.remoteUrl = record.remoteUrl
          if (record.repoName !== undefined && record.repoName !== null) current.repoName = record.repoName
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
    if (ensureInFlight.has(id)) return
    ensureInFlight.add(id)
    ensureAttempts.set(id, Date.now())
    void ensureWorkspaceRepository(id)
      .catch(error => { ctx.logger.warn(`workspace-calendar: ensure failed: ${String(error)}`) })
      .finally(() => { ensureInFlight.delete(id) })
  }

  /** Rename generated task branches to readable slugs from live session titles. */
  async function autoNameTaskBranches(workspaces) {
    const agents = ctx.get('agents')
    const sessionTitle = ctx.get('sessionTitle')
    if (agents === undefined || sessionTitle === undefined) return
    for (const workspace of workspaces) {
      const record = state.workspaces[String(workspace.id)]
      if (record === undefined) continue
      for (const [sessionId, task] of Object.entries(record.tasks ?? {})) {
        if (task.autoBranch === false) continue
        if (task.branch !== generatedBranch(sessionId)) continue
        const agent = agents.get(sessionId)
        if (agent === undefined) continue
        let title
        try { title = sessionTitle.get(agent.session)?.title } catch { title = undefined }
        if (typeof title !== 'string' || title === '') continue
        await withState(st => {
          const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
          if (current !== undefined) current.goal = title
        })
        const slug = branchSlug(title)
        if (slug === '') continue
        const target = `task-${slug}`
        if (target === task.branch) {
          await withState(st => {
            const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
            if (current !== undefined) current.autoBranch = false
          })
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
          continue
        }
        const renamed = await git(workspace.path, ['branch', '-m', task.branch, target])
        if (!renamed.ok) {
          ctx.logger.warn(`workspace-calendar: branch rename failed for ${sessionId}: ${renamed.err}`)
          continue
        }
        await withState(st => {
          const current = st.workspaces[String(workspace.id)]?.tasks?.[sessionId]
          if (current !== undefined) {
            current.branch = target
            current.autoBranch = false
          }
        })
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
        for (const workspace of workspaces) {
          const record = ensureWorkspaceRecord(st, workspace)
          for (const sessionId of workspace.sessionIds) {
            const id = String(sessionId)
            const header = headers.get(id)
            const task = ensureTaskRecord(st, workspace, id, header)
            if (archived.has(id)) {
              if (task.archivedAt === undefined || task.archivedAt === null) task.archivedAt = now
            } else if (task.archivedAt !== undefined && task.archivedAt !== null) {
              task.archivedAt = null
            }
          }
          const tasks = Object.values(record.tasks)
          const allArchived = tasks.length > 0 && tasks.every(task => task.archivedAt)
          if (allArchived) {
            const latest = tasks.map(task => task.archivedAt).sort().at(-1)
            if (record.archivedAt !== latest) record.archivedAt = latest
          } else if (tasks.length > 0) {
            record.archivedAt = null
          }
        }
      })
      await autoNameTaskBranches(workspaces)
      for (const workspace of workspaces) {
        const record = state.workspaces[String(workspace.id)]
        if (record === undefined) continue
        const needs = record.gitStatus === 'pending' || record.gitStatus === 'error' || record.gitStatus === 'missing-path' || record.docsReady !== true
        if (!needs) continue
        const last = ensureAttempts.get(String(workspace.id)) ?? 0
        if (Date.now() - last >= 60_000) scheduleEnsure(workspace.id)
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
      if (!commit.ok) throw new Error(`git commit failed: ${commit.err}`)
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
      throw new Error(`git worktree add failed: ${added.err}`)
    }
    task.worktreePath = await ensureTarget(target)
    await ensureDocs(target)
    return task.worktreePath
  }

  /** Ensure a task's worktree, updating state. */
  async function ensureTaskWorktree(workspaceId, sessionId) {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) return undefined
    let record
    let task
    await withState(st => {
      record = ensureWorkspaceRecord(st, workspace)
      const header = undefined
      task = ensureTaskRecord(st, workspace, sessionId, header)
    })
    if (record === undefined || task === undefined) return undefined
    if (record.gitStatus !== 'ok') await ensureWorkspaceRepository(workspaceId)
    const refreshed = state.workspaces[String(workspaceId)]
    if (refreshed === undefined) return undefined
    const currentTask = refreshed.tasks?.[String(sessionId)]
    if (currentTask === undefined) return undefined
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
  }

  /** Assign a branch to a task and switch a live agent into its worktree. */
  async function assignBranch(sessionId, branch) {
    await ensureStateLoaded()
    const found = findTask(sessionId)
    if (found === undefined) throw new Error(`unknown task: ${sessionId}`)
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
    return worktree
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
    return [...new Set([base, 'code'])]
  }

  /** Check whether VS Code is installed. */
  async function checkVscode() {
    if (Date.now() - vscodeCache.at < 60_000) return vscodeCache.value
    let installed = false
    for (const command of vscodeCandidates()) {
      const result = await run(command, ['--version'], {
        timeout: 5_000,
        shell: process.platform === 'win32' || /\.(cmd|bat)$/i.test(command),
      })
      if (result.ok) { installed = true; break }
    }
    vscodeCache.at = Date.now()
    vscodeCache.value = installed
    return installed
  }

  /** Launch VS Code on a directory. */
  async function openVscode(target) {
    if (!(await checkVscode())) {
      const error = new Error('VS Code is not installed or the `code` command is unavailable. Install Visual Studio Code first.')
      error.code = 'vscode-not-installed'
      throw error
    }
    const command = process.platform === 'win32' && !/\.(cmd|exe|bat)$/i.test(vscodeCommand)
      ? `${vscodeCommand}.cmd`
      : vscodeCommand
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
      if (found === undefined) throw new Error(`unknown task: ${sessionId}`)
      const workspace = ctx.workspaceRegistry.get(found.record.workspaceId)
      if (workspace === undefined) throw new Error('workspace is no longer registered')
      const worktree = await ensureTaskWorktree(workspace.id, sessionId)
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
  async function syncWorkspace(workspaceId) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    const record = state.workspaces[String(workspace.id)]
    if (record === undefined) throw new Error('workspace is not initialized')
    const branches = await listBranches(workspace.path)
    const token = await resolveGithubToken()
    const results = []
    for (const branch of branches) {
      results.push({ branch, ...(await pushBranch(workspace.path, branch, token)) })
    }
    return { workspaceId: String(workspace.id), branches: results }
  }

  /** Archive every task of a workspace and record its archive time. */
  async function archiveWorkspace(workspaceId) {
    await ensureStateLoaded()
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (workspace === undefined) throw new Error(`unknown workspace: ${workspaceId}`)
    const now = new Date().toISOString()
    const failures = []
    for (const sessionId of workspace.sessionIds) {
      try {
        await ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
      } catch (error) {
        failures.push({ sessionId: String(sessionId), error: String(error) })
      }
    }
    await withState(st => {
      const record = st.workspaces[String(workspace.id)]
      if (record !== undefined) {
        record.archivedAt = now
        for (const task of Object.values(record.tasks ?? {})) {
          if (task.archivedAt === undefined || task.archivedAt === null) task.archivedAt = now
        }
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
        for (const task of Object.values(record.tasks ?? {})) task.archivedAt = null
      }
    })
    return { workspaceId: String(workspace.id), archivedAt: null, failures }
  }

  /** Build the Client-facing state. */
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
      const branches = existsSync(workspace.path) ? await listBranches(workspace.path) : []
      const tasks = workspace.sessionIds.map(sessionId => {
        const sid = String(sessionId)
        const header = headers.get(sid)
        const task = record?.tasks?.[sid]
        return {
          sessionId: sid,
          createdAt: header !== undefined ? new Date(header.createdAt).toISOString() : (task?.createdAt ?? null),
          cwd: header?.cwd ?? null,
          branch: task?.branch ?? null,
          worktreePath: task?.worktreePath ?? null,
          archived: archived.has(sid),
          archivedAt: task?.archivedAt ?? null,
          error: task?.error ?? null,
        }
      }).sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
      return {
        workspaceId: id,
        title: workspace.title,
        path: workspace.path,
        createdAt: workspace.createdAt,
        color: Number.isInteger(record?.color) ? record.color : 0,
        archivedAt: record?.archivedAt ?? null,
        defaultArchiveAt: addDays(workspace.createdAt, defaultArchiveDays),
        pathMissing: !existsSync(workspace.path),
        repo: {
          repoName: record?.repoName ?? slugify(workspace.title),
          remoteUrl: record?.remoteUrl ?? null,
          status: record?.gitStatus ?? 'pending',
          error: record?.gitError ?? null,
        },
        branches,
        tasks,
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
        plugin: '@local/workspace-calendar',
        exportedAt: new Date().toISOString(),
        config: {
          workRoot: config.workRoot,
          proxy: config.proxy,
          githubOwner: config.githubOwner,
          githubPrivate: config.githubPrivate,
          defaultArchiveDays: config.defaultArchiveDays,
          autoPush: config.autoPush,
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
            graph: clientModules?.graph?.(),
            clientPath: clientModules?.clientPath?.('@local/workspace-calendar'),
          })
        }
        case 'client-error': {
          const message = (await request.text()).slice(0, 8000) || 'unknown client error'
          clientError = { message, at: new Date().toISOString() }
          return json({ ok: true, clientError })
        }
        case 'state':
          return json(await statePayload())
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
        default:
          return errorJson(new Error(`unknown action: ${action}`), 404)
      }
    } catch (error) {
      const status = error?.code === 'vscode-not-installed' || error?.code === 'github-not-configured' ? 400 : 500
      return errorJson(error, status)
    }
  }

  /** React to a newly entered agent: ensure its task branch and worktree. */
  async function onAgentCreated(payload) {
    const agent = payload?.agent
    if (agent === undefined || agent === null) return
    const header = await sessionHeader(agent.id)
    if (header === undefined) return
    if (header.origin === 'subagent') return
    const workspace = workspaceForPath(header.cwd)
    if (workspace === undefined) return
    await ensureStateLoaded()
    await withState(st => { ensureTaskRecord(st, workspace, agent.id, header) })
    const worktree = await ensureTaskWorktree(workspace.id, agent.id)
    if (worktree !== undefined) {
      const workingDirectory = ctx.get('workingDirectory')
      if (workingDirectory !== undefined) {
        try {
          await workingDirectory.set(agent, worktree)
        } catch (error) {
          ctx.logger.warn(`workspace-calendar: could not enter worktree for ${agent.id}: ${String(error)}`)
        }
      }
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
    ctx.effect(() => ctx.on('agent/created', async payload => {
      try { await onAgentCreated(payload) } catch (error) {
        ctx.logger.warn(`workspace-calendar: agent/created handler failed: ${String(error)}`)
      }
    }), 'workspace-calendar: agent/created')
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
    for (const action of ['health', 'state', 'ensure', 'open', 'branch', 'archive', 'restore', 'sync', 'debug']) {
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
