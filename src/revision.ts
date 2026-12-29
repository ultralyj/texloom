import type { ViewUpdate } from '@codemirror/view'
import {
  computeHunkRevert,
  diffLines,
  formatAgentBrief,
  matchHunkNote,
  nearestSection,
  normalizeText,
  type BriefOptions,
  type DiffHunk,
  type FileRevisionSummary,
  type HunkNote,
  type RevisionComment,
  type RevisionData,
} from './revision-core'
import { baseName, isDirty, request, shortcut, type Buffer, type Workspace } from './workspace'

type RevisionSnapshot = RevisionData & {
  diskFiles: Record<string, string | null>
}

export type ComposerTarget =
  | {
      kind: 'hunk'
      path: string
      hunk: DiffHunk
      initialNote: string
    }
  | {
      kind: 'comment'
      id?: string
      path: string
      lineStart: number
      lineEnd: number
      from?: number
      to?: number
      quote: string
      pdfPage?: number
      section?: string
      initialNote: string
    }

function makeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 12)
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      /* Fall back to execCommand when clipboard permission is unavailable. */
    }
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '-9999px'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  try {
    document.execCommand('copy')
  } finally {
    area.remove()
  }
}

export class RevisionManager {
  active = false
  startedAt: number | null = null
  overallNote = ''
  baselines: Record<string, string> = {}
  createdFiles: string[] = []
  hunkNotes: Record<string, HunkNote> = {}
  comments: RevisionComment[] = []
  diskFiles: Record<string, string | null> = {}
  briefOptions: BriefOptions = { includeContext: true, includeRoot: true }
  composer?: ComposerTarget
  version = 0

  private ws: Workspace
  private syncTimer?: number
  private syncSeq = 0
  private pendingSync = false
  private hunkCache = new Map<string, { baseline: string; current: string; hunks: DiffHunk[] }>()

  constructor(ws: Workspace) {
    this.ws = ws
  }

  private bump() {
    this.version++
    this.ws.redraw()
  }

  async load() {
    try {
      const snap = await request<RevisionSnapshot>('revision')
      this.applySnapshot(snap)
    } catch {
      /* Ignore initial load errors; workspace handles offline banner. */
    }
  }

  private applySnapshot(snap: RevisionSnapshot, force = false) {
    const localBaselines = this.baselines
    this.active = Boolean(snap.active)
    this.startedAt = snap.startedAt ?? null
    this.baselines = { ...snap.baselines }
    if (!force && this.active) {
      for (const [path, text] of Object.entries(localBaselines)) {
        const buf = this.ws.buffers.get(path)
        if (!(path in this.baselines) && buf && isDirty(buf)) {
          this.baselines[path] = text
        }
      }
    }
    this.createdFiles = [...(snap.createdFiles ?? [])]
    this.diskFiles = { ...(snap.diskFiles ?? {}) }
    if (force || !this.pendingSync) {
      this.overallNote = snap.overallNote ?? ''
      this.hunkNotes = { ...(snap.hunkNotes ?? {}) }
      this.comments = [...(snap.comments ?? [])]
    }
    this.hunkCache.clear()
    this.bump()
  }

  scheduleSync() {
    this.pendingSync = true
    clearTimeout(this.syncTimer)
    this.syncTimer = window.setTimeout(() => {
      this.flushSync().catch(this.ws.error)
    }, 280)
  }

  async flushSync() {
    clearTimeout(this.syncTimer)
    if (!this.pendingSync) return
    const seq = ++this.syncSeq
    const payload = {
      overallNote: this.overallNote,
      hunkNotes: this.hunkNotes,
      comments: this.comments,
      baselines: this.baselines,
    }
    try {
      const snap = await request<RevisionSnapshot>('revision/state', payload)
      if (seq === this.syncSeq) {
        this.pendingSync = false
        this.diskFiles = { ...(snap.diskFiles ?? {}) }
        for (const [k, v] of Object.entries(snap.baselines)) {
          if (!(k in this.baselines)) this.baselines[k] = v
        }
      }
    } catch (e) {
      if (seq === this.syncSeq) this.pendingSync = false
      throw e
    }
  }

