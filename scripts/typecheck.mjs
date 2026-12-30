#!/usr/bin/env node
// Type-checks every TypeScript project in the repository.

import { ROOT, TSC_BIN, heading, node, requireNode } from './lib/run.mjs';

requireNode();

const projects = ['flowguard', 'apps/taskpilot', 'apps/builder', 'tests'];
let failed = 0;
for (const project of projects) {
  heading(`tsc -p ${project}`);
  const result = await node([TSC_BIN, '-p', project], { cwd: ROOT, echo: true });
  if (result.code === 0) console.log('ok');
  else failed += 1;
}
console.log(failed === 0 ? `\nType check passed for ${projects.length} projects.` : `\nType check FAILED for ${failed} of ${projects.length} projects.`);
process.exit(failed === 0 ? 0 : 1);
