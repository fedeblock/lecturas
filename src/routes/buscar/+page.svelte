<script lang="ts">
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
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
        {#if r.tienePortada}
          <!--
            `loading="lazy"` importa acá de verdad: una búsqueda amplia puede
            devolver decenas de resultados, y cada miniatura que el navegador
            no pide es una que el servidor no genera.
            Las medidas van en el atributo, no solo en CSS, para que la lista
            no salte mientras cargan.
          -->
          <img
            class="portada"
            src="/portada/{r.edicionId}/150"
            alt=""
            width="60"
            height="90"
            loading="lazy"
            decoding="async"
          />
        {:else}
          <span class="portada sin-portada" aria-hidden="true">📕</span>
        {/if}
        <span class="datos">
          <strong>{r.titulo}</strong>
          <span class="autores">{r.autores}</span>
          <span class="formatos">
            {#if r.tieneFisico}<span class="chip">Físico</span>{/if}
            {#if r.tieneDigital}<span class="chip">Ebook</span>{/if}
          </span>
        </span>
      </a>
    </li>
  {:else}
    {#if data.q}<li class="vacio">No encontramos nada con «{data.q}».</li>{/if}
  {/each}
</ul>
