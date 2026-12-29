import type { ButtonHTMLAttributes, ReactNode, PointerEvent } from 'react'
import {
  BookOpen,
  Braces,
  ChevronDown,
  CloudCheck,
  CloudOff,
  Code2,
  Columns2,
  FileCog,
  FileImage,
  FileText,
  Keyboard,
  Link2,
  Unlink2,
  LoaderCircle,
  PanelLeft,
  PanelLeftClose,
  Play,
  Settings,
  TriangleAlert,
  X,
  CircleX,
  CircleCheck,
  SquareTerminal,
  FileCode2,
  RefreshCw,
  FileType,
  FileDiff,
  ClipboardList,
} from 'lucide-react'
import { type Workspace, type Display, baseName, isMac, shortcut } from './workspace'

export function Icon({
  title,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { title: string }) {
  return <button type="button" className={'icon ' + className} title={title} aria-label={title} {...props} />
}
export function FileIcon({ path }: { path: string }) {
  const ext = path.split('.').pop()?.toLowerCase()
  if (ext === 'tex')
    return (
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" className="tex-glyph" aria-hidden="true">
        <path
          d="M4 1.8h7.7L16.5 6v10.3a1.9 1.9 0 0 1-2 1.9H5a1.9 1.9 0 0 1-2-1.9V3.5c0-1 .6-1.7 1-1.7Z"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinejoin="round"
        />
        <path d="M11.7 2v3.1c0 .6.4 1 1 1h3.5" stroke="currentColor" strokeWidth="1.25" />
        <path
          d="M6.3 7.6h7v2h-.8c-.2-.9-.5-1-1.2-1h-.6v5.2l1.2.2v.8H7.7V14l1.2-.2V8.6h-.6c-.7 0-1 .1-1.2 1h-.8Z"
          fill="currentColor"
        />
      </svg>
    )
  if (ext === 'bib') return <BookOpen className="green" />
  if (ext === 'pdf') return <FileType className="red" />
  if (ext === 'sty' || ext === 'cls') return <Braces className="amber" />
  if (ext === 'cfg' || ext === 'def') return <FileCog className="muted" />
  if (ext && ['png', 'jpg', 'jpeg', 'svg', 'gif', 'webp', 'eps'].includes(ext))
    return <FileImage className="blue" />
  if (ext === 'md') return <FileText className="muted" />
  return <FileCode2 className="muted" />
}
export function Switch({ title, onClick, checked }: { title: string; onClick: () => void; checked: boolean }) {
  return (
    <button
      type="button"
      aria-label={title}
      role="switch"
      onClick={onClick}
      aria-checked={checked}
      className="switch"
    >
      <span />
    </button>
  )
}
export function Header({ ws }: { ws: Workspace }) {
  const { index, build, rev } = ws
  const revCounts = rev.counts()
  const hasRevData = revCounts.total > 0 || Boolean(rev.overallNote.trim())
  const views: [Display, string, ReactNode][] = [
    ['source', '仅源码', <Code2 />],
    ['split', '分栏视图', <Columns2 />],
    ['pdf', '仅 PDF', <BookOpen />],
  ]
  return (
    <header className="topbar">
      <div className="brand">
        <img width="29" height="29" src="/mark.svg" alt="" />
        <b>TeXloom</b>
      </div>
      <span className="rule" />
      <button className="project-title" title="项目详情" onClick={() => ws.modal('project')}>
        <span>{index.name}</span>
        <ChevronDown size={14} />
      </button>
      <div className="views" aria-label="视图切换">
        {views.map(
          ([mode, name, icon]) =>
            (!ws.mobile || mode !== 'split') && (
              <Icon key={mode} title={name} aria-pressed={ws.mode === mode} onClick={() => ws.layout(mode)}>
                {icon}
              </Icon>
            ),
        )}
      </div>
      <div className="top-actions">
        <div className={'rev-group' + (rev.active ? ' active' : '')}>
          <button
            type="button"
            className="rev-toggle"
            aria-pressed={rev.active}
            title={rev.active ? '暂停修订模式（保留已记录改动与要求）' : '开启修订模式，记录改动与给 Agent 的要求'}
            onClick={() => rev.toggle()}
          >
            {rev.active ? <span className="rev-dot" aria-hidden="true" /> : <FileDiff size={15} />}
            <span className="rev-label">{rev.active ? '修订中' : '修订模式'}</span>
          </button>
          {(rev.active || hasRevData) && (
            <button
              type="button"
              className="rev-summary"
              title={`打开修订清单并复制给 Agent (${shortcut('K', true)})`}
              onClick={() => rev.openDialog()}
            >
              <ClipboardList size={15} />
              <span className="rev-label">清单</span>
              {revCounts.total > 0 && <span className="rev-badge">{revCounts.total}</span>}
            </button>
          )}
        </div>
        <label className="auto">
          自动编译
          <Switch title="自动编译" checked={build.auto} onClick={() => ws.toggle()} />
        </label>
        <button
          className="compile"
          title={`保存并编译主文件 (${shortcut('Enter')})`}
          onClick={() => ws.compile()}
          disabled={ws.busy && !ws.dirty}
        >
          {ws.busy ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Play size={14} fill="currentColor" strokeWidth={2.2} />
          )}
          {ws.busy ? '编译中' : '编译'}
          <kbd>{isMac ? '⌘ ↵' : 'Ctrl ↵'}</kbd>
        </button>
        <span className="rule" />
        <Icon className="keyboard" title="快捷键" onClick={() => ws.modal('keys')}>
          <Keyboard size={19} />
        </Icon>
        <Icon title="编辑器设置" onClick={() => ws.modal('settings')}>
          <Settings size={18} />
        </Icon>
        {ws.mobile && (
          <Icon title="项目文件" onClick={() => ws.drawer()}>
            <PanelLeft />
          </Icon>
        )}
      </div>
    </header>
  )
}

