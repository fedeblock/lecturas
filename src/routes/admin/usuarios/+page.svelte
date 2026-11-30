<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
  import { fecha as formatearFecha, decimal } from '$lib/formatos';
  import Avatar from '$lib/componentes/Avatar.svelte';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

  let { data, form }: PageProps = $props();

  const fecha = (d: Date | string | null) =>
    d === null ? '—' : formatearFecha(d);

  // `form` es la unión de todo lo que devuelven las acciones, y solo las ramas
  // de error del alta traen los campos escritos. Mismo patrón que usa /admin
  // con `'resumen' in form`.
  const rellenado = (campo: 'nombre' | 'email') =>
    form && campo in form ? String((form as Record<string, unknown>)[campo] ?? '') : '';

  const activas = $derived(data.usuarios.filter((u) => u.activo));
  const admins = $derived(activas.filter((u) => u.rol === 'admin'));
</script>

<svelte:head><title>{m.admin_cuentas()} · {m.admin_titulo()} · {page.data.nombreApp}</title></svelte:head>

<p class="conteo"><a href="/admin">{m.admin_volver()}</a></p>
<h1>{m.admin_cuentas()}</h1>
<p class="subtitulo">
  {m.cuentas_bajada()}
</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.creado}<Aviso clave={form}>{m.cuentas_creada({ nombre: form.creado })}</Aviso>{/if}
{#if form?.enlaceDeAlta || form?.enlaceEnviado}
  <Aviso clave={form}>{m.cuentas_enlace_enviado()}</Aviso>
{/if}
{#if form?.editado}<Aviso clave={form}>{m.cuentas_datos_guardados()}</Aviso>{/if}
{#if form?.passwordPuesta}
  <Aviso clave={form}>{m.cuentas_password_cambiada()}</Aviso>
{/if}

{#if admins.length === 1}
  <p class="subtitulo">
    <strong>{admins[0].nombre}</strong> {m.cuentas_unico_admin()}
  </p>
{/if}
<p class="subtitulo">
  {m.cuentas_ni_la_propia()}
</p>
{#if !data.puedeInvitar}
  <p class="subtitulo">{m.cuentas_sin_correo()}</p>
{/if}

<Rotulo contador={data.usuarios.length}>{m.cuentas_quien_tiene()}</Rotulo>
<ul class="lista-simple">
  {#each data.usuarios as u (u.id)}
    <li class="tarjeta" class:inactivo={!u.activo}>
      <div class="fila">
        <span class="quien">
          <Avatar nombre={u.nombre} usuarioId={u.id} avatar={u.avatar} tamano="ficha" />
          <span>
            <strong>{u.nombre}</strong>
            <span class="subtitulo">{u.email} · {u.localizacionNombre}</span>
          </span>
        </span>
        <span>
          {#if u.rol === 'admin'}<span class="chip">{m.cuentas_chip_admin()}</span>{/if}
          {#if !u.activo}<span class="chip">{m.cuentas_chip_sin_acceso()}</span>{/if}
          {#if u.id === data.yo}<span class="chip">{m.cuentas_chip_vos()}</span>{/if}
        </span>
      </div>

      {#if u.bio}<p class="subtitulo bio">«{u.bio}»</p>{/if}

      <ul class="cifras">
        <li><strong>{u.terminados}</strong> {m.cuentas_terminados()}</li>
        <li><strong>{u.leyendo}</strong> {m.cuentas_leyendo()}</li>
        <li><strong>{u.pendientes}</strong> {m.cuentas_pendientes()}</li>
        <li><strong>{u.abandonados}</strong> {m.cuentas_abandonados()}</li>
        <li>
          <strong>{u.valoracionMedia === null ? '—' : decimal(u.valoracionMedia)}</strong>
          {m.cuentas_valoracion_media()}
        </li>
        <!-- Solo el número: el contenido de una nota privada no sale de acá. -->
        <li><strong>{u.notas}</strong> {m.cuentas_notas()}</li>
      </ul>

      <p class="subtitulo">
        {m.cuentas_actividad({ ultima: fecha(u.ultimaActividad), creada: fecha(u.creado) })}
      </p>

      <!--
        Todo lo que cambia esta cuenta va colapsado. `<details>` es el único
        patrón de revelación del sistema —no hay modales—, y acá cumple una
        función concreta: con cinco cuentas y cinco controles cada una, la
        pantalla abierta serían veinticinco controles y ninguna forma de leer de
        un vistazo quién tiene cuenta.
      -->
      <details>
        <summary>{m.cuentas_cambiar_algo()}</summary>

        <div class="acciones">
          <form method="POST" action="?/editar" use:enhance>
            <input type="hidden" name="id" value={u.id} />
            <div class="campo">
              <label for="nombre-{u.id}">{m.campo_nombre()}</label>
              <input id="nombre-{u.id}" name="nombre" value={u.nombre} required />
            </div>
            <div class="campo">
              <label for="email-{u.id}">Email</label>
              <input id="email-{u.id}" name="email" type="email" value={u.email} required />
              <small class="subtitulo">{m.cuentas_email_ayuda()}</small>
            </div>
            <button type="submit" class="secundario">{m.cuentas_guardar_nombre_email()}</button>
          </form>

          <form method="POST" action="?/rol" use:enhance>
            <input type="hidden" name="id" value={u.id} />
            <div class="campo">
              <label for="rol-{u.id}">{m.cuentas_rol()}</label>
              <select id="rol-{u.id}" name="rol">
                <option value="miembro" selected={u.rol === 'miembro'}>{m.cuentas_miembro()}</option>
                <option value="admin" selected={u.rol === 'admin'}>{m.cuentas_administrador()}</option>
              </select>
              <small class="subtitulo">
                {m.cuentas_rol_ayuda()}
              </small>
            </div>
            <button type="submit" class="secundario">{m.cuentas_cambiar_rol()}</button>
          </form>

          <form method="POST" action="?/localizacion" use:enhance>
            <input type="hidden" name="id" value={u.id} />
            <div class="campo">
              <label for="localizacion-{u.id}">{m.cuentas_localizacion()}</label>
              <select id="localizacion-{u.id}" name="localizacionId">
                {#each data.localizaciones as h (h.id)}
                  <option value={h.id} selected={h.id === u.localizacionId}>{h.nombre}</option>
                {/each}
              </select>
              <small class="subtitulo">
                {m.cuentas_mudar_ayuda()}
              </small>
            </div>
            <button type="submit" class="secundario">{m.cuentas_mudar()}</button>
          </form>

          {#if data.puedeInvitar && u.activo}
            <form method="POST" action="?/enviarEnlace" use:enhance>
              <input type="hidden" name="id" value={u.id} />
              <p class="subtitulo">{m.cuentas_enviar_enlace_ayuda({ email: u.email })}</p>
              <button type="submit" class="secundario">{m.cuentas_enviar_enlace()}</button>
            </form>
          {/if}

          <form method="POST" action="?/password" use:enhance>
            <input type="hidden" name="id" value={u.id} />
            <div class="campo">
              <label for="pass-{u.id}">{m.cuentas_password_nueva()}</label>
              <input id="pass-{u.id}" name="password" type="password" minlength="8" required
                autocomplete="new-password" />
              <small class="subtitulo">
                {m.cuentas_password_ayuda()}
              </small>
            </div>
            <button type="submit" class="secundario">{m.cuentas_poner_password()}</button>
          </form>

          <form method="POST" action="?/activar" use:enhance>
            <input type="hidden" name="id" value={u.id} />
            <input type="hidden" name="activo" value={u.activo ? 'false' : 'true'} />
            <p class="subtitulo">
              {#if u.activo}
                {m.cuentas_desactivar_ayuda()}
              {:else}
                {m.cuentas_reactivar_ayuda()}
              {/if}
            </p>
            <button type="submit" class={u.activo ? 'peligro' : 'secundario'}>
              {u.activo ? m.cuentas_desactivar() : m.cuentas_reactivar()}
            </button>
          </form>
        </div>
      </details>
    </li>
  {/each}
</ul>

<Rotulo>{m.cuentas_dar_de_alta()}</Rotulo>
{#if data.localizaciones.length === 0}
  <p class="vacio">
    {m.cuentas_sin_localizaciones()}
  </p>
{:else}
  <!--
    La página tiene ahora seis formularios —el alta más los cinco de cada
    cuenta—, así que el de alta lleva nombre accesible: sin él, «el campo
    Nombre» es ambiguo tanto para un lector de pantalla como para cualquiera
    que automatice la pantalla.
  -->
  <form method="POST" action="?/crear" aria-label={m.cuentas_form_aria()} use:enhance>
    <div class="campo">
      <label for="nombre">{m.campo_nombre()}</label>
      <input id="nombre" name="nombre" value={rellenado('nombre')} required />
    </div>

    <div class="campo">
      <label for="email">Email</label>
      <input id="email" name="email" type="email" value={rellenado('email')} required />
    </div>

    <div class="campo">
      <label for="password">{m.cuentas_password_inicial()}</label>
      <input id="password" name="password" type="password" minlength="8" required={!data.puedeInvitar}
        autocomplete="new-password" />
      <small class="subtitulo">
        {data.puedeInvitar ? m.cuentas_password_opcional_ayuda() : m.cuentas_password_inicial_ayuda()}
      </small>
    </div>

    <div class="campo">
      <label for="localizacionId">{m.cuentas_localizacion()}</label>
      <select id="localizacionId" name="localizacionId" required>
        {#each data.localizaciones as h (h.id)}
          <option value={h.id}>{h.nombre}</option>
        {/each}
      </select>
    </div>

    <div class="campo">
      <label for="rol">{m.cuentas_rol()}</label>
      <select id="rol" name="rol">
        <option value="miembro">{m.cuentas_miembro()}</option>
        <option value="admin">{m.cuentas_administrador()}</option>
      </select>
      <small class="subtitulo">
        {m.cuentas_rol_ayuda_alta()}
      </small>
    </div>

    <button type="submit">{m.cuentas_crear()}</button>
  </form>
{/if}

<style>
  /* Las cuentas desactivadas siguen en la lista —son las que hay que poder
     revisar— pero no compiten visualmente con las activas. */
  .inactivo {
    opacity: 0.6;
  }

  /* El avatar y el nombre en una línea, con el avatar sin encogerse. */
  .quien {
    display: flex;
    align-items: center;
    gap: var(--espacio-5);
    min-width: 0;
  }

  .bio {
    font-family: var(--fuente-titulo);
    font-style: italic;
  }

  /* Las cifras son datos de catálogo: mono, con cifras tabulares para que las
     columnas de números no bailen entre una fila y otra. */
  .cifras {
    display: flex;
    flex-wrap: wrap;
    gap: var(--espacio-2) var(--espacio-8);
    margin: var(--espacio-5) 0;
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

  /* Los cinco formularios de una cuenta, separados por su filete: sin la raya
     se leen como un solo formulario gigante con cinco botones. */
  .acciones {
    display: flex;
    flex-direction: column;
    gap: var(--espacio-9);
    margin-top: var(--espacio-6);
  }

  .acciones > form + form {
    border-top: var(--borde);
    padding-top: var(--espacio-9);
  }
</style>
