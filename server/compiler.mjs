import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile, readdir, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { atomic, failure } from './project.mjs'
import {
  buildTexEnv,
  findExecutable,
  inspectToolchain,
  killProcessTree,
  prepareBiberShim,
  relProjectPath,
  toPosix,
} from './platform.mjs'

export function issuesFrom(log, root) {
  const results = []
  const missing = new Set()
  // Match TeX log parentheses to attach box warnings to the active input file.
  const stack = []
  for (const entry of log.split(/\r?\n/)) {
    const absent = entry.match(/File [\x60'](.+?)' not found/)
    if (absent) missing.add(absent[1])
    for (const m of entry.matchAll(/\((?:\.[\\/]([^()\n]+?\.tex)(?=\s|\)|$))?|\)/g)) {
      if (m[0] === ')') stack.pop()
      else stack.push(m[1] ? toPosix(m[1]) : stack.at(-1))
    }
    const location = entry.match(/^(.+?\.(?:tex|cfg|cls|sty|bib|def|ltx)):(\d+):\s*(.+)$/i)
    if (location) {
      const file = relProjectPath(root, resolve(root, location[1]))
      if (!file) continue
      const issue = { file, line: Number(location[2]), message: location[3], error: true }
      const graphic =
        issue.message.match(/Unable to load picture or PDF file '(.+?)'/)?.[1] ??
        issue.message.match(/File [\x60'](.+?\.(?:pdf|png|jpe?g|eps|svg))' not found/i)?.[1]
      if (graphic) {
        issue.asset = graphic
        issue.missing = missing.has(graphic)
        issue.message = issue.missing
          ? '找不到插图「' + graphic + '」。请检查文件名、插图目录，或等图片生成后再重试。'
          : '无法读取插图「' + graphic + '」。请检查文件格式，或等文件写入完成后再重试。'
      }
      results.push(issue)
    } else if (/^! /.test(entry) || /^ERROR - /.test(entry)) {
      results.push({ message: entry, error: true })
    } else if (/^(?:LaTeX(?: Font)?|Class \S+|Package \S+) Warning:|^Overfull \\[hv]box|^WARN - /.test(entry)) {
      const line = entry.match(/at lines? (\d+)|on input line (\d+)/)
      const file = stack.at(-1)
      const position = file && line ? { file, line: Number(line[1] || line[2]) } : {}
      results.push({ ...position, message: entry, error: false })
    }
  }
  return results.sort((a, b) => Number(b.error) - Number(a.error)).slice(0, 120)
}

const readOptional = (path) => readFile(path, 'utf8').catch(() => '')
const limit = (str) => str.slice(-220000)
const pageFor = (n) => (Number.isSafeInteger(n) && n >= 1 && n < 100000 ? n : 1)

export class Compiler {
  constructor(project, emit) {
    this.project = project
    this.emit = emit
    this.work = join(project.cache, 'build')
    this.snapshots = join(project.cache, 'pdf')
    this.last = join(project.cache, 'last.json')
    this.prefs = join(project.cache, 'prefs.json')
    this.state = { phase: 'idle', version: '', quick: null, issues: [], elapsed: 0, auto: true, stale: false }
    this.log = ''
    this.running = false
    this.page = 1
    this.changes = 0
    this.children = new Set()
  }

  async init(index) {
    const { root, main, base, cache } = this.project
    await mkdir(this.work, { recursive: true })
    await mkdir(this.snapshots, { recursive: true })
    // Support optional custom Biber path (including Apple Silicon native Biber and Windows .cmd shim).
    const bin = join(cache, 'bin')
    await mkdir(bin, { recursive: true })
    await prepareBiberShim(bin, process.env)
    this.env = buildTexEnv([bin], process.env)
    const missing = inspectToolchain(this.env).filter((t) => t.required && !t.ok)
    if (missing.length) {
      console.warn(
        '提示：未检测到 ' +
          missing.map((t) => t.name).join('、') +
          '，请运行 npm run doctor 查看安装指引。',
      )
    }
    const prefs = JSON.parse((await readOptional(this.prefs)) || '{}')
    this.state.auto = prefs.auto ?? true
    // latexmk remembers a failed exit even after restarting the app. An image
    // added later may not be a recorded dependency of the failed build.
    const previousLog = await readOptional(join(this.work, base + '.log'))
    this.failed = issuesFrom(previousLog, root).some((issue) => issue.error)
    this.seed = join(root, '.output', base + '.pdf')
    const last = JSON.parse((await readOptional(this.last)) || '{}')
    if (last.version && existsSync(this.pdf(last.version))) {
      Object.assign(this.state, last, { phase: 'ready' })
      this.log = await readOptional(join(this.snapshots, last.version, 'compile.txt'))
    } else if (existsSync(this.seed)) {
      this.state.version = 'initial'
      this.state.time = (await stat(this.seed)).mtimeMs
      this.log = await readOptional(join(root, '.output', base + '.log'))
      this.state.issues = issuesFrom(this.log, root)
      this.state.phase = 'ready'
    }
    if (this.failed || !this.state.version || index.modified > this.state.time) {
      this.state.stale = true
      if (this.state.auto) this.request(100)
    }
    console.log('主文件', join(root, main))
  }

  pdf(version, quick = false) {
    if (version === 'initial' && !quick) return this.seed
    if (!/^\d{13}$/.test(version)) throw failure(404, '预览不可用')
    return join(this.snapshots, version, quick ? 'quick.pdf' : 'document.pdf')
  }

  set(patch) {
    Object.assign(this.state, patch)
    this.emit('build', this.state)
  }

  async auto(value) {
    await atomic(this.prefs, JSON.stringify({ auto: value }))
    if (!value && !this.manual) {
      clearTimeout(this.timer)
      this.queued = false
      if (this.state.phase === 'pending') this.set({ phase: this.state.version ? 'ready' : 'idle' })
    }
    this.set({ auto: value })
    if (value && this.state.stale) this.request(0)
  }

  changed(modifiedAt) {
    // A late watcher notification for an input already present at the start
    // of this build should not mark the just-generated PDF out of date.
    const cutoff = this.running ? this.state.started : this.state.phase === 'ready' && this.state.time
    if (cutoff && modifiedAt > 0 && modifiedAt < cutoff) return
    this.changes++
    this.set({ stale: true })
    if (this.state.auto) this.request(750)
  }

  request(delay = 0, page) {
    if (page) this.page = pageFor(page)
    if (!delay) this.manual = true
    clearTimeout(this.timer)
    if (this.running) {
      this.queued = true
      return
    }
    this.set({ phase: 'pending' })
    this.timer = setTimeout(() => this.compile(), this.manual ? 0 : delay)
  }

  run(command, args) {
    return new Promise((ok, fail) => {
      const resolved = findExecutable(command, this.env) || command
      const isWinBatch = process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(resolved)
      const child = spawn(
        isWinBatch ? 'cmd.exe' : resolved,
        isWinBatch ? ['/d', '/s', '/c', resolved, ...args] : args,
        {
          cwd: this.project.root,
          env: this.env,
          detached: process.platform !== 'win32',
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
      this.children.add(child)
      const timeout = setTimeout(() => this.stop(child), 180000)
      const capture = (text) => {
        this.log = limit(this.log + text)
        const tool = text.match(/Running ['"](xelatex|biber)(?:\.exe)?\b/i)
        if (tool) this.set({ tool: tool[1].toLowerCase() === 'biber' ? 'Biber' : 'XeLaTeX' })
      }
      child.stdout.setEncoding('utf8').on('data', capture)
      child.stderr.setEncoding('utf8').on('data', capture)
      child.on('error', (e) => fail(new Error('无法运行 ' + command + ' · ' + e.message)))
      child.on('close', (code) => {
        this.children.delete(child)
        clearTimeout(timeout)
        if (code === 0) ok()
        else fail(new Error(command + ' ' + (code == null ? '已停止或超时' : '编译失败，请查看日志')))
      })
    })
  }

  async compile() {
    this.running = true
    this.manual = false
    this.queued = false
    const started = Date.now(),
      version = String(started),
      changes = this.changes
    const { root, main, base } = this.project
    const target = join(this.snapshots, version)
    const work = join(this.work, base)
    const retry = this.failed
    this.log = ''
    this.set({ phase: 'building', tool: 'XeLaTeX', quick: null, issues: [], started })
    try {
      const { files } = await this.project.list()
      for (const dir of new Set(files.filter((f) => f.path.endsWith('.tex')).map((f) => dirname(f.path)))) {
        await mkdir(join(this.work, dir), { recursive: true })
      }
      await this.run('latexmk', [
        '-norc',
        '-xdv',
        '-bibtex',
        '-bibfudge',
        '-latex=xelatex',
        '-recorder',
        '-latexoption=-synctex=1 -interaction=nonstopmode -halt-on-error -file-line-error -no-shell-escape',
        ...(retry ? ['-g'] : []),
        '-outdir=' + toPosix(this.work),
        main,
      ])
      const texLog = await readOptional(work + '.log')
      const pages = Number(texLog.replace(/\r?\n/g, '').match(/\.xdv \((\d+) pages?[,)]/)?.[1])
      await mkdir(target, { recursive: true })
      if (existsSync(work + '.synctex.gz'))
        await copyFile(work + '.synctex.gz', join(target, 'document.synctex.gz'))
      this.set({ phase: 'rendering', tool: 'PDF' })
      const convert = (pdf, options) =>
        this.run('xdvipdfmx', ['-q', '-z', '1', ...options, '-o', pdf, work + '.xdv'])
      // Run the current page in parallel. Only promote a full, successful PDF.
      const page = Math.min(this.page, pages)
      const quick =
        pages > 6 && this.state.version
          ? convert(this.pdf(version, true), ['-s', String(page)])
              .then(() => {
                this.set({ quick: { version, page } })
              })
              .catch(() => {})
          : Promise.resolve()
      const whole = convert(this.pdf(version), [])
      const [, result] = await Promise.allSettled([quick, whole])
      if (result.status === 'rejected') throw result.reason
      if ((await stat(this.pdf(version))).size < 100) throw new Error('未生成有效 PDF')
      const finished = {
        version,
        elapsed: Date.now() - started,
        time: started,
        issues: issuesFrom(texLog + '\n' + (await readOptional(work + '.blg')), root),
      }
      await writeFile(join(target, 'compile.txt'), this.log)
      await atomic(this.last, JSON.stringify(finished))
      this.failed = false
      this.set({ ...finished, phase: 'ready', quick: null, stale: this.changes !== changes })
      const old = (await readdir(this.snapshots))
        .filter((n) => /^\d{13}$/.test(n))
        .sort()
        .reverse()
        .slice(3)
      await Promise.all(old.map((n) => rm(join(this.snapshots, n), { recursive: true, force: true }))).catch(
        console.warn,
      )
    } catch (error) {
      this.failed = true
      // Reference warnings during a failed intermediate pass are often transitory.
      // Keep all the output in the log but point the user to the cause first.
      const issues = issuesFrom(this.log, root).filter((issue) => issue.error)
      if (!issues.length) issues.push({ message: error.message, error: true })
      this.log = limit(this.log + '\n' + error.message)
      this.set({ phase: 'error', issues, quick: null, stale: true, elapsed: Date.now() - started })
      await rm(target, { recursive: true, force: true }).catch(() => {})
    } finally {
      this.running = false
      if (this.queued && !this.closing) this.request(this.manual ? 0 : 300)
    }
  }

  stop(child) {
    killProcessTree(child)
  }

  close() {
    this.closing = true
    clearTimeout(this.timer)
    for (const child of this.children) this.stop(child)
  }
}
