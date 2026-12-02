---
description: Refresca la pantalla grande de la oficina y dice cómo va la tienda
---

Lee los pedidos de Shopify con `mcp__Shopify__graphql_query` (total de pedidos, los
de los últimos 30 días y los ingresos) y guárdalos en `oficina/datos/panel/pedidos.json`
con este formato:

```json
{ "total": 0, "ultimos30": 0, "ingresos": 0, "moneda": "USD", "fecha": "AAAA-MM-DD", "nota": "" }
```

Después lanza `node oficina/scripts/panel.mjs` y dime la ruta del panel y las tres
cifras que importan hoy. Si los informes de auditoría tienen más de una semana,
avísame de que están viejos.

Argumentos: $ARGUMENTS
