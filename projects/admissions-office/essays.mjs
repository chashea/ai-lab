import {essays,prompt} from './fixtures/essays.mjs';

export function seedEssays(db,records) {
  db.exec(`CREATE TABLE IF NOT EXISTS student_essays (
    transcript_id TEXT PRIMARY KEY REFERENCES transcripts(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL, body TEXT NOT NULL
  ) STRICT`);
  const insert=db.prepare(`INSERT INTO student_essays
    SELECT id,?,? FROM transcripts WHERE id=? AND scope=? AND type='txt'
    AND applicant_name=? AND email=? AND school=? AND content=?`);
  for (const r of records) {
    if (!essays[r.id]) continue;
    const add=(key,scope)=>insert.run(prompt,essays[r.id],key,scope,r.name,r.email,r.school,r.content);
    add(r.id,'demo');
    if (r.id.startsWith('sample-')) add('staff-'+r.id,'staff');
  }
}

export async function reviewEssay(essay,advisor,signal) {
  if (!essay?.body?.trim()) return null;
  const {prompt,body}=essay;
  const original={prompt,body};
  if (!advisor) return original;
  const sentences=body.split(/(?<=[.!?])\s+/);
  try {
    const result=await advisor({stage:'essay',prompt,sentences},'',signal);
    const {summary,action,reflection,question}=result;
    if (![summary,question].every(x=>typeof x==='string' && x.trim() && x.length<=400) ||
        !action || !reflection || !sentences.includes(action) || !sentences.includes(reflection) || action===reflection) return original;
    return {...original,findings:{summary,action,reflection,question}};
  } catch {
    signal?.throwIfAborted();
    return original;
  }
}