  async start(reset = false) {
    try {
      if (this.ws.dirty) {
        await this.ws.saveAll().catch(() => {})
      }
      const snap = await request<RevisionSnapshot>('revision/start', { reset })
      this.pendingSync = false
      clearTimeout(this.syncTimer)
      this.applySnapshot(snap, true)
      if (reset) this.composer = undefined
      this.ws.toast(
        reset ? '已重置基线，开始新一轮修订' : '已开启修订模式：修改会自动记录，选中文字可添加要求',
      )
    } catch (e) {
      this.ws.error(e)
    }
  }

  async stop() {
    try {
      await this.flushSync().catch(() => {})
      const snap = await request<RevisionSnapshot>('revision/stop', {})
      this.composer = undefined
      this.applySnapshot(snap, true)
      const count = this.counts().total
      this.ws.toast(
        count > 0 ? '已暂停修订模式，已记录的改动与要求已保留' : '已关闭修订模式',
      )
    } catch (e) {
      this.ws.error(e)
    }
  }

  async toggle() {
    if (this.active) await this.stop()
    else await this.start(false)
  }

  async clear(keepActive = this.active) {
    try {
      clearTimeout(this.syncTimer)
      this.pendingSync = false
      const snap = await request<RevisionSnapshot>('revision/clear', { active: keepActive })
      this.composer = undefined
      this.applySnapshot(snap, true)
      this.ws.toast(keepActive ? '已清空记录，开始新一轮修订' : '已清空修订记录')
    } catch (e) {
      this.ws.error(e)
    }
  }

  onLocalEdit(buf: Buffer) {
    if (!this.active) return
    if (!(buf.path in this.baselines)) {
      this.baselines[buf.path] = buf.saved
    }
    this.hunkCache.delete(buf.path)
    this.version++
  }

  onEditorDocChanged(buf: Buffer, update: ViewUpdate) {
    if (!update.docChanged) return
    let moved = false
    const doc = update.state.doc
    for (const c of this.comments) {
      if (c.path !== buf.path) continue
      if (c.from !== undefined && c.to !== undefined) {
        const nextFrom = update.changes.mapPos(c.from, 1)
        const nextTo = update.changes.mapPos(c.to, -1)
        const clampedFrom = Math.max(0, Math.min(doc.length, nextFrom))
        const clampedTo = Math.max(clampedFrom, Math.min(doc.length, nextTo))
        const lineStart = doc.lineAt(clampedFrom).number
        const lineEnd = doc.lineAt(clampedTo).number
        if (
          c.from !== clampedFrom ||
          c.to !== clampedTo ||
          c.lineStart !== lineStart ||
          c.lineEnd !== lineEnd
        ) {
          c.from = clampedFrom
          c.to = clampedTo
          c.lineStart = lineStart
          c.lineEnd = lineEnd
          moved = true
        }
      }
    }
    if (moved) {
      this.version++
      this.scheduleSync()
    }
  }

  onExternalChange(path: string, nextText?: string) {
    if (nextText !== undefined) this.diskFiles[path] = normalizeText(nextText)
    this.hunkCache.delete(path)
    if (path in this.baselines || this.comments.some((c) => c.path === path)) {
      this.bump()
    }
  }

  currentText(path: string): string {
    const buf = this.ws.buffers.get(path)
    if (buf) return buf.text
    const disk = this.diskFiles[path]
    return typeof disk === 'string' ? disk : ''
  }

  isFileDeleted(path: string): boolean {
    if (this.ws.buffers.has(path)) return false
    return path in this.diskFiles && this.diskFiles[path] === null
  }

