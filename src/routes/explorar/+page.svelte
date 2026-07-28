<script lang="ts">
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head><title>Explorar · Lecturas</title></svelte:head>

<h1>Explorar</h1>
<p class="subtitulo">Hojear el catálogo sin buscar nada en particular.</p>

<ul class="lista-simple">
  {#each data.facetas as f (f.clave)}
    <li>
      <a class="tarjeta fila-faceta" href="/explorar/{f.clave}">
        <strong>{f.rotulo}</strong>
        <span class="conteo">{f.total} {f.total === 1 ? 'entrada' : 'entradas'}</span>
      </a>
    </li>
  {/each}
</ul>

<style>
  /* El rótulo a la izquierda y la cifra a la derecha. `flex-wrap` para que en
     un teléfono angosto la cifra caiga debajo en vez de apretar el rótulo. */
  .fila-faceta {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }
</style>
