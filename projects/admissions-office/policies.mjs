import {readFileSync} from 'node:fs';

export const criteriaId = 'SU-201';
export const activityId = 'SU-202';
export const alignmentId = 'SU-203';
export const rigorId = 'SU-204';
export const supportId = 'SU-205';
export const policies = ['SU-101','SU-102','SU-103','SU-104',criteriaId,activityId,alignmentId,rigorId,supportId].map(id => {
  const filename = id+'.txt';
  const text = readFileSync(new URL('./policies/'+filename,import.meta.url),'utf8').trim();
  const [heading,quote] = text.split('\n');
  return {id,filename,text,title:heading.split(' | ').at(-1),quote};
});

const normalize = text => text.replace(/\s+/g,' ').trim();
export async function searchPolicies(client,store,signal) {
  // Fixed queries keep applicant data out of the index and search logs.
  const {data} = await client.vectorStores.search(store,{
    query:['Transcript course details missing grades term credits','Cumulative GPA reporting optional SAT ACT teacher references and student essay',
      'Official copies and unofficial transcripts','Repeated courses in the same term','Admissions recommendations GPA admit waitlist deny and sustained extracurricular participation and intended major coursework alignment and course rigor AP Honors Dual Enrollment'],
    max_num_results:10,
  },{signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
  return policies.filter(p => data.some(hit => hit.filename === p.filename &&
    hit.content.some(part => part.type === 'text' && normalize(part.text) === normalize(p.text))));
}
