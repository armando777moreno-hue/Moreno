#!/usr/bin/env node
/**
 * REVISOR DE CATÁLOGO — el trabajador que mira cada ficha una por una.
 *
 * Lee el catálogo público de la tienda (no hace falta ninguna clave) y marca
 * las fichas que no están listas para recibir tráfico pagado: sin fotos, sin
 * descripción, con descuentos imposibles o directamente imposibles de comprar.
 *
 *   node oficina/scripts/revisar-catalogo.mjs
 *   node oficina/scripts/revisar-catalogo.mjs --limite=50
 */
import { clienteDePeticiones, leerConfig, guardar, argumentos, sello } from './lib/comun.mjs';

const args = argumentos();
const cfg = leerConfig();
const base = `https://${cfg.tienda.dominio}`;
const limite = Number(args.limite || 250);

const MINIMO_FOTOS = 3;
const MINIMO_PALABRAS = 120;

const textoPlano = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ').trim();

function revisar(p) {
  const fallos = [];
  const add = (gravedad, titulo, arreglo) => fallos.push({ gravedad, titulo, arreglo });

  const texto = textoPlano(p.body_html);
  const palabras = texto ? texto.split(/\s+/).length : 0;
  const fotos = (p.images || []).length;
  const variantes = p.variants || [];
  const comprables = variantes.filter(v => v.available);
  const precios = variantes.map(v => Number(v.price)).filter(n => !Number.isNaN(n));
  const precioMin = precios.length ? Math.min(...precios) : null;

  // 1) ¿Se puede comprar?
  if (variantes.length && comprables.length === 0) {
    add('grave', 'No se puede comprar: ninguna talla/color disponible',
        'Pausa el producto o repón inventario. Un anuncio hacia aquí es dinero quemado.');
  } else if (variantes.length > 1 && comprables.length / variantes.length < 0.5) {
    add('medio', `Solo ${comprables.length} de ${variantes.length} opciones disponibles`,
        'Quita las opciones agotadas de la ficha para que no choque el cliente.');
  }

  // 2) Precio tachado imposible (el clásico "antes 0,99 $, ahora 94,99 $")
  for (const v of variantes) {
    const antes = Number(v.compare_at_price);
    const ahora = Number(v.price);
    if (v.compare_at_price != null && !Number.isNaN(antes) && antes > 0 && antes <= ahora) {
      add('grave', `Precio tachado imposible: antes ${antes} $ y ahora ${ahora} $`,
          'Quita el precio comparativo o ponlo por encima del precio real. Así parece una estafa.');
      break;
    }
  }

  // 3) Fotos
  if (fotos === 0) add('grave', 'Sin fotos', 'Una ficha sin foto no vende: sube 4-6.');
  else if (fotos < MINIMO_FOTOS) add('medio', `Solo ${fotos} foto(s)`, 'Sube 4-6: producto en uso, detalle, escala y tabla de medidas.');

  // 4) Descripción
  if (palabras === 0) add('grave', 'Sin descripción', 'Escribe beneficios, qué incluye, envío y garantía.');
  else if (palabras < 20) add('grave', `Descripción de relleno ("${texto.slice(0, 30)}…")`, 'Reescríbela entera: ahora mismo no dice nada.');
  else if (palabras < MINIMO_PALABRAS) add('medio', `Descripción corta (${palabras} palabras)`, 'Amplía a 150-250 palabras con beneficios y objeciones resueltas.');

  // 5) La descripción del proveedor sin tocar
  if (/según el proveedor|ficha del proveedor|according to the supplier/i.test(texto)) {
    add('medio', 'Sigue puesta la descripción del proveedor',
        'Reescríbela en tu voz y en beneficios: "según el proveedor" le dice al cliente que esto es reventa.');
  }

  // 6) Idioma distinto al de la tienda
  const esIngles = /\b(the|with|your|and|for|this)\b/i.test(texto) && !/\b(el|la|los|las|con|para|tu)\b/i.test(texto.slice(0, 400));
  if (cfg.tienda.idiomaFichas === 'es' && esIngles && palabras > 20) {
    add('medio', 'La ficha está en inglés y la tienda en español', 'Tradúcela: el cliente no compra lo que no entiende.');
  }

  // 7) Título sin trabajar
  if (p.title && p.title === p.title.toUpperCase() && p.title.length > 6) {
    add('leve', `Título todo en mayúsculas ("${p.title}")`, 'Escríbelo normal: en mayúsculas parece un borrador.');
  }

  return {
    titulo: p.title, handle: p.handle, url: `${base}/products/${p.handle}`,
    precio: precioMin, fotos, palabras,
    variantes: variantes.length, comprables: comprables.length,
    fallos,
  };
}

