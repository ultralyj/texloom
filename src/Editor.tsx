import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Decoration, EditorView } from '@codemirror/view'
import { undo, redo, toggleLineComment } from '@codemirror/commands'
import { openSearchPanel } from '@codemirror/search'
import {
  Bold,
  Brackets,
  ChevronDown,
  ClipboardList,
  Copy,
  Eye,
  EyeOff,
  History,
  Image as ImageIcon,
  Italic,
  List,
  MessageSquarePlus,
  MessageSquareText,
  Quote,
  Redo2,
  Search,
  Sigma,
  Table2,
  Undo2,
  WrapText,
  X,
} from 'lucide-react'
import { appearance, appearanceFor, insert, makeState, problems } from './latex'
import { buildRevisionExtension, revisionMarks } from './revision-deco'
import { formatLineRange } from './revision-core'
import type { ComposerTarget } from './revision'
import { Icon, Tabs } from './Controls'
import { isMac, shortcut, type Workspace } from './workspace'

function Toolbar({ ws }: { ws: Workspace }) {
  const [menu, showMenu] = useState(false)
  const group = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const close = (e: Event) => {
      if (!group.current?.contains(e.target as Node)) showMenu(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [menu])
  const run = (action: (v: EditorView) => boolean) => {
    if (ws.view) {
      action(ws.view)
      ws.view.focus()
    }
  }
  return (
    <div className="toolbar" role="toolbar" aria-label="LaTeX 工具" onMouseDown={(e) => e.preventDefault()}>
      <Icon title={`撤销 (${shortcut('Z')})`} onClick={() => run(undo)}>
        <Undo2 />
      </Icon>
      <Icon title={`重做 (${shortcut('Z', true)})`} onClick={() => run(redo)}>
        <Redo2 />
      </Icon>
      <span className="rule" />
      <div className="heading-group" ref={group}>
        <button
          className="heading-button"
          title="插入标题"
          aria-expanded={menu}
          onClick={() => showMenu(!menu)}
        >
          <span>标题</span>
          <ChevronDown size={13} />
        </button>
        {menu && (
          <div
            className="popover"
            onKeyDown={(e) => {
              if (e.key === 'Escape') showMenu(false)
            }}
          >
            {[
              ['章', 'chapter'],
              ['节', 'section'],
              ['小节', 'subsection'],
              ['子小节', 'subsubsection'],
              ['段落', 'paragraph'],
            ].map(([title, cmd]) => (
              <button
                key={cmd}
                onClick={() => {
                  insert(ws, '\\' + cmd + '{', '}', title + '标题')
                  showMenu(false)
                }}
              >
                {title}
                <code>\{cmd}</code>
              </button>
            ))}
          </div>
        )}
      </div>
      <Icon title={`加粗 (${shortcut('B')})`} onClick={() => insert(ws, '\\textbf{', '}', '粗体文本')}>
        <Bold strokeWidth={2.5} />
      </Icon>
      <Icon title={`斜体 (${shortcut('I')})`} onClick={() => insert(ws, '\\textit{', '}', '斜体文本')}>
        <Italic />
      </Icon>
      <Icon title={`注释或取消注释 (${shortcut('/')})`} onClick={() => run(toggleLineComment)}>
        <MessageSquareText />
      </Icon>
      <span className="rule" />
      <Icon title="行内公式" onClick={() => insert(ws, '$', '$', 'x^2')}>
        <Sigma />
      </Icon>
      <Icon title="文献引用" onClick={() => insert(ws, '\\cite{', '}')}>
        <Quote />
      </Icon>
      <Icon className="extra" title="标签引用" onClick={() => insert(ws, '\\ref{', '}')}>
        <Brackets />
      </Icon>
      <Icon title="插入图片" onClick={() => ws.modal('image')}>
        <ImageIcon />
      </Icon>
      <Icon
        className="extra"
        title="插入表格"
        onClick={() => insert(ws, '\n\\begin{tabular}{ll}\n  ', ' & B \\\\\n  C & D\n\\end{tabular}\n', 'A')}
      >
        <Table2 />
      </Icon>
      <Icon
        className="extra"
        title="插入列表"
        onClick={() => insert(ws, '\n\\begin{itemize}\n  \\item ', '\n\\end{itemize}\n', '条目')}
      >
        <List />
      </Icon>
      <span className="spacer" />
      <Icon className="history-button" title="文件历史" onClick={() => ws.modal('history')}>
        <History />
      </Icon>
      <Icon
        className="wrap"
        aria-pressed={ws.prefs.wrap}
        title="自动换行"
        onClick={() => ws.set({ wrap: !ws.prefs.wrap })}
      >
        <WrapText />
      </Icon>
      <Icon title={`查找与替换 (${shortcut('F')})`} onClick={() => ws.view && openSearchPanel(ws.view)}>
        <Search />
      </Icon>
    </div>
  )
}

function RevisionBar({ ws }: { ws: Workspace }) {
  const { rev } = ws
  const counts = rev.counts()
  const localHunks = rev.hunksFor(ws.active.path).length
  const localComments = rev.commentsFor(ws.active.path).length
  const summaryParts: string[] = []
  if (counts.hunks) summaryParts.push(counts.hunks + ' 处改动')
  if (counts.comments + counts.hunkNotes) summaryParts.push(counts.comments + counts.hunkNotes + ' 条要求')
  const multi = counts.files > 1 ? `（共 ${counts.files} 个文件，当前 ${localHunks + localComments} 处）` : ''
  return (
    <div className="revision-bar" role="region" aria-label="修订模式工具条">
      <span className="revision-bar-status">
        <i aria-hidden="true" />
        <span className="revision-bar-title">修订模式</span>
        <span className="revision-bar-hint">
          {summaryParts.length
            ? summaryParts.join(' · ') + multi
            : '直接修改源码会自动对比，选中文字可添加要求'}
        </span>
      </span>
      <div className="revision-bar-actions">
        <button
          type="button"
          className="rev-bar-btn"
          title={`为当前选区或光标行添加要求 (${shortcut('M', true)})`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => rev.openSelectionComposer()}
        >
          <MessageSquarePlus size={14} />
          添加要求
        </button>
        <button
          type="button"
          className="rev-bar-btn"
          aria-pressed={ws.prefs.showInlineDiff}
          title={ws.prefs.showInlineDiff ? '隐藏源码中的删除原文' : '在源码中显示删除原文'}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => ws.set({ showInlineDiff: !ws.prefs.showInlineDiff })}
        >
          {ws.prefs.showInlineDiff ? <Eye size={14} /> : <EyeOff size={14} />}
          原文
        </button>
        <button
          type="button"
          className="rev-bar-btn"
          title={`审阅全部改动并填写总体要求 (${shortcut('K', true)})`}
          onClick={() => rev.openDialog()}
        >
          <ClipboardList size={14} />
          审阅清单
        </button>
        <button
          type="button"
          className="rev-bar-btn primary-mini"
          title="复制结构化 Markdown 修订清单，直接粘贴给 Agent"
          onClick={() => rev.copyBrief()}
        >
          <Copy size={13} />
          复制给 Agent
        </button>
      </div>
    </div>
  )
}

