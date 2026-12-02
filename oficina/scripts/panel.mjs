#!/usr/bin/env node
/**
 * PANEL — la pantalla grande de la oficina.
 *
 * Junta lo que han dejado los demás trabajadores (auditoría de páginas,
 * revisión del catálogo, pedidos) y lo pinta en una sola pantalla.
 *
 *   node oficina/scripts/panel.mjs          # genera y dice dónde está
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { leerConfig, guardar, RAIZ } from './lib/comun.mjs';

const cfg = leerConfig();
const leer = (p) => { const r = resolve(RAIZ, p); return existsSync(r) ? JSON.parse(readFileSync(r, 'utf8')) : null; };

const paginas  = leer('datos/auditorias/ultima.json');
const catalogo = leer('datos/auditorias/catalogo.json');
const pedidos  = leer('datos/panel/pedidos.json') || { total: 0, ultimos30: 0, ingresos: 0, nota: 'Sin datos de pedidos todavía.' };

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fecha = new Date().toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' });

// Avisos de las dos fuentes, juntos y ordenados
const orden = { grave: 0, medio: 1, leve: 2 };
const avisos = [];
if (paginas?.avisos) avisos.push(...paginas.avisos.map(a => ({ ...a, fuente: 'Páginas' })));
if (catalogo?.fichas) for (const f of catalogo.fichas) for (const x of f.fallos) avisos.push({ ...x, fuente: f.titulo });
avisos.sort((a, b) => orden[a.gravedad] - orden[b.gravedad]);

const graves = avisos.filter(a => a.gravedad === 'grave').length;
const medios = avisos.filter(a => a.gravedad === 'medio').length;
const leves  = avisos.filter(a => a.gravedad === 'leve').length;

const listos = catalogo?.listos ?? 0;
const totalProductos = catalogo?.total ?? 0;
// La tienda está lista para gastar en anuncios cuando no queda nada grave.
const semaforo = graves > 0 ? 'parada' : medios > 3 ? 'con reservas' : 'lista';
const colorSemaforo = graves > 0 ? 'critico' : medios > 3 ? 'aviso' : 'bien';

const tile = (valor, etiqueta, extra = '') =>
  `<div class="tile"><div class="tile-valor">${esc(valor)}</div><div class="tile-etiqueta">${esc(etiqueta)}</div>${extra}</div>`;

const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Panel de ${esc(cfg.tienda.nombre)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;700&display=swap">
<style>
  /* Tablero de taller: columna de cifras arriba, lista de partes abajo. */
  :root{
    --fondo:#f6f5f2; --panel:#ffffff; --tinta:#1a1a1d; --tinta-suave:#6a6a72;
    --linea:#e3e1dc; --acento:#2f6f4f; --critico:#b4342a; --aviso:#b5751c; --bien:#2f6f4f;
    --display:'Space Grotesk',ui-sans-serif,system-ui,sans-serif;
    --texto:'Inter',ui-sans-serif,system-ui,sans-serif;
    color-scheme:light;
  }
  @media (prefers-color-scheme:dark){
    :root{
      --fondo:#141416; --panel:#1d1d20; --tinta:#f0efec; --tinta-suave:#9b9ba3;
      --linea:#2e2e33; --acento:#5aab7f; --critico:#e2665a; --aviso:#dba63f; --bien:#5aab7f;
      color-scheme:dark;
    }
  }
  *{box-sizing:border-box}
  body{margin:0;background:var(--fondo);color:var(--tinta);font-family:var(--texto);line-height:1.55;-webkit-font-smoothing:antialiased}
  .envoltorio{max-width:60rem;margin:0 auto;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));padding-block:2.5rem 4rem}
  header{display:flex;flex-wrap:wrap;gap:1rem;align-items:baseline;justify-content:space-between;border-bottom:1px solid var(--linea);padding-bottom:1.25rem}
  h1{font-family:var(--display);font-size:clamp(1.5rem,4vw,2rem);margin:0;letter-spacing:-.02em;text-wrap:balance}
  .sello{font-size:.8rem;color:var(--tinta-suave);font-variant-numeric:tabular-nums}
  .estado{display:inline-flex;align-items:center;gap:.5rem;margin-top:1.75rem;padding:.6rem 1rem;border-radius:999px;font-weight:600;font-size:.95rem;
    border:1px solid currentColor}
  .estado.critico{color:var(--critico)} .estado.aviso{color:var(--aviso)} .estado.bien{color:var(--bien)}
  .punto{width:.6rem;height:.6rem;border-radius:50%;background:currentColor}
  .rejilla{display:grid;grid-template-columns:repeat(2,1fr);gap:1px;background:var(--linea);
    border:1px solid var(--linea);border-radius:10px;overflow:hidden;margin-top:1.5rem}
  .tile{background:var(--panel);padding:1.1rem 1rem}
  @media (min-width:34rem){.rejilla{grid-template-columns:repeat(4,1fr)}}
  .tile-valor{font-family:var(--display);font-size:1.9rem;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.1}
  .tile-etiqueta{font-size:.78rem;color:var(--tinta-suave);margin-top:.25rem;letter-spacing:.03em;text-transform:uppercase}
  h2{font-family:var(--display);font-size:1.05rem;letter-spacing:.04em;text-transform:uppercase;color:var(--tinta-suave);margin:2.75rem 0 .85rem}
  .parte{display:grid;grid-template-columns:auto 1fr;gap:.85rem;padding:.9rem 0;border-top:1px solid var(--linea)}
  .parte:last-child{border-bottom:1px solid var(--linea)}
  .franja{width:4px;border-radius:2px}
  .franja.grave{background:var(--critico)} .franja.medio{background:var(--aviso)} .franja.leve{background:var(--tinta-suave)}
  .parte-titulo{font-weight:600;min-width:0}
  .parte-fuente{font-size:.78rem;color:var(--tinta-suave);margin-top:.1rem}
  .parte-arreglo{font-size:.9rem;color:var(--tinta-suave);margin-top:.35rem;min-width:0}
  .lista-listos{margin:0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:.5rem}
  .lista-listos li{background:var(--panel);border:1px solid var(--linea);border-radius:6px;padding:.4rem .7rem;font-size:.88rem}
  .vacio{color:var(--tinta-suave);font-size:.92rem}
  footer{margin-top:3rem;padding-top:1.25rem;border-top:1px solid var(--linea);font-size:.82rem;color:var(--tinta-suave)}
  code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.85em;background:var(--panel);border:1px solid var(--linea);border-radius:4px;padding:.1rem .35rem}
