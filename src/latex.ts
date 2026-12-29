import { EditorState, Compartment, type Extension } from '@codemirror/state'
import {
  EditorView,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  drawSelection,
  highlightSpecialChars,
  dropCursor,
  rectangularSelection,
} from '@codemirror/view'
import {
  foldGutter,
  foldKeymap,
  foldService,
  bracketMatching,
  HighlightStyle,
  StreamLanguage,
  syntaxHighlighting,
  indentOnInput,
} from '@codemirror/language'
import { history, historyKeymap, defaultKeymap, indentWithTab } from '@codemirror/commands'
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  snippetCompletion,
  completionKeymap,
  type CompletionContext,
  type Completion,
} from '@codemirror/autocomplete'
import { tags } from '@lezer/highlight'
import { revisionMarks } from './revision-deco'
import type { Workspace, Buffer } from './workspace'

type Tokens = { arg: string; depth: number; math: string; expecting: string }
const args = new Map<string, string>([
  ['chapter', 'heading'],
  ['section', 'heading'],
  ['subsection', 'heading'],
  ['subsubsection', 'heading'],
  ['paragraph', 'heading'],
  ['title', 'heading'],
  ['begin', 'typeName'],
  ['end', 'typeName'],
  ['input', 'string'],
  ['include', 'string'],
  ['includegraphics', 'string'],
  ['label', 'atom'],
  ['ref', 'atom'],
  ['eqref', 'atom'],
  ['cite', 'atom'],
  ['inlinecite', 'atom'],
  ['autoref', 'atom'],
  ['addbibresource', 'string'],
])
const language = StreamLanguage.define<Tokens>({
  name: 'latex',
  startState: () => ({ arg: '', depth: 0, math: '', expecting: '' }),
  languageData: { commentTokens: { line: '%' }, closeBrackets: { brackets: ['(', '[', '{'] } },
  token(stream, state) {
    if (stream.eatSpace()) return null
    if (stream.sol() && stream.match(/^@\w+/)) return 'keyword'
    if (stream.eat('%')) {
      stream.skipToEnd()
      return 'comment'
    }
    if (stream.eat('\\')) {
      if (stream.eat(/[([]/)) {
        state.math = 'slash'
        return 'keyword'
      }
      if (stream.eat(/[)\]]/)) {
        state.math = ''
        return 'keyword'
      }
      if (!stream.eatWhile(/[a-zA-Z@]/)) {
        stream.next()
        return 'escape'
      }
      const command = stream.current().slice(1)
      stream.eat('*')
      if (!state.depth) state.expecting = args.get(command) ?? (/cite$/.test(command) ? 'atom' : '')
      if (command === 'includegraphics' && stream.peek() === '[') state.expecting = ''
      return 'keyword'
    }
    if (stream.match(/^\$\$?/)) {
      state.math = state.math === stream.current() ? '' : stream.current()
      return 'operator'
    }
    if (stream.eat('{')) {
      if (state.depth++ === 0) state.arg = state.expecting
      state.expecting = ''
      return 'brace'
    }
    if (stream.eat('}')) {
      state.depth = Math.max(0, state.depth - 1)
      if (!state.depth) state.arg = ''
      return 'brace'
    }
    if (stream.eat(/[\[\]]/)) return 'squareBracket'
    if (stream.match(/^\d+(?:\.\d+)?/) && !state.arg) return 'number'
    if (stream.eat(/[_^&=~]/)) return 'operator'
    stream.next()
    stream.eatWhile(/[^\\%{}$\[\]_&^=~\s]/)
    return state.arg || (state.math ? 'variableName' : null)
  },
})
const colors = HighlightStyle.define([
  { tag: tags.keyword, color: '#7540c7', fontWeight: '550' },
  { tag: tags.comment, color: '#45866b', fontStyle: 'italic' },
  { tag: tags.heading, color: '#194ba2', fontWeight: '600' },
  { tag: tags.typeName, color: '#b65a22' },
  { tag: tags.atom, color: '#087e7e' },
  { tag: tags.string, color: '#1966b8' },
  { tag: [tags.brace, tags.squareBracket], color: '#7f59b5' },
  { tag: [tags.number, tags.escape], color: '#be501f' },
  { tag: [tags.operator, tags.variableName], color: '#b32d62' },
])
const heading = /^\s*\\(chapter|section|subsection|subsubsection|paragraph)\*?(?:\[[^\]]*\])?\{(.+)\}/
const levels = ['chapter', 'section', 'subsection', 'subsubsection', 'paragraph']
export function outline(text: string) {
  const items: { line: number; level: number; title: string; input?: string }[] = []
  text.split('\n').forEach((s, i) => {
    const hit = s.match(heading)
    const input = s.match(/^\s*\\(?:input|include|tongjiinputfile|wyqyinputfile)(?:\[[^\]]*\])?\{([^}]+)\}/)
    if (hit)
      items.push({
        line: i + 1,
        level: levels.indexOf(hit[1]),
        title: hit[2].replace(/\\label\{.*$/, '').replace(/}$/, ''),
      })
    else if (input)
      items.push({ line: i + 1, level: 0, title: input[1], input: input[1].replace(/(\.tex)?$/, '.tex') })
  })
  return items
}
const folds = foldService.of((state, pos, end) => {
  const line = state.doc.lineAt(pos)
  const section = line.text.match(heading)
  const begin = line.text.match(/^\s*\\begin\{([^}]+)\}/)
  if (!section && !begin) return null
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    const next = state.doc.line(n)
    const match = section && next.text.match(heading)
    if (
      (begin && next.text.trimStart().startsWith('\\end{' + begin[1] + '}')) ||
      (match && section && levels.indexOf(match[1]) <= levels.indexOf(section[1]))
    ) {
      return next.from - 1 > end ? { from: end, to: next.from - 1 } : null
    }
  }
  return section && state.doc.length > end ? { from: end, to: state.doc.length } : null
})

