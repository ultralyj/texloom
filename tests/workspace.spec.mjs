import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdtemp, readFile, realpath, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'

let dir, server, url, initial, cache
test.beforeAll(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'texloom-test-')))
  await mkdir(join(dir, 'data'))
  await writeFile(
    join(dir, 'main.tex'),
    '\\documentclass[UTF8,fontset=fandol]{ctexart}\n\\begin{document}\n\\input{data/chap01}\n\\end{document}\n',
  )
  initial =
    '\\section{Introduction}\n\nOrange pear apple.\\label{fruit}\n\n\\newpage\n\\section{Chapter Two}\n\nSecond page. 中文测试。\\par\n'
  await writeFile(join(dir, 'data/chap01.tex'), initial)
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const { port } = socket.address()
  await new Promise((ok) => socket.close(ok))
  url = 'http://127.0.0.1:' + port
  const env = { ...process.env, TEXLOOM_ROOT: dir, TEXLOOM_MAIN: 'main.tex', TEXLOOM_PORT: String(port) }
  server = spawn(process.execPath, ['server/start.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((ok, fail) => {
    server.stdout.on('data', (chunk) => {
      if (String(chunk).includes('TeXloom ')) ok()
    })
    server.on('exit', (code) => fail(Error('server exited ' + code)))
  })
  const index = await fetch(url + '/api/project').then((r) => r.json())
  expect(index.root).toBe(dir)
  cache = join(process.cwd(), '.cache', index.id)
})
test.afterAll(async () => {
  if (server && server.exitCode === null) {
    server.kill()
    await once(server, 'exit')
  }
  if (dir) await rm(dir, { recursive: true, force: true })
  if (cache) await rm(cache, { recursive: true, force: true })
})
test('source, PDF, error recovery and external changes', async ({ page, request }) => {
  const errors = []
  const fromLink = { 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'cross-site' }
  expect((await request.get(url + '/', { headers: fromLink })).status()).toBe(200)
  expect((await request.get(url + '/api/project', { headers: fromLink })).status()).toBe(403)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  const source = page.locator('.cm-content')
  const paper = (n) => page.locator('[data-page="' + n + '"] .page-layer')
  const status = page.locator('.build-status')
  const pageNo = page.getByLabel('页码')
  const file = join(dir, 'data/chap01.tex')
  const getFile = () => readFile(file, 'utf8')
  await expect(status).toContainText('编译成功')
  await expect(paper(1)).toContainText('Orange')
  await expect(page.locator('.page-total')).toContainText('2')
  await page.getByTitle('下一页').click()
  await expect(pageNo).toHaveValue('2')
  await page.getByTitle('放大', { exact: true }).click()
  await expect(pageNo).toHaveValue('2')
  await page.getByTitle('上一页').click()
  await expect(pageNo).toHaveValue('1')
  await page.getByRole('tab', { name: 'main.tex' }).click()
  await expect(source).toContainText('documentclass')
  const hit = paper(1).locator('.textLayer span').filter({ hasText: 'Orange' }).last()
  await hit.dblclick()
  await expect(page.getByRole('tab', { name: 'chap01.tex' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.status')).toContainText('行 3')
  await page.keyboard.type('Lemon ')
  await expect.poll(getFile).toContain('Lemon Orange')
  await expect(paper(1)).toContainText('Lemon')
  await expect(status).toContainText('编译成功')
  const version = await paper(1).getAttribute('data-version')
  await page.keyboard.insertText('\\UnknownCommand{} ')
  await expect(status).toContainText('编译失败')
  await expect(page.locator('.cm-line.line-error')).toContainText('UnknownCommand')
  await expect(paper(1)).toHaveAttribute('data-version', version)
  await status.click()
  await expect(page.locator('.issue').first()).toContainText('第 3 行')
  await page.locator('.issue').first().click()
  await expect(page.locator('.status')).toContainText('行 3')
  await writeFile(file, initial.replace('Orange', 'Peach'))
  await expect(source).toContainText('Peach')
  await expect(status).toContainText('编译成功')
  await expect(paper(1)).toContainText('Peach')
  await page.getByText('Chapter Two', { exact: true }).first().click()
  await expect(pageNo).toHaveValue('2')
  await page.locator('.topbar [role="switch"]').click()
  await expect(page.locator('.topbar [role="switch"]')).toHaveAttribute('aria-checked', 'false')
  await page.locator('.cm-line').filter({ hasText: 'Second page' }).click()
  await page.keyboard.press('Home')
  const ime = await page.context().newCDPSession(page)
  await ime.send('Input.imeSetComposition', { text: 'xin', selectionStart: 3, selectionEnd: 3 })
  await expect(source).toContainText('xin')
  await page.waitForTimeout(950)
  expect(await getFile()).not.toContain('xin')
  await ime.send('Input.insertText', { text: '新' })
  await expect.poll(getFile).toContain('新')
  await expect(status).toContainText('待编译')
  await page.locator('.compile').click()
  await expect(status).toContainText('编译成功')
  await expect(paper(2)).toContainText('新')
  await page.getByTitle('文件历史').click()
  await expect(page.locator('.history pre')).toContainText('Peach')
  await page.getByText('还原并保存').click()
  await expect.poll(getFile).not.toContain('新')
  await page.getByTitle('撤销 (⌘ Z)').click()
  await expect.poll(getFile).toContain('新')
  const download = page.waitForEvent('download')
  await page.getByLabel('下载 PDF').click()
  expect((await download).suggestedFilename()).toBe('main.pdf')
  await page.getByTitle('新建文件', { exact: true }).click()
  await page.locator('.new-name').fill('data/测试')
  await page.getByText('创建文件').click()
  await expect(page.getByRole('tab', { name: '测试.tex' })).toBeVisible()
  await page.locator('.cm-content').click()
  await page.keyboard.insertText('我的草稿')
  await writeFile(join(dir, 'data/测试.tex'), '外部修改')
  await expect(page.locator('.file-error')).toBeVisible()
  expect(await readFile(join(dir, 'data/测试.tex'), 'utf8')).toBe('外部修改')
  await page.getByText('处理冲突').click()
  await page.getByText('另存副本').click()
  await expect(page.getByRole('tab', { name: '测试-副本.tex' })).toBeVisible()
  expect(await readFile(join(dir, 'data/测试-副本.tex'), 'utf8')).toBe('我的草稿')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByTitle('仅 PDF').click()
  await expect(paper(2)).toBeVisible()
  await page.getByTitle('仅源码').click()
  await expect(source).toBeVisible()
  expect(errors).toEqual([])
  expect((await request.post(url + '/api/file', { data: { path: 'main.tex', text: 'test' } })).status()).toBe(
    403,
  )
})

async function buildFixture(request, main) {
  const post = async (api, data) => {
    const result = await request.post(url + '/api/' + api, { data, headers: { 'X-Texloom': '1' } })
    expect(result.ok()).toBeTruthy()
  }
  const state = async () => (await (await request.get(url + '/api/project')).json()).build
  await post('auto', { auto: false })
  await expect.poll(async () => (await state()).phase).not.toBe('building')
  await writeFile(join(dir, 'main.tex'), main)
  // Let the file monitor collect changes before asking for a manual build.
  await expect.poll(async () => (await state()).stale).toBe(true)
  const previous = (await state()).version
  await post('compile', { page: 1 })
  await expect
    .poll(
      async () => {
        const { phase, version } = await state()
        return phase === 'error' ? 'error' : version !== previous ? phase : 'waiting'
      },
      { timeout: 30000 },
    )
    .toBe('ready')
  return (await state()).version
}

test('both scroll directions, chapter switches and typing with auto compile off', async ({ page, request }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const chapter = (first) =>
    Array.from({ length: 4 }, (_, i) => {
      const n = first + i
      const body = Array.from(
        { length: 16 },
        (_, j) => '\\noindent Page ' + n + ' line ' + (j + 1) + ' here. 中文测试。\\par\n\n',
      ).join('')
      return '\\section{Part ' + n + '}\n\n' + body + '\\clearpage\n'
    }).join('')
  await writeFile(join(dir, 'data/chap01.tex'), chapter(1))
  await writeFile(join(dir, 'data/chap02.tex'), chapter(5))
  const main =
    '\\documentclass[UTF8,fontset=fandol]{ctexart}\n\\begin{document}\n\\input{data/chap01}\n\\input{data/chap02}\n\\end{document}\n'
  const version = await buildFixture(request, main)
  const map = page.waitForResponse(url + '/api/scroll-map/' + version)
  await page.goto(url)
  expect(Object.keys(await (await map).json())).toContain('data/chap02.tex')
  await expect(page.locator('.page-total')).toContainText('8')
  const pageNo = page.getByLabel('页码')
  const link = page.getByTitle('双向同步滚动', { exact: true })
  const editor = page.locator('.cm-scroller')
  const preview = page.locator('.stage')
  const scroll = async (el, distance) => {
    await el.hover()
    await page.mouse.wheel(0, distance)
  }
  const top = () => editor.evaluate((el) => el.scrollTop)
  await expect(pageNo).toHaveValue('1')
  await expect(link).toHaveAttribute('aria-pressed', 'true')
  await scroll(editor, 1850)
  await expect.poll(async () => Number(await pageNo.inputValue())).toBeGreaterThan(1)
  await pageNo.fill('7')
  await pageNo.press('Enter')
  await expect(page.getByRole('tab', { name: 'chap02.tex' })).toHaveAttribute('aria-selected', 'true')
  await expect.poll(top).toBeGreaterThan(1200)
  // A late layout pass from the editor must never move the PDF back.
  await page.waitForTimeout(550)
  await expect(pageNo).toHaveValue('7')
  await page.reload()
  await expect(pageNo).toHaveValue('7')
  await expect.poll(top).toBeGreaterThan(1200)
  const before = await top()
  const caret = page.locator('.status').getByText(/行 \d+，列 \d+/)
  const original = await caret.innerText()
  await scroll(preview, -900)
  await expect.poll(top).toBeLessThan(before - 300)
  await expect(caret).toHaveText(original)
  await expect(pageNo).toHaveValue('6')
  await link.click()
  await expect(link).toHaveAttribute('aria-pressed', 'false')
  const target = page.locator('.cm-line').filter({ hasText: 'Page 6 line 6 here.' })
  await target.click()
  await page.keyboard.press('End')
  await page.keyboard.press('Home')
  await expect(page.locator('.pdf-guide')).toHaveCSS('opacity', '1')
  const fixed = await top()
  await scroll(preview, -1600)
  await expect.poll(async () => Number(await pageNo.inputValue())).toBeLessThan(6)
  expect(await top()).toBe(fixed)
  await page.keyboard.insertText('新内容')
  await expect(pageNo).toHaveValue('6')
  await expect(page.locator('.build-status')).toContainText('待编译')
  await page.locator('.compile').click()
  await expect(page.locator('.build-status')).toContainText('编译成功')
  await expect(page.locator('[data-page="6"] .page-layer')).toContainText('新内容')
  await expect(pageNo).toHaveValue('6')
  expect(errors).toEqual([])
})

test('retry after a missing illustration arrives, keeping the previous PDF', async ({ page, request }) => {
  const good =
    '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nHello world.\n\\end{document}\n'
  const version = await buildFixture(request, good)
  await page.goto(url)
  const preview = page.locator('[data-page="1"] .page-layer')
  await expect(preview).toHaveAttribute('data-version', version)
  await writeFile(
    join(dir, 'main.tex'),
    good.replace('Hello world.', '\\includegraphics[width=2cm]{missing.pdf}'),
  )
  await expect(page.locator('.build-status')).toContainText('待编译')
  await page.locator('.compile').click()
  const alert = page.locator('.asset-notice')
  await expect(alert).toContainText('缺少插图 · missing.pdf')
  await expect(preview).toHaveAttribute('data-version', version)
  const pdf = await request.get(url + '/api/pdf/' + version)
  expect(pdf.ok()).toBeTruthy()
  await writeFile(join(dir, 'missing.pdf'), await pdf.body())
  await alert.getByText('重试').click()
  await expect(page.locator('.build-status')).toContainText('编译成功')
  await expect(preview).not.toHaveAttribute('data-version', version)
  await expect(alert).not.toBeVisible()
})

test('drag selections are visible over the active line and start at the PDF text margin', async ({
  page,
  request,
}) => {
  const paragraph = '这是跨行拖选的中文测试，可以复制并替换选中的文字。'.repeat(5)
  await writeFile(
    join(dir, 'data/chap01.tex'),
    '\\section{Selection}\n\n' + paragraph + '\n\nOrange pear apple.\n',
  )
  await buildFixture(
    request,
    '\\documentclass[UTF8,fontset=fandol]{ctexart}\n\\begin{document}\n\\input{data/chap01}\n\\end{document}\n',
  )
  await page.goto(url)
  const pdf = page.locator('[data-page="1"] .textLayer span').filter({ hasText: 'Orange' }).first()
  await expect(pdf).toBeVisible()
  // Measure the text, not the span's padding. The start of a PDF line may
  // have a different hit area from the text that is actually rendered.
  const at = (locator, offset) =>
    locator.evaluate((el, offset) => {
      const range = document.createRange()
      range.setStart(el.firstChild, offset)
      range.collapse(true)
      const { x, y, height } = range.getBoundingClientRect()
      return { x, y: y + height / 2 }
    }, offset)
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 10 })
    await page.mouse.up()
  }
  const selected = () => page.evaluate(() => window.getSelection().toString())
  const line = page.locator('.cm-line').filter({ hasText: '这是跨行' })
  const start = await at(line, 2),
    end = await at(line, 12),
    wrapped = await at(line, 67)
  expect(wrapped.y).toBeGreaterThan(start.y)
  await drag(start, end)
  await expect.poll(selected).toBe(paragraph.slice(2, 12))
  await expect(page.locator('.status')).toContainText('已选 10')
  // The DOM selection and its rectangle both exist even when an opaque
  // line background hides them. Check the composited pixels as well.
  const box = await page.locator('.cm-selectionBackground').first().boundingBox()
  const png = await page.screenshot({ clip: box })
  const visible = await page.evaluate(async (encoded) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + encoded)).blob())
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
    ctx.drawImage(image, 0, 0)
    const { data } = ctx.getImageData(0, 0, image.width, image.height)
    let tinted = 0
    for (let i = 0; i < data.length; i += 4) if (data[i + 2] - data[i] > 30 && data[i + 2] > 200) tinted++
    return tinted / (image.width * image.height)
  }, png.toString('base64'))
  expect(visible).toBeGreaterThan(0.4)

  await drag(wrapped, start)
  await expect.poll(selected).toBe(paragraph.slice(2, 67))
  // Exercise the editor's copy handler without overwriting the user's clipboard.
  const copied = await line.evaluate((el) => {
    const clipboardData = new DataTransfer()
    el.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }))
    return clipboardData.getData('text/plain')
  })
  expect(copied).toBe(paragraph.slice(2, 67))
  await page.keyboard.insertText('替换')
  await expect(page.locator('.cm-line').filter({ hasText: '这是替换' })).toHaveText(
    '这是替换' + paragraph.slice(67),
  )
  await page.getByTitle('撤销 (⌘ Z)').click()
  await expect(line).toHaveText(paragraph)

  const left = await at(pdf, 0),
    right = await at(pdf, 6)
  await drag({ ...left, x: left.x - 9 }, right)
  await expect.poll(selected).toBe('Orange')
})

