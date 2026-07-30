<script lang="ts">
  import { enhance } from '$app/forms';
  import Avatar from '$lib/componentes/Avatar.svelte';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import { untrack } from 'svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const perfil = $derived(data.perfil);
  const megas = $derived(Math.round(data.bytesMaximos / 1024 / 1024));

  const fecha = (d: Date | string) =>
    new Date(d).toLocaleDateString('es-AR', { year: 'numeric', month: 'long' });

  // El contador de la bio se actualiza al escribir: el tope es del servidor y sin
  // esto solo se descubre al guardar.
  //
  // Se inicializa UNA vez y no con un `$effect` que copie `perfil.bio`: ese
  // efecto se vuelve a ejecutar cada vez que cambian los datos de la página, y
  // `use:enhance` los recarga tras CUALQUIER acción — así que subir un avatar
  // pisaba la bio a medio escribir con la que estaba guardada.
  // `untrack` no es adorno: dice explícitamente «leer una vez y no suscribirse»,
  // que es justo lo que hace falta, y evita el aviso de svelte-check sobre
  // capturar solo el valor inicial de `data`.
  let bio = $state(untrack(() => data.perfil.bio ?? ''));
</script>

<svelte:head><title>Tu cuenta · BlockReads</title></svelte:head>

<h1>Tu cuenta</h1>

