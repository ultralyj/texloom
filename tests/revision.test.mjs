import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  computeHunkRevert,
  diffInline,
  diffLines,
  formatAgentBrief,
  matchHunkNote,
  nearestSection,
} from '../src/revision-core.ts'
import { Project } from '../server/project.mjs'
import { RevisionStore } from '../server/revision.mjs'

test('diffLines detects modifications, insertions, deletions and context cleanly', () => {
  const base = [
    '\\section{引言}',
    '',
    '第一段原文内容。',
    '第二行保持不变。',
    '第三行将被删除。',
    '第四行保持不变。',
  ].join('\n') + '\n'

  const next = [
    '\\section{引言}',
    '',
    '第一段修改后的学术表述。',
    '新增的一行补充说明。',
    '第二行保持不变。',
    '第四行保持不变。',
  ].join('\n') + '\n'

  const hunks = diffLines('data/chap01.tex', base, next, 1)
  assert.equal(hunks.length, 2)

  assert.equal(hunks[0].kind, 'modify')
  assert.equal(hunks[0].oldStart, 3)
  assert.equal(hunks[0].oldCount, 1)
  assert.equal(hunks[0].newStart, 3)
  assert.equal(hunks[0].newCount, 2)
  assert.deepEqual(hunks[0].oldLines, ['第一段原文内容。'])
  assert.deepEqual(hunks[0].newLines, ['第一段修改后的学术表述。', '新增的一行补充说明。'])
  assert.deepEqual(hunks[0].contextBefore, [''])
  assert.deepEqual(hunks[0].contextAfter, ['第二行保持不变。'])

  assert.equal(hunks[1].kind, 'delete')
  assert.equal(hunks[1].oldStart, 5)
  assert.equal(hunks[1].oldCount, 1)
  assert.equal(hunks[1].newCount, 0)
  assert.deepEqual(hunks[1].oldLines, ['第三行将被删除。'])

  assert.deepEqual(diffLines('data/chap01.tex', base, base.replace(/\n/g, '\r\n')), [])
})

test('diffInline highlights Chinese characters, English words and LaTeX commands accurately', () => {
  const segs = diffInline(
    '本文提出了一种基于\\textbf{强化学习}的控制方法。',
    '本文提出了一种面向双足机器人的\\emph{分层强化学习}控制框架。',
  )
  const rebuiltOld = segs
    .filter((s) => s.op !== 'ins')
    .map((s) => s.text)
    .join('')
  const rebuiltNew = segs
    .filter((s) => s.op !== 'del')
    .map((s) => s.text)
    .join('')
  assert.equal(rebuiltOld, '本文提出了一种基于\\textbf{强化学习}的控制方法。')
  assert.equal(rebuiltNew, '本文提出了一种面向双足机器人的\\emph{分层强化学习}控制框架。')
  assert.ok(segs.some((s) => s.op === 'del' && s.text.includes('\\textbf')))
  assert.ok(segs.some((s) => s.op === 'ins' && s.text.includes('\\emph')))
})

test('computeHunkRevert restores modified, added and deleted hunks including EOF without trailing newline', () => {
  const base = 'line 1\nline 2\nline 3\nline 4\n'
  const modified = 'line 1\nline 2 edited\nline 2b\nline 3\nline 4\n'
  const [modHunk] = diffLines('a.tex', base, modified)
  assert.equal(computeHunkRevert(modified, modHunk).text, base)

  const added = 'line 1\nline 2\nline 3\nline 4\nline 5\n'
  const [addHunk] = diffLines('a.tex', base, added)
  assert.equal(computeHunkRevert(added, addHunk).text, base)

  const deleted = 'line 1\nline 3\nline 4\n'
  const [delHunk] = diffLines('a.tex', base, deleted)
  assert.equal(computeHunkRevert(deleted, delHunk).text, base)

  // Pure deletion at end of file without trailing newline
  const baseNoNl = 'alpha\nbeta'
  const delEnd = 'alpha'
  const [eofDel] = diffLines('b.tex', baseNoNl, delEnd)
  assert.equal(computeHunkRevert(delEnd, eofDel).text, baseNoNl)

  // Pure insertion at end of file without trailing newline
  const addEnd = 'alpha\nbeta\ngamma'
  const [eofAdd] = diffLines('b.tex', baseNoNl, addEnd)
  assert.equal(computeHunkRevert(addEnd, eofAdd).text, baseNoNl)
})

