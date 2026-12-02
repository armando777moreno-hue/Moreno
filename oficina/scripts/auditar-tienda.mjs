#!/usr/bin/env node
/**
 * AUDITOR DE TIENDA — el trabajador que "pasa tu tienda por el microscopio".
 *
 * Abre tus páginas en un móvil de verdad (Chromium, 390x844), cronometra,
 * pesa y comprueba que el botón de comprar esté donde tiene que estar.
 * Si algo falla, lo deja escrito como aviso accionable.
 *
 *   node oficina/scripts/auditar-tienda.mjs                    # portada + 3 productos
 *   node oficina/scripts/auditar-tienda.mjs --producto=handle   # un producto
 *   node oficina/scripts/auditar-tienda.mjs --urls=a,b,c        # rutas sueltas
 */
import { cargarNavegador, clienteDePeticiones, leerConfig, guardar, argumentos, sello, RAIZ } from './lib/comun.mjs';

const args = argumentos();
const cfg = leerConfig();
const base = `https://${cfg.tienda.dominio}`;
const lim = cfg.auditoria;

const SEL_BOTON = [
  'button[name="add"]',
  'form[action*="/cart/add"] button[type="submit"]',
  '.product-form__submit',
  '[data-testid="add-to-cart"]',
  'button.product-form__cart-submit',
];

// Cada legal vale en su sitio oficial (Ajustes > Políticas) o como página
// suelta de la tienda. Basta con que una de las rutas responda.
const LEGALES = [
  ['Privacidad',   ['/policies/privacy-policy', '/pages/privacidad']],
  ['Devoluciones', ['/policies/refund-policy', '/pages/devoluciones']],
  ['Términos',     ['/policies/terms-of-service', '/pages/terminos']],
  ['Envíos',       ['/policies/shipping-policy', '/pages/envios']],
  ['Contacto',     ['/pages/contact', '/pages/contacto']],
];

