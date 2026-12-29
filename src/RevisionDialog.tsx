import { useEffect, useState } from 'react'
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageSquareQuote,
  Pause,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { FileIcon } from './Controls'
import {
  diffInline,
  formatLineRange,
  nearestSection,
  type DiffHunk,
  type FileRevisionSummary,
} from './revision-core'
import type { Workspace } from './workspace'

function HunkCard({
  ws,
  file,
  hunk,
}: {
  ws: Workspace
  file: FileRevisionSummary
  hunk: DiffHunk
}) {
  const note = ws.rev.noteForHunk(file.path, hunk)
  const sec = nearestSection(file.text, hunk.newStart)
  const kindLabel = hunk.kind === 'add' ? '新增' : hunk.kind === 'delete' ? '删除' : '修改'
  const lineLabel =
    hunk.kind === 'delete'
      ? '原' + formatLineRange(hunk.oldStart, hunk.oldCount)
      : formatLineRange(hunk.newStart, hunk.newCount)
  const pairable = hunk.kind === 'modify' && hunk.oldLines.length === hunk.newLines.length

  return (
    <div className={'rev-card rev-card-' + hunk.kind}>
      <div className="rev-card-head">
        <span className={'rev-kind-pill ' + hunk.kind}>{kindLabel}</span>
        <span className="rev-card-loc">
          {lineLabel}
          {sec && <span className="rev-card-sec"> · §{sec}</span>}
        </span>
        <span className="spacer" />
        <button
          type="button"
          className="rev-card-action"
          title="在编辑器中定位"
          onClick={() => {
            ws.modal()
            ws.open(file.path, Math.max(1, hunk.newStart), { sync: false })
          }}
        >
          <ExternalLink size={13} />
          定位
        </button>
        <button
          type="button"
          className="rev-card-action danger"
          title="还原这处改动"
          onClick={() => ws.rev.revertHunk(file.path, hunk)}
        >
          <RotateCcw size={13} />
          还原
        </button>
      </div>
      <div className="rev-diff-box">
        {hunk.oldLines.map((line, i) => (
          <div key={'o' + i} className="rev-diff-line old">
            <span className="sign">−</span>
            <span className="code">
              {pairable
                ? diffInline(line, hunk.newLines[i]).map((seg, idx) =>
                    seg.op === 'ins' ? null : seg.op === 'del' ? (
                      <del key={idx}>{seg.text}</del>
                    ) : (
                      <span key={idx}>{seg.text}</span>
                    ),
                  )
                : line || ' '}
            </span>
          </div>
        ))}
        {hunk.newLines.map((line, i) => (
          <div key={'n' + i} className="rev-diff-line new">
            <span className="sign">+</span>
            <span className="code">
              {pairable
                ? diffInline(hunk.oldLines[i], line).map((seg, idx) =>
                    seg.op === 'del' ? null : seg.op === 'ins' ? (
                      <ins key={idx}>{seg.text}</ins>
                    ) : (
                      <span key={idx}>{seg.text}</span>
                    ),
                  )
                : line || ' '}
            </span>
          </div>
        ))}
      </div>
      <label className="rev-note-field">
        <span>针对此改动的要求（可选）</span>
        <textarea
          rows={2}
          placeholder="例如：这里调整了术语，请同步修改后文并润色衔接…"
          value={note}
          onChange={(e) => ws.rev.setHunkNote(file.path, hunk, e.target.value)}
        />
      </label>
    </div>
  )
}