</style>
</head>
<body>
<div class="envoltorio">
  <header>
    <h1>${esc(cfg.tienda.nombre)}</h1>
    <div class="sello">${esc(fecha)}</div>
  </header>

  <div class="estado ${colorSemaforo}"><span class="punto"></span>Tienda ${esc(semaforo)} para recibir tráfico pagado</div>

  <div class="rejilla">
    ${tile(pedidos.total ?? 0, 'Pedidos totales')}
    ${tile(pedidos.ultimos30 ?? 0, 'Pedidos 30 días')}
    ${tile(`${listos}/${totalProductos}`, 'Fichas listas')}
    ${tile(paginas?.nota != null ? `${paginas.nota}/100` : '—', 'Nota de páginas')}
  </div>

  <h2>Partes de trabajo${avisos.length ? ` · ${graves} graves, ${medios} medios, ${leves} leves` : ''}</h2>
  ${avisos.length ? avisos.map(a => `
  <div class="parte">
    <div class="franja ${esc(a.gravedad)}"></div>
    <div>
      <div class="parte-titulo">${esc(a.titulo)}</div>
      <div class="parte-fuente">${esc(a.fuente)}</div>
      <div class="parte-arreglo">${esc(a.arreglo)}</div>
    </div>
  </div>`).join('') : '<p class="vacio">Nada pendiente. Pasa la auditoría para tener datos frescos.</p>'}

  <h2>Listos para llevarles tráfico</h2>
  ${catalogo?.listosParaAnunciar?.length
    ? `<ul class="lista-listos">${catalogo.listosParaAnunciar.map(p => `<li>${esc(p.titulo)} · ${esc(p.precio)} ${esc(cfg.tienda.moneda)}</li>`).join('')}</ul>`
    : '<p class="vacio">Ninguna ficha ha pasado la revisión todavía.</p>'}

  <footer>
    Lo generan los trabajadores de la oficina.
    Para refrescarlo: <code>node oficina/scripts/auditar-tienda.mjs</code>,
    <code>node oficina/scripts/revisar-catalogo.mjs</code> y luego
    <code>node oficina/scripts/panel.mjs</code>.
    ${pedidos.nota ? `<br>${esc(pedidos.nota)}` : ''}
  </footer>
</div>
</body>
</html>`;

const ruta = guardar('datos/panel/panel.html', html);
console.log(`\n📊 Panel de ${cfg.tienda.nombre}`);
console.log(`   Tienda ${semaforo} · ${graves} graves · ${medios} medios · ${leves} leves`);
console.log(`   ${listos}/${totalProductos} fichas listas · ${pedidos.total ?? 0} pedidos`);
console.log(`\n   Ábrelo: ${ruta}\n`);
