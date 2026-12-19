const $=id=>document.getElementById(id);
function add(parent,tag,text,cls){
  const node=document.createElement(tag);
  node.textContent=text;
  if(cls)node.className=cls;
  parent.append(node);
  return node;
}
const percent=(n,d)=>d?Math.round(100*n/d)+'%':'—';
const labels={agree:'Agree',correction:'Correction',uncertain:'Uncertain',approved:'Active',logged:'Feedback only',pending:'Needs approval',dismissed:'Dismissed',retired:'Retired'};
const routes={ready:'Ready for review',followUp:'Request documents',manual:'Manual verification',second:'Second review'};

export function reviewFeedback(data,id,api){
  const panel=$('ai-feedback'),sample=data.measurement;
  panel.hidden=false;
  panel.replaceChildren();
  add(panel,'h3','AI review feedback');
  if(!sample){
    add(panel,'p','Feedback is available for newly measured AI reviews.','note');
    return;
  }
  const used=sample.memory.cards;
  add(panel,'p',used.length?'Approved guidance supplied to this review':sample.memory.status==='unavailable'?
    'Guidance unavailable for this review. Check the policy references.':'No additional guidance supplied.','note');
  for(const card of used)add(panel,'p',card.policy+' · '+card.text,'ai-guidance');
  const wrapper=add(panel,'details','');
  add(wrapper,'summary','Give feedback on this review');
  const form=add(wrapper,'form','');
  const select=(title,items)=>{
    const field=add(add(form,'label',title),'select','');
    for(const [key,text] of items)field.add(new Option(text,key));
    return field;
  };
  const rating=select('Assessment',[['','Choose an assessment'],['agree','Agree with the review'],['correction','Needs a correction'],['uncertain','Uncertain']]);
  rating.required=true;
  const extraction=select('Transcript extraction',[['unchecked','Not checked'],['correct','All fields correct'],['incorrect','One or more errors']]);
  const note=add(add(form,'label','Private officer note'),'textarea','');
  note.maxLength=600;
  note.rows=3;
  const topic=select('Propose a policy reminder',[['','Feedback only'],...data.guidanceOptions.map(c=>[c.id,c.policy+' · '+c.title])]);
  const preview=add(form,'p','','ai-guidance');
  topic.onchange=()=>{
    preview.hidden=!topic.value;
    preview.textContent=data.guidanceOptions.find(c=>c.id===topic.value)?.text||'';
  };
  topic.onchange();
  add(form,'p','Notes stay in the office. Only the wording above can be shared with the agent after approval in AI Performance.','note');
  const button=add(form,'button','Save feedback','ai-primary');
  const status=add(wrapper,'p','','note');
  status.setAttribute('role','status');
  form.onsubmit=async event=>{
    event.preventDefault();
    if(rating.value==='correction'&&!topic.value&&!note.value.trim()){
      status.textContent='Describe the correction or select a reminder.';return;
    }
    button.disabled=true;
    try{
      const result=await api('feedback',{id,reviewId:sample.reviewId,rating:rating.value,extraction:extraction.value,note:note.value,topic:topic.value});
      source='live';
      $('ai-filter').value='all';
      form.hidden=true;
      status.textContent=result.status==='pending'?'Saved. Review the proposal in AI Performance.':'Feedback saved.';
    }catch(error){status.textContent=error.message;button.disabled=false;}
  };
}

