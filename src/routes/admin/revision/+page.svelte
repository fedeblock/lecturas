<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Cola de revisión · BlockReads</title></svelte:head>

<h1>Cola de revisión</h1>
<p class="conteo">{data.total} caso{data.total === 1 ? '' : 's'} pendiente{data.total === 1 ? '' : 's'}</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.casos.length === 0}
  <p class="vacio">No hay nada para revisar.</p>
{:else}
  <ul class="lista-simple">
    {#each data.casos as caso (caso.id)}
      <li class="tarjeta">
        <strong>{caso.titulo}</strong>
        <span class="subtitulo">
          {caso.autores}{#if caso.isbn} · ISBN {caso.isbn}{/if}
        </span>
        <p>{caso.motivo}</p>

        <form method="POST" action="?/resolver" use:enhance>
          <input type="hidden" name="id" value={caso.id} />

          {#if caso.candidatos.length > 0}
            <p><strong>Fundir con:</strong></p>
            {#each caso.candidatos as c (c.edicionId)}
              <label class="fila">
                <span>
                  <input type="radio" name="edicionId" value={c.edicionId} />
                  {c.titulo}
                </span>
              </label>
            {/each}
            <button type="submit" name="tipo" value="fundir" class="secundario">Fundir</button>
          {/if}

          <button type="submit" name="tipo" value="separar">Dar de alta por separado</button>
        </form>
      </li>
    {/each}
  </ul>

  {#if data.totalPaginas > 1}
    <div class="paginacion">
      <a href="?pagina={Math.max(data.pagina - 1, 1)}" aria-disabled={data.pagina <= 1}>
        ← Anterior
      </a>
      <span class="subtitulo">Página {data.pagina} de {data.totalPaginas}</span>
      <a
        href="?pagina={Math.min(data.pagina + 1, data.totalPaginas)}"
        aria-disabled={data.pagina >= data.totalPaginas}
      >
        Siguiente →
      </a>
    </div>
  {/if}
{/if}
