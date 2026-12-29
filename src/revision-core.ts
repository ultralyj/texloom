export type HunkKind = 'add' | 'delete' | 'modify'

export type DiffHunk = {
  key: string
  kind: HunkKind
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
  oldLines: string[]
  newLines: string[]
  contextBefore: string[]
  contextAfter: string[]
}

export type InlineSegment = {
  op: 'eq' | 'del' | 'ins'
  text: string
}

export type HunkNote = {
  path: string
  oldStart: number
  oldCount: number
  note: string
  updatedAt: number
}

export type RevisionComment = {
  id: string
  path: string
  lineStart: number
  lineEnd: number
  from?: number
  to?: number
  quote: string
  note: string
  pdfPage?: number
  section?: string
  createdAt: number
  updatedAt: number
}

export type RevisionData = {
  active: boolean
  startedAt: number | null
  overallNote: string
  baselines: Record<string, string>
  createdFiles: string[]
  hunkNotes: Record<string, HunkNote>
  comments: RevisionComment[]
}

export type BriefOptions = {
  includeContext: boolean
  includeRoot: boolean
}

export type FileRevisionSummary = {
  path: string
  created: boolean
  deleted: boolean
  hunks: DiffHunk[]
  comments: RevisionComment[]
  text: string
  baseline?: string
}

const headingRe = /^\s*\\(chapter|section|subsection|subsubsection|paragraph)\*?(?:\[[^\]]*\])?\{(.+)\}/

export const normalizeText = (s: string) => s.replace(/\r\n/g, '\n')

export const hunkKey = (path: string, oldStart: number, oldCount: number) =>
  path + '::' + oldStart + ':' + oldCount

export function splitLines(text: string): string[] {
  if (!text) return []
  const normalized = normalizeText(text)
  const lines = normalized.split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

type Op = { type: 'eq' | 'del' | 'ins'; oldIndex: number; newIndex: number }

// Myers O(ND) shortest edit script on sequences of strings, with a safe maxD
// ceiling so pathological whole-file rewrites never stall the UI thread.
function myersDiff(a: string[], b: string[], maxD = 1200): Op[] | null {
  const n = a.length
  const m = b.length
  const limit = Math.min(n + m, maxD)
  const offset = limit + 1
  const trace: Int32Array[] = []
  let v = new Int32Array(2 * offset + 1)

  for (let d = 0; d <= limit; d++) {
    trace.push(v.slice())
    const next = v.slice()
    for (let k = -d; k <= d; k += 2) {
      let x: number
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1]
      } else {
        x = v[offset + k - 1] + 1
      }
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) {
        x++
        y++
      }
      next[offset + k] = x
      if (x >= n && y >= m) {
        const ops: Op[] = []
        let cx = n
        let cy = m
        for (let step = d; step > 0; step--) {
          const prev = trace[step]
          const ck = cx - cy
          let prevK: number
          if (ck === -step || (ck !== step && prev[offset + ck - 1] < prev[offset + ck + 1])) {
            prevK = ck + 1
          } else {
            prevK = ck - 1
          }
          const prevX = prev[offset + prevK]
          const prevY = prevX - prevK
          while (cx > prevX && cy > prevY) {
            cx--
            cy--
            ops.push({ type: 'eq', oldIndex: cx, newIndex: cy })
          }
          if (cx === prevX) {
            cy--
            ops.push({ type: 'ins', oldIndex: cx, newIndex: cy })
          } else {
            cx--
            ops.push({ type: 'del', oldIndex: cx, newIndex: cy })
          }
        }
        while (cx > 0 && cy > 0) {
          cx--
          cy--
          ops.push({ type: 'eq', oldIndex: cx, newIndex: cy })
        }
        ops.reverse()
        return ops
      }
    }
    v = next
  }
  return null
}

