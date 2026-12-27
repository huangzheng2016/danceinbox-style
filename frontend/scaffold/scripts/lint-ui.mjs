// Static UI, accessibility, token, and copy gate that catches what tsc and ESLint miss:
// - WCAG AA (>= 4.5:1 text/accent/status-text, >= 3:1 focus) parsed directly from tokens.css (light & dark)
// - CSS var(--*) existence against tokens.css + local definitions
// - <Icon name="..."> existence against base/icons.ts
// - Zero native <select>, native title=, raw hex/rgba/z-index in pages, !important, bare 100vh outside shell
// - Zero console.log, window.alert/confirm/prompt, @ts-ignore/@ts-expect-error, debugger, .skip/.only tests
// - Explicit type= on <button>, role="alert" on .op-err, IME guard on input/textarea @keydown.enter,
//   no clickable <div @click> in pages (use <button> or <a>; @click.self / @click.stop wrappers allowed)
// - Undefined classes, mixed .btn-sm/full toolbar rows, copy punctuation/polite-filler/exclamation/translation-tail rules,
//   restyled shared classes, direct MAP[x]?.text, local label copies, formatting outside format.ts/time.ts.
// A line containing `lint-ui-ignore` is skipped.
//
//   node scripts/lint-ui.mjs                     (part of `pnpm check`)
//   node scripts/lint-ui.mjs --tokens <path>     (verify WCAG contrast on a standalone tokens.css)
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const args = process.argv.slice(2)
const tokensFlagIdx = args.indexOf('--tokens')
const standaloneTokensPath = tokensFlagIdx >= 0 ? resolve(args[tokensFlagIdx + 1] ?? '') : null

const ROOT = new URL('..', import.meta.url).pathname
const SRC = join(ROOT, 'src')

function walk(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  )
}

const problems = []
const report = (file, line, msg) => problems.push(`${relative(ROOT, file)}:${line}  ${msg}`)
const lineAt = (text, index) => text.slice(0, index).split('\n').length
const ignored = (text, index) => (text.split('\n')[lineAt(text, index) - 1] ?? '').includes('lint-ui-ignore')

// ---------- WCAG AA contrast & token checks ----------

function parseTokens(block) {
  return Object.fromEntries([...block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
}

function resolveToken(map, value, depth = 0) {
  if (!value || depth > 8) return value
  const m = /^var\(--([\w-]+)(?:,\s*([^)]+))?\)$/.exec(value.trim())
  if (!m) return value.trim()
  const next = map[m[1]] ?? m[2]
  return next ? resolveToken(map, next, depth + 1) : value
}

function parseColor(value) {
  if (Array.isArray(value)) return value
  if (!value) return null
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())
  if (hex) {
    const raw = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1]
    return [0, 2, 4].map((i) => Number.parseInt(raw.slice(i, i + 2), 16) / 255).concat(1)
  }
  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(value.trim())
  return rgba
    ? [Number(rgba[1]) / 255, Number(rgba[2]) / 255, Number(rgba[3]) / 255, rgba[4] === undefined ? 1 : Number(rgba[4])]
    : null
}

function composite(fg, bg) {
  const front = parseColor(fg)
  const back = parseColor(bg)
  if (!front || !back) return null
  return front
    .slice(0, 3)
    .map((channel, i) => channel * front[3] + back[i] * (1 - front[3]))
    .concat(1)
}

function luminance(rgba) {
  return rgba
    .slice(0, 3)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0)
}

