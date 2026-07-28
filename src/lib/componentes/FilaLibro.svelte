<script lang="ts">
  import Lomo from './Lomo.svelte';
  import type { ResultadoBusqueda } from '$lib/server/busqueda/texto';

  let { libro }: { libro: ResultadoBusqueda } = $props();

  // `tienePortada` dice lo que sabía la base en el último sync. Si el fichero
  // desapareció de Calibre desde entonces, la ruta devuelve 404 y el navegador
  // dibuja su icono de imagen rota — un icono, que es justo lo que el sistema
  // no tiene. Al fallar, caemos al lomo como si nunca hubiera habido portada.
  let sinPortada = $state(false);
</script>

<a class="tarjeta con-portada" href="/obra/{libro.obraId}">
  {#if libro.tienePortada && !sinPortada}
    <!--
      `loading="lazy"` importa acá de verdad: hojear una inicial puede devolver
      cien resultados, y cada miniatura que el navegador no pide es una que el
      servidor no genera. Las medidas van en el atributo, no solo en CSS, para
      que la lista no salte mientras cargan. Caja de 44×66, la de lista.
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
    <Lomo titulo={libro.titulo} autor={libro.autores} alto={66} />
  {/if}
  <span class="datos">
    <strong>{libro.titulo}</strong>
    <span class="autores">{libro.autores}</span>
    <span class="formatos">
      <!--
        El formato es un dato, así que va en sello neutro. Lo que se colorea es
        la disponibilidad, que esta pantalla todavía no responde.
      -->
      {#if libro.tieneFisico}<span class="sello">Físico</span>{/if}
      {#if libro.tieneDigital}<span class="sello">Ebook</span>{/if}
    </span>
  </span>
</a>
