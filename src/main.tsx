import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { gotoLine, openSearchPanel } from '@codemirror/search'
import { toggleLineComment } from '@codemirror/commands'
import { Workspace, request, type Index } from './workspace'
import { Header, Status, Divider } from './Controls'
import { Sidebar } from './Sidebar'
import { SourcePane } from './Editor'
import { Dialogs } from './Dialogs'
import { insert } from './latex'
import './style.css'

const Preview = lazy(async () => ({ default: (await import('./Preview')).Preview }))

function App({ ws }: { ws: Workspace }) {
  useSyncExternalStore(ws.subscribe, ws.snapshot)
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (ws.dialog || e.isComposing || (!e.metaKey && !e.ctrlKey)) return
      if (e.target instanceof HTMLElement && e.target.closest('.revision-composer')) return
      const k = e.key.toLowerCase()
      if (k === 's')
        ws.saveAll()
          .then(() => ws.toast('已保存到本机'))
          .catch(ws.error)
      else if (k === 'enter') ws.compile()
      else if (k === 'p' && !e.shiftKey) ws.modal('search')
      else if (k === 'j' && e.shiftKey) ws.forward()
      else if (k === 'b' && e.shiftKey) ws.drawer()
      else if (k === 'm' && e.shiftKey) ws.rev.openSelectionComposer()
      else if (k === 'k' && e.shiftKey) ws.rev.openDialog()
      else if (ws.mode !== 'pdf' && ws.view) {
        if (k === 'b') insert(ws, '\\textbf{', '}', '粗体文本')
        else if (k === 'i') insert(ws, '\\textit{', '}', '斜体文本')
        else if (k === 'f') openSearchPanel(ws.view)
        else if (k === 'g' && e.shiftKey) gotoLine(ws.view)
        else if (k === '/') {
          toggleLineComment(ws.view)
          ws.view.focus()
        } else return
      } else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', keys, true)
    return () => window.removeEventListener('keydown', keys, true)
  }, [ws])
  const pct = ws.prefs.split
  return (
    <>
      <Header ws={ws} />
      <main>
        <Sidebar ws={ws} />
        {ws.prefs.sidebar && !ws.mobile && <Divider ws={ws} sidebar />}
        <div
          className={'panes mode-' + ws.mode}
          style={{
            gridTemplateColumns:
              ws.mode === 'split'
                ? 'minmax(0,' + pct + 'fr) 1px minmax(0,' + (1 - pct) + 'fr)'
                : 'minmax(0,1fr)',
          }}
        >
          <SourcePane ws={ws} />
          {ws.mode === 'split' && <Divider ws={ws} />}
          <Suspense fallback={<section className="preview" />}>
            <Preview ws={ws} />
          </Suspense>
        </div>
      </main>
      <Status ws={ws} />
      {ws.dialog && <Dialogs ws={ws} />}
      {ws.message && (
        <div role="status" className="toast">
          {ws.message}
        </div>
      )}
    </>
  )
}
const root = createRoot(document.getElementById('root')!)
async function boot() {
  root.render(
    <div className="boot">
      <img width="40" src="/mark.svg" />
      正在打开本地项目…
    </div>,
  )
  const ws = new Workspace(await request<Index>('project'))
  await ws.init()
  root.render(<App ws={ws} />)
}
boot().catch((error) =>
  root.render(
    <div className="boot">
      <b>无法打开项目</b>
      {error.message}
      <button className="primary" onClick={() => location.reload()}>
        重新连接
      </button>
    </div>,
  ),
)