<div class="cabecera-perfil">
  <Avatar nombre={perfil.nombre} usuarioId={perfil.id} avatar={perfil.avatar} tamano="cabecera" />
  <div>
    <p class="titulo-obra" style="margin-bottom:0.15rem">{perfil.nombre}</p>
    <!-- El punto medio separa metadatos en una línea, y se arma con un `join`
         y no con un `{#if}`: Svelte recorta el espacio al principio de un
         bloque condicional, así que « · » quedaba pegado a la palabra. -->
    <p class="subtitulo">
      {[perfil.email, perfil.localizacionNombre].join(' · ')}
      {#if perfil.rol === 'admin'}<span class="chip">Admin</span>{/if}
    </p>
    <p class="subtitulo">En BlockReads desde {fecha(perfil.creado)}</p>
  </div>
</div>

<ul class="cifras">
  <li><strong>{perfil.terminados}</strong> terminados</li>
  <li><strong>{perfil.leyendo}</strong> leyendo</li>
  <li><strong>{perfil.notas}</strong> notas</li>
  <li><strong>{perfil.listas}</strong> listas</li>
</ul>

<Rotulo>Tu avatar</Rotulo>
{#if form?.errorAvatar}<p class="error">{form.errorAvatar}</p>{/if}
{#if form?.hechoAvatar}<p class="exito">{form.hechoAvatar}</p>{/if}
<p class="subtitulo">
  Se recorta al centro en un cuadrado de 256px y se guarda como WebP: los datos de
  la foto original —incluidas las coordenadas de dónde se sacó— no se conservan.
  Hasta {megas} MB. Si no ponés ninguna, aparecen tus iniciales.
</p>

<form method="POST" action="?/avatar" enctype="multipart/form-data" use:enhance>
  <div class="campo">
    <label for="avatar">Imagen</label>
    <input id="avatar" name="avatar" type="file" accept="image/*" required />
  </div>
  <div class="fila">
    <button type="submit">Subir avatar</button>
  </div>
</form>

{#if perfil.avatar}
  <form method="POST" action="?/quitarAvatar" use:enhance style="margin-top:0.5rem">
    <button type="submit" class="secundario">Quitar el avatar</button>
  </form>
{/if}

<Rotulo>Cómo te ven</Rotulo>
{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.hecho}<p class="exito">{form.hecho}</p>{/if}

<form method="POST" action="?/datos" use:enhance>
  <div class="campo">
    <label for="nombre">Nombre</label>
    <input id="nombre" name="nombre" value={perfil.nombre} maxlength="80" required />
    <small class="subtitulo">Es el nombre con el que apareces en préstamos, listas y recomendaciones.</small>
  </div>

  <div class="campo">
    <label for="bio">Sobre vos</label>
    <textarea id="bio" name="bio" rows="3" maxlength={data.maximoBio} bind:value={bio}
      placeholder="Lo que estés leyendo últimamente, o qué te gusta que te recomienden."></textarea>
    <small class="subtitulo">{bio.length} de {data.maximoBio} caracteres. Se puede dejar vacío.</small>
  </div>

  <button type="submit">Guardar</button>
</form>

<Rotulo>Preferencias</Rotulo>
<p class="subtitulo">
  La mitad del uso de esta aplicación es en la cama con la luz apagada, así que
  <strong>«Como el sistema» sigue el ajuste de tu teléfono</strong> y se pone oscuro
  cuando él lo hace. Las otras dos opciones lo fijan y no le hacen caso.
</p>

<!--
  Se guarda en la cuenta y no en el navegador: elegido en el teléfono, vale
  también en la computadora. Y lo emite el servidor en el `<html>`, así que no hay
  un destello de la paleta equivocada al cargar.

  ESTE formulario es el único de la pantalla SIN `use:enhance`, y es a propósito:
  el atributo `data-tema` lo pone `transformPageChunk` en `hooks.server.ts`, que
  solo corre cuando el servidor renderiza el documento entero. Con `enhance`, la
  acción se ejecutaba y la paleta no cambiaba hasta recargar a mano. Sin él, el
  POST devuelve la página completa y el tema nuevo entra con ella — que además es
  lo correcto acá, porque lo que cambia es la página entera y no un trozo.
-->
<form method="POST" action="?/tema">
  <nav class="segmentado" aria-label="Tema">
    {#each [
      { valor: 'sistema', texto: 'Como el sistema' },
      { valor: 'dia', texto: 'Siempre claro' },
      { valor: 'noche', texto: 'Siempre oscuro' }
    ] as opcion (opcion.valor)}
      <button
        type="submit"
        name="tema"
        value={opcion.valor}
        class:activo={perfil.tema === opcion.valor}
        aria-pressed={perfil.tema === opcion.valor}
      >{opcion.texto}</button>
    {/each}
  </nav>
</form>

<Rotulo>Tu contraseña</Rotulo>
{#if form?.errorPassword}<p class="error">{form.errorPassword}</p>{/if}
{#if form?.hechoPassword}<p class="exito">{form.hechoPassword}</p>{/if}
<p class="subtitulo">
  Pedimos la actual para que una sesión abierta en un navegador ajeno no alcance
  para quedarse con tu cuenta. Si la olvidaste, un administrador te pone otra.
</p>

<form method="POST" action="?/password" use:enhance>
  <div class="campo">
    <label for="actual">Contraseña actual</label>
    <input id="actual" name="actual" type="password" autocomplete="current-password" required />
  </div>

  <div class="campo">
    <label for="nueva">Contraseña nueva</label>
    <input id="nueva" name="nueva" type="password" minlength={data.minimoPassword}
      autocomplete="new-password" required />
    <small class="subtitulo">Al menos {data.minimoPassword} caracteres.</small>
  </div>

  <button type="submit">Cambiar la contraseña</button>
</form>

<hr class="separador" />

<!-- El email y la localización no se cambian desde acá: el email es la identidad con la
     que se entra, y cambiar de localizacion es mudarse —se lleva por delante qué
     ejemplares se ven y qué sitios existen. Las dos son de administración. -->
<p class="subtitulo">
  Para cambiar tu email o mudarte de localizacion, pedíselo a un administrador de la casa.
</p>

<form method="POST" action="/salir">
  <button type="submit" class="secundario">Cerrar sesión</button>
</form>

<style>
  /* Las cifras son datos de catálogo: mono, con cifras tabulares. Mismo patrón
     que la lista de /admin/usuarios. */
  .cifras {
    display: flex;
    flex-wrap: wrap;
    gap: var(--espacio-2) var(--espacio-8);
    margin: 0 0 var(--espacio-9);
    padding: 0;
    list-style: none;
    font-family: var(--fuente-catalogo);
    font-size: var(--texto-sello);
    font-variant-numeric: tabular-nums;
    text-transform: uppercase;
    letter-spacing: var(--letra-sello);
    color: var(--texto-apagado);
  }

  .cifras strong {
    color: var(--texto-cuerpo);
  }
</style>
