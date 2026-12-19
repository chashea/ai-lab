import {readdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const text=name=>readFileSync('dist/'+name,'utf8');
assert.ok(text('index.html').includes('data-local-office'));
assert.match(text('office.js'),/http:\/\/127\.0\.0\.1:3100\/api\/site/);
assert.ok(text('corrected.js').length<250);
for (const file of readdirSync('dist',{recursive:true})) {
  assert.doesNotMatch(file,/\.env|sqlite|demo-data|\.json|\.mjs|\.db|\.pdf/);
  if (/\.js$/.test(file))execFileSync(process.execPath,['--check','dist/'+file]);
  if (/\.(js|html|css|svg)$/.test(file))assert.doesNotMatch(text(file),/sk-[\w-]{25,}|vs_[\w-]{20,}|agent_[\w-]{24,}|Jordan Lee|Public Speaking \||Cumulative GPA: [0-9]/);
}
console.log('Private dashboard assets checked');
