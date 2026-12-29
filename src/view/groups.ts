import type { GroupFilter, GroupPage, GroupReport } from '../groupDetails'
import { policyText, slots } from '../labels'
import { button, el, figures, heading, table, type Dispatch } from './html'
import { editor } from './report'

const filters: Record<GroupFilter,string> = {
  groups:'Inspect groups', amounts:'Inspect amounts', repeated:'Inspect repeated rows', outside:'Why was this row left out?',
  switches:'Inspect switched rows', all:'View all rows', atRisk:'At risk', kept:'Kept', recovered:'Recovered', unresolved:'Unresolved'
}

function inspect(key:GroupFilter,dispatch:Dispatch) {
  return button(filters[key], b => dispatch({kind:'groupPage',filter:key,offset:0},b))
}

export function showGroupPage(node:HTMLElement, data:GroupPage,dispatch:Dispatch,opener?:HTMLElement) {
  const {groupFilter:filter,count,offset,headers,rows} = data
  const title = el('h3','',filters[filter]+' · '+(count ? 'Rows '+(offset+1)+'–'+(offset+rows.length)+' of '+count : 'No rows'))
  title.tabIndex = -1
  const move = (offset:number) => dispatch({kind:'groupPage',filter,offset},opener)
  const prev = button('Previous',()=>move(offset-50)), next = button('Next',()=>move(offset+50))
  prev.disabled = !offset
  next.disabled = offset+50 >= count
  node.replaceChildren(title,table(filters[filter],headers,rows),el('div','actions',prev,next,
    button('Close rows',()=>{node.replaceChildren(); (opener ?? document.querySelector<HTMLElement>('.changes button:enabled'))?.focus()})))
  if (node.isConnected) title.focus()
}

function approval(data:GroupReport,dispatch:Dispatch) {
  const {counts,lost,switches,lostRows,gainedRows,completed,examples} = data.changes!
  const ack = el('input')
  ack.type = 'checkbox'
  ack.id = 'ack'
  const apply = button('Approve these changes',()=>dispatch({kind:'apply',preview:data.preview!,acknowledgeLoss:ack.checked}),'primary')
  apply.id = 'apply'
  apply.disabled = !!lost || !!switches
  ack.onchange = () => apply.disabled = !ack.checked || !!switches
  const changes = el('div','metrics changes')
  for (const key of ['atRisk','recovered','unresolved','kept'] as const) {
    const b = inspect(key,dispatch)
    b.disabled = !counts[key].some(Boolean)
    if (key === 'atRisk' && lost) b.className = 'risk'
    for (const i of slots) b.append(el('strong','',counts[key][i]+' in '+data.text.files[i]))
    changes.append(b)
  }
  return el('section','decision',el('h2','','Review proposed changes'),el('p','','Preview only · '+policyText(data.draft!)),
    data.column !== undefined && el('p','lead',completed+' withheld '+(completed===1?'total becomes':'totals become')+' complete for unchanged groups.'),
    !!examples.length && table('Converted amounts · selected column',['Lookup row','Original','Parsed'],examples),
    el('p','',lostRows+' contributions at risk · '+gainedRows+' newly usable'),changes,
    !!switches && el('div','warning','A row would change groups. Revise the fixes before approving. ',inspect('switches',dispatch)),
    !switches && !!lost && el('label','warning rule',ack,'I agree to remove '+lost+' shared '+(lost===1?'ID':'IDs')+
      ' affecting '+counts.atRisk[0]+' main rows and '+counts.atRisk[1]+' lookup rows.'),apply)
}

