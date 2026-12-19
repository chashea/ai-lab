import {letters} from './fixtures/teachers.mjs';

export function seedLetters(db,records) {
  db.exec(`CREATE TABLE IF NOT EXISTS teacher_letters (
    transcript_id TEXT NOT NULL REFERENCES transcripts(id) ON DELETE CASCADE,
    teacher TEXT NOT NULL, course TEXT NOT NULL, body TEXT NOT NULL,
    PRIMARY KEY(transcript_id,teacher,course)
  ) STRICT`);
  const insert=db.prepare(`INSERT INTO teacher_letters
    SELECT id,?,?,? FROM transcripts WHERE id=? AND scope=? AND type='txt'
    AND applicant_name=? AND email=? AND school=? AND content=?`);
  for (const {id,teacher,course,body} of letters) {
    const r=records.find(record=>record.id===id);
    if (!r) continue;
    const add=(key,scope)=>insert.run(teacher,course,body,key,scope,r.name,r.email,r.school,r.content);
    add(id,'demo');
    if (id.startsWith('sample-')) add('staff-'+id,'staff');
  }
}

// References are optional. Only verified quotes inform SU-205. Letters stay out of portal drafts.
export async function reviewLetters(entries,advisor,signal) {
  if (!entries.length || !advisor) return entries;
  const choices=entries.map(({body})=>body.split(/(?<=[.!?])\s+/));
  try {
    const result=await advisor({stage:'letters',choices},'',signal);
    return entries.map((entry,i)=>{
      const quote=result?.quotes?.[i];
      return quote && choices[i].includes(quote) ? {...entry,quote} : entry;
    });
  } catch {
    signal?.throwIfAborted();
    return entries;
  }
}
