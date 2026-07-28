<script lang="ts">
  import Lomo from '$lib/componentes/Lomo.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // `tienePortada` dice lo que sabía la base en el último sync. Si el fichero
  // desapareció de Calibre desde entonces, la ruta devuelve 404 y el navegador
  // dibuja su icono de imagen rota — un icono, que es justo lo que el sistema
  // no tiene. Al fallar, caemos al lomo como si nunca hubiera habido portada.
  let sinPortada = $state<number[]>([]);
</script>

<svelte:head><title>Buscar · Lecturas</title></svelte:head>

<h1>Buscar</h1>

<form method="GET" role="search">
  <input
    name="q"
    type="search"
    value={data.q}
    placeholder="Título, autor o palabra de la sinopsis"
    autocomplete="off"
    aria-label="Buscar libros"
  />
  <button type="submit">Buscar</button>
</form>

{#if data.q}
  <p class="conteo">{data.resultados.length} resultado{data.resultados.length === 1 ? '' : 's'}</p>
{/if}

<ul class="lista-simple">
  {#each data.resultados as r (r.edicionId)}
    <li>
      <a class="tarjeta con-portada" href="/obra/{r.obraId}">
        {#if r.tienePortada && !sinPortada.includes(r.edicionId)}
          <!--
            `loading="lazy"` importa acá de verdad: una búsqueda amplia puede
            devolver decenas de resultados, y cada miniatura que el navegador
            no pide es una que el servidor no genera.
            Las medidas van en el atributo, no solo en CSS, para que la lista
            no salte mientras cargan. Caja de 44×66, la de lista.
          -->
          <img
            class="portada portada-lista"
            src="/portada/{r.edicionId}/96"
            alt=""
            width="44"
            height="66"
            loading="lazy"
            decoding="async"
            onerror={() => (sinPortada = [...sinPortada, r.edicionId])}
          />
        {:else}
          <!-- Sin portada va el lomo, nunca un marcador genérico. -->
          <Lomo titulo={r.titulo} autor={r.autores} alto={66} />
        {/if}
        <span class="datos">
          <strong>{r.titulo}</strong>
          <span class="autores">{r.autores}</span>
          <span class="formatos">
            <!--
              El formato es un dato, así que va en sello neutro. Lo que se
              colorea es la disponibilidad, que es la pregunta con la que
              alguien abre esto de pie frente a un estante — y esta pantalla
              todavía no la responde: ver la nota de abajo.
            -->
            {#if r.tieneFisico}<span class="sello">Físico</span>{/if}
            {#if r.tieneDigital}<span class="sello">Ebook</span>{/if}
          </span>
        </span>
      </a>
    </li>
  {:else}
    {#if data.q}<li class="vacio">No encontramos nada con «{data.q}».</li>{/if}
  {/each}
</ul>