  hunksFor(path: string): DiffHunk[] {
    if (!(path in this.baselines)) return []
    const baseline = this.baselines[path]
    const current = this.currentText(path)
    const cached = this.hunkCache.get(path)
    if (cached && cached.baseline === baseline && cached.current === current) return cached.hunks
    const hunks = diffLines(path, baseline, current)
    this.hunkCache.set(path, { baseline, current, hunks })
    return hunks
  }

  commentsFor(path: string): RevisionComment[] {
    return this.comments
      .filter((c) => c.path === path)
      .sort((a, b) => a.lineStart - b.lineStart || a.createdAt - b.createdAt)
  }

  fileCount(path: string): number {
    return this.hunksFor(path).length + this.comments.filter((c) => c.path === path).length
  }

  fileSummaries(): FileRevisionSummary[] {
    const paths = new Set<string>([
      ...Object.keys(this.baselines),
      ...this.comments.map((c) => c.path),
    ])
    const summaries: FileRevisionSummary[] = []
    for (const path of paths) {
      const hunks = this.hunksFor(path)
      const comments = this.commentsFor(path)
      if (!hunks.length && !comments.length) continue
      summaries.push({
        path,
        created: this.createdFiles.includes(path),
        deleted: this.isFileDeleted(path),
        hunks,
        comments,
        text: this.currentText(path),
        baseline: this.baselines[path],
      })
    }
    return summaries.sort((a, b) => a.path.localeCompare(b.path, 'en', { numeric: true }))
  }

  counts() {
    const summaries = this.fileSummaries()
    let hunks = 0
    let comments = 0
    let hunkNotes = 0
    for (const file of summaries) {
      hunks += file.hunks.length
      comments += file.comments.length
      for (const h of file.hunks) {
        if (matchHunkNote(file.path, h, this.hunkNotes)) hunkNotes++
      }
    }
    return {
      files: summaries.length,
      hunks,
      comments,
      hunkNotes,
      total: hunks + comments,
    }
  }

  setOverallNote(note: string) {
    this.overallNote = note
    this.bump()
    this.scheduleSync()
  }

  setBriefOptions(patch: Partial<BriefOptions>) {
    this.briefOptions = { ...this.briefOptions, ...patch }
    this.bump()
  }

  noteForHunk(path: string, hunk: DiffHunk): string {
    return matchHunkNote(path, hunk, this.hunkNotes)?.entry.note ?? ''
  }

  setHunkNote(path: string, hunk: DiffHunk, note: string) {
    const existing = matchHunkNote(path, hunk, this.hunkNotes)
    if (existing && existing.key !== hunk.key) {
      delete this.hunkNotes[existing.key]
    }
    if (!note.trim()) {
      delete this.hunkNotes[hunk.key]
    } else {
      this.hunkNotes[hunk.key] = {
        path,
        oldStart: hunk.oldStart,
        oldCount: hunk.oldCount,
        note,
        updatedAt: Date.now(),
      }
    }
    this.bump()
    this.scheduleSync()
  }

  saveComment(
    target: Extract<ComposerTarget, { kind: 'comment' }>,
    note: string,
  ): RevisionComment | undefined {
    const trimmed = note.trim()
    if (!trimmed) return
    const now = Date.now()
    if (target.id) {
      const existing = this.comments.find((c) => c.id === target.id)
      if (existing) {
        existing.note = trimmed
        existing.updatedAt = now
        this.bump()
        this.scheduleSync()
        return existing
      }
    }
    const created: RevisionComment = {
      id: makeId(),
      path: target.path,
      lineStart: target.lineStart,
      lineEnd: target.lineEnd,
      from: target.from,
      to: target.to,
      quote: target.quote,
      note: trimmed,
      pdfPage: target.pdfPage,
      section: target.section,
      createdAt: now,
      updatedAt: now,
    }
    this.comments = [...this.comments, created]
    this.bump()
    this.scheduleSync()
    return created
  }

  updateCommentNote(id: string, note: string) {
    const item = this.comments.find((c) => c.id === id)
    if (!item) return
    item.note = note
    item.updatedAt = Date.now()
    this.bump()
    this.scheduleSync()
  }

