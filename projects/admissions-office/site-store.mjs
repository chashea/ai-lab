import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import {corrected} from './public/corrected.js';
import {fixtures,revisionFile} from './record-handler.mjs';

// Only bundled fictional records are eligible for this private portfolio workflow.
export function localFixtures(){
  const rows=[],blobs=new Map();
  for(const {row,bytes} of fixtures().values()){
    rows.push(row);
    blobs.set(row.blob,bytes);
    const id=row.person.id;
    if(corrected[id])for(const partial of id==='sample-2'?[false,true]:[false]){
      const file=revisionFile(id,partial);
      blobs.set(file.name,file.bytes);
    }
  }
  return {rows,blobs};
}

export function siteStore(dir,initial) {
  mkdirSync(dir,{recursive:true,mode:0o700});
  const path=join(dir,'site.sqlite');
  const db=new DatabaseSync(path);
  chmodSync(path,0o600);
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, body TEXT NOT NULL CHECK(json_valid(body)),version INTEGER NOT NULL DEFAULT 1) STRICT;
    CREATE TABLE IF NOT EXISTS documents(name TEXT PRIMARY KEY, content BLOB NOT NULL) STRICT;`);
  if(!db.prepare('SELECT 1 FROM records LIMIT 1').get()){
    const {rows,blobs}=initial ?? localFixtures();
    const add=db.prepare('INSERT INTO records(id,body) VALUES(?,?)');
    const insert=db.prepare('INSERT INTO documents VALUES(?,?)');
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const row of rows)add.run(row.person.id,JSON.stringify(row));
      for(const [name,bytes] of blobs)insert.run(name,bytes);
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');db.close();throw e;}
  }
  return {
    list:()=>db.prepare('SELECT body FROM records').all().map(r=>JSON.parse(r.body)),
    get(id){
      const r=db.prepare('SELECT body,version FROM records WHERE id=?').get(id);
      return {row:JSON.parse(r.body),etag:r.version};
    },
    put(row,etag){
      const result=db.prepare('UPDATE records SET body=?,version=version+1 WHERE id=? AND version=?')
        .run(JSON.stringify(row),row.person.id,etag);
      if (!result.changes)throw Object.assign(Error('Stale record'),{status:412});
    },
    blob:name=>Buffer.from(db.prepare('SELECT content FROM documents WHERE name=?').get(name).content),
    close:()=>db.close()
  };
}
