// Fictional Fall 2027 cases. These events describe demo history only.
const cases = [
  // Name, school, GPA, workflow, portal publication, review scenario
  ['Amara Brooks','Northgate Academy','3.84','Admit','posted'],
  ['Avery Patel','Fox Run High School','3.27','Waitlist','posted','confirmed'],
  ['Ben Torres','Elm Harbor College','3.61','Follow-up',null,'grade'],
  ['Camille Foster','Silver Lake High School','3.73','Admit'],
  ['Dante Wells','Hillcrest Preparatory','2.81','Deny','posted'],
  ['Eden Wu','Briarwood School','3.44','Reviewed',null,'confirmed'],
  ['Elliot James','Valley Ridge College','3.54','Unreviewed',null,'repeat'],
  ['Fatima Noor','Maple Grove High School','3.92','Admit','posted'],
  ['Grace Okafor','East River Academy','3.18','Waitlist'],
  ['Hugo Diaz','Canyon View High School','2.94','Deny',null],
  ['Imani Blake','Oak Hollow School','3.68','Admit','posted','confirmed'],
  ['Jules Kim','Willow Creek College','3.03','Waitlist',null],
  ['Kai Bennett','Summit Ridge Academy','3.56','Admit','posted'],
  ['Leah Ramos','Northgate Academy','3.81','Reviewed'],
  ['Micah Singh','Harbor Point School','3.48','Waitlist','posted'],
  ['Nadia Park','Lakewood Preparatory','3.77','Admit','posted'],
  ['Owen Ellis','Ashford High School','2.75','Deny'],
  ['Priya West','Brookside College','3.35','Follow-up',null,'copy'],
  ['Zoe Carter','Redwood Arts Academy','3.88','Admit','posted'],
  ['Casey Nguyen','Harbor Ridge School','3.28','Unreviewed'],
  ['Morgan Park','Riverbend High School','3.28','Unreviewed'],
];

const subjects = [
  ['English Composition','Statistics','Environmental Science','World History'],
  ['Literature','Calculus','Biology','Digital Media'],
  ['Creative Writing','Precalculus','Chemistry','Economics'],
  ['Public Speaking','Algebra II','Physics','US History'],
];
const officers = ['Morgan Chen','Renee Hudson','Jamie Flores','Devon Grant'];
const reasons = {
  Admit:'Final coursework verified. The reported GPA meets the admission threshold in SU-201.',
  Waitlist:'The complete transcript places the reported GPA in the SU-201 waitlist range.',
  Deny:'The final GPA falls below the SU-201 waitlist threshold. The original record was verified.',
};

export const cohort = cases.map(([name,school,gpa,stage,delivery,scenario],i)=>{
  const id = 'fall27-'+String(i+1).padStart(2,'0');
  const email = name.toLowerCase().replace(' ','.')+'@example.org';
  const date = offset=>new Date(Date.UTC(2026,11,16-Math.floor(i/3),14+i%3,7*i%53+offset)).toISOString();
  const grades = gpa>=3.7 ? ['A','A-','A','B+'] : gpa>=3.5 ? ['A-','B+','B+','A'] :
    gpa>=3 ? ['B','A-','B+','B'] : ['B-','C+','B','B-'];
  const credits = school.endsWith('College') ? '3 credits' : '1 credit';
  const lines = subjects[i%subjects.length].map((course,j)=>
    course+' | '+(scenario==='grade' && j===0 ? '' : grades[j])+' | '+credits);
  if (scenario==='repeat') lines.push(lines[2]);
  const text = ['FICTIONAL DEMO — '+school,scenario==='copy'?'Unofficial transcript':'Final transcript',
    'Fall 2025',...lines.slice(0,2),'Spring 2026',...lines.slice(2),'Cumulative GPA: '+gpa].join('\n');
  const secondReview = ['repeat','confirmed'].includes(scenario) ? {
    reviewer:officers[(i+1)%4],requestedAt:date(-1350),
    note:scenario==='repeat' ? 'Verify whether the two Chemistry entries in Spring 2026 represent separate attempts.' : 'Please verify the cumulative GPA against the original.',
    ...(scenario==='confirmed' && {feedback:'Confirmed the reported GPA of '+gpa+' against the final transcript.',completedAt:date(-80)}),
  } : null;
  const decision = reasons[stage] ? {outcome:stage,reason:reasons[stage],reviewer:officers[i%4],recordedAt:date(0)} : null;
  const publishedAt = delivery==='posted' || stage==='Follow-up' ? date(16+i) : null;
  return {id,name,email,school,content:Buffer.from(text),receivedAt:date(-2880),status:decision?'Reviewed':stage,secondReview,decision,publishedAt};
});