const snippets = [
  ['begin', 'begin{#{环境}}\n\t#{内容}\n\\end{#{环境}}', '环境'],
  ['equation', 'begin{equation}\n\t#{公式}\n\\end{equation}', '独立公式'],
  [
    'figure',
    'begin{figure}[htbp]\n\t\\centering\n\t\\includegraphics[width=0.9\\linewidth]{#{图片}}\n\t\\caption{#{标题}}\n\t\\label{fig:#{标签}}\n\\end{figure}',
    '插图',
  ],
  ['itemize', 'begin{itemize}\n\t\\item #{条目}\n\\end{itemize}', '列表'],
  ['frac', 'frac{#{分子}}{#{分母}}', '分式'],
].map(([label, template, detail]) => snippetCompletion(template, { label, detail, type: 'function' }))
const commands = [
  'chapter',
  'section',
  'subsection',
  'subsubsection',
  'label',
  'ref',
  'eqref',
  'autoref',
  'cite',
  'inlinecite',
  'textbf',
  'textit',
  'emph',
  'texttt',
  'footnote',
  'url',
  'caption',
  'input',
  'include',
  'includegraphics',
  'bibliography',
  'usepackage',
  'documentclass',
  'end',
  'sqrt',
  'mathbf',
  'mathrm',
  'mathcal',
  'text',
  'overline',
  'underline',
].map((cmd) => snippetCompletion(cmd + '{#{}}', { label: cmd, type: 'keyword' }))
const simple = [
  'centering',
  'item',
  'hline',
  'noindent',
  'newline',
  'newpage',
  'clearpage',
  'alpha',
  'beta',
  'gamma',
  'theta',
  'lambda',
  'pi',
  'Delta',
  'times',
  'sum',
  'int',
  'infty',
  'rightarrow',
  'leq',
  'geq',
  'left',
  'right',
  'cdot',
  'ldots',
].map((label) => ({ label, type: 'keyword' }))
function complete(ws: Workspace, context: CompletionContext) {
  const before = context.matchBefore(
    /\\(?:\w*cite|(?:auto|eq|page)?ref|includegraphics|input|include|begin|end)(?:\[[^\]]*\])?\{[^}]*$/,
  )
  if (before) {
    const input = before.text.split(/[{,]/).pop()!.trimStart()
    let values: string[]
    if (before.text.startsWith('\\begin') || before.text.startsWith('\\end')) {
      values = [
        'equation',
        'align',
        'aligned',
        'figure',
        'table',
        'tabular',
        'enumerate',
        'itemize',
        'center',
        'document',
        'abstract',
        'matrix',
        'cases',
      ]
    } else if (/^\\\w*cite/.test(before.text)) values = ws.index.citations
    else if (before.text.startsWith('\\includegraphics'))
      values = ws.index.files.filter((x) => x.asset).map((f) => f.path.replace(/^figures\//, ''))
    else if (/^\\(?:input|include)/.test(before.text))
      values = ws.index.files.filter((x) => x.path.endsWith('.tex')).map((f) => f.path.slice(0, -4))
    else values = ws.index.labels
    return {
      from: context.pos - input.length,
      options: values.map((label) => ({ label, type: 'variable' })),
      validFor: /^[^\s{},]*$/,
    }
  }
  const cmd = context.matchBefore(/\\[a-zA-Z]*$/)
  if (!cmd) return null
  const options: Completion[] = [...commands, ...snippets, ...simple]
  return { from: cmd.from + 1, options, validFor: /^[a-zA-Z]*$/ }
}

const phrases = EditorState.phrases.of({
  Find: '查找',
  Replace: '替换',
  next: '下一个',
  previous: '上一个',
  all: '全部选中',
  'match case': '区分大小写',
  regexp: '正则',
  'by word': '全词',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭',
  'Go to line': '跳转到行',
  go: '确定',
})
export const appearance = new Compartment()
export const problems = new Compartment()
export const appearanceFor = (ws: Workspace) => [
  ws.prefs.wrap ? EditorView.lineWrapping : [],
  ws.prefs.showLines
    ? [lineNumbers(), highlightActiveLineGutter(), foldGutter({ openText: '⌄', closedText: '›' })]
    : [],
]
export function makeState(ws: Workspace, buf: Buffer) {
  const extensions: Extension[] = [
    language,
    syntaxHighlighting(colors),
    folds,
    phrases,
    appearance.of(appearanceFor(ws)),
    problems.of([]),
    revisionMarks.of([]),
    history(),
    drawSelection(),
    dropCursor(),
    highlightActiveLine(),
    highlightSpecialChars(),
    rectangularSelection(),
    bracketMatching(),
    indentOnInput(),
    closeBrackets(),
    highlightSelectionMatches(),
    search({ top: true }),
    EditorState.tabSize.of(2),
    EditorState.allowMultipleSelections.of(true),
    autocompletion({
      override: [(ctx) => complete(ws, ctx)],
      activateOnTypingDelay: 120,
      maxRenderedOptions: 50,
    }),
    keymap.of([
      ...closeBracketsKeymap,
      ...completionKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...searchKeymap,
      ...foldKeymap,
      indentWithTab,
    ]),
    EditorView.contentAttributes.of({ 'aria-label': 'LaTeX 源码', spellcheck: 'false', autocapitalize: 'off' }),
    EditorView.domEventObservers({
      compositionstart() {
        clearTimeout(buf.timer)
        buf.composing = true
      },
      compositionend() {
        buf.composing = false
        ws.edit(buf, buf.text)
        ws.sync.caret()
      },
    }),
    EditorView.updateListener.of((update) => {
      if (!update.selectionSet && !update.docChanged) return
      const selection = update.state.selection.main
      const line = update.state.doc.lineAt(selection.head)
      buf.line = line.number
      buf.column = selection.head - line.from + 1
      buf.selected = selection.to - selection.from
      ws.sync.editorUpdate(buf, update)
      if (update.docChanged) {
        ws.rev.onEditorDocChanged(buf, update)
        ws.edit(buf, update.state.doc.toString())
      } else ws.redraw()
    }),
    EditorView.domEventHandlers({
      click(event, view) {
        if (event.metaKey || event.ctrlKey) {
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
          if (pos !== null) {
            view.dispatch({ selection: { anchor: pos } })
            ws.forward()
            return true
          }
        }
      },
    }),
  ]
  const state = EditorState.create({ doc: buf.text, extensions })
  const line = state.doc.line(Math.min(state.doc.lines, buf.line))
  return state.update({ selection: { anchor: Math.min(line.to, line.from + buf.column - 1) } }).state
}
export function insert(ws: Workspace, prefix: string, suffix = '', fallback = '') {
  const view = ws.view
  if (!view) return
  const { from, to } = view.state.selection.main
  const center = view.state.sliceDoc(from, to) || fallback
  view.dispatch({
    changes: { from, to, insert: prefix + center + suffix },
    selection: { anchor: from + prefix.length, head: from + prefix.length + center.length },
    scrollIntoView: true,
    userEvent: 'input',
  })
  view.focus()
}