function RevisionComposer({ ws, target }: { ws: Workspace; target: ComposerTarget }) {
  const [note, setNote] = useState(target.initialNote)
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    setNote(target.initialNote)
    area.current?.focus()
    area.current?.setSelectionRange(target.initialNote.length, target.initialNote.length)
  }, [target])

  const heading =
    target.kind === 'hunk'
      ? '针对此改动的要求'
      : target.id
        ? '编辑批注要求'
        : '添加位置要求'

  const location =
    target.kind === 'hunk'
      ? target.path +
        ' · ' +
        (target.hunk.kind === 'delete'
          ? '原' + formatLineRange(target.hunk.oldStart, target.hunk.oldCount)
          : formatLineRange(target.hunk.newStart, target.hunk.newCount))
      : target.path +
        ' · ' +
        (target.lineEnd > target.lineStart
          ? `第 ${target.lineStart}–${target.lineEnd} 行`
          : `第 ${target.lineStart} 行`) +
        (target.pdfPage ? ` · PDF 第 ${target.pdfPage} 页` : '')

  const previewQuote =
    target.kind === 'hunk'
      ? [
          ...target.hunk.oldLines.slice(0, 2).map((l) => '− ' + l),
          ...target.hunk.newLines.slice(0, 2).map((l) => '+ ' + l),
        ].join('\n')
      : target.quote.trim()

  return (
    <form
      className="revision-composer"
      onSubmit={(e) => {
        e.preventDefault()
        ws.rev.submitComposer(note)
      }}
    >
      <div className="rev-composer-head">
        <strong>{heading}</strong>
        <span className="rev-composer-loc" title={location}>
          {location}
        </span>
        <span className="spacer" />
        <Icon title="关闭 (Esc)" onClick={() => ws.rev.closeComposer()}>
          <X size={15} />
        </Icon>
      </div>
      {previewQuote && <blockquote className="rev-composer-quote">{previewQuote}</blockquote>}
      <textarea
        ref={area}
        rows={2}
        placeholder={
          target.kind === 'hunk'
            ? '写下你对这处改动的说明或希望 Agent 接着做什么（留空保存将清除该处要求）…'
            : '写下你希望 Agent 在这里怎么修改（例如：润色得更学术、补充文献引用、统一符号等）…'
        }
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.preventDefault()
            ws.rev.closeComposer()
          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            ws.rev.submitComposer(note)
          }
        }}
      />
      <div className="rev-composer-foot">
        <span className="hint">{isMac ? '⌘ ↵' : 'Ctrl+Enter'} 保存 · Esc 取消</span>
        <span className="spacer" />
        <button type="button" className="rev-bar-btn" onClick={() => ws.rev.closeComposer()}>
          取消
        </button>
        <button type="submit" className="primary">
          保存要求
        </button>
      </div>
    </form>
  )
}

