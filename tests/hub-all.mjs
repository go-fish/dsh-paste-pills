// Consolidated regression harness for dsh-paste-pills.
// Run: node tests/hub-all.mjs   (from the package root or anywhere)
import fs from 'node:fs'
import vm from 'node:vm'
import { Buffer } from 'node:buffer'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = fs.readFileSync(path.join(root, 'client.js'), 'utf8')

// ===== React stub with slots/cursor semantics =====
let slots = [], cursor = 0, effects = []
const React = {
  createElement: (t, p, ...c) => ({ type: t, props: p || {}, children: c }),
  Fragment: 'Fragment',
  useRef: (v) => { const c = slots[cursor++] ??= { v: { current: v } }; return c.v },
  useState: (i) => {
    const c = slots[cursor++] ??= { v: typeof i === 'function' ? i() : i }
    return [c.v, (n) => { c.v = typeof n === 'function' ? n(c.v) : n }]
  },
  useEffect: (fn) => { effects.push(fn) },
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
}

// ===== DOM stubs =====
class ElementBase {}
const bodyChildren = []
const docListeners = {}
const timers = []
let currentSelection = null
const copied = []

function makeEl(tag) {
  const el = Object.assign(new ElementBase(), {
    tagName: tag, style: {}, children: [], attributes: {}, handlers: {},
    textContent: '', innerHTML: '', title: '', removed: false, nodeType: 1,
    setAttribute(k, v) { this.attributes[k] = String(v) },
    getAttribute(k) { return this.attributes[k] ?? null },
    append(...kids) { this.children.push(...kids) },
    addEventListener(t, fn) { this.handlers[t] = fn },
    removeEventListener(t) { delete this.handlers[t] },
    remove() {
      this.removed = true
      const i = bodyChildren.indexOf(this)
      if (i >= 0) bodyChildren.splice(i, 1)
    },
    querySelector() { return null },
    closest() { return null },
    getBoundingClientRect() { return { left: 0, top: 0, bottom: 0, right: 0 } },
    get offsetWidth() { return 90 },
  })
  el.parentElement = null
  return el
}

const sandbox = {
  console, Node: class {},
  window: {
    addEventListener(t, fn) { (docListeners[t] ??= []).push(fn) },
    removeEventListener(t) { docListeners[t] = [] },
    innerWidth: 1400, innerHeight: 900,
    setTimeout: (fn) => { timers.push(fn); return timers.length },
    clearTimeout() {},
    localStorage: {
      _m: {},
      getItem(k) { return this._m[k] ?? null },
      setItem(k, v) { this._m[k] = String(v) },
      removeItem(k) { delete this._m[k] },
    },
  },
  File: class {}, URL: { createObjectURL: () => 'blob:v', revokeObjectURL() {} },
  navigator: { language: 'zh-CN', clipboard: { writeText: async (t) => { copied.push(t) } } },
  document: {
    head: { append() {} },
    body: { append(el) { bodyChildren.push(el) }, children: bodyChildren },
    createElement: makeEl,
    querySelector: () => null, querySelectorAll: () => [],
    getSelection: () => currentSelection,
    addEventListener(t, fn) { (docListeners[t] ??= []).push(fn) },
    removeEventListener(t) { docListeners[t] = [] },
  },
  Element: ElementBase,
  TextEncoder, TextDecoder, AbortController,
  btoa: (binary) => Buffer.from(binary, 'binary').toString('base64'),
}
sandbox.globalThis = sandbox
let captured = null
sandbox.window.__ModuleLoader__ = { load: (d) => { captured = d } }
vm.createContext(sandbox)
vm.runInContext(src, sandbox)

// ===== results =====
const results = []
const check = (name, ok) => { results.push([name, ok]); console.log((ok ? '  ✓ ' : '  ✗ ') + name) }

// ===== 1) module identity =====
check('module registers as dsh-paste-pills', captured?.id === 'dsh-paste-pills')
const module_ = captured.factory((id) => (id === 'react' ? React : { createPortal: (n) => n }))
check('factory returns plugin shape', typeof module_?.apply === 'function' && Array.isArray(module_?.inject))