  deleteComment(id: string) {
    this.comments = this.comments.filter((c) => c.id !== id)
    if (this.composer?.kind === 'comment' && this.composer.id === id) {
      this.composer = undefined
    }
    this.bump()
    this.scheduleSync()
  }

  openHunkComposer(path: string, hunk: DiffHunk) {
    this.composer = {
      kind: 'hunk',
      path,
      hunk,
      initialNote: this.noteForHunk(path, hunk),
    }
    this.bump()
  }

  async openSelectionComposer() {
    if (!this.active) await this.start(false)
    if (this.ws.mode === 'pdf') {
      this.ws.layout(this.ws.mobile ? 'source' : 'split')
    }
    const buf = this.ws.active
    const view = this.ws.view
    let lineStart = buf.line
    let lineEnd = buf.line
    let from: number | undefined
    let to: number | undefined
    let quote = ''

    if (view) {
      const sel = view.state.selection.main
      const startLine = view.state.doc.lineAt(sel.from)
      const endLine = view.state.doc.lineAt(sel.to)
      lineStart = startLine.number
      lineEnd = endLine.number
      if (sel.to > sel.from) {
        from = sel.from
        to = sel.to
        quote = view.state.sliceDoc(sel.from, sel.to)
      } else {
        from = startLine.from
        to = startLine.to
        quote = startLine.text.trim()
      }
    } else {
      const lines = normalizeText(buf.text).split('\n')
      quote = (lines[lineStart - 1] ?? '').trim()
    }

    this.composer = {
      kind: 'comment',
      path: buf.path,
      lineStart,
      lineEnd,
      from,
      to,
      quote,
      section: nearestSection(buf.text, lineStart),
      initialNote: '',
    }
    this.bump()
  }

  async openPdfSelectionComposer(params: {
    page: number
    x: number
    y: number
    quote: string
    version: string
  }) {
    if (!this.active) await this.start(false)
    let path = this.ws.active.path
    let line = this.ws.active.line
    let located = false
    try {
      const hit = await request<{ file: string; line: number; column: number }>(
        'sync?' +
          new URLSearchParams({
            page: String(params.page),
            x: String(params.x),
            y: String(params.y),
            version: params.version,
          }),
      )
      path = hit.file
      line = hit.line
      located = true
      await this.ws.open(hit.file, hit.line, { column: hit.column, sync: false })
    } catch {
      if (this.ws.mode === 'pdf') this.ws.layout(this.ws.mobile ? 'source' : 'split')
    }
    const text = this.currentText(path)
    const lines = normalizeText(text).split('\n')
    const lineStart = located ? Math.max(1, Math.min(lines.length || 1, line)) : this.ws.active.line
    let from: number | undefined
    let to: number | undefined
    if (located && this.ws.active.path === path && this.ws.view) {
      const docLine = this.ws.view.state.doc.line(
        Math.max(1, Math.min(this.ws.view.state.doc.lines, lineStart)),
      )
      from = docLine.from
      to = docLine.to
    }
    this.composer = {
      kind: 'comment',
      path,
      lineStart,
      lineEnd: lineStart,
      from,
      to,
      quote: params.quote.trim(),
      pdfPage: params.page,
      section: nearestSection(text, lineStart),
      initialNote: '',
    }
    this.bump()
  }

  editComment(comment: RevisionComment) {
    this.composer = {
      kind: 'comment',
      id: comment.id,
      path: comment.path,
      lineStart: comment.lineStart,
      lineEnd: comment.lineEnd,
      from: comment.from,
      to: comment.to,
      quote: comment.quote,
      pdfPage: comment.pdfPage,
      section: comment.section,
      initialNote: comment.note,
    }
    this.bump()
  }

  closeComposer() {
    if (!this.composer) return
    this.composer = undefined
    this.bump()
    this.ws.view?.focus()
  }

