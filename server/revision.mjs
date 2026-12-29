import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { atomic, failure } from './project.mjs'

const normalize = (s) => s.replace(/\r\n/g, '\n')
const maxNoteLength = 20000
const maxComments = 500

function emptyState() {
  return {
    active: false,
    startedAt: null,
    overallNote: '',
    baselines: {},
    createdFiles: [],
    hunkNotes: {},
    comments: [],
  }
}

function sanitizeHunkNotes(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const clean = {}
  for (const [key, value] of Object.entries(raw)) {
    if (
      typeof key !== 'string' ||
      !value ||
      typeof value !== 'object' ||
      typeof value.path !== 'string' ||
      !Number.isInteger(value.oldStart) ||
      !Number.isInteger(value.oldCount) ||
      typeof value.note !== 'string'
    ) {
      continue
    }
    const note = value.note.slice(0, maxNoteLength)
    if (!note.trim()) continue
    clean[key] = {
      path: value.path,
      oldStart: Math.max(1, value.oldStart),
      oldCount: Math.max(0, value.oldCount),
      note,
      updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : Date.now(),
    }
  }
  return clean
}

function sanitizeComments(raw) {
  if (!Array.isArray(raw)) return []
  const clean = []
  for (const item of raw.slice(0, maxComments)) {
    if (
      !item ||
      typeof item !== 'object' ||
      typeof item.id !== 'string' ||
      typeof item.path !== 'string' ||
      !Number.isInteger(item.lineStart) ||
      !Number.isInteger(item.lineEnd) ||
      typeof item.note !== 'string'
    ) {
      continue
    }
    clean.push({
      id: item.id.slice(0, 64),
      path: item.path,
      lineStart: Math.max(1, item.lineStart),
      lineEnd: Math.max(item.lineStart, item.lineEnd),
      from: Number.isInteger(item.from) && item.from >= 0 ? item.from : undefined,
      to: Number.isInteger(item.to) && item.to >= 0 ? item.to : undefined,
      quote: typeof item.quote === 'string' ? item.quote.slice(0, maxNoteLength) : '',
      note: item.note.slice(0, maxNoteLength),
      pdfPage: Number.isInteger(item.pdfPage) && item.pdfPage > 0 ? item.pdfPage : undefined,
      section: typeof item.section === 'string' ? item.section.slice(0, 300) : undefined,
      createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
      updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
    })
  }
  return clean
}

export class RevisionStore {
  constructor(project, emit) {
    this.project = project
    this.emit = emit
    this.file = join(project.cache, 'revision.json')
    this.state = emptyState()
    this.writing = Promise.resolve()
  }

  async init() {
    if (!existsSync(this.file)) return
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8'))
      if (parsed && typeof parsed === 'object') {
        this.state = {
          active: Boolean(parsed.active),
          startedAt: Number.isFinite(parsed.startedAt) ? parsed.startedAt : null,
          overallNote: typeof parsed.overallNote === 'string' ? parsed.overallNote.slice(0, maxNoteLength) : '',
          baselines:
            parsed.baselines && typeof parsed.baselines === 'object' && !Array.isArray(parsed.baselines)
              ? Object.fromEntries(
                  Object.entries(parsed.baselines).filter(
                    ([k, v]) => typeof k === 'string' && typeof v === 'string',
                  ),
                )
              : {},
          createdFiles: Array.isArray(parsed.createdFiles)
            ? parsed.createdFiles.filter((x) => typeof x === 'string')
            : [],
          hunkNotes: sanitizeHunkNotes(parsed.hunkNotes),
          comments: sanitizeComments(parsed.comments),
        }
      }
    } catch {
      this.state = emptyState()
    }
  }

  async persist() {
    const payload = JSON.stringify(this.state)
    const run = async () => {
      await mkdir(this.project.cache, { recursive: true })
      await atomic(this.file, payload)
    }
    this.writing = this.writing.then(run, run)
    return this.writing
  }

  async snapshot() {
    const paths = new Set([
      ...Object.keys(this.state.baselines),
      ...this.state.comments.map((c) => c.path),
    ])
    const diskFiles = {}
    for (const path of paths) {
      try {
        const result = await this.project.read(path)
        diskFiles[path] = normalize(result.text)
      } catch {
        diskFiles[path] = null
      }
    }
    return { ...this.state, diskFiles }
  }

  async beforeSave(path, previousText, created) {
    if (!this.state.active) return
    if (path in this.state.baselines) return
    this.state.baselines[path] = created ? '' : normalize(previousText)
    if (created && !this.state.createdFiles.includes(path)) {
      this.state.createdFiles.push(path)
    }
    await this.persist()
    this.emit('revision', { path, created, active: this.state.active })
  }

  async start({ reset = false } = {}) {
    if (reset) {
      this.state = { ...emptyState(), active: true, startedAt: Date.now() }
    } else {
      this.state.active = true
      if (!this.state.startedAt) this.state.startedAt = Date.now()
    }
    await this.persist()
    this.emit('revision', { active: true })
    return this.snapshot()
  }

  async stop() {
    this.state.active = false
    await this.persist()
    this.emit('revision', { active: false })
    return this.snapshot()
  }

  async clear({ active = this.state.active } = {}) {
    this.state = {
      ...emptyState(),
      active: Boolean(active),
      startedAt: active ? Date.now() : null,
    }
    await this.persist()
    this.emit('revision', { active: this.state.active, cleared: true })
    return this.snapshot()
  }

  async update(patch) {
    if (!patch || typeof patch !== 'object') throw failure(400, '无效的修订数据')
    if ('overallNote' in patch) {
      if (typeof patch.overallNote !== 'string') throw failure(400, '无效的总体要求')
      this.state.overallNote = patch.overallNote.slice(0, maxNoteLength)
    }
    if ('hunkNotes' in patch) {
      this.state.hunkNotes = sanitizeHunkNotes(patch.hunkNotes)
    }
    if ('comments' in patch) {
      this.state.comments = sanitizeComments(patch.comments)
    }
    if ('baselines' in patch && patch.baselines && typeof patch.baselines === 'object') {
      for (const [path, text] of Object.entries(patch.baselines)) {
        if (typeof text !== 'string') continue
        // Only record a missing baseline for a valid project source path.
        if (!(path in this.state.baselines)) {
          try {
            this.project.file(path)
            this.state.baselines[path] = normalize(text)
          } catch {
            /* Ignore invalid paths */
          }
        }
      }
    }
    await this.persist()
    return this.snapshot()
  }
}