// ===== apply with nested scope (one-inject-per-key enforced) =====
const regs = []
const injectedKeys = new Set()
const applyScope = {
  effect: (fn) => { const d = fn(); return d },
  inputTriggers: { registerSource: () => () => {} },
  uiConversation: { userText: { register: () => () => {} } },
  slots: {
    inject: (k, f) => {
      if (injectedKeys.has(k)) throw new Error('duplicate inject for ' + k)
      injectedKeys.add(k)
      const r = f()
      if (r && typeof r[Symbol.iterator] === 'function') { for (const _d of r) { /* register ran */ } }
    },
    register: (o, comp) => { regs.push({ o, comp }); return () => {} },
  },
}
module_.apply({
  get: () => undefined,
  inject: (names, cb) => cb(applyScope),
  effect: (fn) => { fn() },
  slots: {
    inject: (k, cb) => { if (typeof cb === 'function') cb() },
    register: (o, comp) => { regs.push({ o, comp }); return () => {} },
  },
})
const I = module_.__internals

// ===== 2) registrations =====
const textNode = regs.filter(r => r.o?.name === 'conversation.user.text.node')
check('user.text.node registers 4 keys', ['pasteHubMarker', 'pasteHubText', 'pasteHubLink', 'pasteHubQuote'].every(k => textNode.some(r => r.o.key === k)))
const tislot = regs.find(r => r.o?.name === 'conversation.chat.text-interaction')
check('text-interaction registers key quote at -1', tislot?.o?.key === 'quote' && tislot?.o?.priority === -1)
const ruleOrders = { mediaMarkerRule: I.mediaMarkerRule, pasteEnvelopeRule: I.pasteEnvelopeRule, pasteLinkRule: I.pasteLinkRule, quoteBlockRule: I.quoteBlockRule }
check('quote rule outranks shipped -10', ruleOrders.quoteBlockRule.order === -11)

// ===== 3) serialization =====
sandbox.window.localStorage._m['dsh-paste-hub.body.t1'] = '第一行内容\n第二行内容'
sandbox.window.localStorage._m['dsh-paste-hub.body.t2'] = 'https://example.com/docs'
const env = I.textEnvelope('t1')
check('text envelope opens with 粘贴文本', typeof env === 'string' && env.startsWith('[粘贴文本：') && env.includes('\n[/粘贴文本]'))
const linkEnv = I.textEnvelope('t2')
check('link body serializes to a link marker', linkEnv === '[链接：https://example.com/docs]' || (linkEnv ?? '').includes('https://example.com/docs'))
const m1 = I.nextMediaMarker('[图 1：image.png] 后面 [图 2：image.png]', 0)
const m2 = I.nextMediaMarker('[图 1：image.png] 后面 [图 2：image.png]', m1.end)
check('media markers continue ordinals', m1.data.ordinal === 1 && m2.data.ordinal === 2 && m2.data.label === 'image.png')

// ===== 4) userText rule matching =====
const quoteMatch = I.quoteBlockRule.match('> 引用一行\n> 第二行', 0)
check('quote rule matches blockquote text', quoteMatch !== null && quoteMatch !== undefined)
const envMatch = I.pasteEnvelopeRule.match(env, 0)
check('envelope rule matches its own envelope', envMatch !== null && envMatch !== undefined)

// ===== 5) node renderers use props.node.data =====
const markerPill = I.SentMediaPill({ node: { data: { ordinal: 1, label: 'image.png' } }, raw: '[图 1：image.png]', interactive: true })
check('SentMediaPill renders from node.data', markerPill?.type !== undefined && markerPill?.props?.['data-paste-hub'] === 'sentmarker')
const sentPill = I.SentTextPill({ node: { data: { kind: 'code', label: 'a.go', body: 'package main' } }, raw: 'x', interactive: true })
check('SentTextPill renders from node.data', sentPill?.type !== undefined && sentPill?.props?.['data-kind'] === 'code' && sentPill?.props?.['data-paste-hub'] === 'sentpill')

// ===== 6) markdown reconstruction =====
const t = (d) => ({ nodeType: 3, data: d })
const elx = (tag, kids, extra = {}) => Object.assign({ nodeType: 1, tagName: tag, childNodes: kids, className: '', getAttribute() { return null } }, extra)
const codeFrag = { nodeType: 1, tagName: 'DIV', childNodes: [elx('PRE', [elx('CODE', [t('go code')], { className: 'language-go' })])], className: '' }
check('code block has shapes', I.hasMarkdownShapes(codeFrag) === true)
check('fenced with language', I.mdBlock(codeFrag).startsWith('```go'))
const proseFrag = { nodeType: 1, tagName: 'DIV', childNodes: [elx('P', [t('plain')])], className: '' }
check('plain prose has no shapes', I.hasMarkdownShapes(proseFrag) === false)

