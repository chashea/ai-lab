import { validEmail } from './public/followup.js';
import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile, readdir, unlink, stat } from 'node:fs/promises';
import { join } from 'node:path';

const valid = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
const lifetime = 3600000;

export function vault(dir = '.admissions-data') {
  async function purge() {
    const names = await readdir(dir).catch(() => []);
    for (const name of names) {
      if (/^[a-f0-9]{64}\.mail$/.test(name)) {
        const exists = await stat(join(dir,name.slice(0,-5))).catch(e => {
          if (e.code !== 'ENOENT') return true;
        });
        if (!exists) await unlink(join(dir,name)).catch(() => {});
        continue;
      }
      if (!valid(name)) continue;
      const file = join(dir,name);
      const info = await stat(file).catch(() => null);
      if (info && Date.now() - info.mtimeMs >= lifetime) {
        await unlink(file).catch(() => {});
        await unlink(file+'.mail').catch(() => {});
      }
    }
  }
  const timer = setInterval(purge,60000);
  timer.unref();
  void purge();
  return {
    close: () => clearInterval(timer),
    async keys() {
      const names = await readdir(dir).catch(() => []);
      return names.filter(valid);
    },
    async save(body, demo = false) {
      const {name,email} = body?.applicant ?? {};
      if (typeof name !== 'string' || !name.trim() || name.length > 100 ||
          /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name) || !validEmail(email)) return null;
      const applicant = {name:name.trim(),email};
      if (typeof body?.data !== 'string' || !/^[a-zA-Z0-9+/]+={0,2}$/.test(body.data)) return null;
      const bytes = Buffer.from(body.data,'base64');
      if (!bytes.length || bytes.length > 2097152) return null;
      if (body.type === 'pdf') {
        if (!bytes.subarray(0,5).equals(Buffer.from('%PDF-')) || !bytes.subarray(-1024).includes('%%EOF')) return null;
      } else if (body.type !== 'txt' || bytes.length > 32000 || !bytes.toString().trim()
        || /[\u0000\uFFFD]/.test(bytes.toString())) return null;
      const token = randomBytes(32).toString('hex');
      await mkdir(dir,{recursive:true,mode:0o700});
      await writeFile(join(dir,token), JSON.stringify({applicant,demo,type:body.type,data:body.data,expires:Date.now()+lifetime}),{flag:'wx',mode:0o600});
      return {token};
    },
    async load(token) {
      if (!valid(token)) return null;
      const file = await readFile(join(dir,token),'utf8').catch(() => null);
      if (!file) return null;
      const doc = JSON.parse(file);
      return Date.now() < doc.expires ? doc : null;
    },
    async history(token) {
      if (!valid(token)) return [];
      const log = await readFile(join(dir,token+'.mail'),'utf8').catch(e => {
        if (e.code !== 'ENOENT') throw e;
        return '';
      });
      const latest = new Map();
      for (const line of log.trim().split('\n').filter(Boolean)) {
        const event = JSON.parse(line);
        latest.set(event.id + event.attemptedAt,event);
      }
      return [...latest.values()].reverse();
    },
    async log(token,event) {
      if (!valid(token)) throw new Error('Invalid record');
      const path = join(dir,token+'.mail');
      await appendFile(path,JSON.stringify(event)+'\n',{mode:0o600,flush:true});
      if (!await this.load(token)) await unlink(path).catch(() => {});
    },
    async remove(token) {
      if (!valid(token)) return false;
      for (const name of [token,token+'.mail']) {
        await unlink(join(dir,name)).catch(error => { if (error.code !== 'ENOENT') throw error; });
      }
      return true;
    },
  };
}
