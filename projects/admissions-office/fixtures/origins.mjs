// Fictional self-reported home cities for this cohort. Never infer a home from a school.
const groups=[
  ['Richmond','VA','sample-1 sample-4 01 14 17 21'],
  ['Baltimore','MD','sample-2 02 05 06 09'],
  ['Raleigh','NC','sample-3 04 08 13'],
  ['Norfolk','VA','03 15 20'],
  ['Charlotte','NC','07 16'],
  ['Frederick','MD','11 18'],
  ['Roanoke','VA','sample-5'],
  ['Greensboro','NC','12'],
  ['Pittsburgh','PA','10'],
  ['Philadelphia','PA','19']
];
export const origins=new Map(groups.flatMap(([city,state,ids])=>ids.split(' ').map(key=>
  [key.startsWith('sample')?key:'fall27-'+key,{city,state}])));