let request=0,source;
export async function performanceTab(api){
  const sequence=++request;
  const message=$('ai-message'),metrics=$('ai-metrics'),list=$('ai-items'),filter=$('ai-filter');
  metrics.replaceChildren();
  list.replaceChildren();
  filter.onchange=null;
  message.textContent='Loading review history…';
  const switchTo=mode=>{
    source=mode;
    filter.value='all';
    performanceTab(api);
  };
  $('ai-demo').onclick=()=>switchTo('demo');
  $('ai-live').onclick=()=>switchTo('live');
  $('ai-refresh').onclick=()=>performanceTab(api);
  try{
    let data=source==='demo'?await api('performanceDemo'):await api('performance');
    if(sequence!==request)return;
    if(!source && !data.feedback.length && !data.stats.reviews && !data.stats.decisions)
      data=await api('performanceDemo');
    const {stats:s,feedback,cards,demo=false}=data;
    if(sequence!==request)return;
    source=demo?'demo':'live';
    $('ai-demo').setAttribute('aria-pressed',demo);
    $('ai-live').setAttribute('aria-pressed',!demo);
    $('ai-source-note').textContent=demo?'Fictional Fall 2027 reviews · Read-only examples, separate from live metrics and AI memory.':'Live office activity · Measured reviews and saved officer feedback.';
    $('guidance-help').hidden=demo;
    const metric=(title,value,caption)=>{
      const box=add(metrics,'div',title);
      add(box,'strong',value);
      add(box,'span',caption);
    };
    metric('Decision agreement',percent(s.matched,s.decisions),s.matched+' of '+s.decisions+' comparable decisions');
    metric('Override rate',percent(s.overrides,s.decisions),s.overrides+' officer overrides');
    metric('Extraction accuracy',percent(s.accurate,s.extractionChecks),s.accurate+' of '+s.extractionChecks+' checked transcripts');
    metric('Average AI review',s.averageMs===null?'—':(s.averageMs/1000).toFixed(1)+' s',s.reviews+' measured applications');
    metric('Corrections',s.corrections,feedback.length+' feedback entries');
    metric('Awaiting approval',s.pending,feedback.filter(x=>x.status==='approved').length+' active reminders');
    message.textContent='';
    function render(){
      list.replaceChildren();
      const items=feedback.filter(x=>filter.value==='overrides' ? x.compared && ['Admit','Waitlist','Deny'].includes(x.sample.outcome) && x.sample.outcome!==x.decision : filter.value==='all'||filter.value===x.status)
        .sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending'));
      if(!items.length){
        add(list,'h3',feedback.length?'No matching feedback':'Start with a transcript review');
        add(list,'p',feedback.length?'Change the filter to see other entries.':'Open a transcript and select “Give feedback on this review” beneath the officer summary. Proposals appear here for separate approval.','note');
      }
      for(const entry of items){
        const item=add(list,'article','');
        const card=cards.find(x=>x.id===entry.topic&&x.version===entry.version);
        const head=add(item,'div','','bar');
        add(head,'h3',demo ? entry.applicant+' · '+(card?.title||'Review feedback') : card?.title||'Review feedback');
        add(head,'span',labels[entry.status],'ai-state '+entry.status);
        add(item,'p',labels[entry.rating]+' · '+(demo?entry.reviewer:entry.application)+' · '+new Date(entry.at).toLocaleString(),'note');
        add(item,'p','AI review · '+(entry.sample.outcome||routes[entry.sample.route]||'Manual review')+'   /   Officer · '+(entry.decision||'Pending'));
        if(entry.decision&&!entry.compared)add(item,'p','This review was not paired with the final decision for performance reporting.','note');
        if(entry.compared && entry.sample.outcome && entry.sample.outcome!==entry.decision)add(item,'strong','Decision override','ai-override');
        if(entry.note)add(item,'p',(demo?'Officer note · ':'Private note · ')+entry.note);
        if(entry.second)add(item,'p','Second reviewer · '+entry.second);
        if(card)add(item,'p',card.policy+' · v'+card.version+' · '+card.text,'ai-guidance');
        if(demo)continue;
        function control(op,title){
          const button=add(item,'button',title,op==='approve'?'ai-primary':'');
          button.onclick=async()=>{
            if(!confirm(title+'? '+(op==='approve'?'Only the policy reminder will be indexed.':op==='retire'?'Future reviews will exclude this entry.':'This will keep the feedback private.')))return;
            const controls=item.querySelectorAll('button');
            controls.forEach(x=>x.disabled=true);
            const result=add(item,'p',op==='approve'?'Indexing approved guidance…':'Saving…','note');
            result.setAttribute('role','status');
            try{
              await api('moderate',{reviewId:entry.reviewId,topic:entry.topic,version:entry.version,operation:op,confirmed:true});
              await performanceTab(api);
            }catch(error){result.textContent=error.message;controls.forEach(x=>x.disabled=false);}
          };
        }
        if(entry.status==='pending'){
          if(card)control('approve','Approve guidance');
          control('dismiss','Dismiss proposal');
        }
        if(entry.status==='approved')control('retire','Retire guidance');
      }
    }
    filter.onchange=render;
    render();
  }catch(e){if(sequence===request)message.textContent=e.message;}
}