// ===== 7) TranscriptQuoteBar =====
slots = []; cursor = 0; effects = []
const quoted = []
function renderBar(props) {
  slots = []; cursor = 0; effects = []
  const tree = I.TranscriptQuoteBar(props)
  cursor = 0
  const fns = effects; effects = []
  fns.forEach(fn => { const c = fn(); if (typeof c === 'function') c() })
  return tree
}
const baseProps = (over = {}) => ({
  dismiss: () => {}, readText: () => '选中的文字', clearSelection: () => {},
  inputActions: { insertQuote: (x) => { quoted.push(x); return true } },
  useSession: (sel) => sel({ removed: false, subagent: null }),
  ...over,
})
const bar = renderBar(baseProps())
const kinds = (bar.children ?? []).map(b => b.props?.['data-kind'] ?? 'div').filter(k => k !== 'div')
check('transcript bar: quote,copy', kinds.join(',') === 'quote,copy')
check('transcript bar inline mode', bar.props['data-paste-hub-inline'] === '')
let dismissed = 0, cleared = 0
const barQ = renderBar(baseProps({ dismiss: () => { dismissed++ }, clearSelection: () => { cleared++ } }))
barQ.children[0].props.onClick()
check('quote click routes + dismisses', quoted[0] === '选中的文字' && cleared === 1 && dismissed === 1)
const barRefused = renderBar(baseProps({ dismiss: () => { dismissed++ }, inputActions: { insertQuote: () => false } }))
barRefused.children[0].props.onClick()
check('refused insert keeps bar', dismissed === 1)
const barPlain = renderBar(baseProps())
barPlain.children[2].props.onClick()
await new Promise(r => setImmediate(r))
check('plain copy copies text', copied.at(-1) === '选中的文字')
const barOff = renderBar(baseProps({ useSession: (sel) => sel({ removed: true, subagent: null }), dismiss: () => { dismissed++ } }))
check('removed session renders null', barOff === null && dismissed === 2)

// ===== 8) sidebar selection toolbar =====
function armSelection(container, text, frag) {
  currentSelection = {
    isCollapsed: false, rangeCount: 1,
    getRangeAt: () => ({
      commonAncestorContainer: container,
      cloneContents: () => frag,
      getBoundingClientRect: () => ({ left: 100, top: 200, bottom: 220, right: 400 }),
    }),
    toString: () => text,
    removeAllRanges() { currentSelection = null },
  }
}
const runTimers = () => { const fns = timers.splice(0); fns.forEach(fn => fn()) }
const preview = makeEl('div')
preview.setAttribute('data-document-preview', 'r1')
preview.closest = (sel) => (sel.includes('data-document-preview') ? preview : null)
const liveRef = { current: { inputActions: { insertQuote: (x) => { quoted.push(x); return true } } } }
const disposeBar = I.installSidebarQuote(liveRef)

armSelection(preview, '预览里的一段', proseFrag)
void (docListeners.pointerup ?? []).forEach(fn => fn({}))
runTimers()
const sbar = bodyChildren.find(c => c.getAttribute && c.getAttribute('data-paste-hub') === 'selbar' && !c.removed)
const skinds = (sbar?.children ?? []).map(b => b.getAttribute('data-kind')).filter(Boolean)
check('preview bar: quote,copy', skinds.join(',') === 'quote,copy')
check('divider between buttons', (sbar?.children ?? []).some(b => b.getAttribute('data-paste-hub') === 'seldiv'))
const plainCopyBtn = sbar.children.find(b => b.getAttribute('data-kind') === 'copy')
check('plain preview copy labeled 复制', plainCopyBtn.innerHTML.includes('复制') && !plainCopyBtn.innerHTML.includes('复制源码'))
plainCopyBtn.handlers.click({ stopPropagation() {}, preventDefault() {} })
await new Promise(r => setImmediate(r))
check('plain copy payload is verbatim text', copied.at(-1) === '预览里的一段')

const transcript = makeEl('div')
transcript.closest = () => null
armSelection(transcript, '正文里的代码', codeFrag)
void (docListeners.pointerup ?? []).forEach(fn => fn({}))
runTimers()
const noDomBar = !bodyChildren.some(c => c.getAttribute && c.getAttribute('data-paste-hub') === 'selbar' && !c.removed)
check('transcript: no DOM bar (slot bar owns it)', noDomBar)

