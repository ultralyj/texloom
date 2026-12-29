import { memo, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { getDocument, GlobalWorkerOptions, TextLayer, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  LoaderCircle,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Minus,
  Plus,
  Scan,
  UnfoldHorizontal,
  AlertCircle,
} from 'lucide-react'
import { Icon } from './Controls'
import type { Position, Workspace } from './workspace'

GlobalWorkerOptions.workerSrc = workerUrl
const docOptions = {
  cMapUrl: '/pdfjs/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/',
  iccUrl: '/pdfjs/iccs/',
  useSystemFonts: true,
  disableAutoFetch: true,
  disableStream: true,
  rangeChunkSize: 512 * 1024,
}
type Loaded = { doc: PDFDocumentProxy; version: string; width: number; height: number }
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high))
const gap = 18
const fmt = (version: string) => '/api/pdf/' + version
function useDocument(version: string | undefined, quick = false) {
  const [current, setCurrent] = useState<Loaded>()
  const [error, setError] = useState('')
  const last = useRef<PDFDocumentProxy | null>(null)
  useEffect(() => {
    if (!version) {
      if (quick) {
        last.current?.loadingTask.destroy()
        last.current = null
        setCurrent(undefined)
      }
      return
    }
    let active = true,
      loaded = false
    setError('')
    const task = getDocument({ ...docOptions, url: fmt(version) + (quick ? '?quick=1' : '') })
    task.promise
      .then(async (doc) => {
        const first = await doc.getPage(1)
        if (!active) return
        loaded = true
        const { width, height } = first.getViewport({ scale: 1 })
        const previous = last.current
        last.current = doc
        setCurrent({ doc, version, width, height })
        if (previous) previous.loadingTask.destroy().catch(() => {})
      })
      .catch((e) => {
        if (active && !quick) setError('无法载入 PDF · ' + e.message)
      })
    return () => {
      active = false
      if (!loaded) task.destroy().catch(() => {})
    }
  }, [version, quick])
  useEffect(
    () => () => {
      last.current?.loadingTask.destroy().catch(() => {})
    },
    [],
  )
  return { current, error }
}

const Page = memo(function Page({
  pdf,
  number,
  scale,
  top,
  ws,
  mark,
  quick = false,
}: {
  pdf: Loaded
  number: number
  scale: number
  top: number
  ws: Workspace
  mark?: Position
  quick?: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true,
      job: RenderTask | undefined,
      layer: TextLayer | undefined
    // Prepare off-screen, then swap canvases so recompiles and zoom never blank the page.
    const draw = async () => {
      const page = await pdf.doc.getPage(quick ? 1 : number)
      if (!active) return
      const viewport = page.getViewport({ scale })
      const dpr = Math.min(
        Math.max(window.devicePixelRatio, 1.75),
        3,
        Math.sqrt(12e6 / (viewport.width * viewport.height)),
      )
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width * dpr)
      canvas.height = Math.round(viewport.height * dpr)
      job = page.render({ canvas, viewport, transform: [dpr, 0, 0, dpr, 0, 0] })
      await job.promise
      if (!active) return
      const text = document.createElement('div')
      text.className = 'textLayer'
      text.style.setProperty('--total-scale-factor', String(scale))
      host.current?.replaceChildren(canvas, text)
      if (host.current) host.current.dataset.version = pdf.version
      setError('')
      layer = new TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport })
      await layer.render().catch(() => {})
    }
    draw().catch((e) => {
      if (active && !quick && e.name !== 'RenderingCancelledException') setError('此页暂时无法显示')
    })
    return () => {
      active = false
      job?.cancel()
      layer?.cancel()
    }
  }, [pdf, number, scale, quick])
  const backward = (event: MouseEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    window.getSelection()?.removeAllRanges()
    ws.backward(number, (event.clientX - rect.left) / scale, (event.clientY - rect.top) / scale, pdf.version)
  }
  return (
    <div
      className="paper"
      data-page={number}
      aria-label={'PDF 第 ' + number + ' 页'}
      style={{ top, width: pdf.width * scale, height: pdf.height * scale }}
      onDoubleClick={backward}
    >
      <div className="page-layer" ref={host} />
      {error && <div className="placeholder">{error}</div>}
      {mark && (
        <div
          className="sync-mark"
          style={{
            left: mark.x * scale - 3,
            top: mark.y * scale - 3,
            width: mark.w * scale + 6,
            height: Math.max(12, mark.h * scale) + 6,
          }}
        />
      )}
    </div>
  )
})

