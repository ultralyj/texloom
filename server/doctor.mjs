import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildTexEnv, inspectToolchain, platformLabel } from './platform.mjs'
import { configuration } from './project.mjs'

const appDir = fileURLToPath(new URL('../', import.meta.url))
if (existsSync(join(appDir, '.env'))) process.loadEnvFile(join(appDir, '.env'))

const [major, minor] = process.versions.node.split('.').map(Number)
const nodeOk = major > 22 || (major === 22 && minor >= 13)

console.log(`TeXloom 环境诊断 (${platformLabel()} · ${process.arch})`)
console.log('─'.repeat(56))
console.log(`${nodeOk ? '✓' : '✗'} Node.js       v${process.versions.node} ${nodeOk ? '' : '(需要 >= 22.13.0)'}`)

const env = buildTexEnv([], process.env)
const tools = inspectToolchain(env)
let missingRequired = false

for (const t of tools) {
  const mark = t.ok ? '✓' : t.required ? '✗' : '!'
  if (!t.ok && t.required) missingRequired = true
  console.log(
    `${mark} ${t.name.padEnd(13)} ${t.ok ? t.path : `未找到 — ${t.role}`}`,
  )
}

console.log('─'.repeat(56))
try {
  const cfg = configuration(appDir)
  console.log(`✓ 当前项目目录  ${cfg.root}`)
  console.log(`✓ 主文件        ${cfg.main}`)
} catch (e) {
  console.log(`✗ 项目配置      ${e.message}`)
  missingRequired = true
}

console.log('─'.repeat(56))
if (!nodeOk || missingRequired) {
  console.log('存在缺失依赖，请参考 README.md 中的多平台安装教程完成配置。')
  if (process.platform === 'linux') {
    console.log('Ubuntu / Debian 快速安装：')
    console.log('  sudo apt update && sudo apt install -y texlive-xetex texlive-lang-chinese latexmk biber')
  } else if (process.platform === 'win32') {
    console.log('Windows 推荐安装 TeX Live（自带 XeLaTeX / latexmk / Biber / SyncTeX）：')
    console.log('  winget install --id TeXLive.TeXLive')
    console.log('若已安装但未识别，可在 .env 中设置 TEXLOOM_TEXBIN=C:\\texlive\\2025\\bin\\windows')
  } else if (process.platform === 'darwin') {
    console.log('macOS 推荐安装 MacTeX：')
    console.log('  brew install --cask mactex')
  }
  process.exit(1)
} else {
  console.log('全部必需环境已就绪，可运行 npm start 启动 TeXloom。')
}
