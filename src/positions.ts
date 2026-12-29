// Compact SyncTeX rows: source line, physical page, x, y, width, height (PDF points).
export type Rows = Record<string, [number, number, number, number, number, number][]>
type Row = {
  file: string
  line: number
  page: number
  x: number
  y: number
  w: number
  h: number
  source: number
}
type Anchor = { row: Row; source: number; page: number; y: number }
export type PageGeometry = { scale: number; stride: number; gap: number; count: number }
export const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const pixel = (r: Anchor, layout: PageGeometry) =>
  (r.page - 1) * layout.stride + layout.gap + r.y * layout.scale

function nearby(items: Anchor[], x: number, value: (item: Anchor) => number) {
  let lo = 0,
    hi = items.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (value(items[mid]) < x) lo = mid + 1
    else hi = mid
  }
  const before = items[Math.max(0, lo - 1)],
    after = items[Math.min(items.length - 1, lo)]
  const width = value(after) - value(before)
  const fraction = width > 0 ? clamp((x - value(before)) / width, 0, 1) : 0
  return { before, after, fraction, nearest: fraction < 0.5 ? before : after }
}

// Floats may precede the paragraph they interrupted, e.g. a table at the top
// of the next page. Use a longest nondecreasing run of printed anchors for
// scrolling so moving down can never drive the other pane backwards. Exact
// cursor following still has all rows, including the out-of-order ones.
function inReadingOrder(anchors: Anchor[]) {
  const tails: number[] = [],
    predecessor: number[] = []
  const earlier = (a: Anchor, b: Anchor) => a.page < b.page || (a.page === b.page && a.y <= b.y)
  for (const [i, a] of anchors.entries()) {
    let lo = 0,
      hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (earlier(anchors[tails[mid]], a)) lo = mid + 1
      else hi = mid
    }
    predecessor[i] = lo ? tails[lo - 1] : -1
    tails[lo] = i
  }
  const ordered: Anchor[] = []
  for (let i = tails.at(-1) ?? -1; i >= 0; i = predecessor[i]) ordered.push(anchors[i])
  return ordered.reverse()
}

export class Positions {
  private files = new Map<string, Anchor[]>()
  private pages = new Map<number, Anchor[]>()
  private lines = new Map<string, Map<number, Row[]>>()

  constructor(data: Rows) {
    for (const [file, rows] of Object.entries(data)) {
      const lines = new Map<number, Row[]>(),
        anchors: Anchor[] = []
      for (const [line, page, x, y, w, h] of rows) {
        if (!lines.has(line)) lines.set(line, [])
        lines.get(line)!.push({ file, line, page, x, y, w, h, source: 0 })
      }
      // Split a long source line across all of its printed rows, even across
      // page boundaries. Traverse the height of a figure instead of skipping it.
      for (const [line, group] of lines) {
        const total = group.reduce((sum, row) => sum + Math.max(12, row.h), 0)
        let offset = 0
        for (const row of group) {
          const weight = Math.max(12, row.h)
          const points = row.h > 36 ? [0.03, 0.5, 0.97] : [0.5]
          row.source = line + (offset + weight / 2) / total
          for (const t of points) {
            const a = {
              source: line + (offset + weight * t) / total,
              page: row.page,
              y: row.y + row.h * t,
              row,
            }
            anchors.push(a)
          }
          offset += weight
        }
      }
      if (!anchors.length) continue
      const ordered = inReadingOrder(anchors.sort((a, b) => a.source - b.source))
      this.files.set(file, ordered)
      for (const a of ordered) {
        if (!this.pages.has(a.page)) this.pages.set(a.page, [])
        this.pages.get(a.page)!.push(a)
      }
      this.lines.set(file, lines)
    }
    for (const page of this.pages.values()) page.sort((a, b) => a.y - b.y)
  }

  firstPage(file: string) {
    return this.files.get(file)?.[0].page ?? 1
  }

  caret(file: string, source: number) {
    const exact = this.lines.get(file)?.get(Math.floor(source))
    if (exact?.length)
      return exact.reduce((a, b) => (Math.abs(a.source - source) <= Math.abs(b.source - source) ? a : b))
    const list = this.files.get(file)
    return list && nearby(list, source, (a) => a.source).nearest.row
  }

  fromSource(file: string, source: number, layout: PageGeometry) {
    const list = this.files.get(file)
    if (!list) return
    const { before, after, fraction, nearest } = nearby(list, source, (a) => a.source)
    const first = pixel(before, layout),
      last = pixel(after, layout)
    // Avoid interpolating through whole chapters included from a master file.
    if (last - first > layout.stride * 1.6) return pixel(nearest, layout)
    return mix(first, last, fraction)
  }

  fromPdf(y: number, layout: PageGeometry) {
    const page = clamp(Math.floor(y / layout.stride) + 1, 1, layout.count)
    const list = this.pages.get(page)
    if (!list) return
    const { before, after, fraction, nearest } = nearby(list, y, (a) => pixel(a, layout))
    const source =
      before.row.file === after.row.file && before.source < after.source && after.source - before.source < 40
        ? mix(before.source, after.source, fraction)
        : nearest.source
    return { file: nearest.row.file, source }
  }
}
