import {cohort} from './cohort.mjs';
import {performance} from '../feedback.mjs';
import {findCard} from '../guidance.mjs';

// Synthetic review history. Decisions, staff and dates come from the Fall 2027 fixtures.
// Each example has an independently specified recommendation and review duration in seconds.
const examples=[
  ['01','Admit',32,'The 3.84 cumulative GPA matches the final transcript. The Model UN resolution is a useful example of sustained work.'],
  ['02','Admit',54,'The first pass read 3.72. The second reviewer confirmed 3.27 on the original. I kept the waitlist decision and flagged the transposed digits.','gpa','pending','incorrect'],
  ['04','Admit',27,'The Algebra II reference describes a spreadsheet comparing fixed and variable costs. That is stronger evidence than the treasurer title alone.','references','approved'],
  ['05','Deny',43,'The review counted three productions as three years. The stage crew dates cover two years. The final decision stands.','activities','pending','correct','correction'],
  ['08','Admit',34,'The report connected the coding workshops to mentoring and cited the Physics reference. I verified both sources.'],
  ['09','Waitlist',39,'The ACT was reported and the SAT was left blank. The review correctly treated the absent score as neutral.','tests','approved'],
  ['10','Deny',48,'I checked the reported 2.94 against the final transcript. The note about volunteer training is supported by the activity record.'],
  ['11','Admit',36,'The second reader confirmed 3.68. The review kept the literary magazine work separate from the writing sample.','essay','dismissed'],
  ['12','Waitlist',52,'The review listed one credit for Technical Drawing. Willow Creek lists three. I corrected the credit value and kept the waitlist decision.','fields','approved','incorrect'],
  ['13','Admit',25,'The verified GPA is 3.56. The Statistics reference supports the summary. No clarification needed.','','logged','unchecked'],
  ['15','Admit',57,'The summary described a multiyear chess league. The record shows 2025–2026. I retained the waitlist outcome after checking the dates.','activities','logged','correct','correction'],
  ['16','Admit',30,'The math team dates and Algebra II example both match the application. No additional documents needed.'],
  ['17','Deny',40,'No ACT score was submitted. The officer summary correctly focused on the reported coursework and GPA.','tests','retired'],
  ['19','Admit',37,'The choreography example is specific, but the review could distinguish the essay reflection from the activity description.','essay','logged','unchecked','uncertain']
];

export function demoPerformance(){
  const rows=[],entries=[];
  for(const [num,outcome,seconds,note,topic='',status='logged',extraction='correct',rating] of examples){
    const id='fall27-'+num;
    const {name,decision,secondReview}=cohort.find(c=>c.id===id);
    const reviewId='demo-'+id;
    const sample={reviewId,preDecision:true,outcome,ms:seconds*1000};
    rows.push({person:{id},state:{decision,secondReview},latestAI:sample,decisionAI:sample});
    entries.push({reviewId,application:id,applicant:name,reviewer:decision.reviewer,at:decision.recordedAt,sample,
      rating:rating||(extraction==='incorrect'?'correction':'agree'),extraction,note,topic,status,version:findCard(topic)?.version});
  }
  return {...performance(rows,entries),demo:true};
}