/** Mide una página: tiempos, peso, botón de compra, precio y desbordes. */
async function medirPagina(navegador, ruta, esProducto) {
  const ctx = await navegador.newContext(opcionesDeMovil());
  const page = await ctx.newPage();
  let bytes = 0, bytesImagen = 0, imagenMasPesada = { url: '', kb: 0 }, numImagenes = 0;

  page.on('requestfinished', async (req) => {
    try {
      const s = await req.sizes();
      const n = (s.responseBodySize || 0) + (s.responseHeadersSize || 0);
      bytes += n;
      if (req.resourceType() === 'image') {
        numImagenes++;
        bytesImagen += n;
        const kb = Math.round(n / 1024);
        if (kb > imagenMasPesada.kb) imagenMasPesada = { url: req.url().split('?')[0], kb };
      }
    } catch { /* la petición ya no existe */ }
  });

  const t0 = Date.now();
  let estado = null, error = null;
  for (let intento = 1; intento <= 4; intento++) {
    try {
      const r = await page.goto(base + ruta, { waitUntil: 'load', timeout: 60000 });
      estado = r && r.status();
      error = null;
      break;
    } catch (e) {
      error = e.message.split('\n')[0];
      const esDeRed = /TUNNEL|ERR_CONNECTION|ERR_NETWORK|ERR_TIMED_OUT|ERR_EMPTY/.test(error);
      if (!esDeRed || intento === 4) break;
      await page.waitForTimeout(8000 * intento);   // dejamos respirar al proxy
    }
  }
  const segundosHastaLoad = (Date.now() - t0) / 1000;

  // Dejamos respirar a las imágenes perezosas y a los scripts de terceros.
  await page.waitForTimeout(3500);

  const tiempos = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0] || {};
    const lcp = performance.getEntriesByType('largest-contentful-paint').pop();
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    return {
      ttfb: n.responseStart ? +(n.responseStart / 1000).toFixed(2) : null,
      dom: n.domContentLoadedEventEnd ? +(n.domContentLoadedEventEnd / 1000).toFixed(2) : null,
      fcp: fcp ? +(fcp.startTime / 1000).toFixed(2) : null,
      lcp: lcp ? +(lcp.startTime / 1000).toFixed(2) : null,
    };
  }).catch(() => ({}));

  const estructura = await page.evaluate((selectores) => {
    const alto = window.innerHeight;
    let boton = null;
    for (const s of selectores) { const e = document.querySelector(s); if (e) { boton = e; break; } }
    const caja = boton ? boton.getBoundingClientRect() : null;
    const estilo = boton ? getComputedStyle(boton) : null;
    const texto = document.body.innerText || '';
    const precio = document.querySelector('.price, .price-item, [class*="price"]');
    const cajaPrecio = precio ? precio.getBoundingClientRect() : null;

    return {
      botonExiste: !!boton,
      botonTexto: boton ? (boton.innerText || boton.value || '').trim().slice(0, 40) : null,
      botonDesactivado: boton ? (boton.disabled === true || estilo.pointerEvents === 'none') : null,
      botonOculto: boton ? (estilo.display === 'none' || estilo.visibility === 'hidden' || +estilo.opacity === 0) : null,
      botonSinScroll: caja ? caja.top < alto && caja.bottom > 0 : null,
      botonPixelesAbajo: caja ? Math.max(0, Math.round(caja.top - alto)) : null,
      precioSinScroll: cajaPrecio ? cajaPrecio.top < alto : null,
      agotado: /agotado|sold out|out of stock|no disponible/i.test(texto),
      numFotosProducto: document.querySelectorAll('.product__media img, .product-media img, [class*="product"] img').length,
      desbordeHorizontal: document.documentElement.scrollWidth > window.innerWidth + 2,
      anchoDocumento: document.documentElement.scrollWidth,
      tieneViewport: !!document.querySelector('meta[name="viewport"]'),
      tieneResenas: /reseña|review|valorac|estrella|★/i.test(texto),
      palabras: texto.trim().split(/\s+/).length,
    };
  }, SEL_BOTON).catch(() => ({}));

  const capturaRuta = `datos/auditorias/${sello()}${ruta.replace(/\//g, '_') || '_portada'}.png`;
  try { await page.screenshot({ path: `${RAIZ}/${capturaRuta}` }); } catch { /* sin captura */ }

  await page.close();
  await ctx.close();

  return {
    ruta, url: base + ruta, esProducto, estado, error,
    segundosHastaLoad: +segundosHastaLoad.toFixed(2),
    ...tiempos,
    pesoMb: +(bytes / 1024 / 1024).toFixed(2),
    pesoImagenesMb: +(bytesImagen / 1024 / 1024).toFixed(2),
    numImagenes, imagenMasPesada,
    ...estructura,
    captura: capturaRuta,
  };
}