export function SidebarButton({ ws }: { ws: Workspace }) {
  return (
    <Icon title={ws.prefs.sidebar && !ws.mobile ? '收起侧栏' : '展开侧栏'} onClick={() => ws.drawer()}>
      {ws.prefs.sidebar && !ws.mobile ? <PanelLeftClose /> : <PanelLeft />}
    </Icon>
  )
}

export function Status({ ws }: { ws: Workspace }) {
  const { build, active, offline } = ws
  const errorCount = build.issues.filter((i) => i.error).length
  const warnings = build.issues.length - errorCount
  const failed = build.phase === 'error'
  const pending = build.phase === 'pending'
  const text = failed
    ? '编译失败'
    : pending
      ? '等待编译'
      : ws.busy
        ? build.tool === 'PDF'
          ? '正在生成 PDF'
          : build.tool + ' 编译中'
        : build.stale
          ? '待编译'
          : build.version
            ? '编译成功'
            : '尚未编译'
  const saveError = [...ws.buffers.values()].find((b) => b.error)
  const save = offline ? '连接中断' : saveError ? '保存异常' : ws.dirty ? '保存中…' : '已保存'
  return (
    <footer className="status">
      <button className="build-status" title="查看编译日志" onClick={() => ws.modal('log')}>
        {ws.busy ? (
          <LoaderCircle className="spin purple" />
        ) : failed ? (
          <CircleX className="red" />
        ) : build.stale ? (
          <RefreshCw />
        ) : (
          <CircleCheck className="green" />
        )}
        <span className={failed ? 'red' : ''}>{text}</span>
        {!ws.busy && !build.stale && build.elapsed > 0 && (
          <span className="duration">{(build.elapsed / 1000).toFixed(1)} s</span>
        )}
      </button>
      {warnings > 0 && (
        <button className="warnings" onClick={() => ws.modal('log')} title="编译警告">
          <TriangleAlert className="amber" />
          {warnings}
        </button>
      )}
      <span className="rule" />
      <button onClick={() => ws.modal('log')} title="编译日志">
        <SquareTerminal /> <span>日志</span>
      </button>
      <span className="spacer" />
      <button
        title={saveError ? saveError.error : `保存所有文件 (${shortcut('S')})`}
        onClick={() =>
          saveError
            ? ws.open(saveError.path, undefined, { sync: false })
            : ws
                .saveAll()
                .then(() => ws.toast('已保存到本机'))
                .catch(ws.error)
        }
      >
        {saveError || offline ? <CloudOff className="red" /> : <CloudCheck />}
        {save}
      </button>
      <span className="rule" />
      <span>
        行 {active.line}，列 {active.column}
      </span>
      <span className="optional">
        {active.selected
          ? '已选 ' + active.selected
          : active.text.replace(/\s/g, '').length.toLocaleString() + ' 字符'}
      </span>
      <span className="optional">UTF-8</span>
      <span className="engine">
        <span className="engine-mark">
          T<sub>E</sub>X
        </span>{' '}
        XeLaTeX
      </span>
    </footer>
  )
}

