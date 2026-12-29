import type { ChangeDesc, Text } from '@codemirror/state'
import type { EditorView, ViewUpdate } from '@codemirror/view'
import { Positions, clamp, type PageGeometry, type Rows } from './positions'
import type { Buffer, Build, Workspace } from './workspace'

type Driver = 'source' | 'pdf' | 'caret'
type Stage = PageGeometry & { el: HTMLElement; version: string; guide: HTMLElement }
type Edit = { original: Text; changes: ChangeDesc }
type Edits = WeakMap<Buffer, Edit>

const focus = 0.4
const anchorY = (el: HTMLElement) => el.clientHeight * focus

function record(edits: Edits, buf: Buffer, change: ViewUpdate) {
  const last = edits.get(buf)
  edits.set(
    buf,
    last
      ? { original: last.original, changes: last.changes.composeDesc(change.changes) }
      : { original: change.startState.doc, changes: change.changes.desc },
  )
}

function showGuide(guide: HTMLElement | undefined, top: number, height: number, left = 0, width?: number) {
  if (!guide) return
  Object.assign(guide.style, {
    top: top + 'px',
    height: Math.max(4, height) + 'px',
    left: left + 'px',
    width: width === undefined ? '100%' : width + 'px',
    opacity: '1',
  })
}

export class ScrollSync {
  private ws: Workspace
  private stage?: Stage
  private sourceGuide?: HTMLElement
  private positions?: Positions
  private loading?: AbortController
  private version = ''
  private driver?: Driver
  private sequence = 0
  private frame = 0
  private openTimer?: number
  private fadeTimer?: number
  private protectedTop = new WeakMap<HTMLElement, number>()
  private lockUntil = 0
  private edits: Edits = new WeakMap()
  private building?: { started: number; edits: Edits }

  constructor(ws: Workspace) {
    this.ws = ws
  }

  // Edits in the live buffer and in the last compiled document may differ by many
  // lines. Keep their correspondence, including typing during a long build.
  build(state: Build) {
    if (state.phase === 'building' && state.started && state.started !== this.building?.started) {
      this.building = { started: state.started, edits: new WeakMap() }
    }
    if (state.phase === 'error') this.building = undefined
  }

  editorUpdate(buf: Buffer, update: ViewUpdate) {
    if (update.docChanged) {
      record(this.edits, buf, update)
      if (this.building) record(this.building.edits, buf, update)
    }
    if (buf !== this.ws.active) return
    if (update.transactions.some((t) => t.isUserEvent('select.sync'))) {
      this.holdSource()
      return
    }
    if (buf.composing) {
      this.cancel()
      return
    }
    this.caret()
  }

  private get active() {
    return this.ws.mode === 'split' && !this.ws.dialog && !this.ws.active.composing
  }

  caret() {
    if (!this.active || !this.ws.prefs.follow) return
    this.holdSource()
    this.schedule('caret')
  }

  private hideGuides() {
    clearTimeout(this.fadeTimer)
    if (this.sourceGuide) this.sourceGuide.style.opacity = '0'
    if (this.stage) this.stage.guide.style.opacity = '0'
  }
  private fade() {
    clearTimeout(this.fadeTimer)
    this.fadeTimer = window.setTimeout(() => this.hideGuides(), 1750)
  }

  cancel() {
    this.sequence++
    this.driver = undefined
    cancelAnimationFrame(this.frame)
    clearTimeout(this.openTimer)
    this.hideGuides()
  }

  // Ignore movements written by this controller, including fractional scroll
  // rounding and CodeMirror's second measurement after virtualizing a long jump.
  private holdSource() {
    // Virtualized line heights may settle over several frames. A real wheel,
    // pointer or touch event releases this guard immediately.
    this.lockUntil = performance.now() + 320
  }
  private mute(el: HTMLElement) {
    this.protectedTop.set(el, el.scrollTop)
  }
  private move(el: HTMLElement, top: number) {
    el.scrollTop = top
    this.mute(el)
  }
  private listen(el: HTMLElement, side: 'source' | 'pdf') {
    let top = el.scrollTop
    const take = () => {
      this.protectedTop.delete(el)
      if (side === 'source') this.lockUntil = 0
      if (this.driver && this.driver !== side) this.cancel()
    }
    const scroll = () => {
      const previous = top
      top = el.scrollTop
      if (previous === top || !this.active || !this.ws.prefs.syncScroll) return
      const target = this.protectedTop.get(el)
      if (target !== undefined && Math.abs(target - top) < 1.5) return
      if (side === 'source' && performance.now() < this.lockUntil) {
        this.mute(el)
        this.holdSource()
        return
      }
      this.schedule(side)
    }
    const events = ['wheel', 'touchstart', 'pointerdown']
    for (const name of events) el.addEventListener(name, take, { passive: true })
    el.addEventListener('scroll', scroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', scroll)
      for (const name of events) el.removeEventListener(name, take)
    }
  }
  connectEditor(view: EditorView, guide: HTMLElement) {
    this.sourceGuide = guide
    this.mute(view.scrollDOM)
    this.holdSource()
    return this.listen(view.scrollDOM, 'source')
  }
  connectPdf(el: HTMLElement) {
    const stop = this.listen(el, 'pdf')
    return () => {
      stop()
      this.cancel()
      this.loading?.abort()
      this.version = ''
      this.positions = undefined
      this.stage = undefined
    }
  }
  setStage(stage: Stage) {
    this.stage = stage
    this.mute(stage.el)
    this.hideGuides()
    if (stage.version === this.version) return
    const restore = !this.version && !this.ws.target && this.ws.prefs.page > 1
    if (this.version) {
      this.edits = this.building?.edits ?? new WeakMap()
      this.building = undefined
    }
    this.version = stage.version
    this.positions = undefined
    this.loading?.abort()
    const { signal } = (this.loading = new AbortController())
    fetch('/api/scroll-map/' + stage.version, { signal })
      .then(async (res) => (res.ok ? ((await res.json()) as Rows) : {}))
      .then((data) => {
        if (signal.aborted) return
        this.positions = new Positions(data)
        if (this.driver) this.schedule(this.driver)
        else if (restore && this.stage && !this.ws.target && !this.ws.view?.hasFocus) {
          // After a reload the PDF keeps its page. Align the saved tab without
          // replacing it if the user had another file open.
          const { el } = this.stage
          const hit = this.positions.fromPdf(el.scrollTop + anchorY(el), this.stage)
          if (hit?.file === this.ws.active.path) this.pageJump()
        }
      })
      .catch(() => {
        /* Explicit point queries remain available via native SyncTeX. */
      })
  }
  pageJump() {
    if (this.active && this.ws.prefs.syncScroll) this.schedule('pdf')
  }
  private schedule(driver: Driver) {
    clearTimeout(this.openTimer)
    const token = ++this.sequence
    this.driver = driver
    this.ws.cancelPointQuery()
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(() => {
      const stage = this.stage,
        view = this.ws.view,
        positions = this.positions
      if (!this.active || !positions || !view || !stage || !stage.el.clientHeight) return
      if (driver === 'caret' ? !this.ws.prefs.follow : !this.ws.prefs.syncScroll) return
      if (driver === 'pdf') this.fromPdf(stage, positions, token)
      else this.fromSource(stage, positions, view, driver === 'caret')
    })
  }

