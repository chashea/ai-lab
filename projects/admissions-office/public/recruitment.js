// Example outreach markets also appear when the cohort has no residents there.
const markets=[['Harrisburg','PA'],['Durham','NC'],['Annapolis','MD'],['Charlottesville','VA']];
export function recruitment(records,goal=3,state=''){
  const areas=new Map(),states=new Set();
  let unknown=0;
  function include(city,code,record){
    const label=city+', '+code;
    states.add(code);
    if(state && code!==state)return;
    if(!areas.has(label))areas.set(label,{label,city,state:code,people:[],schools:new Set()});
    if(record){
      const area=areas.get(label);
      area.people.push(record);
      if(record.school)area.schools.add(record.school);
    }
  }
  for(const r of records){
    const {city,state:code}=r.homeArea||{};
    if(!city||!code){unknown++;continue;}
    include(city,code,r);
  }
  if(records.length)for(const [city,code] of markets)include(city,code);
  const rows=[...areas.values()].map(area=>({...area,count:area.people.length,gap:Math.max(0,goal-area.people.length)}))
    .sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label));
  return {rows,states:[...states].sort(),unknown,total:rows.reduce((n,r)=>n+r.count,0),
    represented:rows.filter(r=>r.count).length,below:rows.filter(r=>r.gap).length};
}

export function createRecruitment(root){
  const find=id=>root.querySelector('#'+id);
  const state=find('area-state'),goal=find('area-goal'),chart=find('area-chart'),details=find('area-detail');
  let records=[],selected='',visible=[];
  function add(parent,tag,text,cls){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    el.textContent=text;
    parent.append(el);
    return el;
  }
  function select(row){
    selected=row.label;
    for(const button of chart.children)button.setAttribute('aria-pressed',button.dataset.area===selected);
    details.replaceChildren();
    add(details,'div','Outreach planning','area-kicker');
    add(details,'h2',row.label);
    add(details,'p',row.count+' of '+goal.value+' applications · '+(row.gap?row.gap+' below goal':'Goal reached'),'area-score');
    add(details,'h3',!row.count?'Explore a new market':row.gap?'Consider a school visit':'Stay connected');
    add(details,'p',!row.count?'No applications yet. Contact local counselors about interest in a virtual information session before booking travel.':
      row.gap?'Ask counselors at the schools below about a joint visit. Check inquiry numbers and travel costs before scheduling.':
      'This city meets the current goal. Share upcoming events with counselors and review interest before adding a trip.');
    if(row.count){
      add(details,'h3','Schools attended by applicants ('+row.schools.size+')');
      const list=add(details,'ul','');
      for(const school of [...row.schools].sort()){
        const item=add(list,'li',school);
        add(item,'span',row.people.filter(p=>p.school===school).map(p=>p.name).join(', '));
      }
    }
  }
  function draw(){
    const result=recruitment(records,Number(goal.value),state.value);
    find('area-total').textContent=result.total;
    find('area-represented').textContent=result.represented;
    find('area-below').textContent=result.below;
    find('area-note').textContent=result.unknown?result.unknown+' applicants without a home city excluded from all regions.':'';
    visible=result.rows.filter(r=>!find('area-only').checked||r.gap);
    const max=Math.max(Number(goal.value),...visible.map(r=>r.count));
    chart.replaceChildren();
    for(const row of visible){
      const button=add(chart,'button','');
      button.dataset.area=row.label;
      button.setAttribute('aria-controls','area-detail');
      add(button,'span',row.label);
      const track=add(button,'span','','area-track');
      track.style.setProperty('--target',100*Number(goal.value)/max+'%');
      const bar=add(track,'span','','area-fill');
      bar.style.width=100*row.count/max+'%';
      add(button,'b',row.count);
      add(button,'span',!row.count?'No applications':row.gap?row.gap+' below':'Goal met','area-badge');
      button.dataset.level=row.count?(row.gap?'low':'met'):'none';
      button.onclick=()=>{
        select(row);
        if(matchMedia('(max-width:920px)').matches)details.scrollIntoView({block:'start'});
      };
    }
    details.replaceChildren();
    if(visible.length)select(visible.find(r=>r.label===selected)||visible.find(r=>r.count&&r.gap)||visible[0]);
    else add(chart,'p',!records.length?'No records loaded. Refresh the queue.':'No cities below this goal.','note');
    details.hidden=!visible.length;
  }
  for(const el of [state,goal,find('area-only')])el.onchange=draw;
  return rows=>{
    records=rows;
    const current=state.value;
    state.replaceChildren(new Option('All states',''));
    for(const code of recruitment(rows).states)state.add(new Option(code,code));
    if([...state.options].some(o=>o.value===current))state.value=current;
    draw();
  };
}
