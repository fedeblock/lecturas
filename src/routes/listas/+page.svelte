<script lang="ts">
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  let mostrarFormulario = $state(false);
</script>

<svelte:head><title>Listas · BlockReads</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>Listas</h1>
    <p class="bajada">
      Recortes del catálogo con un nombre: «Para el verano», «Los del abuelo».
      Pueden ser tuyas o de la casa.
    </p>
  </div>
</div>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.listas.length === 0}
  <p class="vacio">Todavía no hay listas.</p>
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
            {l.visibilidad === 'familia' ? 'Familiar' : 'Privada'}
            {#if l.colaborativa} · Colaborativa{/if}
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
<Rotulo>Crear lista</Rotulo>
{#if !mostrarFormulario}
  <button type="button" onclick={() => (mostrarFormulario = true)}>Nueva lista</button>
{:else}
  <form method="POST" action="?/crear" use:enhance>
    <div class="campo">
      <label for="nombre">Nombre</label>
      <input id="nombre" name="nombre" type="text" required />
    </div>
    <div class="campo">
      <label for="descripcion">Descripción (opcional)</label>
      <input id="descripcion" name="descripcion" type="text" />
    </div>
    <label class="campo-check">
      <input name="visibleFamilia" type="checkbox" />
      <span>Visible para la familia</span>
    </label>
    <p class="subtitulo">Si no la marcás, solo vos la ves.</p>
    <label class="campo-check">
      <input name="colaborativa" type="checkbox" />
      <span>Colaborativa</span>
    </label>
    <p class="subtitulo">La familia puede agregar libros a la lista.</p>
    <button type="submit">Crear</button>
  </form>
{/if}
