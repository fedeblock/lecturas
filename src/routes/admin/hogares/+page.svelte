<script lang="ts">
  import { enhance } from '$app/forms';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const plural = (n: number, uno: string, varios: string) =>
    `${n} ${n === 1 ? uno : varios}`;
</script>

<svelte:head><title>Hogares · Administración · BlockReads</title></svelte:head>

<p class="conteo"><a href="/admin">← Administración</a></p>
<h1>Hogares</h1>
<p class="subtitulo">
  Un hogar es una casa: tiene sus propias ubicaciones y sus propios ejemplares.
  Casi siempre hay uno solo. Tener dos sirve para dos casas que comparten el
  catálogo de ebooks pero no los estantes.
</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.creado}<p class="exito">Hogar «{form.creado}» creado.</p>{/if}
{#if form?.renombrado}<p class="exito">Nombre cambiado.</p>{/if}

<Rotulo contador={data.hogares.length}>Los que hay</Rotulo>
{#if data.hogares.length === 0}
  <p class="vacio">
    Todavía no hay ninguno. Creá el primero acá abajo: sin un hogar no se puede
    dar de alta ninguna cuenta.
  </p>
{:else}
  <ul class="lista-simple">
    {#each data.hogares as h (h.id)}
      <li class="tarjeta">
        <div class="fila">
          <strong>{h.nombre}</strong>
          <span class="conteo">
            {plural(h.cuentas, 'cuenta', 'cuentas')} · {plural(h.ubicaciones, 'ubicación', 'ubicaciones')}
          </span>
        </div>

        <details>
          <summary>Cambiarle el nombre</summary>
          <form method="POST" action="?/renombrar" use:enhance>
            <input type="hidden" name="id" value={h.id} />
            <div class="campo">
              <label for="nombre-{h.id}">Nombre</label>
              <input id="nombre-{h.id}" name="nombre" value={h.nombre} required />
            </div>
            <button type="submit" class="secundario">Guardar</button>
          </form>
        </details>
      </li>
    {/each}
  </ul>
{/if}

<Rotulo>Crear uno</Rotulo>
<p class="subtitulo">
  No se borran: uno vacío no molesta, y uno con cuentas dejaría a esas personas
  sin hogar. Por eso acá se ve cuánto cuelga de cada uno.
</p>
<form method="POST" action="?/crear" use:enhance>
  <div class="campo">
    <label for="nombre">Nombre</label>
    <input id="nombre" name="nombre" placeholder="Casa de Villa Crespo" required />
  </div>
  <button type="submit">Crear hogar</button>
</form>
