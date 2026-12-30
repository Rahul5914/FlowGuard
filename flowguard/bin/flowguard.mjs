#!/usr/bin/env node
// FlowGuard launcher. Plain JavaScript on purpose: it must be able to explain an
// unsupported Node.js version before any TypeScript source is loaded.
const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(
    `ERROR  FlowGuard needs Node.js 22.18 or newer (found ${process.versions.node}).\n` +
      '       It runs its TypeScript sources directly with Node\'s built-in type stripping.\n' +
      '       Kind: infrastructure (exit 2)',
  );
  process.exit(2);
}

try {
  const { main } = await import('../src/cli.ts');
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error('ERROR  FlowGuard crashed before it could run any journey.');
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  console.error('       Kind: infrastructure (exit 2)');
  process.exitCode = 2;
}
