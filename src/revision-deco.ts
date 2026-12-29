import { Compartment, type Extension, type Range, type Text } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import { diffInline, formatLineRange, type DiffHunk, type RevisionComment } from './revision-core'
import type { Buffer, Workspace } from './workspace'

export const revisionMarks = new Compartment()

const MAX_INLINE_OLD_LINES = 6

class HunkWidget extends WidgetType {
  constructor(
    readonly path: string,
    readonly hunk: DiffHunk,
    readonly note: string,
    readonly ws: Workspace,
  ) {
    super()
  }

  eq(other: HunkWidget) {
    return (
      other.path === this.path &&
      other.hunk.key === this.hunk.key &&
      other.hunk.kind === this.hunk.kind &&
      other.hunk.newStart === this.hunk.newStart &&
      other.hunk.newCount === this.hunk.newCount &&
      other.note === this.note &&
      other.hunk.oldLines.length === this.hunk.oldLines.length &&
      other.hunk.oldLines.every((l, i) => l === this.hunk.oldLines[i]) &&
      other.hunk.newLines.length === this.hunk.newLines.length &&
      other.hunk.newLines.every((l, i) => l === this.hunk.newLines[i])
    )
  }

  toDOM() {
    const wrap = document.createElement('div')
    wrap.className = 'rev-widget rev-kind-' + this.hunk.kind

    const head = document.createElement('div')
    head.className = 'rev-widget-head'

    const tag = document.createElement('span')
    tag.className = 'rev-widget-tag'
    tag.textContent =
      this.hunk.kind === 'add'
        ? '+ 新增 ' + this.hunk.newCount + ' 行'
        : this.hunk.kind === 'delete'
          ? '− 已删除 ' + this.hunk.oldCount + ' 行'
          : '± 原文（' + formatLineRange(this.hunk.newStart, this.hunk.newCount) + '）'
    head.appendChild(tag)

    if (this.note.trim()) {
      const noteBtn = document.createElement('button')
      noteBtn.type = 'button'
      noteBtn.className = 'rev-widget-note'
      noteBtn.title = '点击编辑此改动的要求'
      noteBtn.textContent = '要求：' + this.note.trim()
      noteBtn.addEventListener('mousedown', (e) => e.preventDefault())
      noteBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        this.ws.rev.openHunkComposer(this.path, this.hunk)
      })
      head.appendChild(noteBtn)
    }

    const actions = document.createElement('div')
    actions.className = 'rev-widget-actions'

    const ask = document.createElement('button')
    ask.type = 'button'
    ask.className = 'rev-widget-btn'
    ask.textContent = this.note.trim() ? '改要求' : '+ 要求'
    ask.title = '为这处改动写下给 Agent 的具体要求'
    ask.addEventListener('mousedown', (e) => e.preventDefault())
    ask.addEventListener('click', (e) => {
      e.stopPropagation()
      this.ws.rev.openHunkComposer(this.path, this.hunk)
    })

    const revert = document.createElement('button')
    revert.type = 'button'
    revert.className = 'rev-widget-btn rev-widget-revert'
    revert.textContent = '还原'
    revert.title = '还原此改动到修订前内容'
    revert.addEventListener('mousedown', (e) => e.preventDefault())
    revert.addEventListener('click', (e) => {
      e.stopPropagation()
      this.ws.rev.revertHunk(this.path, this.hunk)
    })

    actions.append(ask, revert)
    head.appendChild(actions)
    wrap.appendChild(head)

    if (this.hunk.oldLines.length > 0) {
      const body = document.createElement('div')
      body.className = 'rev-old-body'
      const visible = this.hunk.oldLines.slice(0, MAX_INLINE_OLD_LINES)
      const pairable =
        this.hunk.kind === 'modify' && this.hunk.oldLines.length === this.hunk.newLines.length
      visible.forEach((line, idx) => {
        const row = document.createElement('div')
        row.className = 'rev-old-line'
        const prefix = document.createElement('span')
        prefix.className = 'rev-old-sign'
        prefix.textContent = '−'
        const content = document.createElement('span')
        content.className = 'rev-old-text'
        if (pairable) {
          const segs = diffInline(line, this.hunk.newLines[idx])
          for (const seg of segs) {
            if (seg.op === 'ins') continue
            if (seg.op === 'del') {
              const del = document.createElement('del')
              del.textContent = seg.text
              content.appendChild(del)
            } else {
              content.appendChild(document.createTextNode(seg.text))
            }
          }
          if (!content.textContent) content.textContent = ' '
        } else {
          content.textContent = line || ' '
        }
        row.append(prefix, content)
        body.appendChild(row)
      })
      if (this.hunk.oldLines.length > MAX_INLINE_OLD_LINES) {
        const more = document.createElement('div')
        more.className = 'rev-old-more'
        more.textContent = `… 还有 ${this.hunk.oldLines.length - MAX_INLINE_OLD_LINES} 行原文，可在「修订清单」中查看完整对比`
        body.appendChild(more)
      }
      wrap.appendChild(body)
    }

    return wrap
  }

  ignoreEvent() {
    return true
  }
}

