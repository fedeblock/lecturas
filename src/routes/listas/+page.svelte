<script lang="ts">
  import { page } from '$app/state';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import { m } from '$lib/paraglide/messages.js';
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  let mostrarFormulario = $state(false);
</script>

<svelte:head><title>{m.listas_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.listas_titulo()}</h1>
    <p class="bajada">
      {m.listas_bajada()}
    </p>
  </div>
</div>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.listas.length === 0}
  <p class="vacio">{m.listas_vacio()}</p>
{:else}
  <!--
    Rejilla y no una columna: es el defecto que el kit señala para el inicio —«una
    tira angosta de fichas con dos tercios de vidrio al costado»— y esta pantalla lo
    tenía igual. Con `angosta` (15rem) entran tres o cuatro listas por renglón en un
    escritorio y una sola en un teléfono, sin ningún punto de quiebre. Es el mínimo
    que el kit pide para esta pantalla.
  -->
  <ul class="rejilla angosta">
    {#each data.listas as l (l.id)}
      <li>
        <a class="tarjeta" class:con-portada={l.imagenRuta} href="/listas/{l.id}">
          {#if l.imagenRuta}
            <img
              class="portada portada-lista"
              src="/listas/{l.id}/imagen"
              alt=""
              width="44"
              height="66"
              loading="lazy"
              decoding="async"
            />
          {/if}
          <span class="datos">
          <strong>{l.nombre}</strong>
          <span class="subtitulo">
            {l.visibilidad === 'familia' ? m.listas_familiar() : m.listas_privada()}
            {#if l.colaborativa} · {m.listas_colaborativa()}{/if}
          </span>
          </span>
        </a>
      </li>
    {/each}
  </ul>
{/if}

<hr class="separador" />

<!-- `Rotulo` y no un `<h2>`: el rótulo de mayúsculas con su filete es el
     encabezado de sección del sistema, y esta era la única pantalla que ponía un
     h2 donde las demás ponen un Rotulo. -->
<Rotulo>{m.listas_crear_lista()}</Rotulo>
{#if !mostrarFormulario}
  <button type="button" onclick={() => (mostrarFormulario = true)}>{m.listas_nueva()}</button>
{:else}
  <form method="POST" action="?/crear" use:enhance>
    <div class="campo">
      <label for="nombre">{m.listas_nombre()}</label>
      <input id="nombre" name="nombre" type="text" required />
    </div>
    <div class="campo">
      <label for="descripcion">{m.listas_descripcion()}</label>
      <input id="descripcion" name="descripcion" type="text" />
    </div>
    <label class="campo-check">
      <input name="visibleFamilia" type="checkbox" />
      <span>{m.listas_visible_familia()}</span>
    </label>
    <p class="subtitulo">{m.listas_visible_ayuda()}</p>
    <label class="campo-check">
      <input name="colaborativa" type="checkbox" />
      <span>{m.listas_colaborativa()}</span>
    </label>
    <p class="subtitulo">{m.listas_colaborativa_ayuda()}</p>
    <button type="submit">{m.listas_crear()}</button>
  </form>
{/if}
