<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
</script>

<svelte:head><title>{m.revision_titulo()} · {page.data.nombreApp}</title></svelte:head>

<h1>{m.revision_titulo()}</h1>
<p class="conteo">{m.revision_pendientes({ cantidad: data.total })}</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.casos.length === 0}
  <p class="vacio">{m.revision_vacia()}</p>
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
            <p><strong>{m.revision_fundir_con()}</strong></p>
            {#each caso.candidatos as c (c.edicionId)}
              <label class="fila">
                <span>
                  <input type="radio" name="edicionId" value={c.edicionId} />
                  {c.titulo}
                </span>
              </label>
            {/each}
            <button type="submit" name="tipo" value="fundir" class="secundario">{m.revision_fundir()}</button>
          {/if}

          <button type="submit" name="tipo" value="separar">{m.revision_separar()}</button>
        </form>
      </li>
    {/each}
  </ul>

  {#if data.totalPaginas > 1}
    <div class="paginacion">
      <a href="?pagina={Math.max(data.pagina - 1, 1)}" aria-disabled={data.pagina <= 1}>
        {m.explorar_anterior()}
      </a>
      <span class="subtitulo">{m.explorar_pagina_de({ n: data.pagina, total: data.totalPaginas })}</span>
      <a
        href="?pagina={Math.min(data.pagina + 1, data.totalPaginas)}"
        aria-disabled={data.pagina >= data.totalPaginas}
      >
        {m.explorar_siguiente()}
      </a>
    </div>
  {/if}
{/if}