export function SourcePane({ ws }: { ws: Workspace }) {
  const host = useRef<HTMLDivElement>(null)
  const guide = useRef<HTMLDivElement>(null)
  const [floatPos, setFloatPos] = useState<{ left: number; top: number; below: boolean }>()
  const buf = ws.active
  const { size, wrap, showLines, showInlineDiff } = ws.prefs
  useLayoutEffect(() => {
    const view = new EditorView({ state: buf.state ?? makeState(ws, buf), parent: host.current! })
    ws.view = view
    if (buf.scroll) view.scrollDOM.scrollTop = buf.scroll
    const disconnect = ws.sync.connectEditor(view, guide.current!)
    const hideOnScroll = () => setFloatPos(undefined)
    view.scrollDOM.addEventListener('scroll', hideOnScroll, { passive: true })
    document.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    return () => {
      view.scrollDOM.removeEventListener('scroll', hideOnScroll)
      disconnect()
      buf.state = view.state
      buf.scroll = view.scrollDOM.scrollTop
      view.destroy()
      ws.view = undefined
    }
  }, [buf, ws])
  useLayoutEffect(() => {
    const view = ws.view
    if (!view) return
    const issues = ws.build.issues.filter((i) => i.error && i.file === buf.path && i.line && i.line > 0)
    const marks = EditorView.decorations.compute(['doc'], (state) =>
      Decoration.set(
        issues
          .filter((i) => i.line! <= state.doc.lines)
          .map((i) =>
            Decoration.line({ class: 'line-error', attributes: { title: i.message } }).range(
              state.doc.line(i.line!).from,
            ),
          ),
        true,
      ),
    )
    view.dispatch({ effects: problems.reconfigure(marks) })
  }, [buf, ws, ws.build.issues])
  useLayoutEffect(() => {
    const view = ws.view
    if (!view) return
    view.dispatch({
      effects: revisionMarks.reconfigure(buildRevisionExtension(ws, buf, view.state.doc)),
    })
  }, [buf, buf.text, ws, ws.rev.active, ws.rev.version, showInlineDiff])
  useLayoutEffect(() => {
    const v = ws.view
    if (!v) return
    v.dispatch({ effects: appearance.reconfigure(appearanceFor(ws)) })
    v.requestMeasure()
  }, [ws, buf, size, wrap, showLines, ws.mode])
  useEffect(() => {
    if (!ws.rev.active || ws.rev.composer || buf.selected === 0) setFloatPos(undefined)
  }, [ws.rev.active, ws.rev.composer, buf.selected])
  useLayoutEffect(() => {
    const v = ws.view
    const j = ws.jump
    if (!v || !j) return
    ws.jump = undefined
    const target = v.state.doc.line(Math.min(Math.max(1, j.line), v.state.doc.lines))
    const anchor = Math.min(target.from + j.column - 1, target.to)
    v.dispatch({
      selection: { anchor },
      effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
      userEvent: 'select.sync',
    })
    if (j.focus) v.focus()
  })
  const updateFloatPill = () => {
    if (!ws.rev.active || ws.rev.composer || !ws.view || !host.current) {
      setFloatPos(undefined)
      return
    }
    const sel = ws.view.state.selection.main
    if (sel.to <= sel.from) {
      setFloatPos(undefined)
      return
    }
    const startCoords = ws.view.coordsAtPos(sel.from)
    const endCoords = ws.view.coordsAtPos(sel.to)
    const box = host.current.getBoundingClientRect()
    if (!startCoords && !endCoords) return
    const topCoord = Math.min(startCoords?.top ?? Infinity, endCoords?.top ?? Infinity)
    const bottomCoord = Math.max(startCoords?.bottom ?? 0, endCoords?.bottom ?? 0)
    const midX =
      startCoords && endCoords
        ? (startCoords.left + endCoords.right) / 2
        : (startCoords ?? endCoords)!.left
    const left = Math.max(72, Math.min(box.width - 72, midX - box.left))
    const below = topCoord - box.top < 42
    const top = below ? Math.min(box.height - 38, bottomCoord - box.top + 8) : topCoord - box.top - 8
    setFloatPos({ left, top, below })
  }
  return (
    <section className="source" aria-label="源码编辑器" hidden={ws.mode === 'pdf'}>
      <Tabs ws={ws} />
      <Toolbar ws={ws} />
      {ws.rev.active && <RevisionBar ws={ws} />}
      {ws.rev.composer && <RevisionComposer ws={ws} target={ws.rev.composer} />}
      {buf.error && (
        <div role="alert" className="file-error">
          <span>{buf.error}</span>
          {buf.conflict ? (
            <button onClick={() => ws.modal('conflict')}>处理冲突</button>
          ) : (
            <button onClick={() => ws.save(buf).catch(ws.error)}>重新保存</button>
          )}
        </div>
      )}
      <div
        className="cm-host"
        ref={host}
        style={{ fontSize: size, '--fs': size + 'px' } as React.CSSProperties}
        onMouseDown={() => setFloatPos(undefined)}
        onMouseUp={updateFloatPill}
      >
        <div ref={guide} aria-hidden="true" className="sync-guide source-guide" />
        {floatPos && ws.rev.active && !ws.rev.composer && (
          <button
            type="button"
            className={'rev-float-pill' + (floatPos.below ? ' below' : '')}
            style={{ left: floatPos.left, top: floatPos.top }}
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={() => {
              setFloatPos(undefined)
              ws.rev.openSelectionComposer()
            }}
          >
            <MessageSquarePlus size={14} />
            添加要求
          </button>
        )}
      </div>
    </section>
  )
}
