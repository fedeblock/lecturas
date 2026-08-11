<script lang="ts">
  import type { Paradero } from '$lib/server/ejemplares/paradero';
  import { m } from '$lib/paraglide/messages.js';
  import { fecha as formatearFecha } from '$lib/formatos';

  /**
   * «Este libro ya está, y está acá.»
   *
   * Aparece al escanear un ISBN que el catálogo ya conoce, ANTES de guardar nada.
   * Antes no se decía: se agregaba una segunda copia en silencio, o el libro iba a la
   * cola de revisión sin explicar por qué.
   *
   * NO bloquea. Tener dos copias del mismo libro es normal —se compró dos veces, se
   * regaló y volvió— así que esto informa y deja seguir. Es distinto del aviso de
   * «ya lo escaneaste en esta sesión», que sí pide una nota explicando por qué hay
   * una segunda: ahí el duplicado es sospechoso porque pasó hace un minuto.
   */
  let { paradero }: { paradero: Paradero } = $props();

  const fecha = (d: Date | string) =>
    formatearFecha(d, { day: 'numeric', month: 'long' });

  /**
   * Dónde está cada copia, en una frase.
   *
   * Cuatro respuestas y las cuatro son legítimas. «Prestado» es una localización
   * como cualquier otra: el libro está fuera de casa, con una persona, y eso es
   * justamente lo que hace falta saber cuando no aparece en su estante.
   *
   * Un ebook sin sitio NO es un dato que falte: el CHECK del esquema le prohíbe
   * tener uno. Decir «sin sitio» de un ebook sería reportar como incompleto algo que
   * está completo.
   */
  const donde = (c: Paradero['copias'][number]) => {
    if (c.prestadoA) return m.catalogo_prestado_a({ quien: c.prestadoA, cuando: fecha(c.desde!) });
    if (c.tipo === 'digital') return m.catalogo_ebook_sin_estante();
    if (c.sitio) return m.catalogo_en_sitio({ sitio: c.sitio });
    return m.catalogo_sin_sitio();
  };

  const cuantas = $derived(paradero.copias.length);
</script>

<div class="ya-esta">
  <p class="aviso-ya-esta">
    <strong>{m.catalogo_ya_esta()}</strong>
    {#if paradero.esFichaMinima}
      Se escaneó antes y todavía no tiene datos de ningún proveedor.
    {/if}
  </p>

  <!-- El título ENLAZA: si acabás de descubrir que ya lo tenés, lo siguiente que
       querés es verlo. Y si su ficha está mínima, es donde se le pone nombre. -->
  <p>
    <a class="titulo-obra" href="/obra/{paradero.obraId}">{paradero.titulo}</a>
  </p>

  <p class="subtitulo">
    {m.catalogo_copias({ cantidad: cuantas })}:
  </p>
  <ul class="lista-simple">
    {#each paradero.copias as c (c.ejemplarId)}
      <li class="subtitulo dato">
        <span class="sello">{c.tipo === 'fisico' ? m.formato_fisico() : m.formato_ebook()}</span>
        {donde(c)}
      </li>
    {/each}
  </ul>

  <p class="subtitulo">
    {m.catalogo_guardalo_igual()}
  </p>
</div>

<style>
  /* Un bloque con filete, no una alarma: tener dos copias no es un error. Lleva el
     borde marcado del sistema para separarse del formulario que viene debajo. */
  .ya-esta {
    padding: var(--espacio-6);
    margin-bottom: var(--espacio-6);
    border: var(--borde-marcado);
    border-radius: var(--radio);
    background: var(--superficie-hundida);
  }

  .ya-esta > :global(*) {
    margin: 0 0 var(--espacio-5);
  }

  .ya-esta > :global(*:last-child) {
    margin-bottom: 0;
  }

  .aviso-ya-esta {
    color: var(--texto-cuerpo);
  }
</style>
