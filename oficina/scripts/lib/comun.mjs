// Utilidades compartidas por los trabajadores de la oficina.
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export function leerConfig() {
  return JSON.parse(readFileSync(resolve(RAIZ, 'config.json'), 'utf8'));
}

/** Carga Playwright esté instalado en el proyecto o en el sistema. */
export async function cargarPlaywright() {
  const candidatos = ['playwright', '/opt/node22/lib/node_modules/', '/opt/node-tools/node_modules/'];
  for (const c of candidatos) {
    try {
      if (c === 'playwright') return await import('playwright');
      return createRequire(c)('playwright');
    } catch { /* probamos el siguiente */ }
  }
  throw new Error('No encuentro Playwright. Instálalo con: npm i -D playwright');
}

export async function cargarNavegador() {
  return (await cargarPlaywright()).chromium;
}

/**
 * Cliente de peticiones para comprobar códigos de estado (200/404/…).
 * Va con el proxy explícito porque, a diferencia de las pestañas del
 * navegador, este cliente no hereda la configuración del entorno.
 */
export async function clienteDePeticiones() {
  const { request } = await cargarPlaywright();
  return request.newContext({ ...opcionesProxy(), ignoreHTTPSErrors: false });
}

/**
 * Proxy de salida, si el entorno usa uno (sesiones en la nube de Claude Code).
 * Hay que pasárselo a Playwright de forma explícita: su cliente de peticiones
 * resuelve el DNS por su cuenta y sin esto no sale a internet.
 */
export function opcionesProxy() {
  const servidor = process.env.HTTPS_PROXY || process.env.https_proxy;
  return servidor ? { proxy: { server: servidor } } : {};
}

export function guardar(rutaRelativa, contenido) {
  const ruta = resolve(RAIZ, rutaRelativa);
  mkdirSync(dirname(ruta), { recursive: true });
  writeFileSync(ruta, typeof contenido === 'string' ? contenido : JSON.stringify(contenido, null, 2));
  return ruta;
}

export const hoy = () => new Date().toISOString().slice(0, 10);
export const sello = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

export function argumentos(argv = process.argv.slice(2)) {
  const salida = { _: [] };
  for (const a of argv) {
    const m = a.match(/^--([^=]+)=?(.*)$/);
    if (m) salida[m[1]] = m[2] === '' ? true : m[2];
    else salida._.push(a);
  }
  return salida;
}
