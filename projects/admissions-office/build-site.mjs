// Build only the private browser client. No student data, corrections or server code.
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {corrected} from './public/corrected.js';
const project=process.argv[2] || '.admissions-data/private-office-site';
const dist=join(project,'dist');
mkdirSync(join(dist,'assets'),{recursive:true});
for(const name of ['office.css','office.js','dashboard.js','followup.js','changes.js','second-review.js','campus.svg',
  'assets/dm-sans.woff2','assets/playfair.woff2','assets/dm-sans-OFL.txt','assets/playfair-OFL.txt'])
  copyFileSync(join('public',name),join(dist,name));
const html=readFileSync('public/office.html','utf8').replace('<html lang="en">','<html lang="en" data-local-office>')
  .replace('id="login"','id="login" hidden').replace('Loading applicant records…','Connecting to your Mac…');
writeFileSync(join(dist,'index.html'),html);
const flags=Object.fromEntries(Object.keys(corrected).filter(id=>id!=='partial').map(id=>[id,true]));
writeFileSync(join(dist,'corrected.js'),'export const corrected = '+JSON.stringify(flags)+';\n');
copyFileSync('site-check.mjs',join(project,'check.mjs'));
