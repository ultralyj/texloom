import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, ChevronRight, CircleX, FileText, Search, Minus, Plus, X } from 'lucide-react'
import { Icon, Switch, FileIcon } from './Controls'
import { RevisionDialog } from './RevisionDialog'
import { insert } from './latex'
import { baseName, modKey, request, shortcut, type Workspace } from './workspace'

function Log({ ws }: { ws: Workspace }) {
  const { issues, phase } = ws.build
  const [full, setFull] = useState(false)
  const [log, setLog] = useState('')
  const pre = useRef<HTMLPreElement>(null)
  useEffect(() => {
    if (!full) return
    const load = () =>
      request<{ log: string }>('log')
        .then((data) => setLog(data.log))
        .catch(ws.error)
    load()
    if (ws.busy) {
      const timer = setInterval(load, 1000)
      return () => clearInterval(timer)
    }
  }, [full, phase, ws])
  useEffect(() => {
    if (pre.current) pre.current.scrollTop = pre.current.scrollHeight
  }, [log])
  return (
    <>
      <div className="modal-tabs">
        <button aria-pressed={!full} onClick={() => setFull(false)}>
          问题 ({issues.length})
        </button>
        <button aria-pressed={full} onClick={() => setFull(true)}>
          完整日志
        </button>
        <span className="spacer" />
        <code>{ws.index.main}</code>
      </div>
      {phase === 'error' && (
        <div className="log-retry">
          <span>{ws.build.version ? '右侧仍显示上次成功编译的 PDF。' : '修正问题后可以重新编译。'}</span>
          <button
            className="text-link"
            onClick={() => {
              ws.modal()
              ws.compile()
            }}
          >
            重新编译
          </button>
        </div>
      )}
      {full ? (
        <pre ref={pre}>{log || '暂无日志'}</pre>
      ) : (
        <div className="issues">
          {issues.length === 0 && <p>{ws.busy ? '正在编译…' : '当前没有错误或警告'}</p>}
          {issues.map((issue, i) => (
            <button
              key={i}
              className="issue"
              disabled={!issue.file}
              onClick={() => {
                if (issue.file) {
                  ws.modal()
                  ws.open(issue.file, issue.line, { sync: false })
                }
              }}
            >
              {issue.error ? <CircleX className="red" /> : <AlertTriangle className="amber" />}
              <span>
                {issue.file && (
                  <b>
                    {issue.file} · 第 {issue.line} 行
                  </b>
                )}
                {issue.message}
              </span>
              {issue.file && <ChevronRight />}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
function Settings({ ws }: { ws: Workspace }) {
  const { size } = ws.prefs
  return (
    <div className="settings">
      <div className="setting">
        <span>编辑器字号</span>
        <div className="counter">
          <Icon title="减小字号" disabled={size <= 12} onClick={() => ws.set({ size: size - 1 })}>
            <Minus />
          </Icon>
          {size} px
          <Icon title="增大字号" disabled={size >= 24} onClick={() => ws.set({ size: size + 1 })}>
            <Plus />
          </Icon>
        </div>
      </div>
      {(
        [
          ['wrap', '自动换行'],
          ['showLines', '行号与代码折叠'],
          ['showInlineDiff', '修订模式内联显示删除原文'],
          ['syncScroll', '源码与 PDF 双向同步滚动'],
          ['follow', 'PDF 跟随光标和输入位置'],
        ] as const
      ).map(([k, title]) => (
        <div className="setting" key={k}>
          {title}
          <Switch title={title} checked={ws.prefs[k]} onClick={() => ws.set({ [k]: !ws.prefs[k] })} />
        </div>
      ))}
      <div className="setting">
        自动编译
        <Switch title="启用自动编译" checked={ws.build.auto} onClick={() => ws.toggle()} />
      </div>
      <div className="setting">
        <button
          className="text-link"
          onClick={() =>
            ws.set({
              wrap: true,
              showLines: true,
              size: 15,
              follow: true,
              sidebarWidth: 226,
              split: 0.49,
              zoom: 0,
            })
          }
        >
          恢复默认排版
        </button>
        <button className="text-link" onClick={() => ws.modal('keys')}>
          快捷键 <ChevronRight size={14} />
        </button>
      </div>
    </div>
  )
}
function FileDialog({ ws, images = false }: { ws: Workspace; images?: boolean }) {
  const [query, search] = useState('')
  const [highlight, select] = useState(0)
  const all = ws.index.files.filter(
    (f) =>
      (!images || (f.asset && /\.(jpe?g|png|pdf)$/i.test(f.path))) &&
      f.path.toLowerCase().includes(query.toLowerCase()),
  )
  const choose = (path: string) => {
    ws.modal()
    if (images) insert(ws, '\\includegraphics[width=\\linewidth]{' + path + '}')
    else ws.open(path)
  }
  useEffect(() => {
    document.querySelector('.hits .hovered')?.scrollIntoView({ block: 'nearest' })
  }, [highlight])
  return (
    <>
      <div className="query">
        <Search size={17} />
        <input
          autoFocus
          placeholder={images ? '按文件名筛选图片或 PDF' : '输入文件名或路径'}
          value={query}
          onChange={(e) => {
            search(e.target.value)
            select(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter' && all[highlight]) choose(all[highlight].path)
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              select(Math.max(0, Math.min(all.length - 1, highlight + (e.key === 'ArrowUp' ? -1 : 1))))
            }
          }}
        />
      </div>
      <div className="hits">
        {!all.length && <p>没有匹配的文件</p>}
        {all.map(({ path }, idx) => (
          <button key={path} onClick={() => choose(path)} className={idx === highlight ? 'hovered' : ''}>
            <FileIcon path={path} />
            <span>{path}</span>
            {ws.active.path === path && <Check size={15} />}
          </button>
        ))}
      </div>
    </>
  )
}
function Create({ ws, conflict }: { ws: Workspace; conflict: boolean }) {
  const [name, setName] = useState(conflict ? ws.active.path.replace(/(\.[^.]+)$/, '-副本$1') : '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        try {
          const path = name.trim()
          await ws.create(/\.[^/]+$/.test(path) ? path : path + '.tex', conflict ? ws.active.text : '')
        } catch (e) {
          setError((e as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      {conflict && (
        <p className="explain">
          磁盘上的 {ws.active.path} 已改变。可先将草稿另存为副本，再回到原标签页重新载入磁盘版本。
        </p>
      )}
      <label>
        相对于项目根目录的文件名
        <input
          className="new-name"
          placeholder="例如 data/notes.tex"
          autoFocus
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
        />
      </label>
      <p className="hint">支持已有目录下的 .tex、.bib 和 .sty 等文本文件。</p>
      {error && <p className="red">{error}</p>}
      <div className="dialog-actions">
        {conflict && (
          <button
            type="button"
            className="red"
            onClick={() => {
              if (!confirm) setConfirm(true)
              else {
                ws.modal()
                ws.external(ws.active.path, true)
              }
            }}
          >
            {confirm ? '确认舍弃草稿并载入' : '载入磁盘版本'}
          </button>
        )}
        <span className="spacer" />
        <button type="button" onClick={() => ws.modal()}>
          取消
        </button>
        <button className="primary" disabled={busy || !name.trim()}>
          {conflict ? '另存副本' : '创建文件'}
        </button>
      </div>
    </form>
  )
}

function History({ ws }: { ws: Workspace }) {
  const [entries, setEntries] = useState<string[]>()
  const [id, setId] = useState('')
  const [text, setText] = useState<string>()
  const path = ws.active.path
  const endpoint = 'history?path=' + encodeURIComponent(path)
  useEffect(() => {
    request<{ entries: string[] }>(endpoint)
      .then((result) => {
        setEntries(result.entries)
        setId(result.entries[0] ?? '')
      })
      .catch(ws.error)
  }, [endpoint, ws])
  useEffect(() => {
    if (!id) return
    let active = true
    request<{ text: string }>(endpoint + '&version=' + id)
      .then((result) => {
        if (active) setText(result.text.replace(/\r\n/g, '\n'))
      })
      .catch(ws.error)
    return () => {
      active = false
    }
  }, [endpoint, id, ws])
  const restore = () => {
    const view = ws.view
    if (!view || text === undefined || ws.active.conflict) return
    const line = ws.active.line
    ws.modal()
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: 'input.restore' })
    view.dispatch({
      selection: { anchor: view.state.doc.line(Math.min(line, view.state.doc.lines)).from },
      scrollIntoView: true,
    })
    view.focus()
  }
  return (
    <>
      <p className="explain">{path} · 自动保留最近 30 次保存前的内容。</p>
      {!entries?.length ? (
        <p className="explain">{entries ? '此文件还没有历史记录。' : '正在读取…'}</p>
      ) : (
        <>
          <select
            aria-label="历史版本"
            value={id}
            onChange={(e) => {
              setText(undefined)
              setId(e.target.value)
            }}
          >
            {entries.map((v, i) => (
              <option key={v} value={v}>
                {new Date(Number(v.slice(0, 13))).toLocaleString('zh-CN', { hour12: false })} ·{' '}
                {i === 0 ? '上次保存前' : '前 ' + (i + 1) + ' 次'}
              </option>
            ))}
          </select>
          <pre>{text || (text === undefined ? '正在读取…' : '（空文件）')}</pre>
          <div className="dialog-actions">
            <span className="muted">
              {text === ws.active.text
                ? '与当前内容相同'
                : ws.active.conflict
                  ? '请先处理文件冲突'
                  : `还原后可用 ${shortcut('Z')} 撤销`}
            </span>
            <span className="spacer" />
            <button
              className="primary"
              disabled={
                text === undefined ||
                text === ws.active.text ||
                ws.active.conflict ||
                ws.active.saving !== undefined ||
                ws.active.text !== ws.active.saved
              }
              onClick={restore}
            >
              还原并保存
            </button>
          </div>
        </>
      )}
    </>
  )
}

export function Dialogs({ ws }: { ws: Workspace }) {
  const kind = ws.dialog!
  const dialog = useRef<HTMLDialogElement>(null)
  const titles = {
    history: '文件历史',
    settings: '编辑器设置',
    create: '新建文件',
    log: '编译日志',
    project: '本地项目',
    asset: baseName(ws.asset),
    keys: '快捷键',
    conflict: '处理版本冲突',
    image: '从项目插入图片',
    search: '查找项目文件',
    revision: '修订清单与 Agent 交办',
  }
  const url = '/api/asset?path=' + encodeURIComponent(ws.asset)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector<HTMLElement>('input:not([type="checkbox"])')?.focus()
    return () => el.close()
  }, [kind])
  return (
    <dialog
      ref={dialog}
      className={'dialog ' + kind}
      onCancel={() => ws.modal()}
      aria-label={titles[kind]}
      onClick={(e) => {
        if (e.target === dialog.current) ws.modal()
      }}
    >
      <div className="dialog-body">
        <div className="dialog-head">
          <h2>{titles[kind]}</h2>
          <Icon title="关闭" onClick={() => ws.modal()}>
            <X />
          </Icon>
        </div>
        {kind === 'log' && <Log ws={ws} />}
        {kind === 'history' && <History ws={ws} />}
        {kind === 'revision' && <RevisionDialog ws={ws} />}
        {kind === 'settings' && <Settings ws={ws} />}
        {kind === 'project' && (
          <>
            <div className="project-meta">
              <strong>{ws.index.name}</strong>
              <p>{ws.index.root}</p>
            </div>
            <button
              className="setting"
              onClick={() => {
                ws.modal()
                ws.open(ws.index.main)
              }}
            >
              主文件{' '}
              <span className="text-link">
                <FileText size={15} />
                {ws.index.main}
                <ChevronRight size={15} />
              </span>
            </button>
            <div className="setting">
              编译工具<span>XeLaTeX · latexmk · Biber</span>
            </div>
            <div className="setting">
              存储位置<span>本机磁盘</span>
            </div>
            <p className="explain">修改会自动保存到上方目录的源文件。预览和编译缓存保存在 TeXloom 项目内。</p>
          </>
        )}
        {kind === 'keys' && (
          <div className="shortcuts">
            {[
              ['保存', shortcut('S')],
              ['保存并编译', shortcut('Enter')],
              ['查找项目文件', shortcut('P')],
              ['查找与替换', shortcut('F')],
              ['插入粗体 / 斜体', `${shortcut('B')} / ${shortcut('I')}`],
              ['切换行注释', shortcut('/')],
              ['跳转到行', shortcut('G', true)],
              ['在 PDF 中定位', `${shortcut('J', true)} 或 ${modKey} 单击源码`],
              ['定位到源码', '双击 PDF 正文'],
              ['收起或展开侧栏', shortcut('B', true)],
              ['添加修订要求', shortcut('M', true)],
              ['打开修订清单', shortcut('K', true)],
              ['重置分栏宽度', '双击分隔线'],
            ].map(([a, b]) => (
              <div key={a} className="setting">
                <span>{a}</span>
                <kbd>{b}</kbd>
              </div>
            ))}
          </div>
        )}
        {(kind === 'search' || kind === 'image') && <FileDialog ws={ws} images={kind === 'image'} />}
        {(kind === 'create' || kind === 'conflict') && <Create ws={ws} conflict={kind === 'conflict'} />}
        {kind === 'asset' && (
          <div className="asset-box">
            {/\.(eps|pdf)$/i.test(ws.asset) ? (
              <a className="text-link" href={url} target="_blank" rel="noreferrer">
                打开 {ws.asset}
              </a>
            ) : (
              <img src={url} alt={ws.asset} />
            )}
            <code>{ws.asset}</code>
            {/\.(png|jpg|jpeg|pdf)$/i.test(ws.asset) && (
              <button
                className="primary"
                onClick={() => {
                  ws.modal()
                  insert(ws, '\\includegraphics[width=\\linewidth]{' + ws.asset + '}')
                }}
              >
                插入到光标位置
              </button>
            )}
          </div>
        )}
      </div>
    </dialog>
  )
}
