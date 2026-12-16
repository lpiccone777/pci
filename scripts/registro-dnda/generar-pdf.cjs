// Genera los PDF del registro desde docs/registro-dnda. Dos pasadas: la primera ubica los
// títulos para que el índice tenga las páginas reales. Requiere pdftotext (poppler).
const { chromium } = require(require.resolve('@playwright/test', { paths: [__dirname + '/../../apps/web'] }));
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const [salida, revision, fecha] = process.argv.slice(2);
if (!salida || !revision || !fecha) throw new Error('Uso: generar-pdf.cjs <salida> <revision> <fecha>');
const base = path.resolve(__dirname, '../../docs/registro-dnda');
const b64 = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(base, 'img', f)).toString('base64');

const css = `*{box-sizing:border-box}body{font:10pt/1.45 Arial,sans-serif;color:#1c1c1c;margin:0}
h1,h2,h3{color:#23558c;font-weight:bold;break-after:avoid}h1{font-size:16pt;margin:16pt 0 5pt}h2{font-size:12pt;margin:13pt 0 4pt}h3{font-size:10.5pt;margin:10pt 0 3pt}
p{margin:5pt 0}ul,ol{margin:5pt 0;padding-left:20pt}li{margin:2.5pt 0}p,li{orphans:2;widows:2}
table{border-collapse:collapse;width:100%;margin:7pt 0;font-size:9pt}th{background:#23558c;color:#fff;text-align:left;font-weight:bold}th,td{border:.6pt solid #b9c4d0;padding:3.2pt 6pt;vertical-align:top}tr{break-inside:avoid}thead{display:table-header-group}
pre{background:#f3f5f8;border:.6pt solid #dbe1e8;padding:7pt 9pt;font:8.5pt/1.45 Menlo,monospace;break-inside:avoid;white-space:pre-wrap;margin:6pt 0}pre.d{white-space:pre;font-size:8pt}
code{font:8.6pt Menlo,monospace}.nota{background:#eef3f9;border-left:3pt solid #23558c;padding:6pt 9pt;margin:8pt 0;break-inside:avoid}
figure{margin:9pt auto;text-align:center;break-inside:avoid}figure img{width:100%;border:.6pt solid #ccd3db}figure.m{width:46%}figure.m2{width:60%}figcaption{font-size:8.3pt;font-style:italic;color:#555;margin-top:3pt}
.portada{height:215mm;text-align:center;padding-top:52mm;break-after:page}.marca{font-size:50pt;font-weight:bold;color:#1f2f4a;letter-spacing:-1pt}.marca b{color:#d1343f}.portada .t{font-size:24pt;font-weight:bold;color:#23558c;margin-top:30mm}.portada .s{font-size:13pt;margin-top:4mm}.portada .v{margin-top:12mm;font-size:9.5pt}
.portada table{width:72%;margin:16mm auto 0;text-align:left}.portada td:first-child{width:28%;font-weight:bold}
.indice{break-after:page}.indice div{display:flex;margin:4.5pt 0}.indice .n2{padding-left:14pt}.indice i{flex:1;border-bottom:.7pt dotted #888;margin:0 5pt 3pt}`;

const docs = [
  { f: 'manual-usuario', out: '02-Manuales-de-usuario/VerbIA-Manual-de-Usuario.pdf', t: 'Manual de Usuario', s: 'Administración del asistente desde el panel web' },
  { f: 'manual-instalacion', out: '02-Manuales-de-usuario/VerbIA-Manual-de-Instalacion.pdf', t: 'Manual de Instalación', s: 'Instalación del servidor y del panel web' },
  { f: 'documentacion-tecnica', out: '03-Documentacion-tecnica/VerbIA-Documentacion-Tecnica.pdf', t: 'Documentación técnica', s: '', ficha: true },
];

const textoPlano = (h) => h.replace(/<[^>]+>/g, '').trim();
const norm = (s) => s.replace(/\s+/g, ' ').trim();

(async () => {
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage();
  for (const d of docs) {
    let n1 = 0, n2 = 0;
    const titulos = [];
    const cuerpo = fs.readFileSync(path.join(base, d.f + '.html'), 'utf8').replace(/<h([12])>(.*?)<\/h\1>/g, (_, n, t) => {
      if (n === '1') { n1++; n2 = 0; } else n2++;
      const num = n === '1' ? `${n1}.` : `${n1}.${n2}`;
      titulos.push({ n, txt: `${num} ${textoPlano(t)}` });
      return `<h${n}>${num} ${t}</h${n}>`;
    });
    const cuerpoFinal = cuerpo.replace(/<table>(<tr><th.*?<\/tr>)/g, '<table><thead>$1</thead>');
    const pie = d.ficha
      ? `<table><tr><td>Titular</td><td>Intersoft SA</td></tr><tr><td>Domicilio</td><td>Lavalle 381, Piso 4, CABA (C1047AAG), Buenos Aires, Argentina</td></tr><tr><td>Componentes</td><td>Servidor y panel web de administración</td></tr><tr><td>Versión</td><td>1.0.0 (revisión ${revision})</td></tr><tr><td>Fecha</td><td>${fecha}</td></tr></table>`
      : `<div class="v">Versión: 1.0</div>`;
    const pagina = (pags) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>VerbIA - ${d.t}</title><base href="${pathToFileURL(base)}/"><style>${css}</style>
<div class="portada"><div class="marca">Verb<b>IA</b></div><div class="s">Plataforma Conversacional Inteligente</div><div class="t">${d.t}</div>${d.s ? `<div class="s">${d.s}</div>` : ''}${pie}</div>
<div class="indice"><h1>Índice</h1>${titulos.map((t, i) => `<div class="n${t.n}"><span>${t.txt}</span><i></i><span>${pags[i]}</span></div>`).join('')}</div>${cuerpoFinal}</html>`;
    const render = async (pags, destino) => {
      const tmp = path.join(salida, `.${d.f}.html`);
      fs.writeFileSync(tmp, pagina(pags));
      await p.goto(pathToFileURL(tmp).href, { waitUntil: 'networkidle' });
      const rotas = await p.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src));
      if (rotas.length) throw new Error('Imágenes que no cargan: ' + rotas);
      await p.pdf({
        path: destino, format: 'A4', printBackground: true, displayHeaderFooter: true,
        margin: { top: '27mm', bottom: '30mm', left: '20mm', right: '20mm' },
        headerTemplate: `<div style="width:100%;text-align:right;padding:2mm 18mm 0"><img src="${b64('logo.png')}" style="height:9.5mm"></div>`,
        footerTemplate: `<div style="width:100%;text-align:center;font:7.5pt Arial;color:#23558c">Página <span class="pageNumber"></span> de <span class="totalPages"></span><br><img src="${b64('pie.png')}" style="height:9mm;margin-top:2mm"></div>`,
      });
      fs.unlinkSync(tmp);
    };
    const destino = path.join(salida, d.out);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    const ubicar = () => {
      const pp = execFileSync('pdftotext', ['-layout', destino, '-']).toString().split('\f');
      let desde = 2;
      return titulos.map((t) => {
        for (let i = desde; i < pp.length; i++)
          if (pp[i].split('\n').some((l) => norm(l) === norm(t.txt))) { desde = i; return i + 1; }
        throw new Error(`No encuentro "${t.txt}" en ${d.out}`);
      });
    };
    await render(titulos.map(() => 0), destino);
    const pags = ubicar();
    await render(pags, destino);
    if (JSON.stringify(ubicar()) !== JSON.stringify(pags)) throw new Error('El índice cambió la paginación de ' + d.out);
    console.log(d.out, 'ok');
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
