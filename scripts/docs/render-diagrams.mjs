#!/usr/bin/env node
// Renders every ```mermaid block in the docs to a themed SVG infographic.
//
//   node scripts/docs/render-diagrams.mjs extract   # move blocks into docs/assets/diagrams/*.mmd
//   node scripts/docs/render-diagrams.mjs render    # render every .mmd to .svg (needs Chrome)
//
// After `extract`, each Markdown file points at the rendered SVG. To change a
// diagram, edit its .mmd source and run `render` again.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'docs/assets/diagrams');
const INDEX = join(OUT, 'index.json');

function markdownFiles() {
  const files = [join(ROOT, 'README.md')];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (!['_detached', 'node_modules', '.vitepress', 'assets'].includes(e.name)) walk(p);
      } else if (e.name.endsWith('.md')) files.push(p);
    }
  };
  walk(join(ROOT, 'docs'));
  return files.filter((f) => readFileSync(f, 'utf8').includes('```mermaid'));
}

const plain = (s) =>
  s
    .replace(/[`*_[\]]/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/^#+\s*/, '')
    .trim();

function extract() {
  mkdirSync(OUT, { recursive: true });
  const index = existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : {};
  for (const file of markdownFiles()) {
    const rel = relative(ROOT, file);
    const slug = rel
      .replace(/\.md$/, '')
      .replace(/^docs\//, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .toLowerCase();
    const lines = readFileSync(file, 'utf8').split('\n');
    const out = [];
    let heading = basename(file, '.md');
    let n = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^#{1,4}\s/.test(line)) heading = plain(line);
      if (line.trim() !== '```mermaid') {
        out.push(line);
        continue;
      }
      const body = [];
      for (i++; i < lines.length && lines[i].trim() !== '```'; i++) body.push(lines[i]);
      const id = `${slug}-${++n}`;
      writeFileSync(join(OUT, `${id}.mmd`), body.join('\n') + '\n');
      index[id] = { title: heading, source: rel };
      const src = relative(dirname(file), join(OUT, `${id}.svg`));
      out.push(`![${heading}](${src})`);
    }
    writeFileSync(file, out.join('\n'));
    console.log(`${rel}: ${n} diagram(s)`);
  }
  writeFileSync(INDEX, JSON.stringify(index, null, 2) + '\n');
}

const THEME = {
  theme: 'base',
  htmlLabels: false,
  flowchart: { htmlLabels: false, curve: 'basis', padding: 18, nodeSpacing: 46, rankSpacing: 56 },
  sequence: { mirrorActors: false, boxMargin: 12, messageMargin: 40, actorMargin: 60 },
  fontFamily: 'Helvetica, Arial, sans-serif',
  themeVariables: {
    darkMode: true,
    background: '#0b1220',
    fontFamily: 'Helvetica, Arial, sans-serif',
    fontSize: '15px',
    primaryColor: '#111c33',
    primaryTextColor: '#f1f5f9',
    primaryBorderColor: '#60a5fa',
    secondaryColor: '#1e1440',
    secondaryBorderColor: '#a78bfa',
    secondaryTextColor: '#f1f5f9',
    tertiaryColor: '#0f2a2a',
    tertiaryBorderColor: '#2dd4bf',
    tertiaryTextColor: '#f1f5f9',
    lineColor: '#a78bfa',
    textColor: '#e2e8f0',
    mainBkg: '#111c33',
    nodeBorder: '#60a5fa',
    clusterBkg: '#0f172a',
    clusterBorder: '#334155',
    titleColor: '#f8fafc',
    edgeLabelBackground: '#0b1220',
    actorBkg: '#111c33',
    actorBorder: '#60a5fa',
    actorTextColor: '#f1f5f9',
    actorLineColor: '#475569',
    signalColor: '#a78bfa',
    signalTextColor: '#e2e8f0',
    labelBoxBkgColor: '#1e1440',
    labelBoxBorderColor: '#a78bfa',
    labelTextColor: '#f1f5f9',
    loopTextColor: '#e2e8f0',
    noteBkgColor: '#2a2410',
    noteBorderColor: '#facc15',
    noteTextColor: '#fef9c3',
    activationBkgColor: '#1e1440',
    activationBorderColor: '#a78bfa',
    sequenceNumberColor: '#0b1220',
  },
  themeCSS: `
    .node rect, .node polygon, .node circle, .node path, rect.actor, .statediagram-state rect, .er.entityBox { rx: 10px; ry: 10px; stroke-width: 1.6px; }
    .cluster rect { rx: 16px; ry: 16px; stroke-dasharray: 0; }
    .cluster-label text, .cluster text { fill: #94a3b8 !important; font-weight: 700; letter-spacing: .5px; }
    .edgeLabel rect, .labelBkg { fill: #0b1220 !important; opacity: 1; }
    .edgeLabel text, .edgeLabel tspan { fill: #c4b5fd !important; font-weight: 600; }
    .flowchart-link, .messageLine0, .messageLine1, .transition { stroke-width: 1.8px; }
    .messageText { font-weight: 600; }
    .loopLine { stroke: #a78bfa !important; }
    .note { rx: 8px; ry: 8px; }
  `,
};

