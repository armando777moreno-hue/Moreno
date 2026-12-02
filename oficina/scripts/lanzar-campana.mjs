#!/usr/bin/env node
/**
 * LANZADOR DE CAMPAÑAS — el trabajador que sube la campaña a Meta.
 *
 * Crea campaña + conjunto de anuncios + anuncio. SIEMPRE EN PAUSA: nada
 * empieza a gastar hasta que tú le das a play en el administrador de anuncios.
 *
 *   # 1) comprueba que la cuenta responde
 *   node oficina/scripts/lanzar-campana.mjs --comprobar
 *
 *   # 2) crea la campaña, en pausa
 *   node oficina/scripts/lanzar-campana.mjs --crear \
 *        --nombre="Wallet Tracker · frío" --presupuesto=20 \
 *        --enlace=https://tutienda.com/products/wallet-tracker-card \
 *        --titular="Nunca más pierdas la cartera" \
 *        --texto="Cabe entre dos tarjetas y la encuentras desde el móvil." \
 *        --imagen=https://.../foto.jpg
 *
 * Necesita: META_ACCESS_TOKEN en el entorno y, en config.json,
 * meta.idCuentaPublicitaria + meta.idPagina.
 */
import { clienteDePeticiones, leerConfig, guardar, argumentos, sello } from './lib/comun.mjs';

const args = argumentos();
const cfg = leerConfig();
const meta = cfg.meta;
const token = process.env[meta.tokenEnVariable];
const API = `https://graph.facebook.com/${meta.versionApi}`;

function exigir(condicion, mensaje) {
  if (!condicion) { console.log(`\n   ⚠️  ${mensaje}\n`); process.exit(1); }
}

let api;
async function llamar(ruta, campos = null) {
  const url = `${API}/${ruta}`;
  const opciones = { failOnStatusCode: false, timeout: 45000 };
  let r;
  if (campos) r = await api.post(url, { ...opciones, form: { ...campos, access_token: token } });
  else r = await api.get(`${url}${url.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`, opciones);
  const cuerpo = await r.json().catch(async () => ({ textoCrudo: await r.text().catch(() => '') }));
  if (!r.ok()) {
    const e = cuerpo.error || {};
    throw new Error(`Meta responde ${r.status()}: ${e.error_user_msg || e.message || JSON.stringify(cuerpo).slice(0, 300)}`);
  }
  return cuerpo;
}

async function comprobar() {
  exigir(token, `Falta la clave. Ponla así:  export ${meta.tokenEnVariable}="EAAG..."`);
  exigir(meta.idCuentaPublicitaria, 'Falta meta.idCuentaPublicitaria en oficina/config.json (empieza por act_).');

  console.log('\n🔑 Comprobando la cuenta publicitaria…\n');
  const cuenta = await llamar(`${meta.idCuentaPublicitaria}?fields=name,account_status,currency,timezone_name,amount_spent`);
  const estados = { 1: 'activa', 2: 'inhabilitada', 3: 'impago', 7: 'en revisión', 9: 'periodo de gracia', 101: 'cerrada' };
  console.log(`   Cuenta:   ${cuenta.name}`);
  console.log(`   Estado:   ${estados[cuenta.account_status] || cuenta.account_status}`);
  console.log(`   Moneda:   ${cuenta.currency}   ·   Zona: ${cuenta.timezone_name}`);
  console.log(`   Gastado:  ${(Number(cuenta.amount_spent) / 100).toFixed(2)} ${cuenta.currency}\n`);
  if (meta.idPagina) {
    const p = await llamar(`${meta.idPagina}?fields=name`).catch(e => ({ name: '— ' + e.message }));
    console.log(`   Página:   ${p.name}\n`);
  }
  if (cuenta.account_status !== 1) {
    console.log('   ⚠️  La cuenta no está activa: arregla eso antes de crear nada.\n');
  }
}

