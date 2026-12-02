# La oficina de MORENO.co

Esto es lo que se ve en el vídeo: una oficina dentro del portátil, con un equipo
que trabaja la tienda mientras tú no estás. Cada trabajador hace una cosa y la
hace bien, y te deja un parte escrito.

La tienda es **MORENO.co** (`autods-user-store-52230-g0uyjwy5.myshopify.com`),
creada desde AutoDS.

## El equipo

| Trabajador | Qué hace | Funciona hoy |
|---|---|---|
| **radar-productos** | Busca demanda probada: productos ganadores del proveedor (AutoDS) y, desde tu ordenador, la biblioteca de anuncios de Meta. | ✅ |
| **montador-fichas** | Sube y arregla las fichas en Shopify: título, descripción, precio, fotos, estado. | ✅ |
| **auditor-tienda** | Pasa la tienda por el microscopio: botón de comprar, velocidad, peso, legales, cada ficha. | ✅ |
| **redactor-anuncios** | Escribe los anuncios con el gancho en el primer segundo. | ✅ |
| **probador-creativos** | Monta las versiones, pone el listón y decide cuál se queda. | ✅ |
| **lanzador-campanas** | Sube la campaña a Meta, siempre en pausa. | Con tu clave de Meta |

## Cómo se usa

Escribe esto en Claude Code, dentro de esta carpeta:

```
/oficina                      el ciclo completo, y el parte al final
/auditoria                    qué está frenando las ventas
/auditoria wallet-tracker-card  una ficha concreta
/radar aceite de romero       qué se está vendiendo ya
/anuncios wallet-tracker-card  ganchos, textos y plan de versiones
/panel                        refresca la pantalla grande
```

O llama a un trabajador por su nombre: «usa el auditor-tienda», «que el
montador-fichas arregle los precios tachados».

## Los comandos por debajo

Si prefieres lanzarlos a mano:

```bash
node oficina/scripts/auditar-tienda.mjs            # portada + 3 productos, en móvil
node oficina/scripts/auditar-tienda.mjs --producto=wallet-tracker-card
node oficina/scripts/revisar-catalogo.mjs          # las 23 fichas, una por una
node oficina/scripts/panel.mjs                     # genera el panel
node oficina/scripts/radar-anuncios.mjs --busca="wallet tracker" --pais=US
node oficina/scripts/lanzar-campana.mjs --comprobar
```

El panel queda en `oficina/datos/panel/panel.html`: ábrelo con doble clic.

## Lo que hace falta configurar

**Para el lanzador de campañas**, en `oficina/config.json`:

- `meta.idCuentaPublicitaria` — empieza por `act_`, está en el administrador de anuncios
- `meta.idPagina` — tu página de Facebook
- `meta.idPixel` — opcional; sin él, la campaña optimiza a clics en vez de a compras

Y la clave, que nunca va en un archivo:

```bash
export META_ACCESS_TOKEN="EAAG..."
```

**Para el radar**: nada. Usa el conector de AutoDS, que ya está conectado y con el
Product Finding Hub activo. La parte de la biblioteca de anuncios de Meta sí tiene
que correr en tu ordenador: Meta bloquea las IP de servidores.

## Las páginas legales

Están publicadas en la tienda como páginas: `/pages/devoluciones`, `/pages/envios`
y `/pages/terminos`. El texto de cada una está también en `oficina/legales/`.

Su sitio definitivo es **Ajustes → Políticas** del panel de Shopify, que es de donde
Shopify saca los enlaces del proceso de pago. El conector no tiene permiso para
escribir ahí, así que eso se pega a mano una vez: abres el archivo de
`oficina/legales/`, copias y pegas. Cuando lo hagas, puedes borrar las páginas.

## Dos reglas de la casa

1. **Nada se activa solo.** Las campañas nacen en pausa. Activar y gastar lo haces
   tú, mirándolo, en el administrador de anuncios.
2. **No se lleva tráfico a una tienda rota.** Si el auditor encuentra algo grave,
   el lanzador no lanza. Es el único trabajador que le lleva la contraria al jefe.

## Dónde queda todo

```
oficina/
├── config.json               la tienda, los límites y las claves de Meta
├── legales/                  los textos de devoluciones, envíos y términos
├── scripts/                  los trabajadores que miden
└── datos/
    ├── auditorias/           informes y capturas
    ├── anuncios/             ganchos, textos y campañas creadas
    ├── radar/                lo que encontró el radar
    └── panel/                panel.html y pedidos.json
```
