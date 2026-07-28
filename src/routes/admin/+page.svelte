<script lang="ts">
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head><title>Administración · Lecturas</title></svelte:head>

<h1>Administración</h1>

<a class="tarjeta" href="/admin/revision">
  <strong>Cola de revisión</strong>
  <span class="subtitulo">{data.totalRevisiones} caso{data.totalRevisiones === 1 ? '' : 's'} pendiente{data.totalRevisiones === 1 ? '' : 's'}</span>
</a>

<a class="tarjeta" href="/importar" style="margin-top:0.6rem">
  <strong>Importar catálogo</strong>
  <span class="subtitulo">Subir un CSV de Goodreads, StoryGraph o similar</span>
</a>

<a class="tarjeta" href="/ubicaciones" style="margin-top:0.6rem">
  <strong>Ubicaciones</strong>
  <span class="subtitulo">Los estantes y cajas donde viven los libros físicos</span>
</a>

<h2 style="margin-top:1.5rem">Ediciones sin ejemplares</h2>
<p class="subtitulo">
  Quedan de un lote de importación revertido: la obra y la edición se conservan, pero ninguna
  copia les pertenece. Se muestran para que se sepa que están; esta pantalla no las borra.
</p>

{#if data.huerfanas.length === 0}
  <p class="vacio">No hay ediciones huérfanas.</p>
{:else}
  <div style="overflow-x:auto">
    <table>
      <thead>
        <tr><th>Título</th><th>Idioma</th><th>Origen</th></tr>
      </thead>
      <tbody>
        {#each data.huerfanas as e (e.id)}
          <tr>
            <td>{e.titulo}</td>
            <td>{e.idioma}</td>
            <td>{e.fuenteMetadatos}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