export function groupView(data:GroupReport,dispatch:Dispatch,downloading:boolean,toggle:()=>void) {
  const {shown:s,text:t,changes} = data
  const count = data.column === undefined
  const intro = heading(downloading ? 'Download your results' : count ? 'Review counts by ID' : 'Review totals by ID',
    'Matching '+t.selected.join(' with ')+(data.column === undefined ? ' · Count rows only' : ' · Amount column · '+t.headings[1][data.column]))
  const stats = el('section','snapshot',count ? figures([[s.shared,'Shared IDs'],[s.dispositions.Counted,'Rows counted'],[s.repeated,'Repeated main rows']]) : figures([[s.shared,'Shared IDs'],[s.dispositions.Added,'Lookup rows added'],[s.withheld,'Withheld totals']]),el('h2','',s.shared+' shared IDs'+(changes?' · Preview only':'')),
    el('p','muted',data.baseline.shared+' original · '+data.current.shared+' approved · '+policyText(data.approved)),
    !count && el('p','lead',s.dispositions['Blank amount']+' blank amounts · '+s.dispositions['Invalid amount']+' invalid amounts · '+s.dispositions['Held with group']+' rows held with their group'),
    !!s.withheld && el('p','warning','Total withheld leaves Total blank. '+s.partials+' partial totals include readable amounts only. N counts unreadable rows, excluding blanks. No partial appears without valid amounts or outside supported precision. Check Lookup rows.'),
    !count && !!s.shared && !s.usable && el('p','warning','No totals could be calculated. Use Change amount column or choose Count rows only under Change calculation.'),
    el('p',s.repeated ? 'warning':'muted',s.repeated+' repeated main rows. Shared '+(count?'count':'total')+' · do not add these rows together. Use By ID once per shared ID.'),
    ...slots.map(i => {
      const c = s.counts[i]
      return el('p','',el('strong','',t.full[i]),' · '+(c.excluded+c.collision+c.alone+c.shared)+' rows = '+
        c.shared+' shared + '+c.alone+' without a counterpart + '+c.collision+' blocked by collision + '+c.excluded+' excluded')
    }),
    el('p','muted','No matching rows means zero. Excluded IDs and collisions leave results blank.' + (count ? '' : ' Invalid amounts withhold the entire total.')))
  if (downloading) {
    const save = button(count ? 'Download counts workbook' : 'Download totals workbook',b=>dispatch({kind:'export',book:count ? 'counts' : 'totals'},b),'primary')
    save.id = count ? 'counts' : 'totals'
    const sizes = s.counts.map(c=>c.alone+c.excluded+c.shared+c.collision)
    return el('div','stack',intro,stats,el('p','lead','Main result · '+sizes[0]+' rows | By ID · '+s.shared+' rows | Lookup rows · '+sizes[1]+' rows'),
      el('details','',el('summary','','Output columns'),...data.sheets.map(s=>el('section','',
        el('h3','',s.name),...s.headers.map(h=>el('p','',h))))),
      el('p','','This workbook contains file names and original data. Save it somewhere private.'),el('div','actions',save,button('Back to review',toggle)))
  }
  const next = button('Continue to download',toggle,'primary'), undo = button('Undo',()=>dispatch({kind:'undo'}))
  next.id = 'continue'
  next.disabled = !!changes
  undo.id = 'undo'
  undo.disabled = !!changes || !data.canUndo
  const rows = el('section','rows')
  rows.id = 'rows'
  if (data.initial) showGroupPage(rows,data.initial,dispatch)
  const body = el('div','results',stats,changes && approval(data,dispatch),
    el('p','','Repeated transactions count separately. Check that each belongs here.'),
    el('div','actions',...(['groups','amounts','repeated','outside','all'] as const).filter(key=>!count || key !== 'amounts').map(key=>inspect(key,dispatch))),
    rows,table(changes ? 'Proposed main result' : 'Main result preview',data.headers,data.rows))
  body.id = 'decisions'
  return el('div','',el('div','toolbar',intro,el('div','actions',undo,next)),
    el('div','report-grid',el('aside','panel',editor(data,dispatch,!count),button('Discard draft',()=>dispatch({kind:'discard'}),'plain')),body))
}
