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

// Only fixed, invented glyphs. The full choice is also stated in the button text.
function diagram(key: Goal | 'merge') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 180 56')
  svg.setAttribute('aria-hidden','true')
  const draw = (name:string,attrs:Record<string,string|number>,text = '') => {
    const part = document.createElementNS(svg.namespaceURI,name)
    for (const [k,v] of Object.entries(attrs)) part.setAttribute(k,String(v))
    part.textContent = text
    svg.append(part)
  }
  const result = {audit:['B!','C!'],merge:['AA8','B  ',' C4'],matched:['AA8'],allMain:['AA8','B  '],
    allLookup:['AA8',' C4'],full:['AA8','B  ',' C4'],lookup:['AW'],totals:['A20']}[key]
  const grid = (x:number,rows:string[],out=false) => {
    const y = (56-rows.length*16)/2, color = out ? '#006858' : '#064ED6'
    rows.forEach((row,i) => [...row].forEach((v,j) => {
      draw('rect',{x:x+j*16,y:y+i*16,width:16,height:16,rx:1,fill:out?'#E0F4EF':'white',stroke:color,
        'stroke-dasharray':v===' '?'2 2':'none'})
      draw('text',{x:x+j*16+8,y:y+i*16+12,fill:out?'#006858':'#142D3E','text-anchor':'middle'},v)
    }))
  }
  grid(3,key==='totals'||key==='lookup'?['A']:['A','B'])
  grid(34,key==='totals'?['A08','A12']:key==='lookup'?['A8W']:['A8','C4'])
  draw('path',{d:'M91 28H116M109 21l7 7-7 7',stroke:'#006858','stroke-width':2,fill:'none'})
  grid(128,result,true)
  return svg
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
      b.append(el('strong', '', (selected ? '✓ ' : '') + info.title), el('span', '', info.use), el('span','illustration', diagram(key), el('small', '', info.hint)))
      choices.append(b)
    }
    if (merging) joins.forEach(card)
    else { card('audit'); card('merge'); card('lookup'); card('totals') }
    view.replaceChildren(intro, choices, el('p', 'guidance', 'You get checked values. No Excel formulas will run. Main rows can share one lookup row. Totals can use repeated lookup IDs.'),
      el('div', 'actions', merging && button('Back to goals', () => draw(false)), current && button('Keep current goal', keep)))
    view.querySelector('h1')?.focus()
  }
  draw(false)
  return view
}