async function crear() {
  exigir(token, `Falta la clave. Ponla así:  export ${meta.tokenEnVariable}="EAAG..."`);
  exigir(meta.idCuentaPublicitaria, 'Falta meta.idCuentaPublicitaria en oficina/config.json.');
  exigir(meta.idPagina, 'Falta meta.idPagina en oficina/config.json.');
  exigir(args.enlace, 'Falta --enlace con la página de tu producto.');
  exigir(args.titular, 'Falta --titular.');
  exigir(args.texto, 'Falta --texto.');

  const nombre = args.nombre || `Campaña ${sello()}`;
  const euros = Number(args.presupuesto || 20);
  const cuenta = meta.idCuentaPublicitaria;

  console.log(`\n🚀 Creando "${nombre}" — ${euros} al día — TODO EN PAUSA\n`);

  const campana = await llamar(`${cuenta}/campaigns`, {
    name: `${nombre} · campaña`,
    objective: 'OUTCOME_SALES',
    status: 'PAUSED',
    special_ad_categories: '[]',
    buying_type: 'AUCTION',
  });
  console.log(`   ✅ Campaña        ${campana.id}`);

  const conjuntoCampos = {
    name: `${nombre} · conjunto`,
    campaign_id: campana.id,
    status: 'PAUSED',
    daily_budget: String(Math.round(euros * 100)),
    billing_event: 'IMPRESSIONS',
    optimization_goal: meta.idPixel ? 'OFFSITE_CONVERSIONS' : 'LINK_CLICKS',
    bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
    targeting: JSON.stringify({
      geo_locations: { countries: [(args.pais || cfg.tienda.pais).toUpperCase()] },
      age_min: Number(args.edadMin || 18),
      age_max: Number(args.edadMax || 65),
      publisher_platforms: ['facebook', 'instagram'],
    }),
  };
  if (meta.idPixel) {
    conjuntoCampos.promoted_object = JSON.stringify({ pixel_id: meta.idPixel, custom_event_type: 'PURCHASE' });
  }
  const conjunto = await llamar(`${cuenta}/adsets`, conjuntoCampos);
  console.log(`   ✅ Conjunto       ${conjunto.id}`);

  const creatividad = await llamar(`${cuenta}/adcreatives`, {
    name: `${nombre} · creatividad`,
    object_story_spec: JSON.stringify({
      page_id: meta.idPagina,
      link_data: {
        link: args.enlace,
        message: args.texto,
        name: args.titular,
        description: args.descripcion || '',
        call_to_action: { type: args.cta || 'SHOP_NOW', value: { link: args.enlace } },
        ...(args.imagen ? { picture: args.imagen } : {}),
      },
    }),
  });
  console.log(`   ✅ Creatividad    ${creatividad.id}`);

  const anuncio = await llamar(`${cuenta}/ads`, {
    name: `${nombre} · anuncio`,
    adset_id: conjunto.id,
    creative: JSON.stringify({ creative_id: creatividad.id }),
    status: 'PAUSED',
  });
  console.log(`   ✅ Anuncio        ${anuncio.id}\n`);

  const ruta = guardar(`datos/anuncios/campana-${sello()}.json`, {
    nombre, fecha: new Date().toISOString(), presupuestoDiario: euros, enPausa: true,
    campana: campana.id, conjunto: conjunto.id, creatividad: creatividad.id, anuncio: anuncio.id,
    titular: args.titular, texto: args.texto, enlace: args.enlace,
  });

  console.log('   Está TODO EN PAUSA. Para que empiece a gastar, entra en el');
  console.log('   administrador de anuncios de Meta, revísalo y dale a activar.\n');
  console.log(`   Guardado en: ${ruta}\n`);
}

async function main() {
  api = await clienteDePeticiones();
  try {
    if (args.comprobar) await comprobar();
    else if (args.crear) await crear();
    else {
      console.log('\n   Qué quieres:  --comprobar   (ver si la cuenta responde)');
      console.log('                 --crear       (crear la campaña, en pausa)\n');
    }
  } finally { await api.dispose(); }
}

main().catch(e => { console.error(`\n❌ ${e.message}\n`); process.exit(1); });