  private fromSource(stage: Stage, positions: Positions, view: EditorView, caret: boolean) {
    const buf = this.ws.active,
      doc = view.state.doc,
      el = view.scrollDOM
    const y = el.scrollTop + anchorY(el) - view.documentPadding.top
    const block = view.lineBlockAtHeight(Math.max(0, y))
    const pos = caret ? view.state.selection.main.head : block.from
    const line = doc.lineAt(pos)
    const fraction = caret
      ? (pos - line.from + 0.5) / (line.length + 1)
      : clamp((y - block.top) / Math.max(1, block.height), 0, 0.9999)
    const edit = this.edits.get(buf)
    const compiled = edit
      ? edit.original.lineAt(edit.changes.invertedDesc.mapPos(line.from, 1)).number
      : line.number
    this.hideGuides()
    if (!caret) {
      const pixel = positions.fromSource(buf.path, compiled + fraction, stage)
      if (pixel !== undefined) {
        const start = positions.firstPage(buf.path)
        this.move(stage.el, Math.max((start - 1) * stage.stride, pixel - anchorY(stage.el)))
      }
      return
    }
    const row = positions.caret(buf.path, compiled + fraction)
    if (!row) return
    const top = (row.page - 1) * stage.stride + stage.gap + row.y * stage.scale
    const height = row.h * stage.scale
    const center = top + height / 2
    const offset = center - stage.el.scrollTop
    // Leave comfortably visible lines in place. Only move the PDF when typing
    // approaches an edge, so a single keystroke never recenters the whole view.
    if (offset < 35 || offset > stage.el.clientHeight * 0.84) {
      this.move(stage.el, Math.max((row.page - 1) * stage.stride, center - anchorY(stage.el)))
    }
    const left = row.x * stage.scale,
      width = row.w * stage.scale
    showGuide(stage.guide, top - 2, height + 4, left - 3, width + 6)
    this.fade()
  }

  private fromPdf(stage: Stage, positions: Positions, token: number) {
    const hit = positions.fromPdf(stage.el.scrollTop + anchorY(stage.el), stage)
    this.hideGuides()
    if (!hit) return
    const current = () => this.active && this.ws.prefs.syncScroll && token === this.sequence
    const align = () => {
      const view = this.ws.view,
        buf = this.ws.active
      if (!current() || !view || buf.path !== hit.file) return
      const doc = view.state.doc
      const edit = this.edits.get(buf)
      const compiled = edit?.original ?? doc
      const n = clamp(Math.floor(hit.source), 1, compiled.lines)
      const line = edit ? doc.lineAt(edit.changes.mapPos(compiled.line(n).from, 1)) : doc.line(n)
      const block = view.lineBlockAt(line.from)
      const y = view.documentPadding.top + block.top + block.height * clamp(hit.source - n, 0, 1)
      const el = view.scrollDOM
      this.holdSource()
      this.move(el, y - anchorY(el))
      // This is a scroll only. Never replace the selection or steal keyboard
      // focus when the user is reading the PDF.
      const lineHeight = view.defaultLineHeight
      const row = clamp(
        Math.floor((y - block.top - view.documentPadding.top) / lineHeight),
        0,
        Math.max(0, Math.round(block.height / lineHeight) - 1),
      )
      showGuide(
        this.sourceGuide,
        view.documentPadding.top + block.top + row * lineHeight - el.scrollTop,
        lineHeight,
      )
      this.fade()
    }
    const settle = () => {
      align()
      // After far jumps CodeMirror measures the newly visible, wrapped lines.
      requestAnimationFrame(() => requestAnimationFrame(align))
    }
    if (hit.file === this.ws.active.path) {
      settle()
      return
    }
    // Skip intermediate tabs while the user drags over multiple chapters.
    this.openTimer = window.setTimeout(async () => {
      if (!current() || this.ws.active.conflict) return
      try {
        await this.ws.load(hit.file, undefined, 1, current)
        if (current()) requestAnimationFrame(settle)
      } catch {
        /* The compiled file may have been deleted since this PDF was built. */
      }
    }, 135)
  }
}