// ===== 8b) float-hosted preview (dsh-float-preview) matches via data-document-preview =====
const floatPane = makeEl('div')
floatPane.setAttribute('data-dockkit-float', '')
const floatPreview = makeEl('div')
floatPreview.setAttribute('data-document-preview', 'f1')
floatPane.closest = () => null
floatPreview.closest = (sel) => (sel.includes('data-document-preview') ? floatPreview : null)
armSelection(floatPreview, '浮窗里的预览文字', proseFrag)
void (docListeners.pointerup ?? []).forEach(fn => fn({}))
runTimers()
const fbar = bodyChildren.find(c => c.getAttribute && c.getAttribute('data-paste-hub') === 'selbar' && !c.removed)
const fkinds = (fbar?.children ?? []).map(b => b.getAttribute('data-kind')).filter(Boolean)
check('float preview bar: quote,copy', fkinds.join(',') === 'quote,copy')

// Any pane-level surface works even without TextPreview's own marker:
// a foreign renderer inside a dock pane, and a float pane.
const dockPane = makeEl('div')
dockPane.setAttribute('data-dockkit-pane', '')
dockPane.closest = (sel) => (sel.includes('data-dockkit-pane') ? dockPane : null)
armSelection(dockPane, '别的渲染器内容', proseFrag)
void (docListeners.pointerup ?? []).forEach(fn => fn({}))
runTimers()
const dbar0 = bodyChildren.find(c => c.getAttribute && c.getAttribute('data-paste-hub') === 'selbar' && !c.removed)
check('dock pane (any renderer) bar', dbar0 !== undefined)
const sidePanel = makeEl('div')
sidePanel.setAttribute('data-sidebar-right-panel', '')
sidePanel.closest = (sel) => (sel.includes('data-sidebar-right-panel') ? sidePanel : null)
armSelection(sidePanel, '终端输出文字', proseFrag)
void (docListeners.pointerup ?? []).forEach(fn => fn({}))
runTimers()
const tbar = bodyChildren.find(c => c.getAttribute && c.getAttribute('data-paste-hub') === 'selbar' && !c.removed)
check('sidebar panel (terminal etc.) bar', tbar !== undefined)

// Scroll no longer kills the bar: it follows the live selection.
void (docListeners.scroll ?? []).forEach(fn => fn({}))
runTimers()
const sbar2 = bodyChildren.find(c => c.getAttribute && c.getAttribute('data-paste-hub') === 'selbar' && !c.removed)
check('scroll follows instead of hiding', sbar2 === tbar && tbar.style.left !== '')
currentSelection = null
void (docListeners.scroll ?? []).forEach(fn => fn({}))
const sbar3 = bodyChildren.some(c => c.getAttribute && c.getAttribute('data-paste-hub') === 'selbar' && !c.removed)
check('scroll hides once selection is gone', sbar3 === false)

// ===== 9) the text preview dialog whitelists the toolbar =====
const dialog = makeEl('div')
dialog.setAttribute('data-paste-hub', 'textscrim')
dialog.closest = (sel) => {
  if (sel.includes('textscrim') && sel.includes('data-paste-hub')) return dialog
  if (sel.trim() === '[data-paste-hub]') return dialog
  return null
}
armSelection(dialog, '弹窗里的一段源码', codeFrag)
void (docListeners.pointerup ?? []).forEach(fn => fn({}))
runTimers()
const dbar = bodyChildren.find(c => c.getAttribute && c.getAttribute('data-paste-hub') === 'selbar' && !c.removed)
const dkinds = (dbar?.children ?? []).map(b => b.getAttribute('data-kind')).filter(Boolean)
check('dialog bar: quote,copy', dkinds.join(',') === 'quote,copy')
const dCopy = dbar.children.find(b => b.getAttribute('data-kind') === 'copy')
check('dialog copy is verbatim 复制', dCopy.innerHTML.includes('复制') && !dCopy.innerHTML.includes('复制源码'))
dCopy.handlers.click({ stopPropagation() {}, preventDefault() {} })
await new Promise(r => setImmediate(r))
check('dialog copy payload is the text', copied.at(-1) === '弹窗里的一段源码')

// Other plugin surfaces (a sent pill) still exclude the bar.
const pill = makeEl('span')
pill.setAttribute('data-paste-hub', 'sentpill')
pill.closest = (sel) => (sel.trim() === '[data-paste-hub]' ? pill : null)
armSelection(pill, '胶囊文字', proseFrag)
void (docListeners.pointerup ?? []).forEach(fn => fn({}))
runTimers()
const pillBarGone = !bodyChildren.some(c => c.getAttribute && c.getAttribute('data-paste-hub') === 'selbar' && !c.removed)
check('other plugin surfaces stay excluded', pillBarGone)

disposeBar()

// ===== summary =====
const failed = results.filter(([, ok]) => !ok)
console.log('\n' + (failed.length === 0 ? 'ALL PASS' : failed.length + ' FAILED'))
process.exit(failed.length === 0 ? 0 : 1)
