// 启动无头 Chrome 的公共封装：注入 sysroot 动态库、固定 headless shell。
// 优先使用验收指定的 Chrome 158（158.0.8127.107）；缺失则回退 puppeteer 自带版本。
import puppeteer from 'puppeteer';
import { existsSync } from 'node:fs';

export const CHROME_DEPS =
  '/workspace/sysroot/root/usr/lib/aarch64-linux-gnu:/workspace/sysroot/root/lib/aarch64-linux-gnu';

const PREFERRED_158 =
  '/workspace/chrome-headless-shell/linux_arm-158.0.8127.107/chrome-headless-shell-linux-arm64/chrome-headless-shell';

export function chromeVersion() {
  return existsSync(PREFERRED_158) ? '158.0.8127.107' : 'puppeteer-default';
}

export async function launch() {
  process.env.LD_LIBRARY_PATH = CHROME_DEPS + (process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : '');
  const opts = {
    headless: 'shell',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--js-flags=--expose-gc'],
    protocolTimeout: 180000,
  };
  if (existsSync(PREFERRED_158)) opts.executablePath = PREFERRED_158;
  return puppeteer.launch(opts);
}