test('nearestSection, matchHunkNote overlap and formatAgentBrief produce structured prompt', () => {
  const baseline = '\\section{研究背景}\\label{sec:bg}\n\n原始句子。\n\n\\subsection*{具体问题}\n保留段落。\n'
  const current = '\\section{研究背景}\\label{sec:bg}\n\n修订后的学术句子。\n\n\\subsection*{具体问题}\n保留段落。\n'

  assert.equal(nearestSection(current, 3), '研究背景')
  assert.equal(nearestSection(current, 6), '具体问题')

  const hunks = diffLines('data/chap01.tex', baseline, current)
  const hunkNotes = {
    'data/chap01.tex::3:1': {
      path: 'data/chap01.tex',
      oldStart: 3,
      oldCount: 1,
      note: '顺便把后文对应表述也改得更严谨',
      updatedAt: 1,
    },
  }
  assert.equal(matchHunkNote('data/chap01.tex', hunks[0], hunkNotes)?.entry.note, '顺便把后文对应表述也改得更严谨')

  const brief = formatAgentBrief({
    root: '/tmp/thesis',
    main: 'thesis.tex',
    overallNote: '请统一全文术语，保留所有 label。',
    files: [
      {
        path: 'data/chap01.tex',
        created: false,
        deleted: false,
        hunks,
        comments: [
          {
            id: 'c1',
            path: 'data/chap01.tex',
            lineStart: 6,
            lineEnd: 6,
            quote: '保留段落。',
            note: '这里补充两篇最新文献引用',
            pdfPage: 4,
            section: '具体问题',
            createdAt: 1,
            updatedAt: 1,
          },
        ],
        text: current,
        baseline,
      },
    ],
    hunkNotes,
    options: { includeContext: true, includeRoot: true },
  })

  assert.match(brief, /\/tmp\/thesis/)
  assert.match(brief, /## 总体要求[\s\S]*请统一全文术语/)
  assert.match(brief, /### 1\. `data\/chap01\.tex`/)
  assert.match(brief, /章节：研究背景/)
  assert.match(brief, /-原始句子。/)
  assert.match(brief, /\+修订后的学术句子。/)
  assert.match(brief, /顺便把后文对应表述也改得更严谨/)
  assert.match(brief, /来自 PDF 第 4 页/)
  assert.match(brief, /这里补充两篇最新文献引用/)
})

test('RevisionStore captures baselines on save, persists across restarts and clears cleanly', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'texloom-rev-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = join(await realpath(dir), 'paper')
  const cache = join(dir, 'cache')
  await mkdir(root)
  await writeFile(join(root, 'main.tex'), '第一行\r\n第二行\r\n')

  const project = new Project({ root, cache, main: 'main.tex', base: 'main' }, () => {})
  const store = new RevisionStore(project, () => {})
  project.onBeforeSave = (path, prev, created) => store.beforeSave(path, prev, created)

  await store.init()
  assert.equal(store.state.active, false)

  // Save while revision mode is OFF should NOT record a baseline.
  const first = await project.read('main.tex')
  const savedOff = await project.save({ ...first, text: '第一行\r\n修订前内容\r\n' })
  assert.deepEqual(store.state.baselines, {})

  // Start revision mode, edit existing file and create a new file.
  await store.start()
  await project.save({ path: 'main.tex', revision: savedOff.revision, text: '第一行\r\n修订后内容\r\n' })
  await project.save({ path: 'notes.tex', revision: null, text: '新章节草稿\n' })

  assert.equal(store.state.baselines['main.tex'], '第一行\n修订前内容\n')
  assert.equal(store.state.baselines['notes.tex'], '')
  assert.deepEqual(store.state.createdFiles, ['notes.tex'])

  await store.update({
    overallNote: '总体要求测试',
    hunkNotes: {
      'main.tex::2:1': { path: 'main.tex', oldStart: 2, oldCount: 1, note: '润色', updatedAt: 10 },
    },
    comments: [
      {
        id: 'c-1',
        path: 'main.tex',
        lineStart: 1,
        lineEnd: 1,
        quote: '第一行',
        note: '加粗',
        createdAt: 10,
        updatedAt: 10,
      },
    ],
  })

  // Pause keeps data intact; reload into a fresh RevisionStore instance restores everything.
  await store.stop()
  const reloaded = new RevisionStore(project, () => {})
  await reloaded.init()
  const snap = await reloaded.snapshot()
  assert.equal(snap.active, false)
  assert.equal(snap.overallNote, '总体要求测试')
  assert.equal(snap.baselines['main.tex'], '第一行\n修订前内容\n')
  assert.equal(snap.diskFiles['main.tex'], '第一行\n修订后内容\n')
  assert.equal(snap.comments.length, 1)
  assert.equal(snap.hunkNotes['main.tex::2:1'].note, '润色')

  // Clear resets baselines & notes while preserving requested active flag.
  const cleared = await reloaded.clear({ active: true })
  assert.equal(cleared.active, true)
  assert.deepEqual(cleared.baselines, {})
  assert.deepEqual(cleared.comments, [])
  assert.equal(cleared.overallNote, '')
})