async function main() {
  const api = await clienteDePeticiones();
  console.log(`\n📋 Revisando el catálogo de ${cfg.tienda.nombre}\n`);

  const productos = [];
  for (let pagina = 1; pagina <= 5; pagina++) {
    const r = await api.get(`${base}/products.json?limit=250&page=${pagina}`, { failOnStatusCode: false });
    if (!r.ok()) break;
    const d = await r.json().catch(() => ({}));
    if (!d.products || !d.products.length) break;
    productos.push(...d.products);
    if (d.products.length < 250 || productos.length >= limite) break;
  }
  await api.dispose();

  if (!productos.length) {
    console.log('   No he podido leer el catálogo. ¿La tienda tiene contraseña puesta?\n');
    process.exit(1);
  }

  const fichas = productos.slice(0, limite).map(revisar);
  const cuenta = { grave: 0, medio: 0, leve: 0 };
  fichas.forEach(f => f.fallos.forEach(x => cuenta[x.gravedad]++));
  const listas = fichas.filter(f => !f.fallos.some(x => x.gravedad === 'grave'));

  const orden = { grave: 0, medio: 1, leve: 2 };
  const conFallos = fichas.filter(f => f.fallos.length)
    .sort((a, b) => Math.min(...a.fallos.map(x => orden[x.gravedad])) - Math.min(...b.fallos.map(x => orden[x.gravedad])));

  console.log(`   ${fichas.length} productos · ${listas.length} listos para anunciar · ${fichas.length - listas.length} con algo grave\n`);
  for (const f of conFallos) {
    console.log(`   ── ${f.titulo}`);
    console.log(`      ${f.precio != null ? f.precio + ' ' + cfg.tienda.moneda : 'sin precio'} · ${f.fotos} foto(s) · ${f.palabras} palabras · ${f.comprables}/${f.variantes} comprables`);
    for (const x of f.fallos) {
      const icono = x.gravedad === 'grave' ? '🔴' : x.gravedad === 'medio' ? '🟠' : '🟡';
      console.log(`      ${icono} ${x.titulo}`);
      console.log(`         → ${x.arreglo}`);
    }
    console.log('');
  }

  const informe = {
    tienda: cfg.tienda.nombre, fecha: new Date().toISOString(),
    total: fichas.length, listos: listas.length, cuenta,
    listosParaAnunciar: listas.map(f => ({ titulo: f.titulo, handle: f.handle, precio: f.precio })),
    fichas,
  };
  guardar(`datos/auditorias/catalogo-${sello()}.json`, informe);
  const ruta = guardar('datos/auditorias/catalogo.json', informe);

  console.log(`   ══ ${cuenta.grave} graves · ${cuenta.medio} medios · ${cuenta.leve} leves ══`);
  if (listas.length) {
    console.log(`\n   Listos para llevarles tráfico:`);
    listas.forEach(f => console.log(`      ✅ ${f.titulo} — ${f.precio} ${cfg.tienda.moneda}`));
  }
  console.log(`\n   Informe: ${ruta}\n`);
}

main().catch(e => { console.error('\n❌ El revisor se ha caído:', e.message); process.exit(1); });