export function Divider({ ws, sidebar = false }: { ws: Workspace; sidebar?: boolean }) {
  const start = (e: PointerEvent<HTMLDivElement>) => {
    const handle = e.currentTarget
    const x = e.clientX
    const { sidebarWidth, split } = ws.prefs
    const total = window.innerWidth - (ws.prefs.sidebar ? sidebarWidth : 0)
    handle.setPointerCapture(e.pointerId)
    document.body.classList.add('resizing')
    handle.onpointermove = (ev) => {
      const dx = ev.clientX - x
      const min = Math.min(0.46, 340 / total)
      ws.set(
        sidebar
          ? { sidebarWidth: Math.min(390, Math.max(175, sidebarWidth + dx)) }
          : { split: Math.max(min, Math.min(1 - min, split + dx / total)) },
      )
    }
    handle.onlostpointercapture = () => {
      document.body.classList.remove('resizing')
      handle.onpointermove = null
    }
  }
  return (
    <div
      role="separator"
      aria-label={sidebar ? '调整侧栏宽度' : '调整编辑器宽度'}
      aria-orientation="vertical"
      className={'divider' + (sidebar ? ' side-divider' : '')}
      onPointerDown={start}
      onDoubleClick={() => ws.set(sidebar ? { sidebarWidth: 226 } : { split: 0.49 })}
    />
  )
}

export function Tabs({ ws }: { ws: Workspace }) {
  return (
    <div className="tabrow">
      <SidebarButton ws={ws} />
      <div className="tabs" role="tablist">
        {ws.prefs.tabs.map((path) => (
          <div key={path} className={'tab' + (path === ws.active.path ? ' active' : '')}>
            <button
              className="tab-name"
              role="tab"
              aria-selected={path === ws.active.path}
              title={path}
              onClick={() => ws.open(path, undefined, { sync: false })}
            >
              <FileIcon path={path} />
              <span>{baseName(path)}</span>
              {ws.rev.fileCount(path) > 0 && (
                <span className="tab-rev-dot" title={'含 ' + ws.rev.fileCount(path) + ' 项修订记录'} />
              )}
            </button>
            {ws.prefs.tabs.length > 1 && (
              <Icon className="close-tab" title={'关闭 ' + baseName(path)} onClick={() => ws.close(path)}>
                <X size={13} />
              </Icon>
            )}
          </div>
        ))}
      </div>
      <span className="spacer" />
      {ws.mode === 'split' && (
        <Icon
          className="sync-toggle"
          title="双向同步滚动"
          aria-pressed={ws.prefs.syncScroll}
          onClick={() => {
            ws.set({ syncScroll: !ws.prefs.syncScroll })
            ws.toast(ws.prefs.syncScroll ? '已开启双向同步滚动' : '已关闭同步滚动，两侧可独立阅读')
          }}
        >
          {ws.prefs.syncScroll ? <Link2 size={17} /> : <Unlink2 size={17} />}
        </Icon>
      )}
      <button className="locate" title={`在 PDF 中定位光标 (${shortcut('J', true)})`} onClick={() => ws.forward()}>
        <svg
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 3h7l4 4v2M4 3a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h5M10 3v5h5M10 14h8m-3-3 3 3-3 3" />
        </svg>
        <span>定位 PDF</span>
      </button>
    </div>
  )
}
