// Only these policy-bound, versioned statements may cross the feedback boundary.
export const cards=[
  ['fields','SU-101','Transcript extraction','Check term, course, grade and credits individually. Leave absent fields blank and cite the incomplete course.'],
  ['gpa','SU-102','GPA reporting','Copy only the cumulative GPA reported by the school. Flag a missing GPA for verification.'],
  ['repeat','SU-104','Repeated coursework','Compare both term and course before flagging a duplicate. Preserve the original entries for review.'],
  ['activities','SU-202','Activity evidence','Use explicit participation dates to verify duration. A leadership title alone cannot establish two years of participation.'],
  ['major','SU-203','Major alignment','For Undecided, check every listed course and activity pair equally without inferring an intended major.'],
  ['rigor','SU-204','Course rigor','Check AP, Honors and Dual Enrollment equally. Cite the first qualifying line per distinct subject and verify the B- minimum.'],
  ['references','SU-205','Teacher references','Prefer a verbatim classroom example of an action or assignment over a general endorsement.'],
  ['essay','SU-205','Essay evidence','Cite two distinct passages for action and reflection. Do not infer a reflection from the action alone.'],
  ['tests','SU-205','Optional scores','Keep missing scores neutral. Count qualifying SAT and ACT together as one source and check the other sources independently.']
].map(([id,policy,title,text])=>({id,policy,title,text,version:1}));
export const findCard=id=>cards.find(card=>card.id===id);
export const passage=c=>[c.policy,c.title,c.text].join(' | ');
const filename=c=>'shea-'+c.id+'-v'+c.version+'.txt';
const normalize=s=>s.replace(/\s+/g,' ').trim();
export function guidanceIndex(client,store){
  const remove=async id=>{
    await client.files.delete(id).catch(e=>{if(e.status!==404)throw e;});
  };
  return {
    remove,
    async index(card){
      if(!store)throw Error('Missing guidance store');
      const file=await client.files.create({file:new File([passage(card)],filename(card),{type:'text/plain'}),purpose:'assistants'});
      try{
        let result=await client.vectorStores.files.create(store,{file_id:file.id});
        for(let i=0;i<35&&result.status==='in_progress';i++){
          await new Promise(resolve=>setTimeout(resolve,750));
          result=await client.vectorStores.files.retrieve(file.id,{vector_store_id:store});
        }
        if(result.status!=='completed')throw Error('Index not ready');
        return file.id;
      }catch(error){await remove(file.id).catch(()=>{});throw error;}
    },
    async search(entries,policies,signal){
      const allowed=new Map();
      for(const entry of entries){
        const c=findCard(entry.topic);
        if(entry.status==='approved' && entry.file && c && entry.version===c.version &&
          policies.some(p=>p.id===c.policy))allowed.set(entry.file,c);
      }
      if(!allowed.size)return [];
      const query=['Check grades, repeated courses and cumulative GPA','Check extracurricular participation, major alignment and academic rigor','Verify essay and classroom examples and optional test evidence'];
      const result=await client.vectorStores.search(store,{query,max_num_results:30},
        {signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
      const found=new Set();
      for(const hit of result.data){
        const c=allowed.get(hit.file_id);
        if(c && hit.filename===filename(c) && hit.content.some(x=>x.type==='text'&&normalize(x.text)===passage(c)))found.add(c);
      }
      return [...found];
    }
  };
}

const roles={
  'Transcript reader':['fields','gpa','repeat','tests'],
  'Fictional admissions policy reviewer':['activities'],
  'Fictional course and activity reviewer':['major'],
  'Fictional course rigor reviewer':['rigor'],
  'Teacher reference reader':['references'],
  'Student essay reader':['essay']
};
export function guidanceContext(index,ledger){
  let active=[],status='unavailable';
  const supplied=new Set();
  return {
    async load(policies,signal){
      try{
        const entries=(await ledger.list()).filter(x=>x.status==='approved');
        active=await index.search(entries,policies,signal);
        status=!entries.length?'empty':active.length?'ready':'unavailable';
      }catch{status='unavailable';active=[];}
    },
    instructions(role){
      const items=active.filter(c=>roles[role]?.includes(c.id));
      if(!items.length)return '';
      items.forEach(c=>supplied.add(c));
      return '\nOfficer-approved reminders. Follow the official policies and schema first. Never change thresholds or infer missing evidence.\n'+items.map(passage).join('\n');
    },
    report:()=>({status,cards:[...supplied]})
  };
}
