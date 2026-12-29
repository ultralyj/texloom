import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Folder,
  FolderOpen,
  ListTree,
  Search,
  X,
  Pin,
  Files,
} from 'lucide-react'
import { type Workspace, type FileItem, baseName, shortcut } from './workspace'
import { FileIcon, Icon } from './Controls'
import { outline } from './latex'

type Node = { name: string; path: string; children?: Node[] }
function fileTree(files: FileItem[], main: string, parent = ''): Node[] {
  const groups = new Map<string, FileItem[]>()
  const rows: Node[] = []
  for (const file of files) {
    const relative = file.path.slice(parent.length)
    if (!relative.includes('/')) rows.push({ name: relative, path: file.path })
    else {
      const prefix = relative.split('/')[0]
      if (!groups.has(prefix)) groups.set(prefix, [])
      groups.get(prefix)!.push(file)
    }
  }
  for (const [name, group] of groups) {
    const path = parent + name
    rows.push({ name, path, children: fileTree(group, main, path + '/') })
  }
  return rows.sort((a, b) => {
    const priority = (node: Node) =>
      node.path === main ? 0 : node.children ? 1 : node.path.endsWith('.tex') ? 2 : 3
    return priority(a) - priority(b) || a.name.localeCompare(b.name, 'en', { numeric: true })
  })
}
function foldersOf(path: string) {
  const parts = path.split('/').slice(0, -1)
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
}
export function Sidebar({ ws }: { ws: Workspace }) {
  const { index, active, prefs } = ws
  const [open, setOpen] = useState(() => new Set(foldersOf(active.path)))
  const [showOutline, setShowOutline] = useState(true)
  const [showFiles, setShowFiles] = useState(true)
  const tree = useMemo(() => fileTree(index.files, index.main), [index])
  const outlineItems = useMemo(() => outline(active.text), [active.text])
  const current = outlineItems.findLast((item) => item.line <= active.line)
  const explorer = useRef<HTMLDivElement>(null)
  const outlineEl = useRef<HTMLDivElement>(null)
  const expanded = ws.mobile ? ws.showDrawer : ws.prefs.sidebar
  useEffect(() => {
    setOpen((last) => new Set([...last, ...foldersOf(active.path)]))
  }, [active.path])
  useEffect(() => {
    const id = requestAnimationFrame(() =>
      explorer.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' }),
    )
    return () => cancelAnimationFrame(id)
  }, [active.path, expanded, showFiles])
  useEffect(() => {
    outlineEl.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest' })
  }, [current?.line, showOutline])

  const render = (nodes: Node[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      const folder = !!node.children
      const isOpen = folder && open.has(node.path)
      const FolderIcon = isOpen ? FolderOpen : Folder
      const Chevron = isOpen ? ChevronDown : ChevronRight
      return (
        <div key={node.path}>
          <button
            title={node.path}
            aria-expanded={folder ? isOpen : undefined}
            className={'file-row' + (node.path === active.path ? ' selected' : '') + (folder ? ' dir' : '')}
            style={{ paddingLeft: (folder ? 6 : 24) + depth * 16 }}
            onClick={() => {
              if (!folder) {
                ws.open(node.path)
                return
              }
              const next = new Set(open)
              if (isOpen) next.delete(node.path)
              else next.add(node.path)
              setOpen(next)
            }}
          >
            {folder ? (
              <>
                <Chevron size={13} />
                <FolderIcon className="folder" />
              </>
            ) : (
              <FileIcon path={node.path} />
            )}
            <span>{node.name}</span>
            {!folder && ws.rev.fileCount(node.path) > 0 && (
              <span className="rev-file-badge" title={'含 ' + ws.rev.fileCount(node.path) + ' 项修订记录'}>
                {ws.rev.fileCount(node.path)}
              </span>
            )}
            {node.path === index.main && <Pin size={12} className="pin" aria-label="主文件" />}
          </button>
          {isOpen && render(node.children!, depth + 1)}
        </div>
      )
    })
  if (!expanded) return null
  return (
    <>
      {ws.mobile && <button className="scrim" onClick={() => ws.drawer()} aria-label="关闭文件侧栏" />}
      <aside style={{ width: ws.mobile ? 'min(82vw, 320px)' : prefs.sidebarWidth }}>
        <div className="side-title">
          <button className="side-toggle" onClick={() => setShowFiles(!showFiles)}>
            <Files size={16} /> 项目文件 {showFiles ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
          <span className="spacer" />
          <Icon title="新建文件" onClick={() => ws.modal('create')}>
            <FilePlus2 />
          </Icon>
          <Icon title={`查找项目文件 (${shortcut('P')})`} onClick={() => ws.modal('search')}>
            <Search />
          </Icon>
          {ws.mobile && (
            <Icon title="关闭侧栏" onClick={() => ws.drawer()}>
              <X />
            </Icon>
          )}
        </div>
        {showFiles && (
          <div className="tree" ref={explorer}>
            {render(tree)}
          </div>
        )}
        <div className={'outline' + (showOutline ? ' open' : '') + (!showFiles ? ' tall' : '')}>
          <button className="side-title side-toggle" onClick={() => setShowOutline(!showOutline)}>
            <ListTree size={16} /> 文档大纲 <span className="spacer" />
            {showOutline ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          </button>
          {showOutline && (
            <div className="sections" ref={outlineEl}>
              {outlineItems.length === 0 ? (
                <p className="muted">此文件暂无章节</p>
              ) : (
                outlineItems.map((item) => (
                  <button
                    key={item.line}
                    className={'outline-item' + (current === item ? ' current' : '')}
                    title={item.title}
                    style={{ paddingLeft: 14 + 15 * item.level }}
                    onClick={() =>
                      item.input && index.files.some((f) => f.path === item.input)
                        ? ws.open(item.input)
                        : ws.open(active.path, item.line)
                    }
                  >
                    {item.input ? (
                      <FileIcon path={item.input} />
                    ) : item.level === 0 ? (
                      <ChevronDown size={13} />
                    ) : (
                      <i />
                    )}
                    <span>{item.input ? baseName(item.input) : item.title}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  )
}
