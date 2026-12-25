import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const URL = 'http://127.0.0.1:5173/';
const noBrowser = process.argv.includes('--no-browser');
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, '..');
const viteBin = path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');

function probeServer(timeoutMs = 450) {
  return new Promise((resolve) => {
    const req = http.get(URL, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => resolve(false));
  });
}

function openBrowser() {
  if (noBrowser) return;
  const child = spawn('cmd', ['/c', 'start', '', URL], {
    stdio: 'ignore',
    detached: true,
    windowsHide: true,
  });
  child.unref();
}

async function main() {
  const alreadyRunning = await probeServer();
  if (alreadyRunning) {
    console.log(`[BloodyFingers] Sunucu zaten acik: ${URL}`);
    openBrowser();
    process.exit(0);
  }

  if (!fs.existsSync(viteBin)) {
    console.error('[BloodyFingers] HATA: node_modules/vite bulunamadi.');
    console.error('Lutfen proje klasorunde once "npm install" calistirin.');
    process.exit(1);
  }

  console.log('[BloodyFingers] Oyun sunucusu baslatiliyor...');

  const viteProc = spawn(
    process.execPath,
    [viteBin, '--host', '127.0.0.1', '--port', '5173', '--strictPort'],
    {
      cwd: projectRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  viteProc.stdout.on('data', (chunk) => {
    const text = chunk.toString();
    if (text.trim()) process.stdout.write(text);
  });

  viteProc.stderr.on('data', (chunk) => {
    const text = chunk.toString();
    if (text.trim()) process.stderr.write(text);
  });

  const forwardSignal = (sig) => {
    if (!viteProc.killed) {
      viteProc.kill(sig);
    }
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  viteProc.on('exit', (code) => {
    process.exit(code ?? 0);
  });

  const deadline = Date.now() + 15000;
  let ready = false;
  while (Date.now() < deadline) {
    if (viteProc.exitCode !== null) {
      process.exit(viteProc.exitCode || 1);
    }
    if (await probeServer(350)) {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  if (!ready) {
    console.error('[BloodyFingers] HATA: Sunucu 15 saniye icinde yanit vermedi.');
    forwardSignal('SIGTERM');
    process.exit(1);
  }

  console.log('');
  console.log('=====================================================');
  console.log(`  BLOODYFINGERS HAZIR: ${URL}`);
  console.log('  Tarayici otomatik aciliyor...');
  console.log('  Oyunu kapatmak icin bu pencereyi kapatabilirsiniz.');
  console.log('=====================================================');
  console.log('');
  openBrowser();
}

main().catch((err) => {
  console.error('[BloodyFingers] Baslatma hatasi:', err);
  process.exit(1);
});
