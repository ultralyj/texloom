import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { relProjectPath } from './platform.mjs'

const unzip = promisify(gunzip)
const round = (value) => Math.round(value * 10) / 10
const spToPdf = 72 / (72.27 * 65536)

// Bulk index for continuous scrolling. Use the native synctex tool for explicit
// point queries. A TeX horizontal box often carries the line number of the end
// of the paragraph, whereas the glyph/glue records carry the original line.
export function parseScrollMap(rawText, source) {
  const text = rawText.replace(/\r\n/g, '\n')
  if (!text.startsWith('SyncTeX Version:1\n')) return {}
  const field = (key) => Number(text.match(new RegExp('^' + key + ':(-?\\d+)', 'm'))?.[1]) || 0
  const scale = (spToPdf * (field('Unit') || 1) * (field('Magnification') || 1000)) / 1000
  const ox = field('X Offset') * spToPdf,
    oy = field('Y Offset') * spToPdf
  const inputs = new Map(),
    output = Object.create(null)
  const boxes = [],
    rows = []
  let page = 0,
    lastY = 0,
    frame

  function finishPage() {
    // Collapse nested line boxes and remove table/container boxes that enclose
    // many actual rows. Keep tall graphics as single, traversable anchors.
    rows.sort((a, b) => a.baseline - b.baseline || b.w - a.w)
    const kept = []
    for (const r of rows) {
      if (r.h > 44 && rows.filter((t) => t.h < 36 && t.baseline > r.y && t.baseline < r.y + r.h).length >= 3)
        continue
      const prev = kept.at(-1)
      if (prev && Math.abs(prev.baseline - r.baseline) < 3) {
        if (r.h > 48 && Math.abs(prev.h - r.h) < 2 && r.w > prev.w * 0.55) kept[kept.length - 1] = r
        continue
      }
      kept.push(r)
    }
    for (const r of kept) {
      const target = (output[r.file] ??= [])
      target.push([r.line, page, round(r.x), round(r.y), round(r.w), round(r.h)])
    }
    rows.length = 0
    boxes.length = 0
    frame = undefined
  }

  for (const s of text.split('\n')) {
    if (s.startsWith('Input:')) {
      const m = /^Input:(\d+):(.+\.tex)$/i.exec(s)
      if (m) {
        const name = source(m[2])
        if (name) inputs.set(+m[1], name)
      }
      continue
    }
    if (s[0] === '{') {
      page = Number(s.slice(1))
      continue
    }
    if (!page) continue
    if (s[0] === '}') {
      finishPage()
      page = 0
      continue
    }
    if (s[0] === ')' || s[0] === ']') {
      const row = boxes.pop()
      if (!row) continue
      if (row.votes) {
        let best = 0
        for (const { file, line, n } of row.votes.values()) {
          if (n > best) {
            row.line = line
            row.file = file
            best = n
          }
        }
      }
      if (row.line > 0) rows.push(row)
      continue
    }
    const m = /^([[(hvgkxr$])(\d+),(\d+)(?:,\d+)?:(-?\d+),(=|-?\d+)(?::(-?\d+)(?:,(-?\d+),(-?\d+))?)?/.exec(s)
    if (!m) continue
    if (m[5] !== '=') lastY = +m[5]
    const tag = +m[2],
      line = +m[3]
    if (s[0] !== '(' && s[0] !== '[') {
      const current = boxes.at(-1)
      if (current && inputs.has(tag) && line > 0 && /[ghkx]/.test(s[0])) {
        current.votes ??= new Map()
        const key = tag + ':' + line
        const vote = current.votes.get(key) || { file: inputs.get(tag), line, n: 0 }
        vote.n++
        current.votes.set(key, vote)
      }
      continue
    }
    const baseline = lastY * scale + oy,
      w = Math.abs(+m[6]) * scale,
      h = (+m[7] + +m[8]) * scale
    const y = baseline - Number(m[7]) * scale
    if (!boxes.length && s[0] === '[') frame = { tag, line, top: y, bottom: baseline }
    const file = inputs.get(tag)
    const margin =
      frame &&
      frame.tag === tag &&
      frame.line === line &&
      (baseline < frame.top || baseline >= frame.bottom - 1)
    boxes.push(
      s[0] === '(' && file && !margin && w >= 8 && h >= 3 && y >= 0
        ? { tag, file, line, x: +m[4] * scale + ox, y, baseline, w, h }
        : null,
    )
  }
  return output
}

let cached
export async function scrollMap(project, pdf) {
  const path = pdf.replace(/\.pdf$/i, '.synctex.gz')
  const info = await stat(path).catch(() => null)
  if (!info) return {}
  if (cached?.path === path && cached.time === info.mtimeMs) return cached.value
  const value = readFile(path)
    .then((bytes) => unzip(bytes, { maxOutputLength: 128 * 1024 * 1024 }))
    .then((bytes) =>
      parseScrollMap(bytes.toString('utf8'), (input) => {
        const name = relProjectPath(project.root, resolve(project.root, input))
        if (!name) return
        try {
          project.file(name)
          return name
        } catch {
          return
        }
      }),
    )
    .catch(() => ({}))
  cached = { path, time: info.mtimeMs, value }
  return value
}
