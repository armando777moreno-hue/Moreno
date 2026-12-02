#!/usr/bin/env node
/**
 * RADAR DE ANUNCIOS — el trabajador que mira lo que YA se está vendiendo.
 *
 * Busca en la Biblioteca de anuncios de Meta y da la alarma cuando encuentra
 * un anuncio que lleva muchos días activo: si alguien paga por enseñar el
 * mismo anuncio 77 días seguidos, es porque le sale rentable.
 *
 *   node oficina/scripts/radar-anuncios.mjs --busca="aceite de romero"
 *   node oficina/scripts/radar-anuncios.mjs --busca="wallet tracker" --pais=US
 *
 * OJO: Meta bloquea las IP de servidores. Este trabajador tiene que correr en
 * TU ordenador, no en una sesión en la nube. Si ve un bloqueo, te lo dice.
 */
import { cargarNavegador, leerConfig, guardar, argumentos, sello, RAIZ } from './lib/comun.mjs';

const args = argumentos();
const cfg = leerConfig();
const busca = args.busca || args.q;
const pais = (args.pais || cfg.radar.paises[0]).toUpperCase();
const diasAlarma = Number(args.dias || cfg.radar.diasParaDarLaAlarma);

if (!busca) {
  console.log('\n   Dime qué busco:  node oficina/scripts/radar-anuncios.mjs --busca="aceite de romero"\n');
  process.exit(1);
}

const MESES = { ene:0, feb:1, mar:2, abr:3, may:4, jun:5, jul:6, ago:7, sep:8, oct:9, nov:10, dic:11,
                jan:0, apr:3, aug:7, dec:11 };

/** "Se empezó a publicar el 15 sept 2025" -> días activo */
function diasActivo(texto) {
  const m = texto.match(/(?:empez[óo]|started running)[^0-9]*(\d{1,2})\s*(?:de\s*)?([a-zA-Záé]{3,10})\.?\s*(?:de\s*)?(\d{4})/i);
  if (!m) return null;
  const mes = MESES[m[2].slice(0, 3).toLowerCase()];
  if (mes === undefined) return null;
  const inicio = new Date(Number(m[3]), mes, Number(m[1]));
  if (Number.isNaN(inicio.getTime())) return null;
  return Math.round((Date.now() - inicio) / 86400000);
}

async function main() {
  const chromium = await cargarNavegador();
  const navegador = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await navegador.newContext({
    viewport: { width: 1366, height: 900 }, locale: 'es-ES',
  });
  const page = await ctx.newPage();

  const url = `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${pais}`
            + `&q=${encodeURIComponent(busca)}&media_type=all&search_type=keyword_unordered`;

  console.log(`\n📡 Radar: "${busca}" en ${pais} — alarma a partir de ${diasAlarma} días activos\n`);

  let estado = null;
  try {
    const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    estado = r && r.status();
  } catch (e) {
    console.log(`   No he podido abrir la biblioteca: ${e.message.split('\n')[0]}\n`);
    await navegador.close();
    process.exit(2);
  }

  if (estado === 403 || estado === 429) {
    console.log('   ⛔ Meta ha bloqueado la conexión (código ' + estado + ').');
    console.log('      Pasa cuando se entra desde un servidor en vez de desde un ordenador normal.');
    console.log('      Solución: ejecuta este mismo comando en TU ordenador, con Claude Code instalado.\n');
    await navegador.close();
    process.exit(3);
  }

  // Aceptar cookies si aparece el cartel
  for (const t of ['Permitir todas las cookies', 'Allow all cookies', 'Aceptar todo']) {
    const b = page.getByRole('button', { name: t });
    if (await b.count().catch(() => 0)) { await b.first().click().catch(() => {}); break; }
  }

  // Cargar unos cuantos resultados
  await page.waitForTimeout(5000);
  for (let i = 0; i < Number(args.scroll || 6); i++) {
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(1800);
  }

  const crudos = await page.evaluate(() => {
    const bloques = [];
    // Cada tarjeta de anuncio contiene la fecha de inicio y el identificador.
    for (const el of document.querySelectorAll('div')) {
      const t = el.innerText || '';
      if (!/Identificador de la biblioteca|Library ID/i.test(t)) continue;
      if (t.length > 2500) continue;                  // descartamos contenedores grandes
      if (bloques.some(b => b.texto.includes(t.slice(0, 80)))) continue;
      bloques.push({ texto: t.slice(0, 1200) });
    }
    return bloques;
  }).catch(() => []);

  const anuncios = crudos.map(b => {
    const id = (b.texto.match(/(?:Identificador de la biblioteca|Library ID)[:\s]*([0-9]{6,})/i) || [])[1] || null;
    const anunciante = (b.texto.split('\n').find(l => l.trim() && !/Identificador|Library ID|Patrocinad|Sponsored|activo|active/i.test(l)) || '').trim();
    const versiones = Number((b.texto.match(/(\d+)\s*(?:anuncios? usan|ads? use)/i) || [])[1] || 1);
    return { id, anunciante: anunciante.slice(0, 60), dias: diasActivo(b.texto), versiones, texto: b.texto };
  }).filter(a => a.id);

  // Quitar duplicados por identificador
  const unicos = [...new Map(anuncios.map(a => [a.id, a])).values()];
  const alarmas = unicos.filter(a => a.dias != null && a.dias >= diasAlarma)
                        .sort((a, b) => b.dias - a.dias);

  await page.screenshot({ path: `${RAIZ}/datos/radar/captura-${sello()}.png`, fullPage: true }).catch(() => {});
  await navegador.close();

  console.log(`   ${unicos.length} anuncio(s) leídos · ${alarmas.length} con ${diasAlarma}+ días activos\n`);
  for (const a of alarmas) {
    console.log(`   🚨 ${a.dias} días activo${a.versiones > 1 ? ` · ${a.versiones} versiones` : ''} — ${a.anunciante || 'anunciante desconocido'}`);
    console.log(`      https://www.facebook.com/ads/library/?id=${a.id}`);
  }
  if (!alarmas.length && unicos.length) {
    console.log('   Nada que lleve tanto tiempo. Prueba otra palabra o baja el listón con --dias=45\n');
  }
  if (!unicos.length) {
    console.log('   No he sabido leer las tarjetas. Meta cambia el diseño a menudo:');
    console.log('   mira la captura que he guardado y dímelo, y ajusto el radar.\n');
  }

  const ruta = guardar(`datos/radar/${pais}-${busca.replace(/\W+/g, '-')}-${sello()}.json`,
    { busca, pais, diasAlarma, fecha: new Date().toISOString(), leidos: unicos.length, alarmas });
  console.log(`   Informe: ${ruta}\n`);
}

main().catch(e => { console.error('\n❌ El radar se ha caído:', e.message); process.exit(1); });
