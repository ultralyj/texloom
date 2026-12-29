import { createHash, randomUUID } from 'node:crypto'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { watch } from 'chokidar'
import { relProjectPath } from './platform.mjs'

const textTypes = new Set([
  '.tex',
  '.bib',
  '.sty',
  '.cls',
  '.cfg',
  '.def',
  '.bst',
  '.clo',
  '.bbx',
  '.cbx',
  '.ltx',
  '.txt',
  '.md',
])
const graphics = new Set(['.png', '.jpg', '.jpeg', '.pdf', '.svg', '.gif', '.webp', '.eps'])
const excluded = new Set(['node_modules', 'dist', '__MACOSX', '.git'])
const digest = (data) => createHash('sha256').update(data).digest('hex')
const sourceSizeLimit = 5 * 1024 * 1024
const isSource = (name) => textTypes.has(extname(name).toLowerCase())
const isAsset = (name) => graphics.has(extname(name).toLowerCase())
const hidden = (name) => name.startsWith('.') || excluded.has(name)
export const failure = (status, message) => Object.assign(new Error(message), { status })

export function configuration(appDir) {
  const root = realpathSync(resolve(appDir, process.env.TEXLOOM_ROOT || 'example'))
  const main = process.env.TEXLOOM_MAIN || ['main.tex', 'thesis.tex'].find((n) => existsSync(join(root, n)))
  if (
    !main ||
    !/^[^/\\.\x00-\x1f][^/\\\x00-\x1f]*\.tex$/i.test(main) ||
    !existsSync(join(root, main)) ||
    realpathSync(join(root, main)) !== join(root, main) ||
    !statSync(join(root, main)).isFile()
  )
    throw new Error('请将 TEXLOOM_MAIN 设为项目根目录下的主 .tex 文件')
  const id = digest(root + '/' + main).slice(0, 16)
  const cache = join(appDir, '.cache', id)
  return { root, main, cache, id, name: basename(root), base: main.slice(0, -4) }
}

export async function atomic(path, content, mode = 0o600) {
  const temp = join(dirname(path), '.texloom-' + randomUUID())
  try {
    await writeFile(temp, content, { mode, flag: 'wx', flush: true })
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(temp, path)
        break
      } catch (e) {
        if (
          process.platform === 'win32' &&
          attempt < 4 &&
          (e.code === 'EPERM' || e.code === 'EACCES' || e.code === 'EBUSY')
        ) {
          await new Promise((ok) => setTimeout(ok, 30 * (attempt + 1)))
          continue
        }
        throw e
      }
    }
  } finally {
    await unlink(temp).catch(() => {})
  }
}

export class Project {
  constructor(config, emit) {
    Object.assign(this, config)
    this.emit = emit
    this.writing = new Set()
    this.known = new Map()
  }

  file(name, { create = false, asset = false } = {}) {
    if (
      typeof name !== 'string' ||
      !(asset ? isAsset(name) : isSource(name)) ||
      /[\\\x00-\x1f]/.test(name) ||
      name.split('/').some((p) => !p || hidden(p))
    ) {
      throw failure(400, '无效的文件名或文件类型')
    }
    const path = join(this.root, ...name.split('/'))
    const target = create ? dirname(path) : path
    if (!existsSync(target) || realpathSync(target) !== target)
      throw failure(404, '文件或目录不存在，或指向项目以外')
    if (!create) {
      const info = statSync(target)
      if (!info.isFile()) throw failure(400, '请选择文件')
      if (!asset && info.size > sourceSizeLimit) throw failure(413, '仅支持 5 MB 以内的源文件')
    }
    return path
  }