/** Convierte las medidas en avisos accionables, con gravedad. */
function avisosDe(m) {
  const a = [];
  const add = (gravedad, titulo, paraQuien, arreglo) => a.push({ gravedad, titulo, paraQuien, arreglo });

  if (m.error) {
    const esDeRed = /TUNNEL|ERR_CONNECTION|ERR_NETWORK|ERR_TIMED_OUT|ERR_EMPTY/.test(m.error);
    add('grave', esDeRed ? 'No he podido abrir la página (fallo de red, no de la tienda)' : `La página no carga: ${m.error}`,
        esDeRed ? 'nadie' : 'montador-fichas',
        esDeRed ? 'Vuelve a pasar la auditoría de esta página; si se repite, revisa tu conexión.' : 'Revisa que el producto esté publicado y el tema activo.');
  }
  if (m.estado && m.estado >= 400) add('grave', `La página responde ${m.estado}`, 'montador-fichas', 'Producto despublicado o enlace roto: republícalo o corrige el enlace.');

  const cargo = !m.error && m.estado && m.estado < 400;
  if (m.esProducto && cargo) {
    if (m.botonExiste === false) add('grave', 'No hay botón de comprar', 'montador-fichas', 'La plantilla del producto no tiene formulario de compra. Asigna la plantilla de producto correcta.');
    if (m.botonOculto) add('grave', 'El botón de comprar está oculto por CSS', 'montador-fichas', 'Quita el display:none / visibility:hidden del botón.');
    if (m.botonDesactivado) add('grave', 'El botón de comprar está desactivado', 'montador-fichas', 'Suele ser inventario 0: repón stock o marca "seguir vendiendo sin existencias".');
    if (m.agotado) add('grave', 'La página dice "agotado"', 'montador-fichas', 'Producto activo sin stock: pausa el producto o repón inventario antes de gastar en anuncios.');
    if (m.botonExiste && m.botonSinScroll === false) add('medio', `Hay que bajar ${m.botonPixelesAbajo}px en móvil para ver el botón`, 'montador-fichas', 'Sube el bloque de compra o añade un botón fijo en móvil.');
    if (m.precioSinScroll === false) add('medio', 'El precio no se ve sin bajar en móvil', 'montador-fichas', 'Coloca el precio junto al título, arriba.');
    if (m.numFotosProducto !== undefined && m.numFotosProducto < 3) add('medio', `Solo ${m.numFotosProducto} foto(s) de producto`, 'montador-fichas', 'Sube 4-6 fotos: producto en uso, detalle, escala y tabla de medidas.');
    if (m.palabras !== undefined && m.palabras < 120) add('medio', `Ficha muy corta (${m.palabras} palabras)`, 'redactor-anuncios', 'Escribe beneficios, qué incluye, envío y garantía.');
    if (m.tieneResenas === false) add('leve', 'No se ven reseñas', 'montador-fichas', 'Añade reseñas: sube mucho la conversión en frío.');
  }

  const carga = m.lcp || m.segundosHastaLoad;
  if (cargo && carga > lim.segundosMaximosDeCarga) add('medio', `La página tarda ${carga}s (límite ${lim.segundosMaximosDeCarga}s)`, 'montador-fichas', 'Comprime las fotos y quita apps que no uses.');
  if (cargo && m.pesoMb > lim.pesoMaximoMb) add('medio', `Pesa ${m.pesoMb} MB (límite ${lim.pesoMaximoMb} MB)`, 'montador-fichas', 'Las fotos son el 80% del peso: expórtalas a 1200px y WebP.');
  if (m.imagenMasPesada && m.imagenMasPesada.kb > lim.pesoMaximoImagenKb) add('leve', `Una foto pesa ${m.imagenMasPesada.kb} KB`, 'montador-fichas', `Comprime ${m.imagenMasPesada.url.split('/').pop()}.`);
  if (cargo && m.desbordeHorizontal) add('medio', `Se sale por el lado en móvil (${m.anchoDocumento}px)`, 'montador-fichas', 'Hay un bloque más ancho que la pantalla: ponle max-width:100%.');
  if (cargo && m.tieneViewport === false) add('grave', 'Falta la etiqueta de móvil (viewport)', 'montador-fichas', 'Añade la meta viewport al tema.');

  return a;
}

const opcionesDeMovil = () => ({
  viewport: { width: lim.anchoMovil, height: lim.altoMovil },
  isMobile: true, hasTouch: true, locale: 'es-ES',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
});

