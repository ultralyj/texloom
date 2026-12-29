import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, mkdir, rm, writeFile, readFile, readdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Project } from '../server/project.mjs'
import { Compiler, issuesFrom } from '../server/compiler.mjs'
import { parseScrollMap } from '../server/scroll-map.mjs'

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'texloom-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = join(await realpath(dir), '论文')
  const cache = join(dir, 'cache')
  await mkdir(root)
  await writeFile(join(root, 'main.tex'), '原稿')
  return new Project({ root, cache, main: 'main.tex', base: 'main' }, () => {})
}
test('atomic UTF-8 save, stale revision protection and backups', async (t) => {
  const project = await setup(t)
  const source = await project.read('main.tex')
  const next = await project.save({ ...source, text: '修改后' })
  assert.notEqual(next.revision, source.revision)
  const history = join(project.cache, 'history', 'main.tex')
  assert.equal(await readFile(join(history, (await readdir(history))[0]), 'utf8'), '原稿')
  const { entries } = await project.history('main.tex')
  assert.equal((await project.history('main.tex', entries[0])).text, '原稿')
  await assert.rejects(project.history('main.tex', '../anything'), { status: 404 })
  await assert.rejects(project.save({ ...source, text: '过期' }), { status: 409 })
  assert.equal((await project.read(source.path)).text, '修改后')
})
test('file creation never overwrites a source or follows links', async (t) => {
  const project = await setup(t)
  await assert.rejects(project.save({ path: 'main.tex', text: '', revision: null }), { status: 409 })
  try {
    await symlink('main.tex', join(project.root, 'link.tex'))
    await assert.rejects(project.read('link.tex'), { status: 404 })
  } catch (e) {
    if (process.platform !== 'win32' || e.code !== 'EPERM') throw e
  }
  await assert.rejects(project.read('../outside.tex'), { status: 400 })
  await assert.rejects(project.read('.config/secret.tex'), { status: 400 })
  await assert.rejects(project.save({ path: 'code.js', text: '', revision: null }), { status: 400 })
  await project.save({ path: '测试.tex', text: '\\label{fig:a}', revision: null })
  await project.save({ path: 'cite.bib', text: '@article{ping2020,\n}', revision: null })
  const index = await project.list()
  assert.equal(index.files.length, 3)
  assert.deepEqual(index.labels, ['fig:a'])
  assert.deepEqual(index.citations, ['ping2020'])
})
test('errors retain TeX paths and line numbers and sort before warnings', () => {
  const issues = issuesFrom(
    'LaTeX Warning: unresolved citation\n./data/图.tex:25: Undefined control sequence.\n',
    '/tmp',
  )
  assert.deepEqual(issues[0], {
    file: 'data/图.tex',
    line: 25,
    message: 'Undefined control sequence.',
    error: true,
  })
  assert.equal(issues[1].error, false)
  const box = issuesFrom(
    '(./main.tex (./data/chap.tex\nOverfull \\hbox (1pt too wide) in paragraph at lines 3--5\n))',
    '/tmp',
  )
  assert.equal(box[0].file, 'data/chap.tex')
  assert.equal(box[0].line, 3)
})
test('late notifications only invalidate the PDF for changes during or after a build', async (t) => {
  const compiler = new Compiler(await setup(t), () => {})
  Object.assign(compiler.state, { auto: false, started: 1200, time: 1000, phase: 'building' })
  compiler.running = true
  compiler.changed(1150)
  assert.equal(compiler.state.stale, false)
  compiler.changed(1250)
  assert.equal(compiler.state.stale, true)
  compiler.running = false
  Object.assign(compiler.state, { stale: false, time: 1300, phase: 'ready' })
  compiler.changed(1250)
  assert.equal(compiler.state.stale, false)
  compiler.changed()
  assert.equal(compiler.state.stale, true)
})
test('recognize a missing figure and preserve the source location', () => {
  const issues = issuesFrom(
    "LaTeX Warning: File \x60device/b.pdf' not found on input line 88.\n./data/one.tex:88: Unable to load picture or PDF file 'device/b.pdf'.",
    '/tmp',
  )
  assert.equal(issues[0].asset, 'device/b.pdf')
  assert.equal(issues[0].missing, true)
  assert.equal(issues[0].line, 88)
  assert.equal(issues[0].file, 'data/one.tex')
  assert.equal(issues[0].error, true)
})
test('bulk SyncTeX map uses row contents across chapters and ignores headers and unrelated files', () => {
  const log = [
    'SyncTeX Version:1',
    'Input:1:one.tex',
    'Input:2:two.tex',
    'Input:3:/unrelated.tex',
    'Unit:1',
    'Magnification:1000',
    'X Offset:4736287',
    'Y Offset:4736287',
    'Content:',
    '{2',
    '[2,1:0,46000000:27700000,46000000,0',
    '(2,1:1174748,-1077000:27336208,650623,83254',
    ')',
    '(2,1:1174748,7943492:27336208,650623,83254',
    'k1,15:3542891,=:0',
    'g1,15:3434293,=',
    ')',
    '(3,5:1174748,8960000:27336208,650623,83254',
    ')',
    '(2,3:1174748,9010111:27336208,650623,83254',
    ')',
    ']',
    '}2',
    'Postamble:',
  ].join('\n')
  const index = parseScrollMap(log, (path) => (path.startsWith('/') ? null : path))
  assert.deepEqual(Object.keys(index), ['one.tex', 'two.tex'])
  assert.deepEqual(index['one.tex'][0], [15, 2, 89.9, 182.9, 415.6, 11.2])
  assert.equal(index['two.tex'].length, 1)
  assert.equal(index['two.tex'][0][0], 3)
})
