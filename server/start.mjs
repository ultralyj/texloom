import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { configuration, Project, failure } from './project.mjs'
import { Compiler } from './compiler.mjs'
import { syncTeX } from './sync.mjs'
import { scrollMap } from './scroll-map.mjs'
import { RevisionStore } from './revision.mjs'
import { buildTexEnv, openBrowser } from './platform.mjs'

const appDir = fileURLToPath(new URL('../', import.meta.url))
if (existsSync(join(appDir, '.env'))) process.loadEnvFile(join(appDir, '.env'))
Object.assign(process.env, buildTexEnv([], process.env))
const port = Number(process.env.TEXLOOM_PORT || 4318)
const dev = process.argv.includes('--dev')
const app = express()
app.disable('x-powered-by')
const clients = new Set()
const send = (res, name, data) => res.write('event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n')
const emit = (name, data) => {
  for (const res of clients) send(res, name, data)
}
const project = new Project(configuration(appDir), emit)
const compiler = new Compiler(project, emit)
const revision = new RevisionStore(project, emit)
project.onBeforeSave = (path, previousText, created) => revision.beforeSave(path, previousText, created)
const url = 'http://127.0.0.1:' + port
const openRequested = process.argv.includes('--open')
const openPage = () => openBrowser(url)
if (openRequested) {
  const active = await fetch(url + '/api/project', { signal: AbortSignal.timeout(1500), redirect: 'error' })
    .then((res) => res.json())
    .catch(() => null)
  if (active?.id === project.id) {
    openPage()
    process.exit(0)
  }
}

app.use((req, res, next) => {
  const host = req.get('host')
  const navigation = req.method === 'GET' && req.path === '/' && req.get('sec-fetch-mode') === 'navigate'
  if (
    !['127.0.0.1:' + port, 'localhost:' + port].includes(host) ||
    (req.get('origin') && req.get('origin') !== 'http://' + host) ||
    (!navigation && req.get('sec-fetch-site') === 'cross-site')
  )
    return res.sendStatus(403)
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
  })
  if (!['HEAD', 'GET'].includes(req.method) && (!req.is('application/json') || req.get('X-Texloom') !== '1'))
    return res.sendStatus(403)
  next()
})
app.use(
  '/api',
  (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  },
  express.json({ limit: '12mb' }),
)
app.get('/api/project', async (_req, res) => res.json({ ...(await project.list()), build: compiler.state }))
app.get('/api/file', async (req, res) => res.json(await project.read(req.query.path)))
app.get('/api/history', async (req, res) => res.json(await project.history(req.query.path, req.query.version)))
app.post('/api/file', async (req, res) => {
  if (Number.isInteger(req.body.page)) compiler.page = Math.max(req.body.page, 1)
  res.json(await project.save(req.body))
})
app.get('/api/asset', (req, res) => {
  const path = project.file(req.query.path, { asset: true })
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
  res.sendFile(path, { dotfiles: 'allow' })
})
app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    Connection: 'keep-alive',
    'Cache-Control': 'no-cache, no-transform',
  })
  res.flushHeaders()
  clients.add(res)
  send(res, 'build', compiler.state)
  const ping = setInterval(() => res.write(': keepalive\n\n'), 18000)
  req.on('close', () => {
    clients.delete(res)
    clearInterval(ping)
  })
})
app.post('/api/compile', (req, res) => {
  compiler.request(0, req.body.page)
  res.json(compiler.state)
})
app.post('/api/auto', async (req, res) => {
  if (typeof req.body.auto !== 'boolean') throw failure(400, '无效的自动编译设置')
  await compiler.auto(req.body.auto)
  res.json(compiler.state)
})
app.get('/api/log', (_req, res) => res.json({ log: compiler.log }))
app.get('/api/revision', async (_req, res) => res.json(await revision.snapshot()))
app.post('/api/revision/start', async (req, res) => res.json(await revision.start(req.body)))
app.post('/api/revision/stop', async (_req, res) => res.json(await revision.stop()))
app.post('/api/revision/state', async (req, res) => res.json(await revision.update(req.body)))
app.post('/api/revision/clear', async (req, res) => res.json(await revision.clear(req.body)))
app.get('/api/pdf/:version', (req, res) => {
  const pdf = compiler.pdf(req.params.version, req.query.quick === '1')
  if (req.query.download) res.attachment(project.base + '.pdf')
  res.sendFile(pdf, { dotfiles: 'allow' })
})
app.get('/api/scroll-map/:version', async (req, res) => {
  res.json(await scrollMap(project, compiler.pdf(req.params.version)))
})
app.get('/api/sync', async (req, res) => {
  const version = req.query.version || compiler.state.version
  if (!version) throw failure(404, '请先编译项目')
  res.json(await syncTeX(project, compiler.pdf(version), req.query, compiler.env))
})
app.use('/api', (_req, res) => res.status(404).json({ message: '接口不存在' }))
app.use('/api', (err, _req, res, next) => {
  if (res.headersSent) return next(err)
  if (!err.status || err.status >= 500) console.error(err)
  res.status(err.status || 500).json({ message: err.message || '请求失败' })
})
for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  app.use('/pdfjs/' + folder, express.static(join(appDir, 'node_modules/pdfjs-dist', folder)))
}
if (dev) {
  const vite = await import('vite')
  const server = await vite.createServer({
    server: {
      middlewareMode: true,
      hmr: false,
      fs: { deny: ['.env', '.env.*', '**/.cache/**', '**/.git/**'] },
    },
  })
  app.use(server.middlewares)
} else {
  if (!existsSync(join(appDir, 'dist/index.html'))) await (await import('vite')).build({ root: appDir })
  app.use(express.static(join(appDir, 'dist')))
}
const server = app.listen(port, '127.0.0.1', async () => {
  try {
    await revision.init()
    await compiler.init(await project.list())
    project.monitor((_name, modifiedAt) => compiler.changed(modifiedAt))
    console.log('TeXloom ', url)
    if (openRequested) openPage()
  } catch (e) {
    console.error(e)
    process.exit(1)
  }
})
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? '端口已被占用，请检查 http://127.0.0.1:' + port : e.message)
  process.exit(1)
})
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    compiler.close()
    server.close()
    for (const client of clients) client.end()
    project.watcher?.close().finally(() => process.exit(0))
  })
