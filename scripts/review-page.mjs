// Turns dist-review/index.html into the page published as the shareable review artifact: one
// complete document with the CSS inlined. Run after `npm run build:review`.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
const html = readFileSync('dist-review/index.html', 'utf8');
const src = html.match(/<script type="module"[^>]*src="([^"]+)"/)[1];
const cssHref = html.match(/<link rel="stylesheet"[^>]*href="([^"]+)"/)?.[1];
const css = cssHref ? readFileSync(`dist-review/${cssHref.replace(/^\.\//, '')}`, 'utf8') : '';
mkdirSync('review/artifact', { recursive: true });
writeFileSync(
  'review/artifact/index.html',
  `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hoop Look Test</title>
<style>
  :root { color-scheme: dark; --table: #3a2f27; --ink: #efe6da; }
  html, body, #root { height: 100%; }
  body { margin: 0; background: var(--table); color: var(--ink); overflow: hidden;
    font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; }
  ${css}
</style>
</head>
<body>
<div id="root"></div>
<script type="module" crossorigin src="${src.replace(/^\.\//, './')}"></script>
</body>
</html>
`,
);
console.log('assets:', readdirSync('dist-review/assets').join(', '));