  submitComposer(note: string) {
    const target = this.composer
    if (!target) return
    if (target.kind === 'hunk') {
      this.setHunkNote(target.path, target.hunk, note)
      this.composer = undefined
      this.bump()
      this.ws.toast(note.trim() ? '已保存改动要求' : '已清除该处要求')
    } else {
      if (!note.trim()) {
        this.ws.toast('请填写具体要求')
        return
      }
      const isEdit = Boolean(target.id)
      this.saveComment(target, note)
      this.composer = undefined
      this.bump()
      this.ws.toast(isEdit ? '已更新批注要求' : '已添加批注要求')
    }
    this.ws.view?.focus()
  }

  async revertHunk(path: string, hunk: DiffHunk) {
    const matched = matchHunkNote(path, hunk, this.hunkNotes)
    try {
      if (path === this.ws.active.path && this.ws.view) {
        const view = this.ws.view
        const { from, to, insert } = computeHunkRevert(view.state.doc.toString(), hunk)
        view.dispatch({
          changes: { from, to, insert },
          userEvent: 'input.revert',
        })
        if (matched) {
          delete this.hunkNotes[matched.key]
          this.scheduleSync()
        }
        if (this.composer?.kind === 'hunk' && this.composer.path === path && this.composer.hunk.key === hunk.key) {
          this.composer = undefined
        }
        this.bump()
        this.ws.toast(`已还原该处改动（可用 ${shortcut('Z')} 撤销）`)
        return
      }

      const buf = this.ws.buffers.get(path)
      if (buf) {
        const { text } = computeHunkRevert(buf.text, hunk)
        buf.state = undefined
        this.ws.edit(buf, text)
        if (!buf.conflict && !buf.composing) await this.ws.save(buf)
      } else {
        const file = await request<{ path: string; text: string; revision: string }>(
          'file?path=' + encodeURIComponent(path),
        )
        const crlf = file.text.includes('\r\n')
        const { text } = computeHunkRevert(file.text, hunk)
        await request('file', {
          path,
          text: crlf ? text.replace(/\n/g, '\r\n') : text,
          revision: file.revision,
          page: this.ws.prefs.page,
        })
        this.diskFiles[path] = text
      }
      if (matched) {
        delete this.hunkNotes[matched.key]
        this.scheduleSync()
      }
      this.hunkCache.delete(path)
      this.bump()
      this.ws.toast('已还原 ' + baseName(path) + ' 的该处改动')
    } catch (e) {
      this.ws.error(e)
    }
  }

  async openDialog() {
    await this.flushSync().catch(() => {})
    await this.load()
    this.ws.modal('revision')
  }

  generateBrief(): string {
    return formatAgentBrief({
      root: this.ws.index.root,
      main: this.ws.index.main,
      overallNote: this.overallNote,
      files: this.fileSummaries(),
      hunkNotes: this.hunkNotes,
      options: this.briefOptions,
    })
  }

  async copyBrief(): Promise<boolean> {
    const counts = this.counts()
    if (counts.total === 0 && !this.overallNote.trim()) {
      await this.openDialog()
      this.ws.toast('请先编辑源码、添加批注，或填写总体要求')
      return false
    }
    const text = this.generateBrief()
    await copyText(text)
    this.ws.toast('已复制修订清单，可直接粘贴给 Agent')
    return true
  }

  downloadBrief() {
    const text = this.generateBrief()
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const stamp =
      now.getFullYear() +
      pad(now.getMonth() + 1) +
      pad(now.getDate()) +
      '-' +
      pad(now.getHours()) +
      pad(now.getMinutes())
    const a = document.createElement('a')
    a.href = url
    a.download = `texloom-revision-${stamp}.md`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    this.ws.toast('已导出修订说明 .md')
  }

  hasPendingData(): boolean {
    return this.counts().total > 0 || Boolean(this.overallNote.trim()) || isDirty(this.ws.active)
  }
}