export function RevisionDialog({ ws }: { ws: Workspace }) {
  const { rev } = ws
  const [copied, setCopied] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    if (!confirmClear) return
    const timer = setTimeout(() => setConfirmClear(false), 4500)
    return () => clearTimeout(timer)
  }, [confirmClear])

  const summaries = rev.fileSummaries()
  const counts = rev.counts()
  const brief = rev.generateBrief()
  const canCopy = counts.total > 0 || Boolean(rev.overallNote.trim())

  const handleCopy = async () => {
    const ok = await rev.copyBrief()
    if (ok) setCopied(true)
  }

  return (
    <div className="rev-dialog">
      <div className="rev-dialog-meta">
        <span className={'rev-status-chip' + (rev.active ? ' on' : '')}>
          <i />
          {rev.active ? '修订中' : '已暂停'}
        </span>
        <span className="rev-meta-counts">
          {counts.files > 0
            ? `${counts.files} 个文件 · ${counts.hunks} 处源码改动 · ${counts.comments} 条批注要求`
            : '尚未记录改动或批注'}
        </span>
        <span className="spacer" />
        <button
          type="button"
          className="rev-meta-btn"
          onClick={() => (rev.active ? rev.stop() : rev.start(false))}
        >
          {rev.active ? <Pause size={13} /> : <Play size={13} />}
          {rev.active ? '暂停记录' : '继续修订'}
        </button>
      </div>

      <div className="rev-dialog-grid">
        <div className="rev-dialog-left">
          <label className="rev-overall">
            <span>总体要求（发给 Agent 的整体指示）</span>
            <textarea
              rows={3}
              placeholder="例如：请根据下方的修改和批注完善论文，保持学术风格严谨，不要更改公式与图表 label，改完后编译检查。"
              value={rev.overallNote}
              onChange={(e) => rev.setOverallNote(e.target.value)}
            />
          </label>

          {summaries.length === 0 ? (
            <div className="rev-empty">
              <MessageSquareQuote size={26} />
              <strong>还没有改动或定位批注</strong>
              <p>
                开启修订模式后，你直接编辑的 LaTeX 源码会自动生成逐行对比；你也可以在源码或 PDF 中选中文字，点击「添加要求」给 Agent 指定修改指令。
              </p>
            </div>
          ) : (
            <div className="rev-file-list">
              {summaries.map((file) => (
                <section key={file.path} className="rev-file-group">
                  <div className="rev-file-head">
                    <FileIcon path={file.path} />
                    <button
                      type="button"
                      className="rev-file-path"
                      onClick={() => {
                        ws.modal()
                        ws.open(file.path, undefined, { sync: false })
                      }}
                    >
                      {file.path}
                    </button>
                    {file.created && <span className="rev-file-tag new">新建</span>}
                    {file.deleted && <span className="rev-file-tag del">已删除</span>}
                    <span className="spacer" />
                    <span className="rev-file-stat">
                      {[
                        file.hunks.length ? file.hunks.length + ' 处改动' : '',
                        file.comments.length ? file.comments.length + ' 条批注' : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>

                  {file.hunks.map((hunk) => (
                    <HunkCard key={hunk.key + ':' + hunk.newStart} ws={ws} file={file} hunk={hunk} />
                  ))}

                  {file.comments.map((comment) => {
                    const lineLabel =
                      comment.lineEnd > comment.lineStart
                        ? `第 ${comment.lineStart}–${comment.lineEnd} 行`
                        : `第 ${comment.lineStart} 行`
                    return (
                      <div key={comment.id} className="rev-card rev-card-comment">
                        <div className="rev-card-head">
                          <span className="rev-kind-pill comment">批注</span>
                          <span className="rev-card-loc">
                            {lineLabel}
                            {comment.section && <span className="rev-card-sec"> · §{comment.section}</span>}
                            {comment.pdfPage && (
                              <span className="rev-card-pdf"> · PDF 第 {comment.pdfPage} 页</span>
                            )}
                          </span>
                          <span className="spacer" />
                          <button
                            type="button"
                            className="rev-card-action"
                            onClick={() => {
                              ws.modal()
                              ws.open(file.path, comment.lineStart, { sync: false })
                            }}
                          >
                            <ExternalLink size={13} />
                            定位
                          </button>
                          <button
                            type="button"
                            className="rev-card-action danger"
                            onClick={() => rev.deleteComment(comment.id)}
                          >
                            <Trash2 size={13} />
                            删除
                          </button>
                        </div>
                        {comment.quote.trim() && (
                          <blockquote className="rev-quote">{comment.quote.trim()}</blockquote>
                        )}
                        <label className="rev-note-field">
                          <span>具体要求</span>
                          <textarea
                            rows={2}
                            value={comment.note}
                            onChange={(e) => rev.updateCommentNote(comment.id, e.target.value)}
                          />
                        </label>
                      </div>
                    )
                  })}
                </section>
              ))}
            </div>
          )}
        </div>

        <div className="rev-dialog-right">
          <div className="rev-preview-head">
            <b>发给 Agent 的修订说明</b>
            <span className="spacer" />
            <label className="rev-check">
              <input
                type="checkbox"
                checked={rev.briefOptions.includeContext}
                onChange={(e) => rev.setBriefOptions({ includeContext: e.target.checked })}
              />
              含上下文
            </label>
            <label className="rev-check">
              <input
                type="checkbox"
                checked={rev.briefOptions.includeRoot}
                onChange={(e) => rev.setBriefOptions({ includeRoot: e.target.checked })}
              />
              含项目路径
            </label>
          </div>
          <pre className="rev-brief-preview" aria-label="发给 Agent 的修订说明预览">
            {brief}
          </pre>
        </div>
      </div>

      <div className="dialog-actions rev-dialog-foot">
        <button
          type="button"
          className={confirmClear ? 'rev-clear-confirm' : 'rev-clear-btn'}
          disabled={counts.total === 0 && !rev.overallNote.trim() && Object.keys(rev.baselines).length === 0}
          onClick={() => {
            if (!confirmClear) setConfirmClear(true)
            else {
              setConfirmClear(false)
              rev.clear(rev.active)
            }
          }}
        >
          <RotateCcw size={14} />
          {confirmClear ? '确认清空并重置基线' : '清空并开始新一轮'}
        </button>
        <span className="spacer" />
        <button type="button" className="rev-secondary-btn" disabled={!canCopy} onClick={() => rev.downloadBrief()}>
          <Download size={15} />
          下载 .md
        </button>
        <button type="button" className="primary" disabled={!canCopy} onClick={handleCopy}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? '已复制，去粘贴给 Agent' : '复制给 Agent'}
        </button>
      </div>
    </div>
  )
}
