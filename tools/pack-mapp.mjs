import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pack } from '../mapp/sdk/pack.mjs';

const PLACEHOLDER_ID = '019a2a58-0000-7000-8000-000000000001';
const webDir = 'dist-mapp/web';
const pkgDir = 'dist-mapp/package';

/** @type {import('../mapp/sdk/pack.js').MiniAppManifest} */
const manifest = JSON.parse(await readFile('mapp/manifest.json', 'utf8'));
manifest.id = process.env.MINI_APP_ID || manifest.id;
manifest.version = process.env.MINI_APP_VERSION || manifest.version;

/** @type {Array<{ file: string }>} */
const fontManifest = JSON.parse(
  await readFile('src/assets/fonts-manifest.json', 'utf8'),
);
const fontAssets = [...new Set(fontManifest.map((entry) => `fonts/${entry.file}`))].sort();
manifest.assets = fontAssets;

await copyFile('src/template.html', join(webDir, 'index.html'));
await copyFile('mapp/strings.json', join(webDir, 'strings.json'));
for (const entry of fontManifest) {
  const dest = join(webDir, 'fonts', entry.file);
  await mkdir(dirname(dest), { recursive: true });
  await copyFile(join('src/assets/fonts', entry.file), dest);
}

/** @type {Record<string, Buffer>} */
const files = {};
for (const name of ['index.html', 'app.js', 'app.css', 'strings.json']) {
  files[name] = await readFile(join(webDir, name));
}
for (const assetPath of manifest.assets) {
  if (
    !/^[a-zA-Z0-9_.\-/]{1,160}$/.test(assetPath) ||
    assetPath.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    throw new Error(`Invalid package asset path: ${assetPath}`);
  }
  files[assetPath] = await readFile(join(webDir, assetPath));
}

// 打包前静态规范校验
const html = files['index.html'].toString('utf8');
if (/<(script|link|style|iframe|object|embed|frame|frameset|portal|fencedframe)\b/i.test(html)) {
  throw new Error('mapp index.html contains prohibited HTML tag');
}
if (/\sstyle\s*=/i.test(html) || /\son[a-z]+\s*=/i.test(html)) {
  throw new Error('mapp index.html contains prohibited inline style or event handler attribute');
}

const css = files['app.css'].toString('utf8');
if (/@font-face/i.test(css) || /\burl\s*\(/i.test(css)) {
  throw new Error('mapp app.css must not contain @font-face or url(...)');
}
if (/<\/style/i.test(css)) {
  throw new Error('mapp app.css contains closing </style tag');
}

const js = files['app.js'].toString('utf8');
if (/<\/script/i.test(js)) {
  throw new Error('mapp app.js contains closing </script tag');
}

const result = await pack({
  manifest,
  files,
  outputDirectory: pkgDir,
});

console.log(
  `Created ${result.file} (${(result.size / 1024).toFixed(1)} KiB, ${Object.keys(files).length + 1} entries), ` +
    `SHA-256 ${result.zipSha256}, app ${manifest.id}, version ${manifest.version}`,
);
if (manifest.id === PLACEHOLDER_ID) {
  console.warn(
    '⚠️  当前使用的是示例占位应用 ID；正式上传至 LINUX DO 前请传入 MINI_APP_ID=<你的应用ID> 或修改 mapp/manifest.json。',
  );
}
