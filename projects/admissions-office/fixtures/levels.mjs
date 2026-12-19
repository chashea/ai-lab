// Labels for the fictional SQLite seed. Keep original titles for exact migrations.
export const levels = {
  'sample-3': {English:'Dual Enrollment',Physics:'Honors'},
  'sample-4': {'Environmental Science':'AP'},
  'sample-5': {'American History':'Honors',Biology:'AP'},
  'fall27-06': {Calculus:'Dual Enrollment',Biology:'AP'},
  'fall27-14': {Literature:'Honors',Calculus:'Dual Enrollment'},
};

export function labelCourses(id,content) {
  if (!levels[id]) return content;
  return Buffer.from(content.toString().split('\n').map(line=>{
    const level = levels[id][line.split(' | ')[0]];
    return level ? level+' '+line : line;
  }).join('\n'));
}