function PageInput({ page, count, onJump }: { page: number; count: number; onJump: (n: number) => void }) {
  const [input, change] = useState<string>()
  return (
    <div className="page-input">
      <Icon title="上一页" disabled={page <= 1} onClick={() => onJump(page - 1)}>
        <ChevronUp />
      </Icon>
      <input
        aria-label="页码"
        inputMode="numeric"
        value={input ?? page}
        disabled={!count}
        onChange={(e) => change(e.target.value.replace(/\D/g, '').slice(0, 5))}
        onFocus={(e) => e.target.select()}
        onBlur={() => {
          if (input) onJump(Number(input))
          change(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            change(undefined)
            e.currentTarget.value = String(page)
          }
        }}
      />
      <span className="page-total">/ &nbsp;{count || '–'}</span>
      <Icon title="下一页" disabled={page >= count} onClick={() => onJump(page + 1)}>
        <ChevronDown />
      </Icon>
    </div>
  )
}
export function Preview({ ws }: { ws: Workspace }) {
  const { version, quick, phase, stale } = ws.build
  const { zoom } = ws.prefs
  const { current: pdf, error } = useDocument(version)
  // Retain the fast page until PDF.js has opened the corresponding full PDF.
  const [earlyPage, setEarlyPage] = useState<{ version: string; page: number }>()
  useEffect(() => {
    if (quick) setEarlyPage(quick)
    else if (phase === 'error' || pdf?.version === version) setEarlyPage(undefined)
  }, [quick, version, phase, pdf])
  const { current: fast } = useDocument(earlyPage?.version, true)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const [mark, showMark] = useState<Position>()
  const [center, setCenter] = useState(ws.prefs.page)
  const [pdfPick, setPdfPick] = useState<{
    left: number
    top: number
    below: boolean
    page: number
    x: number
    y: number
    quote: string
  }>()
  const viewer = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const guide = useRef<HTMLDivElement>(null)
  const scrollPoint = useRef(ws.prefs.page - 1)
  const previous = useRef<Position | undefined>(undefined)
  const count = pdf?.doc.numPages ?? 0
  const wide = box.width > 540
  const pageWidth = pdf?.width || 595,
    pageHeight = pdf?.height || 842
  const widthScale = Math.max(0.15, (box.width - (wide ? 48 : 28)) / pageWidth)
  const fitScale = Math.max(0.15, Math.min(widthScale, (box.height - gap * 2) / pageHeight))
  const scale = zoom === 0 ? widthScale : zoom === -1 ? fitScale : zoom / 100
  const row = pageHeight * scale + gap
  const step = (by: number) => ws.set({ zoom: clamp(Math.round(scale * 10) * 10 + by, 25, 350) })
  const go = (n: number) => {
    ws.sync.cancel()
    ws.cancelPointQuery()
    const page = clamp(n, 1, count || 1)
    ws.target = { page, x: 0, y: 0, w: 0, h: 0 }
    ws.set({ page })
  }
  useLayoutEffect(() => ws.sync.connectPdf(stage.current!), [ws])
  useLayoutEffect(() => {
    const el = stage.current!
    const observer = new ResizeObserver(() => {
      if (el.clientWidth) setBox({ width: el.clientWidth, height: el.clientHeight })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const el = stage.current,
      hit = ws.target
    if (!el || !pdf || !guide.current || !count || !box.width || ws.mode === 'source') return
    ws.pageCount = count
    let navigating = false
    if (hit && previous.current !== hit) {
      navigating = hit.h === 0
      previous.current = hit
      const start = (clamp(hit.page, 1, count) - 1) * row
      const y = hit.y * scale
      const inView =
        hit.page === center && start + y > el.scrollTop + 16 && start + y < el.scrollTop + box.height - 48
      if (!inView || hit.h === 0) {
        scrollPoint.current = (start + Math.max(0, y - box.height * 0.36)) / row
      }
      if (hit.flash) showMark(hit)
      if (hit.h) el.scrollLeft = Math.max(0, (hit.x + hit.w / 2) * scale - box.width / 2)
    }
    scrollPoint.current = Math.min(count - 0.01, scrollPoint.current)
    el.scrollTop = scrollPoint.current * row
    ws.sync.setStage({ el, scale, version: pdf.version, stride: row, gap, count, guide: guide.current })
    if (navigating) ws.sync.pageJump()
    const next = clamp(Math.floor((el.scrollTop + Math.min(box.height * 0.4, row * 0.55)) / row) + 1, 1, count)
    setCenter(next)
    if (next !== ws.prefs.page) ws.set({ page: next })
  }, [ws, ws.target, box, row, scale, count, ws.mode, pdf])
  useEffect(() => {
    if (!mark) return
    const timer = setTimeout(() => showMark(undefined), 1800)
    return () => clearTimeout(timer)
  }, [mark])
  useEffect(() => {
    if (!ws.rev.active) setPdfPick(undefined)
  }, [ws.rev.active])
  const capturePdfSelection = () => {
    if (!ws.rev.active || !pdf || !viewer.current) {
      setPdfPick(undefined)
      return
    }
    const sel = window.getSelection()
    const quote = sel?.toString().trim() ?? ''
    if (!sel || sel.isCollapsed || !quote || !sel.rangeCount) {
      setPdfPick(undefined)
      return
    }
    const anchor = sel.anchorNode
    const el = anchor instanceof Element ? anchor : anchor?.parentElement
    const paper = el?.closest('.paper') as HTMLElement | null
    if (!paper || !viewer.current.contains(paper)) {
      setPdfPick(undefined)
      return
    }
    const pageNum = Number(paper.dataset.page)
    if (!pageNum) return
    const rangeRect = sel.getRangeAt(0).getBoundingClientRect()
    if (!rangeRect.width && !rangeRect.height) return
    const paperRect = paper.getBoundingClientRect()
    const viewerRect = viewer.current.getBoundingClientRect()
    const x = (rangeRect.left + Math.min(rangeRect.width / 2, 36) - paperRect.left) / scale
    const y = (rangeRect.top + rangeRect.height / 2 - paperRect.top) / scale
    const left = clamp((rangeRect.left + rangeRect.right) / 2 - viewerRect.left, 76, viewerRect.width - 76)
    const below = rangeRect.top - viewerRect.top < 42
    const top = below ? Math.min(viewerRect.height - 38, rangeRect.bottom - viewerRect.top + 8) : rangeRect.top - viewerRect.top - 8
    setPdfPick({ left, top, below, page: pageNum, x, y, quote })
  }
  const onScroll = () => {
    setPdfPick(undefined)
    const el = stage.current
    if (!el || !count || !box.width || !el.clientHeight) return
    scrollPoint.current = el.scrollTop / row
    const p = clamp(Math.floor((el.scrollTop + Math.min(box.height * 0.4, row * 0.55)) / row) + 1, 1, count)
    setCenter(p)
    if (p !== ws.prefs.page) ws.set({ page: p })
  }
  const first = Math.max(1, center - 1)
  const last = Math.min(count, center + Math.ceil(box.height / row))
  const pages = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i)
  const failed = phase === 'error'
  const broken = failed ? ws.build.issues.find((i) => i.error && i.asset) : undefined
  return (
    <section className="preview" aria-label="PDF 预览" hidden={ws.mode === 'source'}>
      <div className="preview-tools">
        <div className="pdf-title">
          <FileText size={16} />
          <b>PDF 预览</b>
        </div>
        <span className="spacer" />
        <PageInput page={center} count={count} onJump={go} />
        <span className="rule" />
        <div className="zoom">
          <Icon title="缩小" onClick={() => step(-10)} disabled={scale <= 0.25}>
            <Minus />
          </Icon>
          <button className="percent" title="原始大小" onClick={() => ws.set({ zoom: 100 })}>
            {Math.round(scale * 100)}%
          </button>
          <Icon title="放大" onClick={() => step(10)} disabled={scale >= 3.5}>
            <Plus />
          </Icon>
        </div>
        <Icon
          title={zoom === 0 ? '适应整页' : '适应宽度'}
          onClick={() => ws.set({ zoom: zoom === 0 ? -1 : 0 })}
        >
          {zoom === 0 ? <Scan /> : <UnfoldHorizontal />}
        </Icon>
        <span className="spacer" />
        {version && (
          <a
            title={stale ? '下载上次成功编译的 PDF' : '下载 PDF'}
            aria-label="下载 PDF"
            className="icon"
            href={fmt(version) + '?download=1'}
            download
          >
            <Download />
          </a>
        )}
        <Icon
          className="expand"
          title={ws.mode === 'pdf' ? '返回源码' : '展开预览'}
          onClick={() => ws.layout(ws.mode === 'pdf' ? (ws.mobile ? 'source' : 'split') : 'pdf')}
        >
          {ws.mode === 'pdf' ? <Minimize2 /> : <Maximize2 />}
        </Icon>
      </div>
      <div className="viewer" ref={viewer}>
        {ws.busy && <div className="activity" />}
        <div
          className="stage"
          ref={stage}
          onScroll={onScroll}
          onMouseDown={() => setPdfPick(undefined)}
          onMouseUp={capturePdfSelection}
          tabIndex={0}
          aria-label="PDF 阅读区"
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              go(center + (e.key === 'ArrowLeft' ? -1 : 1))
            }
          }}
        >
          {pdf && box.width > 0 ? (
            <div className="paper-stack" style={{ height: count * row + gap, width: pageWidth * scale }}>
              <div ref={guide} className="sync-guide pdf-guide" aria-hidden="true" />
              {pages.map((n) => {
                const early = !!(earlyPage?.page === n && fast?.version === earlyPage.version)
                return (
                  <Page
                    key={n}
                    number={n}
                    pdf={early ? fast! : pdf}
                    quick={early}
                    scale={scale}
                    top={(n - 1) * row + gap}
                    mark={mark?.page === n ? mark : undefined}
                    ws={ws}
                  />
                )
              })}
            </div>
          ) : (
            <div className="placeholder">
              {ws.busy || (version && !error) ? (
                <>
                  <LoaderCircle className="spin" />
                  正在准备预览…
                </>
              ) : (
                <>
                  <FileText size={32} />
                  <span>编译主文件后，即可预览 PDF</span>
                  <button className="primary" onClick={() => ws.compile()}>
                    开始编译
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        {pdfPick && ws.rev.active && pdf && (
          <button
            type="button"
            className={'rev-float-pill' + (pdfPick.below ? ' below' : '')}
            style={{ left: pdfPick.left, top: pdfPick.top }}
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={() => {
              const pick = pdfPick
              setPdfPick(undefined)
              window.getSelection()?.removeAllRanges()
              ws.rev.openPdfSelectionComposer({
                page: pick.page,
                x: pick.x,
                y: pick.y,
                quote: pick.quote,
                version: pdf.version,
              })
            }}
          >
            <MessageSquarePlus size={14} />
            提修订要求
          </button>
        )}
        {broken?.asset ? (
          <div className="preview-notice failed asset-notice" role="alert">
            <button title={broken.message} onClick={() => ws.modal('log')}>
              <AlertCircle size={15} />
              <span>
                {broken.missing ? '缺少插图' : '插图读取失败'} · {broken.asset}
              </span>
            </button>
            <button onClick={() => ws.compile()}>重试</button>
          </div>
        ) : (
          (failed || error || (!ws.busy && stale && version)) && (
            <button
              className={'preview-notice' + (failed ? ' failed' : '')}
              onClick={() => (failed ? ws.modal('log') : ws.compile())}
            >
              <AlertCircle size={15} />
              {error ||
                (failed
                  ? '编译失败 · ' + (version ? '保留上次预览 · ' : '') + '查看日志'
                  : '源码已更新，点击编译')}
            </button>
          )
        )}
      </div>
    </section>
  )
}
