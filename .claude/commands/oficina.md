---
description: Pasa el ciclo completo de la oficina sobre la tienda y te deja el parte
---

Haz pasar la tienda por toda la oficina, en orden, y déjame un solo parte al final.

1. **Auditor** — lanza `node oficina/scripts/auditar-tienda.mjs` y
   `node oficina/scripts/revisar-catalogo.mjs`.
2. **Panel** — `node oficina/scripts/panel.mjs`.
3. **Lectura** — dime en una frase si la tienda puede recibir tráfico pagado hoy.
4. **Prioridad** — las tres cosas que hay que arreglar primero, por orden de lo que
   más dinero está costando, cada una con su arreglo concreto.
5. **Siguiente paso** — qué comando o qué agente toca después.

No me pegues la salida de los scripts. Y si algo falla por red, dímelo como fallo
de red, no como fallo de la tienda.

Argumentos extra del usuario: $ARGUMENTS
