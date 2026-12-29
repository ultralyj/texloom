import { spawn } from 'node:child_process'
import { accessSync, chmodSync, constants, existsSync, readdirSync } from 'node:fs'
import { rm, symlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join, relative, resolve, win32 } from 'node:path'

export const toPosix = (p) => String(p).replace(/\\/g, '/')

export function relProjectPath(root, target) {
  const rel = relative(root, target)
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || win32.isAbsolute(rel)) return null
  return toPosix(rel)
}

export function isInsideRoot(root, target) {
  const rel = relative(root, target)
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel) && !win32.isAbsolute(rel)
}

export function pathKeyFor(env = process.env) {
  return Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH'
}

export function prependPath(entries, env = process.env, platform = process.platform) {
  const sep = platform === 'win32' ? ';' : ':'
  const key = pathKeyFor(env)
  const existing = (env[key] || '').split(sep).filter(Boolean)
  const seen = new Set()
  const out = []
  for (const item of [...entries, ...existing]) {
    if (!item) continue
    const norm = platform === 'win32' ? item.toLowerCase() : item
    if (seen.has(norm)) continue
    seen.add(norm)
    out.push(item)
  }
  return { ...env, [key]: out.join(sep) }
}

function sortedSubdirs(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  } catch {
    return []
  }
}

export function discoverTexBins(platform = process.platform, env = process.env, exists = existsSync) {
  const candidates = []
  if (env.TEXLOOM_TEXBIN) candidates.push(env.TEXLOOM_TEXBIN)

  if (platform === 'darwin') {
    candidates.push('/Library/TeX/texbin', '/opt/homebrew/bin', '/usr/local/bin')
  } else if (platform === 'linux') {
    for (const base of ['/usr/local/texlive', join(homedir(), 'texlive')]) {
      for (const year of sortedSubdirs(base)) {
        const binRoot = join(base, year, 'bin')
        for (const arch of sortedSubdirs(binRoot)) {
          candidates.push(join(binRoot, arch))
        }
      }
    }
    candidates.push(join(homedir(), '.local/bin'), '/usr/local/bin', '/usr/bin')
  } else if (platform === 'win32') {
    const drive = env.SYSTEMDRIVE || 'C:'
    const tlBase = drive + '\\texlive'
    for (const year of sortedSubdirs(tlBase)) {
      candidates.push(tlBase + '\\' + year + '\\bin\\windows')
      candidates.push(tlBase + '\\' + year + '\\bin\\win32')
    }
    if (env.LOCALAPPDATA) {
      candidates.push(env.LOCALAPPDATA + '\\Programs\\MiKTeX\\miktex\\bin\\x64')
      candidates.push(env.LOCALAPPDATA + '\\Programs\\MiKTeX\\miktex\\bin')
    }
    if (env.ProgramFiles) {
      candidates.push(env.ProgramFiles + '\\MiKTeX\\miktex\\bin\\x64')
      candidates.push(env.ProgramFiles + '\\MiKTeX 2.9\\miktex\\bin\\x64')
    }
    candidates.push(drive + '\\Strawberry\\perl\\bin')
  }

  return candidates.filter((dir) => dir && exists(dir))
}

export function buildTexEnv(extraBins = [], env = process.env, platform = process.platform) {
  const discovered = discoverTexBins(platform, env)
  return {
    ...prependPath([...extraBins, ...discovered], env, platform),
    max_print_line: '2000',
  }
}

export function findExecutable(name, env = process.env, platform = process.platform) {
  const sep = platform === 'win32' ? ';' : delimiter
  const key = pathKeyFor(env)
  const dirs = (env[key] || '').split(sep).filter(Boolean)
  const exts =
    platform === 'win32'
      ? (env.PATHEXT || '.EXE;.CMD;.BAT;.COM')
          .split(';')
          .filter(Boolean)
          .map((e) => e.toLowerCase())
      : ['']

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, name + ext)
      if (!existsSync(candidate)) continue
      if (platform === 'win32') return candidate
      try {
        accessSync(candidate, constants.X_OK)
        return candidate
      } catch {
        /* Not executable */
      }
    }
  }
  return null
}

export function inspectToolchain(env = process.env, platform = process.platform) {
  const tools = [
    { name: 'xelatex', required: true, role: 'XeLaTeX 排版引擎（支持 Unicode / 中文字体）' },
    { name: 'latexmk', required: true, role: '多轮自动构建与依赖管理' },
    { name: 'xdvipdfmx', required: true, role: 'XDV 转 PDF（支持单页极速预览）' },
    { name: 'synctex', required: true, role: '源码与 PDF 双向定位' },
    { name: 'biber', required: false, role: 'biblatex 参考文献处理（可选）' },
  ]
  return tools.map((tool) => {
    const path = findExecutable(tool.name, env, platform)
    return { ...tool, ok: Boolean(path), path }
  })
}

export async function prepareBiberShim(binDir, env = process.env, platform = process.platform, arch = process.arch) {
  const defaultAppleBiber =
    platform === 'darwin' && arch === 'arm64' ? join(homedir(), '.local/libexec/tex/biber-arm64') : ''
  const target = env.TEXLOOM_BIBER || defaultAppleBiber
  await rm(join(binDir, 'biber'), { force: true })
  await rm(join(binDir, 'biber.cmd'), { force: true })
  if (!target || !existsSync(target)) return
  const abs = resolve(target)
  if (platform === 'win32') {
    await writeFile(join(binDir, 'biber.cmd'), `@echo off\r\n"${abs}" %*\r\n`, 'utf8')
  } else {
    try {
      await symlink(abs, join(binDir, 'biber'))
    } catch {
      const shim = join(binDir, 'biber')
      await writeFile(shim, `#!/bin/sh\nexec "${abs.replace(/"/g, '\\"')}" "$@"\n`, 'utf8')
      chmodSync(shim, 0o755)
    }
  }
}

export function killProcessTree(child, platform = process.platform) {
  if (!child?.pid) return
  if (platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      })
      killer.on('error', () => {
        try {
          child.kill('SIGTERM')
        } catch {}
      })
      killer.unref()
    } catch {
      try {
        child.kill()
      } catch {}
    }
    return
  }
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    try {
      child.kill('SIGTERM')
    } catch {}
  }
}

export function openBrowser(url, platform = process.platform) {
  try {
    let child
    if (platform === 'darwin') {
      child = spawn('/usr/bin/open', [url], { stdio: 'ignore', detached: true })
    } else if (platform === 'win32') {
      child = spawn('cmd', ['/c', 'start', '', url], {
        stdio: 'ignore',
        detached: true,
        windowsHide: true,
      })
    } else {
      child = spawn('xdg-open', [url], { stdio: 'ignore', detached: true })
    }
    child.on('error', () => {})
    child.unref()
  } catch {
    /* Headless environments may not have a browser opener. */
  }
}

export function platformLabel(platform = process.platform) {
  if (platform === 'darwin') return 'macOS'
  if (platform === 'win32') return 'Windows'
  if (platform === 'linux') return 'Linux'
  return platform
}