function chromePath() {
  const base = join(process.env.HOME, '.cache/puppeteer/chrome');
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ...(existsSync(base)
      ? readdirSync(base)
          .sort()
          .reverse()
          .map((v) =>
            join(
              base,
              v,
              'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
            ),
          )
      : []),
  ];
  const found = candidates.find((p) => p && existsSync(p));
  if (!found) throw new Error('Chrome not found: set CHROME_PATH');
  return found;
}

const esc = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function frame(svg, title) {
  const vb = svg
    .match(/viewBox="([^"]+)"/)[1]
    .split(/\s+/)
    .map(Number);
  const [w, h] = [vb[2], vb[3]];
  const pad = 36,
    top = 78,
    W = Math.ceil(w + pad * 2),
    H = Math.ceil(h + top + pad);
  const inner = svg.replace(/^<svg[^>]*?>/, (tag) => {
    const id = tag.match(/\sid="([^"]+)"/)[1];
    return `<svg id="${id}" xml:space="preserve" x="${pad}" y="${top}" width="${w}" height="${h}" viewBox="${vb.join(' ')}" xmlns="http://www.w3.org/2000/svg">`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><linearGradient id="anvio-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0c1430"/><stop offset=".55" stop-color="#090e1c"/><stop offset="1" stop-color="#140b2a"/></linearGradient>
<radialGradient id="anvio-halo" cx=".92" cy="0" r=".6"><stop offset="0" stop-color="#7c3aed" stop-opacity=".28"/><stop offset="1" stop-color="#7c3aed" stop-opacity="0"/></radialGradient>
<linearGradient id="anvio-logo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#60a5fa"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs>
<rect width="${W}" height="${H}" rx="22" fill="url(#anvio-bg)"/><rect width="${W}" height="${H}" rx="22" fill="url(#anvio-halo)"/>
<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="21" fill="none" stroke="#334155"/>
<g transform="translate(${pad} 26)"><path d="M0 26 L10 0 L20 26 L15 26 L10 13 L5 26 Z" fill="url(#anvio-logo)"/></g>
<text x="${pad + 30}" y="47" font-family="Helvetica, Arial, sans-serif" font-size="15" font-weight="700" fill="#f8fafc" letter-spacing="2">ANVIO</text>
<text x="${pad + 98}" y="47" font-family="Helvetica, Arial, sans-serif" font-size="16" font-weight="700" fill="#cbd5e1">${esc(title)}</text>
<path d="M${pad} 64 H${W - pad}" stroke="#1e293b"/>
${inner}
</svg>
`;
}

function render(only) {
  const index = JSON.parse(readFileSync(INDEX, 'utf8'));
  const ids = Object.keys(index).filter((id) => !only || id.includes(only));
  const work = join(tmpdir(), `anvio-diagrams-${process.pid}`);
  mkdirSync(work, { recursive: true });
  const sources = ids.map((id) => readFileSync(join(OUT, `${id}.mmd`), 'utf8'));
  const mermaidJs = join(ROOT, 'node_modules/mermaid/dist/mermaid.min.js');
  const html = `<!doctype html><html><body><textarea id="out"></textarea>
<script src="file://${mermaidJs}"></script><script>
(async () => {
  const src = ${JSON.stringify(sources)};
  const ids = ${JSON.stringify(ids.map((id) => 'anvio-' + id))};
  mermaid.initialize(Object.assign({ startOnLoad: false, securityLevel: 'strict' }, ${JSON.stringify(THEME)}));
  const res = [];
  for (let i = 0; i < src.length; i++) {
    try { res.push({ svg: (await mermaid.render(ids[i], src[i])).svg }); }
    catch (e) { res.push({ error: String(e && e.message || e) }); }
  }
  document.getElementById('out').textContent = JSON.stringify(res);
  document.title = 'done';
})();
</script></body></html>`;
  writeFileSync(join(work, 'r.html'), html);
  const dom = execFileSync(
    chromePath(),
    [
      '--headless=new',
      '--disable-gpu',
      '--allow-file-access-from-files',
      '--virtual-time-budget=120000',
      '--dump-dom',
      `file://${join(work, 'r.html')}`,
    ],
    { maxBuffer: 1 << 28, encoding: 'utf8' },
  );
  const raw = dom
    .match(/<textarea id="out">([\s\S]*?)<\/textarea>/)[1]
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
  const res = JSON.parse(raw);
  let failed = 0;
  res.forEach((r, i) => {
    const id = ids[i];
    if (r.error) {
      failed++;
      console.error(`FAIL ${id}: ${r.error.split('\n')[0]}`);
      return;
    }
    writeFileSync(join(OUT, `${id}.svg`), frame(r.svg, index[id].title));
  });
  console.log(`rendered ${ids.length - failed}/${ids.length}`);
  if (failed) process.exitCode = 1;
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'extract') extract();
else if (cmd === 'render') render(arg);
else {
  console.error('usage: render-diagrams.mjs extract|render [filter]');
  process.exit(2);
}
