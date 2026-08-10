<script lang="ts">
  import { enhance } from '$app/forms';
  import { fecha as formatearFecha } from '$lib/formatos';
  import Avatar from '$lib/componentes/Avatar.svelte';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import SelectorTema from '$lib/componentes/SelectorTema.svelte';
  import SelectorIdioma from '$lib/componentes/SelectorIdioma.svelte';
  import { m } from '$lib/paraglide/messages.js';
  import { untrack } from 'svelte';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

  let { data, form }: PageProps = $props();

  const perfil = $derived(data.perfil);
  const megas = $derived(Math.round(data.bytesMaximos / 1024 / 1024));

  const fecha = (d: Date | string) =>
    formatearFecha(d, { year: 'numeric', month: 'long' });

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

<svelte:head><title>{m.perfil_titulo()} · BlockReads</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.perfil_titulo()}</h1>
    <p class="bajada">{m.perfil_bajada()}</p>
  </div>
</div>

<div class="cabecera-perfil">
  <Avatar nombre={perfil.nombre} usuarioId={perfil.id} avatar={perfil.avatar} tamano="cabecera" />
  <div>
    <p class="titulo-obra" style="margin-bottom:0.15rem">{perfil.nombre}</p>
    <!-- El punto medio separa metadatos en una línea, y se arma con un `join`
         y no con un `{#if}`: Svelte recorta el espacio al principio de un
         bloque condicional, así que « · » quedaba pegado a la palabra. -->
    <p class="subtitulo">
      {[perfil.email, perfil.localizacionNombre].join(' · ')}
      {#if perfil.rol === 'admin'}<span class="chip">{m.perfil_chip_admin()}</span>{/if}
    </p>
    <p class="subtitulo">{m.perfil_desde({ cuando: fecha(perfil.creado) })}</p>
  </div>
</div>

<ul class="cifras">
  <li><strong>{perfil.terminados}</strong> {m.perfil_terminados()}</li>
  <li><strong>{perfil.leyendo}</strong> {m.perfil_leyendo()}</li>
  <li><strong>{perfil.notas}</strong> {m.perfil_notas()}</li>
  <li><strong>{perfil.listas}</strong> {m.perfil_listas()}</li>
</ul>

<Rotulo>{m.perfil_tu_avatar()}</Rotulo>
{#if form?.errorAvatar}<p class="error">{form.errorAvatar}</p>{/if}
{#if form?.hechoAvatar}<Aviso clave={form}>{form.hechoAvatar}</Aviso>{/if}
<p class="subtitulo">
  {m.perfil_avatar_ayuda({ megas })}
</p>

<form method="POST" action="?/avatar" enctype="multipart/form-data" use:enhance>
  <div class="campo">
    <label for="avatar">{m.perfil_imagen()}</label>
    <input id="avatar" name="avatar" type="file" accept="image/*" required />
  </div>
  <div class="fila">
    <button type="submit">{m.perfil_subir_avatar()}</button>
  </div>
</form>

{#if perfil.avatar}
  <form method="POST" action="?/quitarAvatar" use:enhance style="margin-top:0.5rem">
    <button type="submit" class="secundario">{m.perfil_quitar_avatar()}</button>
  </form>
{/if}

<Rotulo>{m.perfil_como_te_ven()}</Rotulo>
{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.hecho}<Aviso clave={form}>{form.hecho}</Aviso>{/if}

<form method="POST" action="?/datos" use:enhance>
  <div class="campo">
    <label for="nombre">{m.campo_nombre()}</label>
    <input id="nombre" name="nombre" value={perfil.nombre} maxlength="80" required />
    <small class="subtitulo">{m.perfil_nombre_ayuda()}</small>
  </div>

  <div class="campo">
    <label for="bio">{m.perfil_sobre_vos()}</label>
    <textarea id="bio" name="bio" rows="3" maxlength={data.maximoBio} bind:value={bio}
      placeholder={m.perfil_bio_placeholder()}></textarea>
    <small class="subtitulo">{m.perfil_bio_contador({ escritos: bio.length, maximo: data.maximoBio })}</small>
  </div>

  <button type="submit">{m.accion_guardar()}</button>
</form>

<Rotulo>{m.perfil_preferencias()}</Rotulo>
<p class="subtitulo">
  {m.perfil_tema_bajada_antes()}
  <strong>{m.perfil_tema_bajada_fuerte()}</strong> {m.perfil_tema_bajada_despues()}
</p>

<!--
  Se guarda en la cuenta y no en el navegador: elegido en el teléfono, vale
  también en la computadora. El mismo control está en el inicio, que es donde se
  lo quiere justo al abrir la app de noche; los dos mandan al mismo endpoint.
-->
<SelectorTema actual={perfil.tema} volver="/perfil" />

<Rotulo>{m.perfil_idioma_rotulo()}</Rotulo>
<p class="subtitulo">{m.perfil_idioma_bajada()}</p>

<!--
  Se guarda en la cuenta, igual que el tema y por el mismo motivo: la elección
  sigue a la persona entre dispositivos. «Como el navegador» es el valor de
  arranque de toda cuenta y también la salida para quien haya quedado en un
  idioma que no entiende.
-->
<SelectorIdioma actual={perfil.idioma} volver="/perfil" />

<Rotulo>{m.perfil_tu_password()}</Rotulo>
{#if form?.errorPassword}<p class="error">{form.errorPassword}</p>{/if}
{#if form?.hechoPassword}<Aviso clave={form}>{form.hechoPassword}</Aviso>{/if}
<p class="subtitulo">
  {m.perfil_password_ayuda()}
</p>

<form method="POST" action="?/password" use:enhance>
  <div class="campo">
    <label for="actual">{m.perfil_password_actual()}</label>
    <input id="actual" name="actual" type="password" autocomplete="current-password" required />
  </div>

  <div class="campo">
    <label for="nueva">{m.perfil_password_nueva()}</label>
    <input id="nueva" name="nueva" type="password" minlength={data.minimoPassword}
      autocomplete="new-password" required />
    <small class="subtitulo">{m.perfil_password_minimo({ minimo: data.minimoPassword })}</small>
  </div>

  <button type="submit">{m.perfil_cambiar_password()}</button>
</form>

<hr class="separador" />

<!-- El email y la localización no se cambian desde acá: el email es la identidad con la
     que se entra, y cambiar de localización es mudarse —se lleva por delante qué
     ejemplares se ven y qué sitios existen. Las dos son de administración. -->
<p class="subtitulo">
  {m.perfil_pedile_a_admin()}
</p>

<form method="POST" action="/salir">
  <button type="submit" class="secundario">{m.perfil_cerrar_sesion()}</button>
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
