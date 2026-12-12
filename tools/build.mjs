// 构建：esbuild 打包 + 内容哈希 + 生成 dist/
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, 'dist');
const assets = join(dist, 'assets');

const hash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 10);

async function main() {
  await rm(dist, { recursive: true, force: true });
  await mkdir(assets, { recursive: true });

  // JS bundle（classic script → 可直接 file:// 打开）
  const js = await build({
    entryPoints: [join(root, 'src/main.js')],
    bundle: true,
    minify: true,
    format: 'iife',
    target: ['chrome100'],
    charset: 'utf8',
    write: false,
    legalComments: 'none',
  });
  const jsBuf = Buffer.from(js.outputFiles[0].contents);
  const jsHash = hash(jsBuf);
  const jsName = `app.${jsHash}.js`;
  await writeFile(join(assets, jsName), jsBuf);

  // CSS
  const cssBuf = await readFile(join(root, 'src/ui.css'));
  const cssHash = hash(cssBuf);
  const cssName = `app.${cssHash}.css`;
  await writeFile(join(assets, cssName), cssBuf);

  // HTML shell（相对路径：既能 http 服务，也能直接 file:// 双击打开）
  let html = await readFile(join(root, 'index.template.html'), 'utf8');
  html = html
    .replaceAll('{{CSS}}', `./assets/${cssName}`)
    .replaceAll('{{JS}}', `./assets/${jsName}`)
    .replaceAll('{{VERSION}}', jsHash);
  await writeFile(join(dist, 'index.html'), html);

  // 供测试与诊断读取的清单
  const manifest = { version: jsHash, js: jsName, css: cssName, jsBytes: jsBuf.length, cssBytes: cssBuf.length };
  await writeFile(join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log(`dist/assets/${jsName}  ${jsBuf.length} bytes`);
  console.log(`dist/assets/${cssName}  ${cssBuf.length} bytes`);
  console.log(`version ${jsHash}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
