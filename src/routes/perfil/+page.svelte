<script lang="ts">
  import { page } from '$app/state';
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

<svelte:head><title>{m.perfil_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.perfil_titulo()}</h1>
    <p class="bajada">{m.perfil_bajada()}</p>
  </div>
  <a class="enlace-ayuda" href="/ayuda">{m.ayuda_titulo()}</a>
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
    <p class="subtitulo">{m.perfil_desde({ cuando: fecha(perfil.creado), app: page.data.nombreApp })}</p>
  </div>
</div>

<ul class="cifras">
  <li><strong>{perfil.terminados}</strong> {m.perfil_terminados()}</li>
  <li><strong>{perfil.leyendo}</strong> {m.perfil_leyendo()}</li>
  <li><strong>{perfil.notas}</strong> {m.perfil_notas()}</li>
  <li><strong>{perfil.listas}</strong> {m.perfil_listas()}</li>
</ul>

<div class="ajustes-cuenta">
  <section class="seccion-cuenta" aria-labelledby="cuenta-datos">
    <h2 id="cuenta-datos">{m.perfil_como_te_ven()}</h2>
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

  </section>
  <section class="seccion-cuenta" aria-labelledby="cuenta-avatar">
    <h2 id="cuenta-avatar">{m.perfil_tu_avatar()}</h2>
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

  </section>
  <section class="seccion-cuenta" aria-labelledby="cuenta-preferencias">
    <h2 id="cuenta-preferencias">{m.perfil_preferencias()}</h2>
    <Rotulo>{m.tema_rotulo()}</Rotulo>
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

  </section>
  <section class="seccion-cuenta" aria-labelledby="cuenta-password">
    <h2 id="cuenta-password">{m.perfil_tu_password()}</h2>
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

  </section>
  <section class="seccion-cuenta lectores-cuenta" aria-labelledby="cuenta-lectores">
    <h2 id="cuenta-lectores">{m.opds_lectores()} <span class="conteo">{data.credencialesOpds.length}</span></h2>
    <p><a href="/ayuda#opds">{m.ayuda_opds_titulo()} →</a></p>
    <p class="subtitulo">{m.opds_ayuda()}</p>
    <ul class="ops opds-configuracion">
      <li class="op">
        <span class="rotulo-op">{m.opds_url()}</span>
        <span class="cuerpo opds-url"><a href={data.urlOpds} data-sveltekit-reload>{data.urlOpds}</a></span>
      </li>
      <li class="op">
        <span class="rotulo-op">{m.opds_usuario()}</span>
        <span class="cuerpo">{perfil.email}</span>
      </li>
      {#each data.credencialesOpds as dispositivo (dispositivo.id)}
        <li class="op opds-dispositivo">
          <span class="rotulo-op">{m.opds_dispositivo()}</span>
          <span class="cuerpo"><strong>{dispositivo.nombre}</strong> <span class="subtitulo">{fecha(dispositivo.creado)}</span></span>
          <form method="POST" action="?/revocarClaveOpds" use:enhance>
            <input type="hidden" name="id" value={dispositivo.id} />
            <button type="submit" class="secundario">{m.opds_revocar()}</button>
          </form>
        </li>
      {/each}
      <li class="op">
        <span class="rotulo-op">{m.opds_nuevo()}</span>
        <form method="POST" action="?/crearClaveOpds" use:enhance>
          <div class="campo">
            <label for="opds-nombre">{m.opds_nombre()}</label>
            <input id="opds-nombre" name="nombre" maxlength="80" required />
          </div>
          <button type="submit" disabled={data.credencialesOpds.length >= 10}>{m.opds_crear()}</button>
        </form>
        <p class="ayuda">{m.opds_limite()}</p>
      </li>
    </ul>
    {#if form?.errorOpds}<p class="error" role="alert">{form.errorOpds}</p>{/if}
    {#if form?.hechoOpds}<Aviso clave={form}>{form.hechoOpds}</Aviso>{/if}
    {#if form?.claveOpds}
      <div class="campo opds-secreto" role="status">
        <label for="opds-clave">{m.opds_clave()}</label>
        <input id="opds-clave" value={form.claveOpds} readonly autocomplete="off" spellcheck="false" />
        <p class="ayuda">{m.opds_copiar()}</p>
      </div>
    {/if}

  </section>
</div>

<footer class="pie-cuenta">

  <!-- El email y la localización no se cambian desde acá: el email es la identidad con la
       que se entra, y cambiar de localización es mudarse —se lleva por delante qué
       ejemplares se ven y qué sitios existen. Las dos son de administración. -->
  <p class="subtitulo">
    {m.perfil_pedile_a_admin()}
  </p>

  <form method="POST" action="/salir">
    <button type="submit" class="secundario">{m.perfil_cerrar_sesion()}</button>
  </form>
</footer>

<style>
  .opds-url { overflow-wrap: anywhere; min-width: 0; }
  .opds-secreto { margin-block: var(--espacio-4); }
  .opds-secreto input { font-family: var(--fuente-catalogo); width: 100%; }


  .lectores-cuenta { grid-column: 1 / -1; }
  .lectores-cuenta :global(.ops) { margin-bottom: 0; }
  .lectores-cuenta h2 .conteo { margin-left: var(--espacio-3); }

  .enlace-ayuda { display: inline-flex; align-items: center; min-height: var(--toque-min); }

  .ajustes-cuenta {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr));
    gap: var(--espacio-7);
    align-items: start;
  }

  .seccion-cuenta {
    min-width: 0;
    padding: var(--espacio-7);
    border: var(--borde);
    border-radius: var(--radio);
    background: var(--superficie-ficha);
  }

  .seccion-cuenta h2 {
    font-size: var(--texto-h2);
    margin-bottom: var(--espacio-6);
  }

  .seccion-cuenta :global(form) {
    max-width: var(--ancho-lectura);
  }

  /* Dentro de una tarjeta no caben los mínimos del segmentado general.
     Tres columnas flexibles mantienen todas las opciones a la vista. */
  .seccion-cuenta :global(.segmentado) {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border-radius: var(--radio);
    overflow: hidden;
  }

  .seccion-cuenta :global(.segmentado button) {
    min-width: 0;
    min-height: var(--toque-min);
    white-space: normal;
    padding: 0.5rem 0.25rem;
  }

  .pie-cuenta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--espacio-5);
    margin-top: var(--espacio-9);
    padding-top: var(--espacio-7);
    border-top: var(--borde);
  }

  .pie-cuenta p { flex: 1 1 24rem; margin: 0; }
  .cabecera-perfil .subtitulo { overflow-wrap: anywhere; }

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