async function main() {
  const chromium = await cargarNavegador();
  const navegador = await chromium.launch({ args: ['--no-sandbox'] });
  const api = await clienteDePeticiones();

  // Qué páginas tocan
  let rutas = [];
  if (args.urls) rutas = String(args.urls).split(',').map(s => s.trim());
  else if (args.producto) rutas = [`/products/${args.producto}`];
  else {
    rutas = ['/'];
    const resp = await api.get(`${base}/collections/all/products.json?limit=3`).catch(() => null);
    if (resp && resp.ok()) {
      const r = await resp.json().catch(() => null);
      if (r && r.products) rutas.push(...r.products.map(p => `/products/${p.handle}`));
    }
  }

  console.log(`\n🔍 Auditando ${cfg.tienda.nombre} — ${rutas.length} página(s), móvil ${lim.anchoMovil}x${lim.altoMovil}\n`);

  const paginas = [];
  for (const ruta of rutas) {
    process.stdout.write(`   ${ruta} … `);
    const m = await medirPagina(navegador, ruta, ruta.startsWith('/products/'));
    m.avisos = avisosDe(m);
    paginas.push(m);
    await new Promise(r => setTimeout(r, 5000));   // una página cada vez, sin agobiar la red
    const g = m.avisos.filter(x => x.gravedad === 'grave').length;
    console.log(`${m.estado || 'sin respuesta'} · ${m.lcp || m.segundosHastaLoad}s · ${m.pesoMb}MB · ${m.avisos.length} aviso(s)${g ? ` (${g} grave)` : ''}`);
  }

  // Legales: existen o no
  console.log('\n   Páginas legales:');
  const legales = [];
  for (const [nombre, rutas] of LEGALES) {
    let encontrada = null, estado = 0;
    for (const ruta of rutas) {
      const resp = await api.get(base + ruta, { failOnStatusCode: false }).catch(() => null);
      const codigo = resp ? resp.status() : 0;
      if (codigo === 200) { encontrada = ruta; estado = 200; break; }
      if (!estado) estado = codigo;
    }
    const ok = !!encontrada;
    legales.push({ nombre, ruta: encontrada || rutas[0], rutasProbadas: rutas, estado, ok });
    console.log(`      ${ok ? '✅' : '❌'} ${nombre}${ok ? `  ${encontrada}` : ''}`);
  }
  const faltan = legales.filter(l => !l.ok);
  const avisosLegales = faltan.map(l => ({
    gravedad: l.nombre === 'Contacto' ? 'medio' : 'grave',
    titulo: `Falta la página de ${l.nombre}`,
    paraQuien: 'montador-fichas',
    arreglo: `Créala en ${l.rutasProbadas.join(' o ')}. Meta rechaza cuentas publicitarias sin políticas visibles.`,
  }));

  const todos = [...paginas.flatMap(p => p.avisos), ...avisosLegales];
  const cuenta = { grave: 0, medio: 0, leve: 0 };
  todos.forEach(a => cuenta[a.gravedad]++);
  const nota = Math.max(0, 100 - cuenta.grave * 12 - cuenta.medio * 5 - cuenta.leve * 1);

  await api.dispose();
  await navegador.close();

  const informe = { tienda: cfg.tienda.nombre, dominio: cfg.tienda.dominio, fecha: new Date().toISOString(), nota, cuenta, paginas, legales, avisos: todos };
  const ruta = guardar(`datos/auditorias/auditoria-${sello()}.json`, informe);
  guardar('datos/auditorias/ultima.json', informe);

  console.log(`\n   ══ Nota de la tienda: ${nota}/100 ══`);
  console.log(`   ${cuenta.grave} graves · ${cuenta.medio} medios · ${cuenta.leve} leves\n`);
  if (todos.length) {
    console.log('   Avisos (lo que hay que arreglar):');
    const orden = { grave: 0, medio: 1, leve: 2 };
    // Un aviso que se repite en varias páginas se cuenta una vez, con el número de páginas.
    const agrupados = new Map();
    for (const a of todos) {
      const clave = `${a.gravedad}|${a.titulo.replace(/\d+/g, '#')}`;
      if (agrupados.has(clave)) agrupados.get(clave).veces++;
      else agrupados.set(clave, { ...a, veces: 1 });
    }
    [...agrupados.values()].sort((a, b) => orden[a.gravedad] - orden[b.gravedad]).forEach(a => {
      const icono = a.gravedad === 'grave' ? '🔴' : a.gravedad === 'medio' ? '🟠' : '🟡';
      const veces = a.veces > 1 ? `  (en ${a.veces} páginas)` : '';
      console.log(`   ${icono} ${a.titulo}${veces}\n      → ${a.arreglo}`);
    });
  }
  console.log(`\n   Informe: ${ruta}\n`);
}

main().catch(e => { console.error('\n❌ El auditor se ha caído:', e.message); process.exit(1); });