function contrastOn(foreground, background) {
  const back = parseColor(background)
  const front = parseColor(foreground)
  if (!front || !back) return 0
  const effectiveFront = front[3] < 1 ? composite(front, back) : front
  if (!effectiveFront) return 0
  const values = [luminance(effectiveFront), luminance(back)].sort((a, b) => b - a)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

function checkTokensContrast(tokensFile) {
  const css = readFileSync(tokensFile, 'utf8')
  const rootBlock = /:root\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? ''
  const darkBlock = /:root\.dark\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? ''
  const rootMap = parseTokens(rootBlock)
  const darkMap = parseTokens(darkBlock)

  if (!rootMap.skeleton || !darkMap.skeleton) {
    report(tokensFile, 1, 'light and dark themes must define --skeleton')
  }

  for (const [theme, rawMap] of [
    ['light', rootMap],
    ['dark', { ...rootMap, ...darkMap }],
  ]) {
    const get = (k) => resolveToken(rawMap, rawMap[k])
    const surfaceKeys = [
      'bg',
      'aside-bg',
      'header-bg',
      'surface',
      'surface-muted',
      'surface-hover',
      'surface-raised',
      'input-bg',
    ].filter((k) => Boolean(get(k)))

    for (const fg of ['text', 'text-secondary', 'text-muted', 'accent-text']) {
      const fgVal = get(fg)
      if (!fgVal) {
        report(tokensFile, 1, `${theme} missing --${fg}`)
        continue
      }
      for (const bgKey of surfaceKeys) {
        const ratio = contrastOn(fgVal, get(bgKey))
        if (ratio < 4.5) {
          report(
            tokensFile,
            1,
            `${theme} --${fg} (${fgVal}) on --${bgKey} (${get(bgKey)}) is ${ratio.toFixed(2)}:1 (< 4.5:1)`,
          )
        }
      }
    }

    for (const [fg, bg] of [
      ['on-accent', 'accent'],
      ['on-danger', 'danger'],
    ]) {
      const ratio = contrastOn(get(fg), get(bg))
      if (ratio < 4.5) {
        report(tokensFile, 1, `${theme} --${fg} on --${bg} is ${ratio.toFixed(2)}:1 (< 4.5:1)`)
      }
    }

    for (const tone of ['success', 'warning', 'danger', 'info']) {
      const fgKey = rawMap[`${tone}-text`] ? `${tone}-text` : tone
      const fgVal = get(fgKey)
      for (const baseKey of ['surface-raised', 'surface'].filter((k) => Boolean(get(k)))) {
        const soft = composite(get(`${tone}-soft`), get(baseKey))
        const ratio = soft ? contrastOn(fgVal, soft) : 0
        if (ratio < 4.5) {
          report(
            tokensFile,
            1,
            `${theme} --${fgKey} (${fgVal}) on --${tone}-soft/${baseKey} is ${ratio.toFixed(2)}:1 (< 4.5:1)`,
          )
        }
      }
    }

    if (get('focus')) {
      for (const bgKey of surfaceKeys) {
        const ratio = contrastOn(get('focus'), get(bgKey))
        if (ratio < 3) {
          report(tokensFile, 1, `${theme} --focus (${get('focus')}) on --${bgKey} is ${ratio.toFixed(2)}:1 (< 3:1)`)
        }
      }
    } else {
      report(tokensFile, 1, `${theme} missing --focus`)
    }
  }

  return new Set([...Object.keys(rootMap), ...Object.keys(darkMap)])
}

if (standaloneTokensPath) {
  checkTokensContrast(standaloneTokensPath)
  if (problems.length) {
    console.error(problems.join('\n'))
    console.error(`\nlint-ui: ${problems.length} problem(s)`)
    process.exit(1)
  }
  console.log('lint-ui (tokens): ok')
  process.exit(0)
}

const files = walk(SRC)
const vueFiles = files.filter((f) => f.endsWith('.vue'))
const cssFiles = files.filter((f) => f.endsWith('.css'))
const prodCodeFiles = files.filter(
  (f) =>
    /\.(ts|vue)$/.test(f) &&
    !f.endsWith('.test.ts') &&
    !f.endsWith('.spec.ts') &&
    !relative(SRC, f).startsWith('test/'),
)

const isProject = (f) => {
  const r = relative(SRC, f)
  return !r.startsWith('base/') && !r.startsWith('styles/') && !r.startsWith('test/')
}

// ---------- defined classes & CSS custom properties ----------

const defined = new Set()
const definedVars = new Set()

const addSelectorsAndVars = (css) => {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of clean.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) defined.add(m[1])
  for (const m of clean.matchAll(/--([\w-]+)\s*:/g)) definedVars.add(m[1])
}
for (const f of cssFiles) addSelectorsAndVars(readFileSync(f, 'utf8'))
for (const f of files.filter((p) => /\.(ts|vue)$/.test(p))) {
  const text = readFileSync(f, 'utf8')
  if (f.endsWith('.vue')) {
    for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) addSelectorsAndVars(m[1])
  }
  for (const m of text.matchAll(/['"](--[\w-]+)['"]\s*:/g)) definedVars.add(m[1].slice(2))
  for (const m of text.matchAll(/setProperty\(\s*['"](--[\w-]+)['"]/g)) definedVars.add(m[1].slice(2))
}

const tokensFile = join(SRC, 'styles', 'tokens.css')
if (files.includes(tokensFile)) {
  for (const k of checkTokensContrast(tokensFile)) definedVars.add(k)
}

// ---------- icons registry (base/icons.ts) ----------

const iconsFile = join(SRC, 'base', 'icons.ts')
const knownIcons = new Set()
if (files.includes(iconsFile)) {
  const iconsText = readFileSync(iconsFile, 'utf8')
  const block =
    /export const ICON_PATHS\s*=\s*\{([\s\S]*?)\}\s*(?:satisfies|as\s+const|;|\nexport)/.exec(iconsText)?.[1] ?? ''
  for (const m of block.matchAll(/^\s*'?([\w-]+)'?\s*:/gm)) knownIcons.add(m[1])
}

// ---------- template & copy checks ----------

const CJK = '\\u4e00-\\u9fff'
const WHITELIST_PAREN_RE =
  /^(MiB|KiB|GB|MB|KB|ms|ID|URL|IP|UTC\+8|JSON|CSV|ZIP|CLI|API|HTTP|HTTPS|TCP|DNS|SSH|TLS|K8s|CPU|RAM|GPU|SHA256|Agent|Webhook|Cron|S3)$/

function usedClasses(line) {
  const out = []
  for (const m of line.matchAll(/(?<![:\w-])class="([^"]*)"/g)) out.push(...m[1].split(/\s+/))
  for (const m of line.matchAll(/:class="([^"]*)"/g)) {
    const expr = m[1].replace(/`[^`]*`/g, '').replace(/[=!]==?\s*'[^']*'/g, '')
    for (const s of expr.matchAll(/'([^'$]*)'/g)) out.push(...s[1].split(/\s+/))
    for (const k of expr.matchAll(/[{,]\s*([a-zA-Z][\w-]*)\s*:/g)) out.push(k[1])
  }
  return out.filter(Boolean)
}

const RULES = [
  [/\{\{[^}]*JSON\.stringify/, 'JSON.stringify in a template: show structured data with CodeBlock or JsonViewer'],
  [
    /\}\}\s*(ms|%|[KMGT]?B)(?![\w])/,
    'unit after an interpolation renders "— ms" when empty: use fmtMs / fmtRatio / fmtBytes',
  ],
  [new RegExp(`[${CJK}][:(]|[:(][${CJK}]`), 'half-width ":" or "(" in Chinese text: use "：" and "（）"'],
  [new RegExp(`\\}\\}[${CJK}]`), 'interpolation glued to the Chinese word after it ("{{ name }}保存于"): add a space'],
]

const ZH_EN_TAIL_RE = new RegExp(`[${CJK}]\\s*[（(]\\s*([A-Za-z][\\w .:/+-]*)[）)]`, 'g')
const POLITE_COPY_RE = /您好|温馨提示|请您|哦～|啦！/
const EXCLAMATION_COPY_RE = new RegExp(`！|[${CJK}]!`)

function checkZhEnTail(file, lineNo, text) {
  for (const m of text.matchAll(ZH_EN_TAIL_RE)) {
    if (!WHITELIST_PAREN_RE.test(m[1].trim())) {
      report(file, lineNo, `English translation tail "${m[0]}": keep concise Chinese copy only`)
    }
  }
}

function checkCopyTone(file, lineNo, text) {
  const polite = POLITE_COPY_RE.exec(text)
  if (polite) {
    report(file, lineNo, `polite filler "${polite[0]}" in UI copy: state facts concisely without filler`)
  }
  if (EXCLAMATION_COPY_RE.test(text)) {
    report(file, lineNo, 'exclamation mark in Chinese UI copy: use plain statements without "！" / "!"')
  }
}

const TAG_RULES = [
  [(name) => name === 'select', 'native <select>: use Select (same list, hover and keyboard as the rest of the app)'],
  [
    (name, attrs) => /^[a-z]/.test(name) && /(^|\s)(:|v-bind:)?title=/.test(attrs),
    'title on an element: use v-tip (title is slow, unstyled, and never shows on a disabled button)',
  ],
  [
    (name, attrs) => name === 'button' && !/(^|\s)(:|v-bind:)?type=/.test(attrs),
    '<button> missing explicit type="button" or type="submit" attribute',
  ],
  [
    (name, attrs) => (name === 'input' || name === 'textarea') && /@keydown\.enter\b/.test(attrs),
    'bare @keydown.enter on input/textarea: handle Enter in @keydown with isComposingEvent (base/keyboard.ts)',
  ],
  [
    (_name, attrs) => /\bclass="[^"]*\bop-err\b/.test(attrs) && !/(^|\s)(:|v-bind:)?role="alert"/.test(attrs),
    '.op-err element missing role="alert"',
  ],
]

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

// Flags a .toolbar row that mixes .btn-sm and full-height direct button/link controls.
function checkToolbarHeights(file, body, offset) {
  const clean = body.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '))
  const lines = clean.split('\n')
  const stack = []
  for (const m of clean.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const [, closing, tag, rawAttrs] = m
    const selfClose = /\/\s*$/.test(rawAttrs)
    const attrs = selfClose ? rawAttrs.replace(/\/\s*$/, '') : rawAttrs
    const lineNo = clean.slice(0, m.index).split('\n').length
    const isVoid = selfClose || VOID_TAGS.has(tag.toLowerCase())
    if (closing) {
      if (stack.length) {
        const top = stack[stack.length - 1]
        top.depth--
        if (top.depth === 0) {
          stack.pop()
          if (top.hasSm && top.hasFull && !top.ignored)
            report(file, offset + top.line, 'mixed .btn-sm and full-height buttons in the same .toolbar row')
        }
      }
      continue
    }
    const classes = usedClasses(attrs)
    const ignoredLine = (lines[lineNo - 1] ?? '').includes('lint-ui-ignore')
    if (stack.length && stack[stack.length - 1].depth === 1 && !ignoredLine) {
      const isBtn = tag === 'button' || ((tag === 'a' || tag === 'RouterLink') && classes.includes('btn'))
      if (isBtn) {
        if (classes.includes('btn-sm')) stack[stack.length - 1].hasSm = true
        else stack[stack.length - 1].hasFull = true
      }
    }
    if (!isVoid) {
      if (classes.includes('toolbar')) {
        stack.push({ depth: 1, line: lineNo, hasSm: false, hasFull: false, ignored: ignoredLine })
      } else if (stack.length) {
        stack[stack.length - 1].depth++
      }
    }
  }
}

for (const f of vueFiles) {
  const text = readFileSync(f, 'utf8')
  const projectFile = isProject(f)
  const tpl = /<template>([\s\S]*)<\/template>/.exec(text)
  const offset = tpl ? text.slice(0, tpl.index).split('\n').length - 1 : 0
  const body = tpl?.[1] ?? ''
  const bodyLines = body.split('\n')
  const cleanBodyLines = body.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' ')).split('\n')

  for (const m of body.matchAll(/<([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const line = body.slice(0, m.index).split('\n').length
    if ((bodyLines[line - 1] ?? '').includes('lint-ui-ignore')) continue
    for (const [test, msg] of TAG_RULES) if (test(m[1], m[2])) report(f, offset + line, msg)
    if (
      projectFile &&
      m[1] === 'div' &&
      /(?:^|\s)(?:@|v-on:)click(?![\w.-]*\.(?:self|stop)\b)(?:\.[a-z]+)*\s*=/.test(m[2])
    ) {
      report(f, offset + line, 'clickable <div> with @click: use <button type="button"> or <a> / <RouterLink>')
    }
    if (m[1] === 'Icon' && knownIcons.size > 0) {
      const nameMatch = /(?:^|\s)name="([\w-]+)"/.exec(m[2])
      if (nameMatch && !knownIcons.has(nameMatch[1])) {
        report(f, offset + line, `<Icon name="${nameMatch[1]}"> is not registered in base/icons.ts`)
      }
    }
  }

  checkToolbarHeights(f, body, offset)

  bodyLines.forEach((line, i) => {
    if (line.includes('lint-ui-ignore')) return
    const n = offset + i + 1
    for (const c of usedClasses(line)) {
      if (!defined.has(c)) report(f, n, `class "${c}" is not defined in styles/ or any <style>`)
    }
    for (const [re, msg] of RULES) if (re.test(line)) report(f, n, msg)
    checkZhEnTail(f, n, cleanBodyLines[i])
    checkCopyTone(f, n, cleanBodyLines[i])
  })
}

// Chinese string literals in scripts (toasts, labels, confirm text) get punctuation, tone & tail rules too.
for (const f of prodCodeFiles) {
  const text = readFileSync(f, 'utf8')
  const script = f.endsWith('.vue') ? (/<script[^>]*>([\s\S]*?)<\/script>/.exec(text)?.[1] ?? '') : text
  const offset = f.endsWith('.vue') && script ? text.slice(0, text.indexOf(script)).split('\n').length - 1 : 0
  script.split('\n').forEach((line, i) => {
    if (line.includes('lint-ui-ignore') || /^\s*(\/\/|\*)/.test(line)) return
    const n = offset + i + 1
    for (const lit of line.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`/g)) {
      const s = lit[1] ?? lit[2] ?? lit[3]
      if (RULES[2][0].test(s)) report(f, n, RULES[2][1])
      checkZhEnTail(f, n, s)
      checkCopyTone(f, n, s)
    }
  })
}

// ---------- CSS & style rules ----------

const shared = new Set()
for (const f of cssFiles.filter((f) => relative(SRC, f).startsWith('styles/'))) {
  for (const m of readFileSync(f, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
    shared.add(m[1])
  }
}

const PROJECT_STYLE_RULES = [
  [/#[0-9a-fA-F]{3,8}\b(?![\w-])/, 'hex color in a page style: use a color token (var(--…))'],
  [/\b(rgba?|hsla?)\(\s*\d/, 'literal color in a page style: use a color token (var(--…))'],
  [/z-index\s*:\s*-?\d/, 'raw z-index in a page style: use a --z-* token'],
]

function checkCssBlock(file, css, startLine, projectFile) {
  const lines = css.split('\n')
  lines.forEach((line, i) => {
    if (line.includes('lint-ui-ignore')) return
    const n = startLine + i
    if (/!important\b/.test(line)) {
      report(file, n, 'avoid !important: fix selector ownership or token cascade')
    }
    if (/\b100vh\b/.test(line)) {
      const next = lines[i + 1] ?? ''
      if (projectFile) {
        report(file, n, 'avoid 100vh outside the shell: use the shared viewport chain')
      } else if (!line.includes('100dvh') && !next.includes('100dvh')) {
        report(file, n, 'bare 100vh without 100dvh fallback')
      }
    }
    if (definedVars.size > 0) {
      for (const vm of line.matchAll(/var\(--([\w-]+)\s*\)/g)) {
        if (!definedVars.has(vm[1])) {
          report(file, n, `CSS variable "--${vm[1]}" is not defined in styles/tokens.css or local styles`)
        }
      }
    }
    if (projectFile) {
      for (const [re, msg] of PROJECT_STYLE_RULES) if (re.test(line)) report(file, n, msg)
    }
  })
}

for (const f of cssFiles) {
  const clean = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
  checkCssBlock(f, clean, 1, isProject(f))
}

for (const f of vueFiles) {
  const text = readFileSync(f, 'utf8')
  const projectFile = isProject(f)
  for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    const start = m.index + m[0].indexOf(m[1])
    const css = m[1].replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    checkCssBlock(f, css, lineAt(text, start), projectFile)
    if (!projectFile) continue
    // a selector whose subject is only a shared class (or a bare button) restyles it for this page
    for (const r of css.matchAll(/([^{};]+)\{/g)) {
      const head = r[1].trim()
      if (!head || head.startsWith('@') || /^(from|to|\d+%)/.test(head)) continue
      if (ignored(text, start + r.index)) continue
      for (const sel of head.split(',')) {
        const subject = sel
          .replace(/:(deep|global|slotted)\(([^)]*)\)/g, ' $2')
          .trim()
          .split(/[\s>+~]+/)
          .pop()
          .replace(/::?[\w-]+(\([^)]*\))?/g, '')
        const classes = [...subject.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((c) => c[1])
        const tag = /^[a-z]+/.exec(subject)?.[0]
        if (tag === 'button' || (!tag && classes.length && classes.every((c) => shared.has(c))))
          report(
            f,
            lineAt(text, start + r.index + r[0].search(/\S/)),
            `page style restyles shared "${sel.trim()}": use a local class`,
          )
      }
    }
  }
}

// ---------- code hygiene across all .ts / .vue ----------

for (const file of files.filter((f) => /\.(ts|vue)$/.test(f))) {
  const text = readFileSync(file, 'utf8')
  const isTest = file.endsWith('.test.ts') || file.endsWith('.spec.ts') || relative(SRC, file).startsWith('test/')
  text.split('\n').forEach((line, index) => {
    if (line.includes('lint-ui-ignore')) return
    const n = index + 1
    if (isTest && /\b(?:describe|it|test)\.(?:skip|only)\s*\(/.test(line)) {
      report(file, n, 'skipped or focused tests (.skip/.only) are not allowed')
    }
    if (/@ts-ignore\b|@ts-expect-error\b/.test(line)) {
      report(file, n, 'TypeScript suppression (@ts-ignore / @ts-expect-error) is not allowed')
    }
    const code = line.replace(/\/\/.*$/, '').replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, '')
    if (/\bdebugger\b/.test(code)) {
      report(file, n, 'debugger statement is not allowed')
    }
    if (!isTest && /\bconsole\.log\s*\(/.test(code)) {
      report(file, n, 'console.log is not allowed in src/: remove debug logging')
    }
    if (
      !isTest &&
      (/\b(?:window|globalThis)\.(?:alert|confirm|prompt)\s*\(/.test(code) ||
        /(^|[^\w.])(?:alert|prompt)\s*\(/.test(code))
    ) {
      report(file, n, 'native browser dialog (alert/confirm/prompt) is not allowed: use useConfirm or toast')
    }
  })
}

// ---------- label maps & project script conventions ----------

const labelsFile = join(SRC, 'base', 'labels.ts')
const labelKeys = new Map()
if (files.includes(labelsFile)) {
  for (const m of readFileSync(labelsFile, 'utf8').matchAll(/export const (\w+)[^=]*=\s*\{([\s\S]*?)\n\}/g))
    labelKeys.set(m[1], new Set([...m[2].matchAll(/^\s*'?([\w-]+)'?\s*:/gm)].map((k) => k[1])))
}
const labelsFor = (values) =>
  values.length < 2
    ? undefined
    : [...labelKeys]
        .filter(([, keys]) => values.every((v) => keys.has(v)))
        .sort((x, y) => x[1].size - y[1].size)[0]?.[0]

const SCRIPT_RULES = [
  [
    /\.(toLocaleString|toLocaleDateString|toLocaleTimeString|toFixed)\(/,
    'number/time formatting outside base/format.ts and base/time.ts: use fmtNumber / fmtRatio / the time helpers',
  ],
  [/\b[A-Z][A-Z0-9_]{2,}\[[^\]]+\]\??\.text\b/, 'direct label map access: use fmtLabel(MAP, value) or StatusPill'],
]

for (const f of files.filter((f) => /\.(ts|vue)$/.test(f) && isProject(f))) {
  const text = readFileSync(f, 'utf8')
  text.split('\n').forEach((line, i) => {
    if (line.includes('lint-ui-ignore') || /^\s*(\/\/|\*)/.test(line)) return
    for (const [re, msg] of SCRIPT_RULES) if (re.test(line)) report(f, i + 1, msg)
  })
  for (const m of text.matchAll(/\[((?:\s*\{\s*value:\s*'[\w-]+'[^{}]*\},?)+)\s*\]/g)) {
    const values = [...m[1].matchAll(/value:\s*'([\w-]+)'/g)].map((v) => v[1])
    const map = labelsFor(values)
    if (map && !ignored(text, m.index))
      report(f, lineAt(text, m.index), `local options copy ${map}: use labelOptions(${map})`)
  }
  for (const m of text.matchAll(/\b\w*(?:LABEL|TEXT|NAME|TITLE)\w*\b[^=\n]{0,200}=\s*\{([^{}]{1,4000})\}/g)) {
    const pairs = [...m[1].matchAll(/(?:^|,)\s*'?([\w-]+)'?\s*:\s*'([^'\n]*)'/g)]
    if (pairs.length < 2 || pairs.some((pair) => !/[\u4e00-\u9fff]/.test(pair[2]))) continue
    if (m[1].replace(/(?:^|,)\s*'?[\w-]+'?\s*:\s*'[^'\n]*'/g, '').replace(/[\s,]/g, '')) continue
    const keys = pairs.map((pair) => pair[1])
    const map = labelsFor(keys)
    if (map && !ignored(text, m.index))
      report(f, lineAt(text, m.index), `local label map copies ${map}: use fmtLabel(${map}, …)`)
  }
}

if (problems.length) {
  console.error(problems.join('\n'))
  console.error(`\nlint-ui: ${problems.length} problem(s)`)
  process.exit(1)
}
console.log('lint-ui: ok')
