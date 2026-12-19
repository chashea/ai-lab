import {readFileSync} from 'node:fs';

import {criteriaId,activityId,alignmentId,rigorId,supportId,searchPolicies as search} from './policy-search.mjs';
export {criteriaId,activityId,alignmentId,rigorId,supportId};
export const searchPolicies=(...args)=>search(policies,...args);
export const policies = ['SU-101','SU-102','SU-103','SU-104',criteriaId,activityId,alignmentId,rigorId,supportId].map(id => {
  const filename = id+'.txt';
  const text = readFileSync(new URL('./policies/'+filename,import.meta.url),'utf8').trim();
  const [heading,quote] = text.split('\n');
  return {id,filename,text,title:heading.split(' | ').at(-1),quote};
});
