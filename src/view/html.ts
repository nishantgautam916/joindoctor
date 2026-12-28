import type { Key, Side } from '../engine/model'
import type { Action } from '../protocol'

export type Dispatch = (action: Action, opener?: HTMLElement) => void
export type Child = Node | string | undefined | false
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  for (const child of children) if (child !== undefined && child !== false) node.append(child)
  return node
}
export function button(label: string, click: (button: HTMLButtonElement) => void, cls = ''): HTMLButtonElement {
  const b = el('button', cls, label)
  b.type = 'button'
  b.onclick = () => click(b)
  return b
}
export function figures(items: [number,string][]) {
  return el('div','figures',...items.map(([n,label])=>el('div','',el('strong','',String(n)),el('span','',label))))
}

export function heading(title: string, hint: string): HTMLElement {
  const h = el('h1', '', title)
  h.tabIndex = -1
  return el('div', 'intro', h, el('p', 'sub', hint))
}
export function select(label: string, values: string[], value: number): HTMLLabelElement {
  const field = el('select')
  values.forEach((text, i) => field.add(new Option(text, String(i))))
  field.selectedIndex = value
  return el('label', 'control', label, field)
}
export function table(caption: string, headings: string[], rows: (string | Node)[][]): HTMLElement {
  const head = el('tr')
  for (const text of headings) {
    const th = el('th', text.startsWith('Partial total (') ? 'partial' : '', text)
    th.scope = 'col'
    head.append(th)
  }
  const body = el('tbody')
  const partial = headings.findIndex(h=>h.startsWith('Partial total ('))
  for (const fields of rows) body.append(el('tr', '', ...fields.map((field,i) => el('td', i === partial ? 'partial' : '', field))))
  const region = el('div', 'scroll', el('table', '', el('caption', '', caption), el('thead', '', head), body))
  region.setAttribute('role', 'region')
  region.setAttribute('aria-label', caption)
  region.tabIndex = 0
  return region
}
export const sides = ['L', 'R'] as const
export const sideName = (s: Side): string => s === 'L' ? 'Main file' : 'Lookup file'
export { columnName as column } from '../labels'
export { cellText as raw } from '../engine/model'
export const typed = (key: Key): string => key[0] + ' ' + visible(String(key[1]))
export function visible(text: string): string {
  return Array.from(text, (c, i) => {
    if (!/[\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(c)) return c
    return (c === ' ' ? '␠' : '') + '[U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0') + ' @' + (i + 1) + ']'
  }).join('') || '∅'
}
