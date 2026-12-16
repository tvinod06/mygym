import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const outDir = resolve(root, 'dist', 'tizen-app');
const wgtPath = resolve(root, 'dist', 'mygym-tv.wgt');

console.log('1. Building static bundle for Samsung Tizen TV...');
execSync('npx vite build --config vite.tizen.config.ts', {
  stdio: 'inherit',
  cwd: root,
});

mkdirSync(outDir, { recursive: true });
copyFileSync(resolve(root, 'tizen', 'config.xml'), resolve(outDir, 'config.xml'));
if (existsSync(resolve(root, 'tizen', 'icon.png'))) {
  copyFileSync(resolve(root, 'tizen', 'icon.png'), resolve(outDir, 'icon.png'));
}

let usedTizenCli = false;
try {
  execSync('tizen version', { stdio: 'ignore' });
  usedTizenCli = true;
} catch {
  usedTizenCli = false;
}

if (usedTizenCli) {
  console.log('2. Tizen CLI detected; packaging signed/unsigned .wgt...');
  execSync(`tizen package -t wgt -o "${resolve(root, 'dist')}" -- "${outDir}"`, {
    stdio: 'inherit',
    cwd: root,
  });
} else {
  console.log('2. Packaging unsigned dist/mygym-tv.wgt archive (sign via Tizen Studio before TV install)...');
  if (process.platform === 'win32') {
    const zipTmp = resolve(root, 'dist', 'mygym-tv.zip');
    execSync(
      `powershell -NoProfile -Command "if (Test-Path '${zipTmp}') { Remove-Item '${zipTmp}' }; Compress-Archive -Path '${outDir}\\*' -DestinationPath '${zipTmp}' -Force; Move-Item -Force '${zipTmp}' '${wgtPath}'"`,
      { stdio: 'inherit', cwd: root },
    );
  } else {
    execSync(`cd "${outDir}" && zip -r "${wgtPath}" .`, { stdio: 'inherit' });
  }
}

console.log(`Tizen build complete: ${outDir} & ${wgtPath}`);
