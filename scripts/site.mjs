// Run after npm run verify. Only use the bundled demo's synthetic data.
import { readFileSync, writeFileSync, cpSync, copyFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { ROOT } from './lib/run.mjs';
process.chdir(ROOT);
const read = path => readFileSync(path, 'utf8');
const reports = ['regressed','fixed'].map(which =>
  JSON.parse(read('.verify/report-recovery-' + which + '/report.json')));
assert.equal(reports[0].journeys.digest, reports[1].journeys.digest);
assert.deepEqual(reports.map(r=>r.outcome),['failed','passed']);
const proof = reports.map((r,i)=>{
  assert.equal(r.results.length,2);
  for (const result of r.results) {
    assert.equal(result.file,'journeys/recover-from-invalid-teammate-email.yaml');
    assert.equal(result.status,i?'passed':'failed');
    if(!i) {
      assert.equal(result.failure.step.line,19);
      assert.deepEqual(result.failure.fields.map(f=>f.label),['Project name','Description']);
    }
  }
  return {count:r.results.length,digest:r.journeys.digest,lost:i?[]:r.results[0].failure.fields.map(f=>f.label)};
});
const dir='dist/site/';
mkdirSync(dir,{recursive:true});
cpSync('apps/taskpilot/dist/assets',dir+'assets',{recursive:true});
copyFileSync('apps/taskpilot/dist/index.html',dir+'taskpilot.html');
cpSync('apps/builder/dist',dir+'builder',{recursive:true});
writeFileSync(dir+'builder/index.html',read('apps/builder/dist/index.html').replaceAll('"/assets/', '"/builder/assets/'));
copyFileSync('journeys/recover-from-invalid-teammate-email.yaml',dir+'journey.yaml');
for (const [i,r] of reports.entries()) {
  const raw = JSON.stringify(r,null,2);
  assert(!/\\\\Users\\\\|\/home\/|:\\\\/.test(raw),'Review local paths before sharing.');
  writeFileSync(dir+(i?'after':'before')+'.json',raw);
}
writeFileSync(dir+'index.html',read('demo/landing.html').replace('__PROOF__',JSON.stringify(proof)));
writeFileSync(dir+'vercel.json',JSON.stringify({rewrites:[{source:'/projects/:path*',destination:'/taskpilot.html'}]},null,2));
console.log('Demo ready at dist/site. Review both JSON files before publishing.');