export function diffLines(path: string, baseline: string, current: string, context = 2): DiffHunk[] {
  const a = splitLines(baseline)
  const b = splitLines(current)
  if (a.length === b.length && a.every((line, i) => line === b[i])) return []

  let prefix = 0
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++
  }

  const midA = a.slice(prefix, a.length - suffix)
  const midB = b.slice(prefix, b.length - suffix)

  let midOps = myersDiff(midA, midB)
  if (!midOps) {
    midOps = [
      ...midA.map((_, i): Op => ({ type: 'del', oldIndex: i, newIndex: 0 })),
      ...midB.map((_, i): Op => ({ type: 'ins', oldIndex: midA.length, newIndex: i })),
    ]
  }

  const hunks: DiffHunk[] = []
  let i = 0
  while (i < midOps.length) {
    if (midOps[i].type === 'eq') {
      i++
      continue
    }
    const oldLines: string[] = []
    const newLines: string[] = []
    let firstOld = -1
    let firstNew = -1
    let oldPos = midOps[i].oldIndex
    let newPos = midOps[i].newIndex

    while (i < midOps.length && midOps[i].type !== 'eq') {
      const op = midOps[i]
      if (op.type === 'del') {
        if (firstOld === -1) firstOld = op.oldIndex
        oldLines.push(midA[op.oldIndex])
      } else {
        if (firstNew === -1) firstNew = op.newIndex
        newLines.push(midB[op.newIndex])
      }
      i++
    }

    const oldStart0 = prefix + (firstOld === -1 ? oldPos : firstOld)
    const newStart0 = prefix + (firstNew === -1 ? newPos : firstNew)
    const oldStart = oldStart0 + 1
    const newStart = newStart0 + 1
    const oldCount = oldLines.length
    const newCount = newLines.length
    const kind: HunkKind = oldCount === 0 ? 'add' : newCount === 0 ? 'delete' : 'modify'
    const contextBefore = b.slice(Math.max(0, newStart0 - context), newStart0)
    const contextAfter = b.slice(newStart0 + newCount, newStart0 + newCount + context)

    hunks.push({
      key: hunkKey(path, oldStart, oldCount),
      kind,
      oldStart,
      oldCount,
      newStart,
      newCount,
      oldLines,
      newLines,
      contextBefore,
      contextAfter,
    })
  }
  return hunks
}

function tokenizeInline(text: string): string[] {
  return text.match(/\\[a-zA-Z@]+\*?|[a-zA-Z0-9_]+|\s+|./gu) ?? []
}

export function diffInline(oldText: string, newText: string): InlineSegment[] {
  if (oldText === newText) return oldText ? [{ op: 'eq', text: oldText }] : []
  if (!oldText) return [{ op: 'ins', text: newText }]
  if (!newText) return [{ op: 'del', text: oldText }]

  const a = tokenizeInline(oldText)
  const b = tokenizeInline(newText)

  let prefix = 0
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++
  }

  const midA = a.slice(prefix, a.length - suffix)
  const midB = b.slice(prefix, b.length - suffix)

  const segments: InlineSegment[] = []
  const push = (op: InlineSegment['op'], text: string) => {
    if (!text) return
    const last = segments[segments.length - 1]
    if (last && last.op === op) last.text += text
    else segments.push({ op, text })
  }

  if (prefix > 0) push('eq', a.slice(0, prefix).join(''))

  const ops = midA.length + midB.length <= 700 ? myersDiff(midA, midB, 320) : null
  if (ops) {
    for (const op of ops) {
      if (op.type === 'eq') push('eq', midA[op.oldIndex])
      else if (op.type === 'del') push('del', midA[op.oldIndex])
      else push('ins', midB[op.newIndex])
    }
  } else {
    push('del', midA.join(''))
    push('ins', midB.join(''))
  }

  if (suffix > 0) push('eq', a.slice(a.length - suffix).join(''))
  return segments
}

export function nearestSection(text: string, lineNumber: number): string | undefined {
  const lines = normalizeText(text).split('\n')
  const limit = Math.min(lines.length, Math.max(1, lineNumber))
  for (let i = limit - 1; i >= 0; i--) {
    const match = lines[i].match(headingRe)
    if (match) {
      return match[2].replace(/\\label\{.*$/, '').replace(/}$/, '').trim()
    }
  }
  return undefined
}

