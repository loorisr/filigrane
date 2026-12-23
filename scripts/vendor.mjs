// Copies the libraries served by the page from node_modules/ to vendor/.
//   npm run vendor         rebuild vendor/
//   npm run vendor:check   only verify that vendor/ matches package.json (used by CI)
import { chmod, cp, mkdtemp, readdir, readFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vendor = join(root, 'vendor');

// [path in node_modules, path in vendor]
const FILES = [
  ['pdfjs-dist/build/pdf.min.mjs', 'pdf.min.mjs'],
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'],
  ['pdfjs-dist/LICENSE', 'pdfjs/LICENSE'],
  ['pdfjs-dist/wasm', 'pdfjs/wasm'],
  ['pdfjs-dist/cmaps', 'pdfjs/cmaps'],
  ['pdfjs-dist/iccs', 'pdfjs/iccs'],
  ['pdfjs-dist/standard_fonts', 'pdfjs/standard_fonts'],
  ['jspdf/dist/jspdf.umd.min.js', 'jspdf.umd.min.js'],
  ['jspdf/LICENSE', 'licenses/jspdf.txt'],
  ['jsqr/dist/jsQR.js', 'jsqr.min.js'],
  ['jsqr/LICENSE', 'licenses/jsqr.txt'],
  ['zxing-wasm/dist/es/reader/index.js', 'zxing-wasm/reader/index.js'],
  ['zxing-wasm/dist/es/share.js', 'zxing-wasm/share.js'],
  ['zxing-wasm/dist/reader/zxing_reader.wasm', 'zxing-wasm/zxing_reader.wasm'],
  ['zxing-wasm/LICENSE', 'zxing-wasm/LICENSE'],
  // The csp build does not need 'unsafe-eval'.
  ['heic-to/dist/csp/heic-to.min.js', 'heic-to/heic-to.min.js'],
  ['heic-to/LICENSE', 'heic-to/LICENSE'],
];
// QuickJS only runs the scripts embedded in PDF forms, which this page never does.
const isUnused = path => /quickjs/i.test(path);

async function build(target) {
  for (const [from, to] of FILES) {
    const source = join(root, 'node_modules', from);
    await cp(source, join(target, to), { recursive: true, filter: path => !isUnused(relative(source, path)) });
  }
}

async function listFiles(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile()).map(entry => relative(folder, join(entry.parentPath, entry.name))).sort();
}

async function differences(expected) {
  const [wanted, actual] = await Promise.all([listFiles(expected), listFiles(vendor)]);
  const problems = actual.filter(path => !wanted.includes(path)).map(path => `en trop : ${path}`);
  for (const path of wanted) {
    if (!actual.includes(path)) problems.push(`manquant : ${path}`);
    else if (!(await readFile(join(expected, path))).equals(await readFile(join(vendor, path)))) problems.push(`différent : ${path}`);
  }
  return problems;
}

if (process.argv.includes('--check')) {
  const expected = await mkdtemp(join(tmpdir(), 'filigrane-vendor-'));
  try {
    await build(expected);
    const problems = await differences(expected);
    if (problems.length) {
      console.error(`vendor/ ne correspond pas à package.json (lancez « npm run vendor ») :\n${problems.join('\n')}`);
      process.exitCode = 1;
    } else console.log('vendor/ est à jour.');
  } finally {
    await rm(expected, { recursive: true, force: true });
  }
} else {
  // Build next to vendor/ first: a failed copy leaves the current files untouched.
  const next = await mkdtemp(join(root, '.vendor-'));
  try {
    await build(next);
    await rm(vendor, { recursive: true, force: true });
    await rename(next, vendor);
    await chmod(vendor, 0o755); // mkdtemp creates private folders
  } catch (error) {
    await rm(next, { recursive: true, force: true });
    throw error;
  }
  console.log('vendor/ mis à jour.');
}