test('revision mode tracks edits, comments from source and PDF, preserves selection and exports brief', async ({
  page,
  request,
}) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const chap = [
    '\\section{研究背景}',
    '',
    '本文提出了一种基于强化学习的控制方法。',
    '',
    '现有方法在复杂地形下稳定性有限。',
    '',
    'Orange pear apple.',
    '',
  ].join('\n')
  await writeFile(join(dir, 'data/chap01.tex'), chap)
  await buildFixture(
    request,
    '\\documentclass[UTF8,fontset=fandol]{ctexart}\n\\begin{document}\n\\input{data/chap01}\n\\end{document}\n',
  )

  await page.goto(url)
  const pdfSpan = page.locator('[data-page="1"] .textLayer span').filter({ hasText: 'Orange' }).first()
  await expect(pdfSpan).toBeVisible()

  // Turn on Revision Mode from the topbar.
  const toggle = page.locator('.rev-toggle')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.revision-bar')).toBeVisible()

  // Edit a Chinese line and verify inline diff widget & highlights appear immediately.
  const line = page.locator('.cm-line').filter({ hasText: '本文提出了一种' })
  await line.click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('并验证了仿真效果。')
  await expect(page.locator('.rev-widget')).toBeVisible()
  await expect(page.locator('.rev-widget .rev-old-body')).toContainText('本文提出了一种基于强化学习的控制方法。')
  await expect(page.locator('.rev-ins-mark')).toContainText('并验证了仿真效果。')
  await expect(page.locator('.rev-file-badge')).toHaveText('1')

  // Verify selection remains visible and copyable on a modified line!
  const at = (locator, offset) =>
    locator.evaluate((el, offset) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let remaining = offset
      let node
      while ((node = walker.nextNode())) {
        if (remaining <= node.textContent.length) {
          const range = document.createRange()
          range.setStart(node, remaining)
          range.collapse(true)
          const { x, y, height } = range.getBoundingClientRect()
          return { x, y: y + height / 2 }
        }
        remaining -= node.textContent.length
      }
      throw new Error('offset out of bounds')
    }, offset)
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
  }

  const targetLine = page.locator('.cm-line').filter({ hasText: '现有方法在复杂地形下' })
  const selFrom = await at(targetLine, 0)
  const selTo = await at(targetLine, 10)
  await drag(selFrom, selTo)
  const floatBtn = page.locator('.cm-host .rev-float-pill')
  await expect(floatBtn).toBeVisible()
  await floatBtn.click()

  // Type a location requirement and save via Cmd/Ctrl+Enter (must NOT trigger compile).
  const composer = page.locator('.revision-composer textarea')
  await expect(composer).toBeVisible()
  await composer.fill('这一句请补充两篇 2024 年最新参考文献支撑')
  await composer.press('ControlOrMeta+Enter')
  await expect(page.locator('.rev-comment-chip')).toContainText('这一句请补充两篇 2024 年最新参考文献支撑')

  // Attach a requirement directly to the modified hunk via its inline widget button.
  await page.locator('.rev-widget .rev-widget-btn').filter({ hasText: '+ 要求' }).click()
  await expect(composer).toBeVisible()
  await composer.fill('顺便检查后文，让结论部分和这里的仿真验证呼应')
  await page.locator('.revision-composer button[type="submit"]').click()
  await expect(page.locator('.rev-widget-note')).toContainText('顺便检查后文')
  // Inline revision widgets and long notes must never cause horizontal scroll overflow in line-wrapping mode.
  const overflow = await page.locator('.cm-scroller').evaluate((el) => ({
    scrollLeft: el.scrollLeft,
    extra: el.scrollWidth - el.clientWidth,
  }))
  expect(overflow.scrollLeft).toBe(0)
  expect(overflow.extra).toBeLessThanOrEqual(2)

  // Select text in the PDF and add a PDF-sourced requirement via SyncTeX.
  const pdfLeft = await at(pdfSpan, 0)
  const pdfRight = await at(pdfSpan, 6)
  await drag(pdfLeft, pdfRight)
  const pdfFloat = page.locator('.viewer .rev-float-pill')
  await expect(pdfFloat).toBeVisible()
  await pdfFloat.click()
  await expect(page.locator('.rev-composer-loc')).toContainText('PDF 第 1 页')
  await composer.fill('把英文示例改成中文实验结果描述')
  await page.locator('.revision-composer button[type="submit"]').click()
  await expect(page.locator('.rev-comment-chip').filter({ hasText: 'PDF 第 1 页' })).toBeVisible()

  // Wait for auto-save & revision sync, then reload and verify full persistence!
  await expect(page.locator('.rev-summary .rev-badge')).toHaveText('3')
  await page.waitForTimeout(900)
  await page.reload()
  await expect(page.locator('.rev-toggle')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.rev-summary .rev-badge')).toHaveText('3')
  await expect(page.locator('.rev-widget-note')).toContainText('顺便检查后文')

  // Open the Revision Review Dialog, add overall note, inspect Markdown prompt and copy.
  await page.locator('.rev-summary').click()
  const dialog = page.locator('dialog.revision')
  await expect(dialog).toBeVisible()
  await dialog.locator('.rev-overall textarea').fill('请按以上改动与批注完善第一章，保持学术规范。')
  const preview = dialog.locator('.rev-brief-preview')
  await expect(preview).toContainText('## 总体要求')
  await expect(preview).toContainText('请按以上改动与批注完善第一章')
  await expect(preview).toContainText('data/chap01.tex')
  await expect(preview).toContainText('章节：研究背景')
  await expect(preview).toContainText('+本文提出了一种基于强化学习的控制方法。并验证了仿真效果。')
  await expect(preview).toContainText('顺便检查后文，让结论部分和这里的仿真验证呼应')
  await expect(preview).toContainText('这一句请补充两篇 2024 年最新参考文献支撑')
  await expect(preview).toContainText('来自 PDF 第 1 页')
  await expect(preview).toContainText('把英文示例改成中文实验结果描述')

  await dialog.getByRole('button', { name: '复制给 Agent' }).click()
  await expect(page.locator('.toast')).toContainText('已复制修订清单')

  // Revert the modified hunk from inside the dialog and verify source returns to baseline!
  await dialog.locator('.rev-card-modify .rev-card-action.danger').click()
  await expect(dialog.locator('.rev-card-modify')).toHaveCount(0)
  await expect.poll(() => readFile(join(dir, 'data/chap01.tex'), 'utf8')).toBe(chap)

  // Clear all revision records (2-step confirmation).
  await dialog.getByRole('button', { name: '清空并开始新一轮' }).click()
  await dialog.getByRole('button', { name: '确认清空并重置基线' }).click()
  await expect(dialog.locator('.rev-empty')).toBeVisible()
  await expect(page.locator('.rev-summary .rev-badge')).toHaveCount(0)
  expect(errors).toEqual([])
})