export function matchHunkNote(
  path: string,
  hunk: DiffHunk,
  hunkNotes: Record<string, HunkNote>,
): { key: string; entry: HunkNote } | undefined {
  const exact = hunkNotes[hunk.key]
  if (exact && exact.note.trim()) return { key: hunk.key, entry: exact }

  const hStart = hunk.oldStart
  const hEnd = hunk.oldStart + Math.max(1, hunk.oldCount) - 1
  for (const [key, entry] of Object.entries(hunkNotes)) {
    if (entry.path !== path || !entry.note.trim()) continue
    const eStart = entry.oldStart
    const eEnd = entry.oldStart + Math.max(1, entry.oldCount) - 1
    if (hStart <= eEnd && eStart <= hEnd) return { key, entry }
  }
  return undefined
}

// Compute the exact character change in `currentText` to restore `hunk` back to
// its baseline lines. Designed for both CodeMirror transactions (undoable) and
// background file reverts.
export function computeHunkRevert(
  currentText: string,
  hunk: DiffHunk,
): { from: number; to: number; insert: string; text: string } {
  const normalized = normalizeText(currentText)
  const hadTrailingNewline = normalized.endsWith('\n')
  const lines = splitLines(normalized)
  const startIdx = Math.max(0, Math.min(lines.length, hunk.newStart - 1))
  const endIdx = Math.max(startIdx, Math.min(lines.length, startIdx + hunk.newCount))

  const lineStarts: number[] = [0]
  for (let i = 0; i < lines.length; i++) {
    lineStarts.push(lineStarts[i] + lines[i].length + 1)
  }

  let from = Math.min(lineStarts[startIdx] ?? normalized.length, normalized.length)
  let to = Math.min(lineStarts[endIdx] ?? normalized.length, normalized.length)

  let insert: string
  if (hunk.oldLines.length === 0) {
    // Reverting a pure insertion removes lines [startIdx, endIdx).
    insert = ''
    if (endIdx === lines.length && startIdx > 0 && !hadTrailingNewline) {
      from = Math.max(0, from - 1)
    }
  } else {
    const joined = hunk.oldLines.join('\n')
    const hasLinesAfter = endIdx < lines.length
    if (hunk.newCount === 0) {
      // Reverting a pure deletion inserts old lines at startIdx.
      if (startIdx === lines.length && lines.length > 0 && !hadTrailingNewline) {
        insert = '\n' + joined
      } else if (hasLinesAfter || hadTrailingNewline) {
        insert = joined + '\n'
      } else {
        insert = joined
      }
      to = from
    } else {
      insert = hasLinesAfter || hadTrailingNewline ? joined + '\n' : joined
    }
  }

  const text = normalized.slice(0, from) + insert + normalized.slice(to)
  return { from, to, insert, text }
}

export function formatLineRange(start: number, count: number): string {
  if (count <= 1) return '第 ' + start + ' 行'
  return '第 ' + start + '–' + (start + count - 1) + ' 行'
}

