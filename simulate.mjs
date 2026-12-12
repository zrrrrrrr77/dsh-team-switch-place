/**
 * Headless check for client.js: a minimal DOM good enough for the reorder.
 * Run with `node simulate.mjs`.
 *
 * The menu shapes follow the two official generations: up to 0.2.x the Teams
 * row was a switch of its own, from 0.3.x it is an `agent-team` entry that
 * opens a settings pane. Both sit last in the same container as the Model and
 * Reasoning rows, which is what the bundle works on.
 */
import { readFileSync } from 'node:fs'

class El {
  constructor(tag, attrs = {}) {
    this.nodeType = 1
    this.tagName = tag.toUpperCase()
    this.attrs = { ...attrs }
    this.children = []
    this.parentElement = null
  }

  get id() { return this.attrs.id ?? '' }

  get isConnected() {
    let node = this
    while (node.parentElement !== null) node = node.parentElement
    return node.tagName === 'BODY'
  }

  focus() { document.activeElement = this }

  get firstElementChild() { return this.children[0] ?? null }

  get nextElementSibling() {
    const parent = this.parentElement
    if (parent === null) return null
    return parent.children[parent.children.indexOf(this) + 1] ?? null
  }

  appendChild(node) {
    node.remove()
    node.parentElement = this
    this.children.push(node)
    return node
  }

  insertBefore(node, ref) {
    if (ref === null || ref === undefined) return this.appendChild(node)
    const index = this.children.indexOf(ref)
    if (index < 0) throw new Error('insertBefore: reference node is not a child')
    node.remove()
    this.children.splice(index, 0, node)
    node.parentElement = this
    return node
  }

  remove() {
    const parent = this.parentElement
    if (parent === null) return
    const index = parent.children.indexOf(this)
    if (index >= 0) parent.children.splice(index, 1)
    this.parentElement = null
  }

  contains(node) {
    for (let current = node; current !== null; current = current.parentElement) {
      if (current === this) return true
    }
    return false
  }

  getAttribute(name) { return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null }
  setAttribute(name, value) { this.attrs[name] = value }
  removeAttribute(name) { delete this.attrs[name] }
  matches(selector) { return matches(this, selector) }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null }
  querySelectorAll(selector) {
    const found = []
    const visit = (node) => {
      for (const child of node.children) {
        if (matches(child, selector)) found.push(child)
        visit(child)
      }
    }
    visit(this)
    return found
  }
}

function matches(el, selector) {
  const bare = /^\[([a-z-]+)\]$/i.exec(selector.trim())
  if (bare !== null) return Object.hasOwn(el.attrs, bare[1])
  const pattern = /^([a-z]*)\[([a-z-]+)="([^"]*)"\]$/i.exec(selector.trim())
  if (pattern !== null) {
    const [, tag, name, value] = pattern
    if (tag !== '' && el.tagName !== tag.toUpperCase()) return false
    return el.attrs[name] === value
  }
  return el.tagName === selector.trim().toUpperCase()
}

const body = new El('body')
const listeners = new Map()
const byId = (id) => {
  let found = null
  const visit = (node) => {
    for (const child of node.children) {
      if (child.attrs.id === id) found = child
      visit(child)
    }
  }
  visit(body)
  return found
}
const document = {
  body,
  activeElement: null,
  querySelectorAll: selector => body.querySelectorAll(selector),
  getElementById: byId,
  addEventListener: (type, handler) => {
    const set = listeners.get(type) ?? new Set()
    set.add(handler)
    listeners.set(type, set)
  },
  removeEventListener: (type, handler) => { listeners.get(type)?.delete(handler) },
  dispatch: (type, event) => { for (const handler of listeners.get(type) ?? []) handler(event) },
}

const observers = []
class MutationObserver {
  constructor(callback) { this.callback = callback; observers.push(this) }
  observe() {}
  disconnect() { this.active = false }
}

