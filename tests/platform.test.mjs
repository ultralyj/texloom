import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  discoverTexBins,
  pathKeyFor,
  platformLabel,
  prepareBiberShim,
  prependPath,
  relProjectPath,
  toPosix,
} from '../server/platform.mjs'
import { issuesFrom } from '../server/compiler.mjs'
import { parseScrollMap } from '../server/scroll-map.mjs'

test('toPosix and relProjectPath normalize Windows backslashes and block escapes', () => {
  assert.equal(toPosix('data\\chap01\\intro.tex'), 'data/chap01/intro.tex')
  assert.equal(relProjectPath('/paper', '/paper/data/chap01.tex'), 'data/chap01.tex')
  assert.equal(relProjectPath('/paper', '/other/secret.tex'), null)
  assert.equal(relProjectPath('/paper', '/paper'), null)
})

test('prependPath respects Windows semicolon delimiter and case-insensitive Path key', () => {
  const winEnv = prependPath(
    ['C:\\texlive\\2025\\bin\\windows', 'C:\\custom'],
    { Path: 'C:\\Windows\\System32;c:\\texlive\\2025\\bin\\windows' },
    'win32',
  )
  assert.equal(pathKeyFor(winEnv), 'Path')
  assert.equal('PATH' in winEnv, false)
  assert.equal(winEnv.Path, 'C:\\texlive\\2025\\bin\\windows;C:\\custom;C:\\Windows\\System32')

  const linuxEnv = prependPath(['/usr/local/texlive/2025/bin/x86_64-linux'], { PATH: '/usr/bin:/bin' }, 'linux')
  assert.equal(linuxEnv.PATH, '/usr/local/texlive/2025/bin/x86_64-linux:/usr/bin:/bin')
})

test('discoverTexBins finds MiKTeX, Strawberry Perl and TEXLOOM_TEXBIN on Windows', () => {
  const existing = new Set([
    'D:\\my-tex\\bin',
    'C:\\Users\\demo\\AppData\\Local\\Programs\\MiKTeX\\miktex\\bin\\x64',
    'C:\\Strawberry\\perl\\bin',
  ])
  const found = discoverTexBins(
    'win32',
    {
      SYSTEMDRIVE: 'C:',
      LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local',
      ProgramFiles: 'C:\\Program Files',
      TEXLOOM_TEXBIN: 'D:\\my-tex\\bin',
    },
    (p) => existing.has(p),
  )
  assert.deepEqual(found, [
    'D:\\my-tex\\bin',
    'C:\\Users\\demo\\AppData\\Local\\Programs\\MiKTeX\\miktex\\bin\\x64',
    'C:\\Strawberry\\perl\\bin',
  ])
})

test('prepareBiberShim creates Windows .cmd wrapper without needing symlink privileges', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'texloom-biber-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const fakeBiber = join(dir, 'custom-biber.exe')
  await writeFile(fakeBiber, 'stub')
  await prepareBiberShim(dir, { TEXLOOM_BIBER: fakeBiber }, 'win32', 'x64')
  const cmd = await readFile(join(dir, 'biber.cmd'), 'utf8')
  assert.match(cmd, /@echo off/)
  assert.ok(cmd.includes(fakeBiber))
})

test('issuesFrom and parseScrollMap handle CRLF line endings and Windows backslash paths', () => {
  const log = '(.\\main.tex (.\\data\\chap.tex\r\nOverfull \\hbox (2pt too wide) in paragraph at lines 8--9\r\n))\r\n'
  const issues = issuesFrom(log, '/tmp')
  assert.equal(issues.length, 1)
  assert.equal(issues[0].file, 'data/chap.tex')
  assert.equal(issues[0].line, 8)

  const synctex = [
    'SyncTeX Version:1',
    'Input:1:chap.tex',
    'Unit:1',
    'Magnification:1000',
    'X Offset:4736287',
    'Y Offset:4736287',
    'Content:',
    '{1',
    '(1,4:1174748,7943492:27336208,650623,83254',
    'k1,4:3542891,=:0',
    ')',
    '}1',
    'Postamble:',
  ].join('\r\n')
  const map = parseScrollMap(synctex, (p) => p)
  assert.deepEqual(Object.keys(map), ['chap.tex'])
  assert.equal(map['chap.tex'][0][0], 4)

  assert.equal(platformLabel('win32'), 'Windows')
  assert.equal(platformLabel('linux'), 'Linux')
  assert.equal(platformLabel('darwin'), 'macOS')
})
