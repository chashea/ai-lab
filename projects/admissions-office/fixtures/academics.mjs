// SAT total, ACT composite and electives. Scores are optional display fields.
const profiles = {
  'fall27-20':[null,null,'Studio Art','Design Basics'],
  'fall27-21':[1280,null,'Geography','Design Basics'],
  'sample-1':[1350,29,'Field Ecology','French II'],
  'sample-2':[null,26,'Media Studies','Writing Workshop'],
  'sample-3':[1440,32,'Digital Circuits','Computer Science I'],
  'sample-4':[1260,28,'News Writing','Photography'],
  'sample-5':[1100,null,'Studio Art','Sports Medicine'],
  'fall27-01':[1480,33,'Global Studies','French II'],
  'fall27-02':[1210,26,'Music Theory','Concert Band'],
  'fall27-03':[1310,null,'Earth Systems','Botany'],
  'fall27-04':[1390,30,'Accounting','Entrepreneurship'],
  'fall27-05':[1120,23,'Theatre Production','Stage Design'],
  'fall27-06':[1320,30,'Comparative Government','Debate'],
  'fall27-07':[null,null,'Outdoor Education','Visual Design'],
  'fall27-08':[1520,34,'Computer Science I','Web Design'],
  'fall27-09':[null,25,'Drawing','Photography'],
  'fall27-10':[1150,24,'Nutrition','Health Science'],
  'fall27-11':[1380,null,'Poetry','Literary Criticism'],
  'fall27-12':[1220,25,'Engineering Design','Technical Drawing'],
  'fall27-13':[1280,29,'Human Anatomy','Exercise Science'],
  'fall27-14':[null,31,'Music Theory','Sociology'],
  'fall27-15':[1410,30,'Discrete Mathematics','Logic'],
  'fall27-16':[1470,33,'Computer Science I','Data Visualization'],
  'fall27-17':[1140,null,'Product Design','Materials Science'],
  'fall27-18':[1250,27,'Psychology','Human Development'],
  'fall27-19':[1370,30,'Choreography','Dance History'],
};

export function expandRecord(r) {
  const [sat,act,first,second]=profiles[r.id];
  const college=r.school.endsWith('College');
  const core=college
    ? ['Academic Writing','College Algebra','General Science','Social Inquiry','Applied Mathematics','Ethics']
    : ['English II','Algebra I','Physical Science','English III','Civics','Earth Science'];
  const titles=[...core.slice(0,3),first,...core.slice(3),second];
  const text=r.content.toString();
  const gpa=Number(text.match(/Cumulative GPA: ([\d.]+)/)?.[1]);
  const grades=gpa>=3.7 ? ['A','A-','A','A','B+','A','A-','A'] :
    gpa<3 ? ['B-','C+','B','B','C+','C','B-','B+'] :
    ['B+','B','A-','A','B','B+','B','A-'];
  const credits=college?'3 credits':r.id==='sample-1'?'0.5 credits':'1 credit';
  const lines=titles.map((title,i)=>[title,grades[i],credits].join(' | '));
  const history=['Fall 2024',...lines.slice(0,4),'Spring 2025',...lines.slice(4)].join('\n');
  const content=Buffer.from(text.replace(/^(Fall|Spring) 20\d\d$/m,term=>history+'\n'+term));
  return {...r,content,sat,act};
}
