<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * Rótulo de sección: la línea impresa de una ficha de catálogo, con su raya
   * debajo. Es el TERCER nivel de jerarquía del sistema y no un título
   * tipográfico — mono de 11px en versalitas, no una serif más chica.
   *
   * A la derecha cabe una cifra o un enlace, y eso es lo que hace recorribles
   * las pantallas densas: el `h3` pelado del producto no tenía ninguno de los
   * dos, así que «Leyendo ahora» no decía cuántos.
   */
  let {
    contador = null,
    accionHref = null,
    accionTexto = null,
    accionExterna = false,
    accion = undefined,
    children
  }: {
    /** Una cifra a la derecha. El 0 se muestra: decir «ninguno» es informar. */
    contador?: number | null;
    accionHref?: string | null;
    accionTexto?: string | null;
    /**
     * La acción sale del sitio: abre en otra pestaña y corta el acceso a
     * `window.opener` desde la página de destino. Es un solo interruptor y no
     * un `target` suelto a propósito — `rel` no es opcional cuando se abre algo
     * de un tercero, y separarlos deja escribir el uno sin el otro.
     */
    accionExterna?: boolean;
    /**
     * Una acción a la derecha que no es un enlace: el botón que abre la ficha
     * bibliográfica, por ejemplo. `accionHref`/`accionTexto` siguen siendo el
     * atajo para el caso común —«Ver todos →»— y este es el escape para lo que
     * no es navegación.
     */
    accion?: Snippet;
    children: Snippet;
  } = $props();
</script>

<h3 class="rotulo">
  <span>{@render children()}</span>
  {#if contador !== null}<span class="cifra">{contador}</span>{/if}
  {#if accion}<span class="accion">{@render accion()}</span>
  {:else if accionHref && accionTexto}<span class="accion"><a
      href={accionHref}
      target={accionExterna ? '_blank' : undefined}
      rel={accionExterna ? 'noopener noreferrer' : undefined}
    >{accionTexto}</a></span>{/if}
</h3>

<style>
  /* Hereda de la regla global de `h3` en app.css (mono, versalitas, raya) y
     solo añade la fila: el rótulo a la izquierda, la cifra o el enlace a la
     derecha. */
  .rotulo {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .cifra {
    flex: none;
    font-variant-numeric: tabular-nums;
  }

  /* El enlace es texto normal, no versalitas: «Ver todos →» en mayúsculas de
     caja alta se leería como otro rótulo y no como una acción. */
  .accion {
    flex: none;
    text-transform: none;
    letter-spacing: 0;
  }
</style>
