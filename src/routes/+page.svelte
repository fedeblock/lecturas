<script lang="ts">
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head><title>Lecturas</title></svelte:head>

<h1>Lecturas</h1>

<ul class="lista-simple">
  <li><a class="tarjeta" href="/buscar"><strong>Buscar</strong></a></li>
  <li><a class="tarjeta" href="/listas"><strong>Listas</strong></a></li>
  <li><a class="tarjeta" href="/prestamos"><strong>Préstamos</strong></a></li>
  <li><a class="tarjeta" href="/obra/nueva"><strong>Agregar libro a mano</strong></a></li>
</ul>

<h2 style="margin-top:1.5rem">Explorar</h2>
<p class="subtitulo">¿No sabés qué leer? Hojeá el catálogo por acá.</p>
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

{#if data.totalPrestamos > 0}
  <h2 style="margin-top:1.5rem">Prestado ahora</h2>
  <ul class="lista-simple">
    {#each data.prestamosAbiertos as p (p.prestamoId)}
      <li class="tarjeta">
        <strong>{p.titulo}</strong>
        <span class="subtitulo">A {p.aUsuario ?? p.aTexto}</span>
      </li>
    {/each}
  </ul>
  {#if data.totalPrestamos > data.prestamosAbiertos.length}
    <p><a href="/prestamos">Ver los {data.totalPrestamos} préstamos abiertos →</a></p>
  {/if}
{/if}