class CommentWidget extends WidgetType {
  constructor(
    readonly comment: RevisionComment,
    readonly ws: Workspace,
  ) {
    super()
  }

  eq(other: CommentWidget) {
    return (
      other.comment.id === this.comment.id &&
      other.comment.note === this.comment.note &&
      other.comment.lineStart === this.comment.lineStart &&
      other.comment.lineEnd === this.comment.lineEnd &&
      other.comment.pdfPage === this.comment.pdfPage
    )
  }

  toDOM() {
    const wrap = document.createElement('div')
    wrap.className = 'rev-comment-chip'

    const badge = document.createElement('span')
    badge.className = 'rev-comment-badge'
    badge.textContent = this.comment.pdfPage
      ? `批注 · PDF 第 ${this.comment.pdfPage} 页`
      : '批注要求'

    const text = document.createElement('span')
    text.className = 'rev-comment-text'
    text.textContent = this.comment.note

    const actions = document.createElement('div')
    actions.className = 'rev-widget-actions'

    const edit = document.createElement('button')
    edit.type = 'button'
    edit.className = 'rev-widget-btn'
    edit.textContent = '编辑'
    edit.addEventListener('mousedown', (e) => e.preventDefault())
    edit.addEventListener('click', (e) => {
      e.stopPropagation()
      this.ws.rev.editComment(this.comment)
    })

    const del = document.createElement('button')
    del.type = 'button'
    del.className = 'rev-widget-btn rev-widget-revert'
    del.textContent = '删除'
    del.addEventListener('mousedown', (e) => e.preventDefault())
    del.addEventListener('click', (e) => {
      e.stopPropagation()
      this.ws.rev.deleteComment(this.comment.id)
    })

    actions.append(edit, del)
    wrap.append(badge, text, actions)
    return wrap
  }

  ignoreEvent() {
    return true
  }
}

export function buildRevisionExtension(ws: Workspace, buf: Buffer, doc: Text): Extension {
  if (!ws.rev.active) return []
  const hunks = ws.rev.hunksFor(buf.path)
  const comments = ws.rev.commentsFor(buf.path)
  if (!hunks.length && !comments.length) return []

  const ranges: Range<Decoration>[] = []
  const showInline = ws.prefs.showInlineDiff

  for (const hunk of hunks) {
    const note = ws.rev.noteForHunk(buf.path, hunk)
    if (showInline) {
      if (hunk.newCount > 0) {
        const lineNo = Math.min(Math.max(1, hunk.newStart), doc.lines)
        const line = doc.line(lineNo)
        ranges.push(
          Decoration.widget({
            widget: new HunkWidget(buf.path, hunk, note, ws),
            block: true,
            side: -1,
          }).range(line.from),
        )
      } else {
        // Pure deletion: anchor before the following line, or after the last line if deleted at EOF.
        if (hunk.newStart <= doc.lines) {
          const line = doc.line(Math.max(1, hunk.newStart))
          ranges.push(
            Decoration.widget({
              widget: new HunkWidget(buf.path, hunk, note, ws),
              block: true,
              side: -1,
            }).range(line.from),
          )
        } else {
          const last = doc.line(doc.lines)
          ranges.push(
            Decoration.widget({
              widget: new HunkWidget(buf.path, hunk, note, ws),
              block: true,
              side: 1,
            }).range(last.to),
          )
        }
      }
    }

    const lineClass = hunk.kind === 'add' ? 'rev-line-add' : 'rev-line-mod'
    const pairable = hunk.kind === 'modify' && hunk.oldLines.length === hunk.newLines.length
    for (let k = 0; k < hunk.newCount; k++) {
      const lineNo = hunk.newStart + k
      if (lineNo < 1 || lineNo > doc.lines) continue
      const line = doc.line(lineNo)
      ranges.push(Decoration.line({ class: lineClass }).range(line.from))
      if (pairable) {
        const segs = diffInline(hunk.oldLines[k], line.text)
        let offset = 0
        for (const seg of segs) {
          if (seg.op === 'del') continue
          if (seg.op === 'ins' && seg.text.length > 0) {
            ranges.push(
              Decoration.mark({ class: 'rev-ins-mark' }).range(
                line.from + offset,
                line.from + offset + seg.text.length,
              ),
            )
          }
          offset += seg.text.length
        }
      }
    }
  }

  for (const comment of comments) {
    const startLine = Math.min(Math.max(1, comment.lineStart), doc.lines)
    const endLine = Math.min(Math.max(startLine, comment.lineEnd), doc.lines)
    for (let ln = startLine; ln <= endLine; ln++) {
      ranges.push(Decoration.line({ class: 'rev-line-comment' }).range(doc.line(ln).from))
    }
    if (
      comment.from !== undefined &&
      comment.to !== undefined &&
      comment.to > comment.from &&
      comment.to <= doc.length
    ) {
      ranges.push(Decoration.mark({ class: 'rev-comment-mark' }).range(comment.from, comment.to))
    }
    ranges.push(
      Decoration.widget({
        widget: new CommentWidget(comment, ws),
        block: true,
        side: 1,
      }).range(doc.line(endLine).to),
    )
  }

  return EditorView.decorations.of(Decoration.set(ranges, true))
}
