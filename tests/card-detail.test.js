// Run offline with node --test tests/card-detail.test.js
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf8')
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]

function meeting() {
  // Exercise the inline message handler without a browser or a live meeting.
  class Element {
    children = []
    classList = { add() {}, remove() {} }
    style = { setProperty() {} }
    addEventListener() {}
    setAttribute(key, value) { this[key] = value }
    append(...nodes) { this.children.push(...nodes) }
    appendChild(node) { this.append(node) }
    replaceChildren(...nodes) { this.children = nodes }
    focus() { document.activeElement = this }
    descendants() { return this.children.flatMap(child => [child, ...child.descendants()]) }
    get text() { return this.textContent ?? this.children.map(child => child.text).join(' ') }
  }
  const region = new Element()
  const document = {
    getElementById: id => id === 'cardDetailRegion' ? region : new Element(),
    createElement: () => new Element(),
    createElementNS: () => new Element()
  }
  const window = { addEventListener() {}, requestAnimationFrame() {}, setTimeout() {}, clearTimeout() {} }
  const app = vm.createContext({ document, window, Node: Element })
  vm.runInContext(script, app)
  const publish = cards => app.handleKanbanMessage({ event: 'board', data: { cards } })
  const card = { id: 'a', title: 'Review', status: 'Backlog', notes: 'Pending', tags: ['one'] }
  publish([card])
  app.showCardDetail(card)
  return { app, card, publish, region, document }
}

test('an open card follows a live update without replacing its close button', () => {
  const { card, publish, region, document } = meeting()
  const closeButton = document.activeElement
  publish([{ ...card, title: 'Ship', status: 'Blocked', notes: 'Waiting', tags: ['two'] }])
  assert.equal(region.children[0]['aria-label'], 'Card details for Ship')
  assert.match(region.text, /Ship.*Blocked.*two.*Waiting/)
  assert.doesNotMatch(region.text, /Review|Backlog|Pending/)
  assert.equal(document.activeElement, closeButton)
  assert.ok(region.descendants().includes(closeButton))
})

test('deleting the open card closes details even if another card has its title', () => {
  const { card, publish, region } = meeting()
  publish([{ ...card, id: 'b' }])
  assert.equal(region.children.length, 0)
})

test('manual close stays closed on later board updates', () => {
  const { app, card, publish, region } = meeting()
  app.closeCardDetail()
  publish([{ ...card, status: 'Blocked' }])
  assert.equal(region.children.length, 0)
})

test('card identity survives reordering and a matching title', () => {
  const { card, publish, region } = meeting()
  publish([{ ...card, id: 'b', notes: 'Other' }, { ...card, notes: 'Selected' }])
  assert.match(region.text, /Selected/)
  assert.doesNotMatch(region.text, /Other/)
})

test('deletion followed by re-creation does not reopen the dialog', () => {
  const { card, publish, region } = meeting()
  publish([])
  publish([card])
  assert.equal(region.children.length, 0)
})

test('leaving closes details before a new room reuses the same card ID', () => {
  const { app, card, publish, region } = meeting()
  app.leaveRoom()
  assert.equal(region.children.length, 0)
  publish([{ ...card, title: 'Unrelated work' }])
  assert.equal(region.children.length, 0)
})

test('another card changing leaves the selected notes in place', () => {
  const { card, publish, region } = meeting()
  const notes = region.descendants().find(node => node.textContent === card.notes)
  assert.ok(notes)
  publish([{ ...card, id: 'b', notes: 'Other' }, { ...card, tags: [...card.tags] }])
  assert.ok(region.descendants().includes(notes))
})

test('an untagged card can receive its first tag while open', () => {
  const { app, card, publish, region } = meeting()
  const untagged = { ...card, tags: null }
  publish([untagged])
  app.showCardDetail(untagged)
  assert.match(region.text, /No tags/)
  publish([card])
  assert.match(region.text, /one/)
  assert.doesNotMatch(region.text, /No tags/)
})
