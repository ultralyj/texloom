import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { ScrollSync } from './sync'
import { RevisionManager } from './revision'

export type FileItem = { path: string; asset: boolean }
export type Issue = {
  file?: string
  line?: number
  message: string
  error: boolean
  asset?: string
  missing?: boolean
}
export type Build = {
  phase: 'idle' | 'pending' | 'building' | 'rendering' | 'ready' | 'error'
  version: string
  quick?: { version: string; page: number }
  issues: Issue[]
  elapsed: number
  auto: boolean
  stale: boolean
  started?: number
  tool?: string
}
export type Index = {
  id: string
  main: string
  name: string
  root: string
  files: FileItem[]
  labels: string[]
  citations: string[]
  build: Build
}
type Source = { path: string; text: string; revision: string }
export type Buffer = Source & {
  saved: string
  epoch: number
  crlf: boolean
  line: number
  column: number
  selected: number
  state?: EditorState
  scroll?: number
  timer?: number
  saving?: Promise<void>
  error?: string
  conflict?: boolean
  composing?: boolean
}
export type Position = { page: number; x: number; y: number; w: number; h: number; flash?: boolean }
export type Display = 'source' | 'split' | 'pdf'
export type Dialog =
  | 'settings'
  | 'create'
  | 'log'
  | 'project'
  | 'asset'
  | 'keys'
  | 'conflict'
  | 'image'
  | 'search'
  | 'history'
  | 'revision'
type Preferences = {
  sidebar: boolean
  sidebarWidth: number
  split: number
  wrap: boolean
  size: number
  showLines: boolean
  showInlineDiff: boolean
  follow: boolean
  syncScroll: boolean
  mode: Display
  page: number
  zoom: number
  active: string
  tabs: string[]
}
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function request<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(
    '/api/' + path,
    data === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Texloom': '1' },
          body: JSON.stringify(data),
        },
  )
  const json = await response.json()
  if (!response.ok) throw new HttpError(response.status, json.message)
  return json
}
const readFile = (path: string) => request<Source>('file?path=' + encodeURIComponent(path))
const normalize = (s: string) => s.replace(/\r\n/g, '\n')
export const isMac =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
export const modKey = isMac ? '⌘' : 'Ctrl'
export const shortcut = (key: string, shift = false) =>
  isMac ? (shift ? `⌘ ⇧ ${key}` : `⌘ ${key}`) : shift ? `Ctrl+Shift+${key}` : `Ctrl+${key}`
export const baseName = (path: string) => path.split('/').pop()!
export const isDirty = (b: Buffer) => b.saved !== b.text
const sourceBuffer = (file: Source, previous?: Buffer): Buffer => ({
  ...file,
  crlf: file.text.includes('\r\n'),
  text: normalize(file.text),
  saved: normalize(file.text),
  line: previous?.line ?? 1,
  column: previous?.column ?? 1,
  selected: 0,
  epoch: (previous?.epoch ?? 0) + 1,
  scroll: previous?.scroll,
})
function readJSON(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}
function writeJSON(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* Storage may be limited. The server still checks revisions on save. */
  }
}

export class Workspace {
  index: Index
  build: Build
  prefs: Preferences
  prefix: string
  buffers = new Map<string, Buffer>()
  active!: Buffer
  view?: EditorView
  readonly sync = new ScrollSync(this)
  readonly rev = new RevisionManager(this)
  offline = false
  dialog?: Dialog
  asset = ''
  message = ''
  revision = 0
  pageCount = 0
  target?: Position
  jump?: { line: number; column: number; focus: boolean }
  mobile = window.innerWidth < 840
  showDrawer = false
  private listeners = new Set<() => void>()
  private source?: EventSource
  private toastTimer?: number
  private reloadTimer?: number
  private opening = 0
  private locating = 0
  private firstPage = false

