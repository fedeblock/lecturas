<script lang="ts">
  import FichaLibro from '$lib/componentes/FichaLibro.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head><title>Buscar · BlockReads</title></svelte:head>

<h1>Buscar</h1>

<form class="medida" method="GET" role="search">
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

<ul class="rejilla">
  {#each data.resultados as r (r.edicionId)}
    <li><FichaLibro libro={r} /></li>
  {:else}
    {#if data.q}<li class="vacio">No encontramos nada con «{data.q}».</li>{/if}
  {/each}
</ul>