const frames = []
const requestAnimationFrame = (fn) => { frames.push(fn); return frames.length }
const cancelAnimationFrame = (id) => { frames[id - 1] = null }
const flush = () => { while (frames.length > 0) { const fn = frames.shift(); fn?.() } }

let factory = null
const window = {
  __ModuleLoader__: {
    load: ({ factory: create }) => {
      factory = create({})
    },
  },
}

const source = readFileSync(new URL('./client.js', import.meta.url), 'utf8')
new Function('window', 'document', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame', source)(
  window, document, MutationObserver, requestAnimationFrame, cancelAnimationFrame,
)

const checks = []
const check = (name, ok, detail) => {
  checks.push({ name, ok })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}` + (ok || detail === undefined ? '' : `\n       ${detail}`))
}

const menuitem = label => new El('button', { role: 'menuitem', 'data-label': label })
const switchRow = () => {
  const row = new El('div', { 'data-label': 'switch' })
  row.appendChild(new El('span'))
  row.appendChild(new El('button', { role: 'switch' }))
  return row
}
const paneRow = () => new El('button', { role: 'menuitem', 'data-model-menu-pane': 'agent-team', 'data-label': 'teams-pane' })

let menuSeq = 0
/** A composer model menu: two built-in rows, then the slot row. */
const mountMenu = (teamRow, extra = []) => {
  const surface = new El('div', { role: 'menu' })
  surface.attrs.id = `model-menu-${++menuSeq}`
  surface.appendChild(menuitem('model'))
  surface.appendChild(menuitem('effort'))
  for (const row of extra) surface.appendChild(row)
  surface.appendChild(teamRow)
  body.appendChild(surface)
  return surface
}

const mountTrigger = (surface) => {
  const trigger = new El('button', { 'aria-haspopup': 'menu', 'aria-controls': surface.attrs.id })
  body.appendChild(trigger)
  return trigger
}

const keyEvent = (key, shiftKey = false, composing = false) => ({
  key,
  shiftKey,
  isComposing: composing,
  defaultPrevented: false,
  preventDefault() { this.defaultPrevented = true },
  stopPropagation() {},
})

const order = surface => surface.children.map(child => child.attrs['data-label'] ?? '?')
const notify = (node) => {
  for (const observer of observers) if (observer.active !== false) observer.callback([{ addedNodes: [node] }])
  flush()
}
const latest = () => observers[observers.length - 1]

const disposers = []
factory.apply({ effect: (fn) => { disposers.push(fn()) } })

/* ---- 0.2.x: the Teams row was a switch ---- */

const old = mountMenu(switchRow())
notify(old)
check('0.2.x: the switch row is lifted above both rows', order(old).join(',') === 'switch,model,effort', order(old).join(','))

const oldTrigger = mountTrigger(old)
document.activeElement = oldTrigger
const oldTab = keyEvent('Tab')
document.dispatch('keydown', oldTab)
const oldRows = old.querySelectorAll('button[role="menuitem"]')
check('0.2.x: Tab from the trigger lands on the reasoning row',
  oldTab.defaultPrevented && document.activeElement === oldRows[oldRows.length - 1],
  `prevented=${oldTab.defaultPrevented} active=${document.activeElement?.attrs['data-label']}`)

/* ---- 0.3.x: the Teams row is the agent-team entry ---- */

const next = mountMenu(paneRow())
notify(next)
check('0.3.x: the agent-team entry is lifted above both rows',
  order(next).join(',') === 'teams-pane,model,effort', order(next).join(','))

const nextTrigger = mountTrigger(next)
document.activeElement = nextTrigger
const nextTab = keyEvent('Tab')
document.dispatch('keydown', nextTab)
const nextRows = next.querySelectorAll('button[role="menuitem"]')
check('0.3.x: Tab from the trigger lands on the reasoning row, not the entry',
  nextTab.defaultPrevented && document.activeElement === nextRows[nextRows.length - 1],
  `prevented=${nextTab.defaultPrevented} active=${document.activeElement?.attrs['data-label']}`)

// React re-renders the slot and appends the entry again.
const pane = next.children[0]
next.appendChild(pane)
notify(pane)
check('0.3.x: the entry is lifted again after React re-appends it',
  order(next).join(',') === 'teams-pane,model,effort', order(next).join(','))

/* ---- keys this bundle must not touch ---- */

document.activeElement = nextTrigger
const backTab = keyEvent('Tab', true)
document.dispatch('keydown', backTab)
check('Shift+Tab from the trigger is left to the official close',
  !backTab.defaultPrevented && document.activeElement === nextTrigger)

document.activeElement = next.querySelector('button[role="switch"]') ?? nextRows[0]
const innerTab = keyEvent('Tab')
document.dispatch('keydown', innerTab)
check('Tab from inside the menu keeps the official behaviour', !innerTab.defaultPrevented)

document.activeElement = nextTrigger
const composing = keyEvent('Tab', false, true)
document.dispatch('keydown', composing)
check('an IME composition keeps its Tab', !composing.defaultPrevented)

/* ---- a model with no effort levels ---- */

const flat = mountMenu(paneRow())
flat.children.splice(1, 1)
notify(flat)
document.activeElement = mountTrigger(flat)
const flatTab = keyEvent('Tab')
document.dispatch('keydown', flatTab)
const flatRows = flat.querySelectorAll('button[role="menuitem"]')
check('without effort levels Tab still lands on the last row (the Model row)',
  flatTab.defaultPrevented && document.activeElement === flatRows[flatRows.length - 1],
  `prevented=${flatTab.defaultPrevented}`)

/* ---- menus this bundle must leave alone ---- */

const plain = new El('div', { role: 'menu' })
plain.attrs.id = 'plain-menu'
plain.appendChild(menuitem('alpha'))
plain.appendChild(menuitem('beta'))
body.appendChild(plain)
notify(plain)
check('a menu without a Teams row is untouched', order(plain).join(',') === 'alpha,beta', order(plain).join(','))

const plainTrigger = mountTrigger(plain)
document.activeElement = plainTrigger
const plainTab = keyEvent('Tab')
document.dispatch('keydown', plainTab)
check('Tab in a menu this bundle never touched is left alone',
  !plainTab.defaultPrevented && document.activeElement === plainTrigger)

/* ---- the Teams row mounting late ---- */

const late = new El('div', { role: 'menu' })
late.attrs.id = 'late-menu'
late.appendChild(menuitem('model'))
late.appendChild(menuitem('effort'))
body.appendChild(late)
notify(late)
check('a menu still waiting for its Teams row is left alone', order(late).join(',') === 'model,effort', order(late).join(','))

const latePane = paneRow()
late.appendChild(latePane)
notify(latePane)
check('the entry is lifted when it mounts late', order(late).join(',') === 'teams-pane,model,effort', order(late).join(','))

/* ---- a second instance, then dispose ---- */

const listenersBefore = listeners.get('keydown')?.size ?? 0
const twin = []
factory.apply({ effect: (fn) => { twin.push(fn()) } })
check('a second instance adds only its own listener', (listeners.get('keydown')?.size ?? 0) === listenersBefore + 1)
twin.forEach(fn => fn())
check('the second instance removes only its own listener', (listeners.get('keydown')?.size ?? 0) === listenersBefore)

disposers.forEach(fn => fn())
const afterDispose = keyEvent('Tab')
document.activeElement = nextTrigger
document.dispatch('keydown', afterDispose)
check('dispose removes the Tab rule', !afterDispose.defaultPrevented)
check('dispose restores the order in every menu',
  order(old).join(',') === 'model,effort,switch'
  && order(next).join(',') === 'model,effort,teams-pane'
  && order(late).join(',') === 'model,effort,teams-pane',
  `old=${order(old).join(',')} next=${order(next).join(',')} late=${order(late).join(',')}`)

const failed = checks.filter(entry => !entry.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length === 0 ? 0 : 1)