  constructor(index: Index) {
    this.index = index
    this.build = index.build
    this.prefix = 'texloom:' + index.id + ':'
    this.prefs = {
      sidebar: innerWidth >= 1110,
      sidebarWidth: 226,
      split: 0.49,
      wrap: true,
      size: 15,
      showLines: true,
      showInlineDiff: true,
      follow: true,
      syncScroll: true,
      mode: 'split',
      page: 1,
      zoom: 0,
      active: '',
      tabs: [],
      ...readJSON(this.prefix + 'prefs'),
    }
    this.firstPage = !this.prefs.active
    const has = (p: string) => index.files.some((f) => !f.asset && f.path === p)
    if (!has(this.prefs.active)) {
      this.prefs.active = has('data/chap01.tex') ? 'data/chap01.tex' : index.main
    }
    this.prefs.tabs = [...new Set([index.main, ...this.prefs.tabs.filter(has), this.prefs.active])]
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  snapshot = () => this.revision
  redraw = () => {
    this.revision++
    for (const fn of this.listeners) fn()
  }
  set(patch: Partial<Preferences>) {
    if ('mode' in patch || 'syncScroll' in patch || 'follow' in patch) this.sync.cancel()
    Object.assign(this.prefs, patch)
    writeJSON(this.prefix + 'prefs', this.prefs)
    this.redraw()
  }
  get mode(): Display {
    return this.mobile && this.prefs.mode === 'split' ? 'source' : this.prefs.mode
  }
  get dirty() {
    return [...this.buffers.values()].some((b) => isDirty(b) || b.saving)
  }
  get busy() {
    return ['building', 'rendering', 'pending'].includes(this.build.phase)
  }
  toast = (msg: string) => {
    this.message = msg
    clearTimeout(this.toastTimer)
    this.toastTimer = window.setTimeout(() => {
      this.message = ''
      this.redraw()
    }, 3600)
    this.redraw()
  }
  error = (e: unknown) => this.toast(e instanceof Error ? e.message : String(e))
  modal(dialog?: Dialog) {
    if (this.dialog === 'revision' && dialog !== 'revision') {
      this.rev.flushSync().catch(() => {})
    }
    this.dialog = dialog
    this.redraw()
  }
  layout(mode: Display) {
    this.showDrawer = false
    this.set({ mode })
  }
  drawer() {
    if (this.mobile) {
      this.showDrawer = !this.showDrawer
      this.redraw()
    } else this.set({ sidebar: !this.prefs.sidebar })
  }
  async init() {
    await Promise.all([this.load(this.prefs.active), this.rev.load()])
    if (this.firstPage && this.build.version) await this.initialPosition()
    const stream = (this.source = new EventSource('/api/events'))
    stream.onopen = () => {
      if (this.offline) {
        this.offline = false
        this.refresh()
        this.rev.load()
        for (const b of this.buffers.values()) this.external(b.path)
        this.redraw()
      }
    }
    stream.onerror = () => {
      this.offline = true
      this.redraw()
    }
    stream.addEventListener('build', (event) => {
      const state: Build = JSON.parse(event.data)
      const old = this.build.version
      this.build = state
      this.sync.build(state)
      this.redraw()
      if (!old && state.version && this.firstPage) this.initialPosition()
    })
    stream.addEventListener('revision', () => {
      this.rev.load()
    })
    stream.addEventListener('file', (event) => {
      const data = JSON.parse(event.data)
      if (data.kind !== 'change' || /\.(tex|bib)$/.test(data.path)) {
        clearTimeout(this.reloadTimer)
        this.reloadTimer = window.setTimeout(() => this.refresh(), 380)
      }
      const buf = this.buffers.get(data.path)
      if (buf)
        window.setTimeout(() => {
          if (buf.revision !== data.revision) this.external(data.path)
        }, 160)
      else if (data.path in this.rev.baselines || this.rev.comments.some((c) => c.path === data.path)) {
        window.setTimeout(() => this.rev.load(), 180)
      }
    })
    window.addEventListener('beforeunload', (e) => {
      if (this.dirty) {
        e.preventDefault()
        e.returnValue = true
      }
    })
    window.addEventListener('resize', () => {
      this.mobile = window.innerWidth < 840
      if (!this.mobile) this.showDrawer = false
      this.redraw()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.dirty) this.saveAll().catch(this.error)
        this.rev.flushSync().catch(() => {})
      }
    })
  }
  async initialPosition() {
    this.firstPage = false
    if (this.active.path === this.index.main) return
    const line = this.active.text.split('\n').findIndex((s) => /^\s*\\(?:chapter|section)/.test(s)) + 1
    if (line) {
      this.active.line = line
      await this.forward(false, false)
    }
  }
  async refresh() {
    try {
      this.index = await request<Index>('project')
      this.redraw()
    } catch (e) {
      this.error(e)
    }
  }
  async load(path: string, line?: number, column = 1, current = () => true) {
    const id = ++this.opening
    let b = this.buffers.get(path)
    if (!b) {
      b = sourceBuffer(await readFile(path))
      if (id !== this.opening || !current()) return
      const draft = readJSON(this.prefix + path)
      if (draft && draft.text !== b.text) {
        b.text = draft.text
        b.conflict = draft.revision !== b.revision
        b.error = b.conflict ? '恢复的草稿与磁盘版本不同' : '已恢复未保存草稿，请检查后保存'
      }
      this.buffers.set(path, b)
    }
    this.active = b
    this.showDrawer = false
    this.jump = line ? { line, column, focus: true } : undefined
    const tabs = [...new Set([...this.prefs.tabs, path])]
    this.set({ active: path, tabs })
    document.title = baseName(path) + ' · TeXloom'
  }
  async open(path: string, line?: number, opts: { sync?: boolean; column?: number } = {}) {
    this.sync.cancel()
    this.cancelPointQuery()
    if (this.index.files.find((f) => f.path === path)?.asset) {
      this.asset = path
      this.modal('asset')
      return
    }
    try {
      if (this.mode === 'pdf') this.layout(this.mobile ? 'source' : 'split')
      await this.load(path, line, opts.column)
      if (this.active.path === path && opts.sync !== false && this.prefs.follow && !this.mobile) {
        this.forward(Boolean(line), false)
      }
    } catch (e) {
      this.error(e)
    }
  }
  async close(path: string) {
    const b = this.buffers.get(path)
    if (b && (isDirty(b) || b.saving)) {
      try {
        await this.save(b)
      } catch (e) {
        this.error(e)
        return
      }
    }
    if (this.prefs.tabs.length <= 1) return
    const i = this.prefs.tabs.indexOf(path)
    const tabs = this.prefs.tabs.filter((t) => t !== path)
    this.set({ tabs })
    if (this.active.path === path) await this.open(tabs[Math.max(0, i - 1)])
    this.buffers.delete(path)
  }
  async create(path: string, text = '') {
    await request('file', { path, text, revision: null, page: this.prefs.page })
    await this.refresh()
    this.modal()
    await this.open(path, undefined, { sync: false })
  }
  async external(path: string, force = false) {
    const buf = this.buffers.get(path)
    if (!buf) return
    try {
      if (buf.saving) await buf.saving.catch(() => {})
      const file = await readFile(path)
      if (!force && buf.revision === file.revision) return
      if (!force && isDirty(buf)) {
        clearTimeout(buf.timer)
        buf.conflict = true
        buf.error = '磁盘文件已修改，本地草稿已保留'
      } else {
        const next = sourceBuffer(file, buf)
        this.buffers.set(path, next)
        if (this.active === buf) this.active = next
        if (force) writeJSON(this.prefix + path, null)
        this.rev.onExternalChange(path, next.text)
        this.toast(baseName(path) + ' 已从磁盘重新载入')
      }
    } catch (e) {
      buf.error = '无法读取磁盘文件，请检查原路径'
      this.error(e)
    }
    this.redraw()
  }
  edit(buf: Buffer, text: string) {
    this.rev.onLocalEdit(buf)
    buf.text = text
    clearTimeout(buf.timer)
    if (!buf.composing) writeJSON(this.prefix + buf.path, { text, revision: buf.revision })
    if (!buf.conflict && !buf.composing) {
      buf.error = undefined
      buf.timer = window.setTimeout(() => this.save(buf).catch(this.error), 650)
    }
    this.redraw()
  }
  async save(buf: Buffer): Promise<void> {
    clearTimeout(buf.timer)
    while (buf.saving) await buf.saving
    if (buf.composing) throw new Error('请先完成输入法选字')
    if (buf.conflict) throw new Error('请先处理 ' + baseName(buf.path) + ' 的版本冲突')
    if (!isDirty(buf)) {
      writeJSON(this.prefix + buf.path, null)
      return
    }
    const text = buf.text
    const payload = {
      path: buf.path,
      text: buf.crlf ? text.replace(/\n/g, '\r\n') : text,
      revision: buf.revision,
      page: this.prefs.page,
    }
    buf.error = undefined
    buf.saving = request<{ revision: string }>('file', payload)
      .then((result) => {
        buf.revision = result.revision
        buf.saved = text
        writeJSON(this.prefix + buf.path, isDirty(buf) ? { text: buf.text, revision: buf.revision } : null)
      })
      .catch((e) => {
        buf.error = e.message
        buf.conflict = e.status === 409
        throw e
      })
      .finally(() => {
        buf.saving = undefined
        this.redraw()
      })
    this.redraw()
    await buf.saving
  }
  async saveAll() {
    await Promise.all([...this.buffers.values()].filter((b) => isDirty(b) || b.saving).map((b) => this.save(b)))
  }
  async compile() {
    try {
      await this.saveAll()
      await request('compile', { page: this.prefs.page })
    } catch (e) {
      this.error(e)
    }
  }
  async toggle() {
    try {
      await request('auto', { auto: !this.build.auto })
    } catch (e) {
      this.error(e)
    }
  }
  cancelPointQuery() {
    this.locating++
  }
  async forward(flash = true, explicit = true) {
    this.sync.cancel()
    const buf = this.active,
      ticket = ++this.locating
    if (!this.build.version || !buf.path.endsWith('.tex')) {
      if (explicit) this.toast('请先打开已编译的 .tex 源文件')
      return
    }
    try {
      const query = new URLSearchParams({
        file: buf.path,
        line: String(this.jump?.line ?? buf.line),
        column: String(this.jump?.column ?? buf.column),
        version: this.build.version,
      })
      const target = await request<Position>('sync?' + query)
      if (ticket !== this.locating || buf !== this.active) return
      if (this.mode === 'source' && explicit) this.layout(this.mobile ? 'pdf' : 'split')
      this.target = { ...target, flash }
      this.set({ page: target.page })
    } catch (e) {
      if (explicit) this.error(e)
    }
  }
  async backward(page: number, x: number, y: number, version: string) {
    this.sync.cancel()
    const ticket = ++this.locating
    try {
      const hit = await request<{ file: string; line: number; column: number }>(
        'sync?' +
          new URLSearchParams({
            page: String(page),
            x: String(x),
            y: String(y),
            version,
          }),
      )
      if (ticket === this.locating) await this.open(hit.file, hit.line, { column: hit.column, sync: false })
    } catch (e) {
      this.error(e)
    }
  }
}
