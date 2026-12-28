import { goals, joins, type Goal } from '../goals'
import { button, el, heading } from './html'

export function decide(message: string, yes: string, no: string, proceed: () => void) {
  const dialog = el('dialog', 'panel', el('p', '', message), el('div', 'actions',
    button(no, () => dialog.close()), button(yes, () => { dialog.close(); proceed() }, 'primary')))
  dialog.setAttribute('aria-label', message)
  dialog.onclose = () => dialog.remove()
  document.body.append(dialog)
  dialog.showModal()
}

export function goalView(current: Goal | undefined, choose: (goal: Goal) => void, keep: () => void) {
  const view = el('div')
  function draw(merging: boolean) {
    const intro = merging ? heading('Which rows should the merge keep?', 'Only confirmed pairs fill both sides. Not merged always lists every unpaired row with a reason.')
      : heading('What do you want to do?', 'Choose a result. You’ll pick your files next. Everything runs on this device.')
    const choices = el('div', 'goals')
    function card(key: Goal | 'merge') {
      const info = key === 'merge' ? { title: 'Merge the two files', use: 'Keep matched rows, every row from one file, or everything from both.', hint: 'Power Query Merge · Choose rows →' } : goals[key]
      const selected = key === current || (key === 'merge' && current && joins.some(j => j === current))
      const b = button('', () => key === 'merge' ? draw(true) : key === current ? keep() : choose(key), 'goal')
      b.id = 'goal-' + key
      if (selected) b.setAttribute('aria-pressed','true')
      b.append(el('strong', '', (selected ? '✓ ' : '') + info.title), el('span', '', info.use), el('small', '', info.hint))
      choices.append(b)
    }
    if (merging) joins.forEach(card)
    else { card('audit'); card('merge'); card('lookup'); card('totals') }
    view.replaceChildren(intro, choices, el('p', 'guidance', 'You get checked values. No Excel formulas will run. A lookup skips repeated IDs. Totals can use them.'),
      el('div', 'actions', merging && button('Back to goals', () => draw(false)), current && button('Keep current goal', keep)))
    view.querySelector('h1')?.focus()
  }
  draw(false)
  return view
}
