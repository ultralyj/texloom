import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { failure } from './project.mjs'
import { buildTexEnv, findExecutable, relProjectPath } from './platform.mjs'

const execute = promisify(execFile)
const number = (n, min = 0) => {
  const x = Number(n)
  if (!Number.isFinite(x) || x < min || x > 10000000) throw failure(400, '无效的位置')
  return x
}

export async function syncTeX(project, output, query, env = buildTexEnv()) {
  if (!output) throw failure(404, '请先编译项目')
  const forward = query.file !== undefined
  const args = forward
    ? [
        'view',
        '-i',
        number(query.line, 1) + ':' + number(query.column || 0) + ':' + project.file(query.file),
        '-o',
        output,
      ]
    : ['edit', '-o', [number(query.page, 1), number(query.x), number(query.y), output].join(':')]
  const bin = findExecutable('synctex', env) || 'synctex'
  const result = await execute(bin, args, {
    cwd: project.root,
    env,
    timeout: 5000,
    windowsHide: true,
  }).catch(() => null)
  const stdout = result?.stdout?.replace(/\r\n/g, '\n')
  const find = (field) => stdout?.match(new RegExp('^' + field + ':(.+)$', 'm'))?.[1]?.trim()
  if (forward && find('Page')) {
    return { page: +find('Page'), x: +find('h'), y: +find('v') - +find('H'), w: +find('W'), h: +find('H') }
  }
  if (!forward && find('Input') && find('Line')) {
    const file = relProjectPath(project.root, resolve(project.root, find('Input')))
    if (file) {
      try {
        project.file(file)
        return { file, line: +find('Line'), column: Math.max(1, +find('Column') || 1) }
      } catch {
        /* Only allow opening editable files from this project. */
      }
    }
  }
  throw failure(404, '此处没有对应的排版位置，请尝试正文段落或重新编译')
}