  async list() {
    const files = [],
      labels = new Set(),
      citations = new Set()
    let modified = 0
    const visit = async (dir) => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (hidden(entry.name) || entry.isSymbolicLink()) continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) {
          await visit(path)
          continue
        }
        if (!entry.isFile() || (!isSource(path) && !isAsset(path))) continue
        const name = relProjectPath(this.root, path)
        if (!name) continue
        const info = await stat(path)
        const asset = isAsset(path)
        if (name === this.base + '.pdf') continue
        if (!/\.(md|txt)$/i.test(path)) modified = Math.max(modified, info.mtimeMs)
        files.push({ path: name, asset })
        if (!/\.(bib|tex)$/i.test(path) || info.size > sourceSizeLimit) continue
        const text = await readFile(path, 'utf8')
        if (name.endsWith('.bib')) {
          for (const match of text.matchAll(/^\s*@\w+\s*[{(]\s*([^,\s]+)\s*,/gm)) citations.add(match[1])
        } else {
          for (const match of text.matchAll(/\\label\{([^}\s]+)\}/g)) labels.add(match[1])
        }
      }
    }
    await visit(this.root)
    return {
      id: this.id,
      name: this.name,
      root: this.root,
      main: this.main,
      files,
      modified,
      labels: [...labels],
      citations: [...citations],
    }
  }

  async read(name) {
    const data = await readFile(this.file(name))
    const text = data.toString('utf8')
    if (!Buffer.from(text).equals(data) || text.includes('\0'))
      throw failure(415, '请先将文件转换为 UTF-8 编码')
    return { path: name, text, revision: digest(data) }
  }

  async history(name, version) {
    this.file(name)
    const dir = join(this.cache, 'history', name)
    const entries = (await readdir(dir).catch(() => []))
      .filter((item) => /^\d{13}-[a-f0-9]{10}$/.test(item))
      .sort()
      .reverse()
    if (!version) return { entries }
    if (!entries.includes(version)) throw failure(404, '未找到此版本')
    return { text: await readFile(join(dir, version), 'utf8') }
  }

  async save({ path: name, text, revision }) {
    const create = revision === null
    const path = this.file(name, { create })
    if (typeof text !== 'string' || Buffer.byteLength(text) > sourceSizeLimit || text.includes('\0'))
      throw failure(400, '内容无效或超过 5 MB')
    if (this.writing.has(name)) throw failure(409, '文件正在被另一窗口保存')
    this.writing.add(name)
    try {
      const next = digest(text)
      if (create) {
        try {
          await writeFile(path, text, { flag: 'wx' })
        } catch (e) {
          if (e.code === 'EEXIST') throw failure(409, '同名文件已存在')
          throw e
        }
        await this.onBeforeSave?.(name, '', true)
      } else {
        const current = await readFile(path)
        const previous = digest(current)
        if (previous === next) return { revision: next }
        if (previous !== revision) throw failure(409, '磁盘文件已被其他程序修改')
        // Preserve a small per-file history, outside both the thesis and the web root.
        const history = join(this.cache, 'history', name)
        await mkdir(history, { recursive: true })
        const { entries: versions } = await this.history(name)
        await writeFile(join(history, Date.now() + '-' + previous.slice(0, 10)), current)
        await Promise.all(versions.slice(29).map((v) => unlink(join(history, v))))
        const mode = (await stat(path)).mode & 0o777
        if (digest(await readFile(path)) !== previous) throw failure(409, '磁盘文件已被其他程序修改')
        await this.onBeforeSave?.(name, current.toString('utf8'), false)
        await atomic(path, text, mode)
      }
      this.known.set(name, next)
      this.emit('file', { path: name, revision: next, kind: create ? 'add' : 'change' })
      this.onChange?.(name)
      return { revision: next }
    } finally {
      this.writing.delete(name)
    }
  }

  monitor(onChange) {
    this.onChange = (name, modifiedAt) => {
      if (!/\.(md|txt)$/i.test(name)) onChange(name, modifiedAt)
    }
    this.watcher = watch(this.root, {
      ignoreInitial: true,
      followSymlinks: false,
      ignored: (path, info) =>
        path !== this.root && (hidden(basename(path)) || (info?.isFile() && !isAsset(path) && !isSource(path))),
      awaitWriteFinish: { stabilityThreshold: 240, pollInterval: 90 },
    })
    this.watcher.on('error', (e) => console.warn('文件监控', e.message))
    this.watcher.on('all', async (kind, path, info) => {
      const name = relProjectPath(this.root, path)
      if (!name || !['add', 'unlink', 'change'].includes(kind) || name === this.base + '.pdf' || this.writing.has(name))
        return
      let revision
      if (kind !== 'unlink' && isSource(name)) {
        try {
          revision = (await this.read(name)).revision
        } catch {
          return
        }
        if (revision === this.known.get(name)) return
        this.known.set(name, revision)
      } else this.known.delete(name)
      this.emit('file', { path: name, revision, kind })
      // awaitWriteFinish can report a completed write after a manual build starts.
      // Include ctime so copying an asset with a preserved mtime still invalidates it.
      const changedAt = info && kind !== 'unlink' ? Math.max(info.mtimeMs, info.ctimeMs) : undefined
      this.onChange(name, changedAt)
    })
  }
}
