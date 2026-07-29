<script lang="ts">
  import type { Snippet } from 'svelte';
  import Lomo from './Lomo.svelte';
  import Progreso from './Progreso.svelte';
  import type { ResultadoBusqueda } from '$lib/server/busqueda/texto';

  /**
   * **La única ficha de libro del sistema.**
   *
   * Un libro aparece en siete sitios —buscar, explorar, mis lecturas, una
   * lista, préstamos, recomendaciones y el inicio— y en todos se ve igual. No
   * compongas otra a mano con portada + título + subtítulo + sello: lo que la
   * pantalla quiera sumar entra por `datos`, `nota`, `progreso`, `valoracion`
   * o `acciones`.
   *
   * Es la regla que el sistema de diseño pone en primer lugar, y sale de un
   * defecto real: el mismo libro se veía con tapa y estado en `/buscar` y como
   * un renglón de texto dentro de una lista, y parecía otra cosa.
   */
  type Dato = { etiqueta: string; valor: string };

  let {
    libro,
    datos = [],
    progreso = null,
    valoracion = null,
    nota = null,
    acciones
  }: {
    libro: ResultadoBusqueda & { paginas?: number | null };
    /** Líneas extra de metadatos, en orden. La puerta para lo que venga. */
    datos?: Dato[];
    /** 0-100. Dibuja la raya de 3px. `null` la omite. */
    progreso?: number | null;
    /** 1-5. Sale como sello de estrellas. */
    valoracion?: number | null;
    /** Una línea suelta: «Agregado por Marina · para la playa». */
    nota?: string | null;
    /**
     * Botones al margen. Con acciones la ficha DEJA de ser un enlace y el
     * enlace pasa al título: un botón dentro de un `<a>` es HTML inválido y
     * además el clic sería ambiguo.
     */
    acciones?: Snippet;
  } = $props();

  // `tienePortada` dice lo que sabía la base en el último sync. Si el fichero
  // desapareció de Calibre desde entonces, la ruta devuelve 404 y el navegador
  // dibuja su icono de imagen rota — un icono, que es justo lo que el sistema
  // no tiene. Al fallar, caemos al lomo como si nunca hubiera habido portada.
  let sinPortada = $state(false);
</script>

{#snippet cuerpo(conEnlace: boolean)}
  {#if libro.tienePortada && !sinPortada}
    <!--
      `loading="lazy"` importa acá de verdad: hojear una inicial puede devolver
      cien resultados, y cada miniatura que el navegador no pide es una que el
      servidor no genera. Las medidas van en el atributo, no solo en CSS, para
      que la rejilla no salte mientras cargan. Caja de 44×66, la de lista.
    -->
    <img
      class="portada portada-lista"
      src="/portada/{libro.edicionId}/96"
      alt=""
      width="44"
      height="66"
      loading="lazy"
      decoding="async"
      onerror={() => (sinPortada = true)}
    />
  {:else}
    <!-- Sin portada va el lomo, nunca un marcador genérico. -->
    <Lomo titulo={libro.titulo} autor={libro.autores} paginas={libro.paginas ?? null} alto={66} />
  {/if}

  <span class="datos">
    {#if conEnlace}
      <strong>{libro.titulo}</strong>
    {:else}
      <strong><a href="/obra/{libro.obraId}">{libro.titulo}</a></strong>
    {/if}
    <span class="autores">{libro.autores}</span>

    {#each datos as d (d.etiqueta)}
      <span class="dato-extra"><span class="conteo">{d.etiqueta}</span> {d.valor}</span>
    {/each}

    {#if nota}<span class="dato-extra">{nota}</span>{/if}

    {#if progreso !== null}
      <Progreso pct={progreso} paginas={libro.paginas ?? null} />
    {/if}

    {#if valoracion !== null}
      <span class="sello estrellas" aria-label="Valoración: {valoracion} de 5"
      >{'★'.repeat(valoracion)}</span>
    {/if}

    <span class="formatos">
      <!--
        El formato es un dato, así que va en sello neutro. Lo que se colorea es
        la disponibilidad, que estas pantallas todavía no responden.
      -->
      {#if libro.tieneFisico}<span class="sello">Físico</span>{/if}
      {#if libro.tieneDigital}<span class="sello">Ebook</span>{/if}
    </span>

    {#if acciones}<span class="acciones">{@render acciones()}</span>{/if}
  </span>
{/snippet}

{#if acciones}
  <div class="tarjeta con-portada">{@render cuerpo(false)}</div>
{:else}
  <a class="tarjeta con-portada" href="/obra/{libro.obraId}">{@render cuerpo(true)}</a>
{/if}

<style>
  /* Los botones van debajo de los datos y no al costado: al costado, en una
     columna de 21rem, comprimían el título a dos palabras por renglón. */
  .acciones {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }
</style>
