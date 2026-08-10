<script lang="ts">
  /**
   * Dibuja la frase de un evento poniendo marcado en los huecos del mensaje.
   *
   * Existe porque una frase del muro tiene tres partes que son ENLACES —quién,
   * qué, y a quién— y un mensaje de Paraglide devuelve texto plano. Rellenarlos
   * antes obligaría a `{@html}`, que con títulos de libro y nombres de cuenta
   * escritos por gente es exactamente lo que no se hace.
   *
   * Así que el mensaje sale con los huecos puestos, se parte por ellos, y cada
   * tramo se dibuja como texto o como el `snippet` que corresponda. EL ORDEN LO
   * DECIDE LA TRADUCCIÓN: «recuperó Dune de Tomás» y «got Dune back from Tomás»
   * salen de la misma plantilla sin que este componente sepa nada de ninguno de
   * los dos idiomas.
   *
   * Un hueco sin `snippet` no se dibuja. Pasa de verdad en dos sitios:
   *
   *  - El SUJETO en `/perfil/[id]`, donde todos los renglones son de la misma
   *    persona y `mostrarActor` es falso. La frase queda empezando por el verbo,
   *    y la mayúscula la pone el `::first-letter` de `Actividad.svelte`, que es
   *    donde ya estaba y sigue sin tener que saber si hay sujeto o no.
   *  - El DESTINO de un préstamo sin destinatario resuelto: `prestamo_destinatario_ck`
   *    admite cuenta o texto suelto, así que una fila podría no traer ninguno.
   *    Ahí la frase termina en la preposición —«le prestó Dune a»—, que es
   *    exactamente lo que hacía la plantilla anterior en el mismo caso. No se
   *    arregla acá: recortar una preposición es una decisión de idioma, y este
   *    componente no sabe de idiomas. Si algún día molesta, la salida es un
   *    mensaje aparte para «prestado a nadie», no una regla en el renderizador.
   */
  import type { Snippet } from 'svelte';
  import { PARTIR_HUECOS } from '$lib/actividad-frase';

  let {
    plantilla,
    sujeto,
    objeto,
    destino
  }: {
    plantilla: string;
    sujeto?: Snippet;
    objeto?: Snippet;
    destino?: Snippet;
  } = $props();

  type Tramo = { hueco: 'sujeto' | 'objeto' | 'destino' | null; texto: string };

  /**
   * Los tramos, alternando texto y hueco.
   *
   * `String.split` con un grupo de captura intercala lo capturado: los índices
   * pares son texto y los impares el nombre del hueco.
   *
   * Se descartan los tramos de texto VACÍOS —los produce un hueco al principio o
   * al final de la frase— y los huecos sin `snippet`. Después se recorta el
   * blanco de los extremos, que es lo que deja un sujeto ausente al frente.
   */
  const tramos = $derived.by(() => {
    const disponibles = { sujeto, objeto, destino };

    const partidos: Tramo[] = plantilla.split(PARTIR_HUECOS).map((parte, i) =>
      i % 2 === 1
        ? { hueco: parte as Tramo['hueco'], texto: '' }
        : { hueco: null, texto: parte }
    );

    const vivos = partidos.filter((t) =>
      t.hueco === null ? t.texto !== '' : disponibles[t.hueco] !== undefined
    );

    const primero = vivos[0];
    if (primero?.hueco === null) primero.texto = primero.texto.trimStart();
    const ultimo = vivos[vivos.length - 1];
    if (ultimo?.hueco === null) ultimo.texto = ultimo.texto.trimEnd();

    return vivos;
  });
</script>

<!--
  En UN solo renglón y sin sangrado entre las piezas: Svelte recorta el blanco
  pegado al borde de un bloque, así que un `{#each}` sangrado normalmente
  produciría «AbandonóInsurgent». Es el mismo defecto que documentaba la
  plantilla anterior, y sigue vivo acá porque el problema es del compilador, no
  de cómo esté escrita la frase.
-->{#each tramos as tramo, i (i)}{#if tramo.hueco === null}{tramo.texto}{:else if tramo.hueco === 'sujeto'}{@render sujeto?.()}{:else if tramo.hueco === 'objeto'}{@render objeto?.()}{:else}{@render destino?.()}{/if}{/each}
