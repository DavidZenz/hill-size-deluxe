import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [source, target, ...extra] = process.argv.slice(2);
if (!source || !target || extra.length) {
  throw new Error('Usage: node analysis/prepare-dos-capture.mjs <emulators-dist> <new-capture-dist>');
}

// The stock wrapper can defer a host yield for 24 ms, longer than a game tick.
// Shorten only that window. Copy the WebAssembly emulator without editing it.
const glue = readFileSync(join(source, 'wdosbox.js'), 'utf8');
const original = 'now-Module.last_wakeup<24';
if (glue.split(original).length !== 2) {
  throw new Error('Expected the host yield condition from emulators 8.5.3');
}
mkdirSync(target);
for (const file of ['emulators.js', 'wdosbox.wasm']) {
  copyFileSync(join(source, file), join(target, file));
}
writeFileSync(join(target, 'wdosbox.js'), glue.replace(original, 'now-Module.last_wakeup<2'));