export function formatAgentBrief(params: {
  root: string
  main: string
  overallNote: string
  files: FileRevisionSummary[]
  hunkNotes: Record<string, HunkNote>
  options: BriefOptions
}): string {
  const { root, main, overallNote, files, hunkNotes, options } = params
  const activeFiles = files.filter((f) => f.hunks.length > 0 || f.comments.length > 0)
  const totalHunks = activeFiles.reduce((sum, f) => sum + f.hunks.length, 0)
  const totalComments = activeFiles.reduce((sum, f) => sum + f.comments.length, 0)
  const totalHunkNotes = activeFiles.reduce(
    (sum, f) => sum + f.hunks.filter((h) => matchHunkNote(f.path, h, hunkNotes)).length,
    0,
  )
  const totalInstructions = totalComments + totalHunkNotes + (overallNote.trim() ? 1 : 0)

  const out: string[] = []
  out.push('# LaTeX 修订说明与修改要求')
  out.push('')
  if (options.includeRoot) out.push('- 项目目录：`' + root + '`')
  out.push('- 主文件：`' + main + '`')
  const parts: string[] = []
  if (activeFiles.length) parts.push('涉及 ' + activeFiles.length + ' 个文件')
  if (totalHunks) parts.push(totalHunks + ' 处源码改动')
  if (totalComments) parts.push(totalComments + ' 条定位批注')
  if (totalHunkNotes) parts.push(totalHunkNotes + ' 条改动要求')
  out.push('- 修订汇总：' + (parts.length ? parts.join('，') : '暂无源码改动或定位批注'))
  out.push('')

  if (overallNote.trim()) {
    out.push('## 总体要求')
    out.push('')
    out.push(overallNote.trim())
    out.push('')
  }

  if (activeFiles.length === 0) {
    if (totalInstructions === 0) {
      out.push('_当前尚未记录任何改动或要求。请在开启修订模式后编辑源码，或在源码/PDF 中添加批注要求。_')
    }
    return out.join('\n').trim() + '\n'
  }

  out.push('## 按文件明细')
  out.push('')

  activeFiles.forEach((file, fileIdx) => {
    const statusTag = file.created ? '（新建文件）' : file.deleted ? '（已删除）' : ''
    out.push(`### ${fileIdx + 1}. \`${file.path}\`${statusTag}`)
    out.push('')

    type Item =
      | { sortLine: number; order: 0; hunk: DiffHunk; idx: number }
      | { sortLine: number; order: 1; comment: RevisionComment; idx: number }

    const items: Item[] = [
      ...file.hunks.map((hunk, idx): Item => ({ sortLine: hunk.newStart, order: 0, hunk, idx })),
      ...file.comments.map((comment, idx): Item => ({ sortLine: comment.lineStart, order: 1, comment, idx })),
    ].sort((a, b) => a.sortLine - b.sortLine || a.order - b.order || a.idx - b.idx)

    let hunkNo = 0
    let commentNo = 0

    for (const item of items) {
      if (item.order === 0) {
        hunkNo++
        const { hunk } = item
        const lineDesc =
          hunk.kind === 'delete'
            ? '原第 ' + formatLineRange(hunk.oldStart, hunk.oldCount).slice(2) + '（已删除，位于现第 ' + hunk.newStart + ' 行处）'
            : formatLineRange(hunk.newStart, hunk.newCount)
        const sec = nearestSection(file.text, hunk.newStart)
        const kindLabel = hunk.kind === 'add' ? '新增' : hunk.kind === 'delete' ? '删除' : '修改'
        const secPart = sec ? ` · 章节：${sec}` : ''
        out.push(`#### 改动 ${hunkNo}（${kindLabel} · ${lineDesc}${secPart}）`)
        const matched = matchHunkNote(file.path, hunk, hunkNotes)
        if (matched) {
          out.push('')
          out.push('- **具体要求**：' + matched.entry.note.trim().replace(/\n+/g, '\n  '))
        }
        out.push('')
        out.push('```diff')
        out.push(`@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@`)
        if (options.includeContext) {
          for (const line of hunk.contextBefore) out.push(' ' + line)
        }
        for (const line of hunk.oldLines) out.push('-' + line)
        for (const line of hunk.newLines) out.push('+' + line)
        if (options.includeContext) {
          for (const line of hunk.contextAfter) out.push(' ' + line)
        }
        out.push('```')
        out.push('')
      } else {
        commentNo++
        const { comment } = item
        const lineDesc =
          comment.lineEnd > comment.lineStart
            ? `第 ${comment.lineStart}–${comment.lineEnd} 行`
            : `第 ${comment.lineStart} 行`
        const sec = comment.section || (file.text ? nearestSection(file.text, comment.lineStart) : undefined)
        const meta: string[] = [lineDesc]
        if (sec) meta.push('章节：' + sec)
        if (comment.pdfPage) meta.push('来自 PDF 第 ' + comment.pdfPage + ' 页')
        out.push(`#### 批注要求 ${commentNo}（${meta.join(' · ')}）`)
        out.push('')
        if (comment.quote.trim()) {
          out.push('- **定位原文**：')
          for (const line of normalizeText(comment.quote.trim()).split('\n')) {
            out.push('  > ' + line)
          }
        }
        out.push('- **具体要求**：' + comment.note.trim().replace(/\n+/g, '\n  '))
        out.push('')
      }
    }
  })

  return out.join('\n').trim() + '\n'
}
