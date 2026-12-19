const heading = 'Extracurricular activities';
export function appendActivities(content,lines) {
  return Buffer.from([content.toString().trimEnd(),'',heading,...lines].join('\n'));
}

// Keep the source intact for evidence while isolating academic data for the reader.
export function splitTranscript(source) {
  const marker = /^Extracurricular activities\s*$/im.exec(source);
  const activities = [];
  if (!marker) return {academic:source,activities};
  for (const evidence of source.slice(marker.index+marker[0].length).split(/\r?\n/)) {
    if (!evidence.trim()) continue;
    const [organization,role,dates,...detail] = evidence.split('|').map(v=>v.trim());
    activities.push({organization,role,dates,description:detail.join(' | '),evidence});
  }
  return {academic:source.slice(0,marker.index).trimEnd(),activities};
}

const fields = ['organization','role','dates','description'];
export async function checkActivities(activities,reader,signal) {
  if (!activities.length) return null;
  const seen = new Set();
  const entries = activities.map(item=>{
    const key = item.evidence.toLowerCase().replace(/\s+/g,' ').trim();
    const repeated = seen.has(key);
    seen.add(key);
    return {missing:fields.filter(field=>!item[field]?.trim()),repeated};
  });
  if (reader && activities.length<=40) {
    try {
      const result = await reader(activities.map(a=>a.evidence),signal);
      const matches = result.entries.length === entries.length && entries.every((expected,i)=>{
        const item = result.entries[i];
        return item.evidence === activities[i].evidence && item.repeated === expected.repeated &&
          item.missing.length===expected.missing.length && expected.missing.every(field=>item.missing.includes(field));
      });
      if (matches) return {mode:'OpenAI',entries:result.entries.map(({missing,repeated})=>({missing,repeated}))};
    } catch { signal.throwIfAborted(); }
  }
  return {mode:'Local checklist',entries};
}
