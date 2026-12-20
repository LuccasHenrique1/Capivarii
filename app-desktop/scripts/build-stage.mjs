// Builds src/renderer/vendor/emufii-stage.js: the 3D shelf engine of Emufii 3.0
// (three.js + the case models), bundled from android-3.0/project/shared/physical-media.
//
//   npm run build:stage            always rebuilds
//   node scripts/build-stage.mjs --if-missing   only builds when the file is absent
//
// The output is generated (~12 MB) and stays out of git (see .gitignore).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, '..');
const media = path.resolve(appRoot, '..', 'android-3.0', 'project', 'shared', 'physical-media');
const output = path.join(appRoot, 'src', 'renderer', 'vendor', 'emufii-stage.js');
// Credits and licence texts of the 3D models and three.js travel with the bundle (shown in Sobre / About).
const licensesOut = path.join(appRoot, 'src', 'renderer', 'vendor', 'licenses');
const LICENSE_FILES = [
  ['assets/LICENSES.md', 'LICENSES.md'],
  ['assets/models/CC-BY-4.0.txt', 'CC-BY-4.0.txt'],
  ['assets/models/CC-BY-SA-4.0.txt', 'CC-BY-SA-4.0.txt'],
  ['assets/models/CC0-1.0.txt', 'CC0-1.0.txt'],
  ['node_modules/three/LICENSE', 'THREE-LICENSE.txt'],
];

const complete = () => fs.existsSync(output) && LICENSE_FILES.every(([, name]) => fs.existsSync(path.join(licensesOut, name)));
if (process.argv.includes('--if-missing') && complete()) {
  console.log(`[build:stage] ${path.relative(appRoot, output)} already exists, skipping.`);
  process.exit(0);
}

if (!fs.existsSync(path.join(media, 'src', 'stage.js'))) {
  console.error(`[build:stage] physical-media sources not found at ${media}`);
  process.exit(1);
}

function run(command, args, cwd) {
  console.log(`[build:stage] ${command} ${args.join(' ')}  (in ${path.relative(appRoot, cwd) || '.'})`);
  // Only the bare "npm" fallback needs a shell (npm.cmd on Windows); its arguments are fixed strings.
  const shell = process.platform === 'win32' && command === 'npm';
  const result = spawnSync(shell ? [command, ...args].join(' ') : command, shell ? [] : args, { cwd, stdio: 'inherit', shell });
  if (result.status !== 0) {
    console.error(`[build:stage] "${command} ${args.join(' ')}" failed with code ${result.status}`);
    process.exit(result.status || 1);
  }
}

// 1. Dependencies of physical-media (three, gltf-transform, esbuild...).
//    Playwright is only used by its browser tests, so skip its browser download.
process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1';
// Under "npm run", npm_execpath points at npm's own CLI script: run it with this node, no shell needed.
const npmCli = process.env.npm_execpath;
if (npmCli && /\.(c?js|mjs)$/i.test(npmCli)) run(process.execPath, [npmCli, 'ci', '--no-audit', '--no-fund'], media);
else run('npm', ['ci', '--no-audit', '--no-fund'], media);

// 2. Case models: console shelf cases and retail cases.
run(process.execPath, ['shelf.mjs', 'build/shelf'], media);
const shelf = await import(pathToFileURL(path.join(media, 'shelf.mjs')).href);
console.log('[build:stage] buildRetailCases(build/retail)');
await shelf.buildRetailCases(path.join(media, 'build', 'retail'));

// 3. Bundle src/stage.js (window.EmufiiStage) with physical-media's own esbuild.
fs.mkdirSync(path.dirname(output), { recursive: true });
const esbuildCli = path.join(media, 'node_modules', 'esbuild', 'bin', 'esbuild');
run(process.execPath, [
  esbuildCli, 'src/stage.js',
  '--bundle', '--minify', '--format=iife', '--platform=browser', '--target=chrome120',
  '--loader:.glb=dataurl', '--legal-comments=eof',
  `--outfile=${output}`,
], media);

// 4. Licence texts.
fs.mkdirSync(licensesOut, { recursive: true });
for (const [from, name] of LICENSE_FILES) fs.copyFileSync(path.join(media, from), path.join(licensesOut, name));
console.log(`[build:stage] copied ${LICENSE_FILES.length} licence files to ${path.relative(appRoot, licensesOut)}`);

const size = (fs.statSync(output).size / 1024 / 1024).toFixed(1);
console.log(`[build:stage] wrote ${path.relative(appRoot, output)} (${size} MB)`);
