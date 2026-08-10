<script lang="ts">
  import { enhance } from '$app/forms';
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

<svelte:head><title>Cuentas · Administración · BlockReads</title></svelte:head>

<p class="conteo"><a href="/admin">← Administración</a></p>
<h1>Cuentas</h1>
<p class="subtitulo">
  Dar de alta una cuenta es una decisión de confianza: quien entra ve todos los
  libros de la casa, sus sitios y las notas marcadas como familiares.
</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.creado}<Aviso clave={form}>Cuenta creada para {form.creado}.</Aviso>{/if}
{#if form?.editado}<Aviso clave={form}>Datos guardados.</Aviso>{/if}
{#if form?.passwordPuesta}
  <Aviso clave={form}>Contraseña cambiada. Pasásela en mano: no queda escrita en ninguna parte.</Aviso>
{/if}

{#if admins.length === 1}
  <p class="subtitulo">
    <strong>{admins[0].nombre}</strong> es la única cuenta de administración activa, así que
    no se la puede bajar de rol ni desactivar. Nombrá a otra persona administradora primero.
  </p>
{/if}
<p class="subtitulo">
  Y en ningún caso podés desactivar tu propia cuenta, ni habiendo otros administradores:
  perderías el acceso en la petición siguiente. Que lo haga otro.
</p>

<Rotulo contador={data.usuarios.length}>Quién tiene cuenta</Rotulo>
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
          {#if u.rol === 'admin'}<span class="chip">Admin</span>{/if}
          {#if !u.activo}<span class="chip">Sin acceso</span>{/if}
          {#if u.id === data.yo}<span class="chip">Vos</span>{/if}
        </span>
      </div>

      {#if u.bio}<p class="subtitulo bio">«{u.bio}»</p>{/if}

      <ul class="cifras">
        <li><strong>{u.terminados}</strong> terminados</li>
        <li><strong>{u.leyendo}</strong> leyendo</li>
        <li><strong>{u.pendientes}</strong> pendientes</li>
        <li><strong>{u.abandonados}</strong> abandonados</li>
        <li>
          <strong>{u.valoracionMedia === null ? '—' : decimal(u.valoracionMedia)}</strong>
          valoración media
        </li>
        <!-- Solo el número: el contenido de una nota privada no sale de acá. -->
        <li><strong>{u.notas}</strong> notas</li>
      </ul>

      <p class="subtitulo">
        Última actividad: {fecha(u.ultimaActividad)} · Cuenta creada: {fecha(u.creado)}
      </p>

      <!--
        Todo lo que cambia esta cuenta va colapsado. `<details>` es el único
        patrón de revelación del sistema —no hay modales—, y acá cumple una
        función concreta: con cinco cuentas y cinco controles cada una, la
        pantalla abierta serían veinticinco controles y ninguna forma de leer de
        un vistazo quién tiene cuenta.
      -->
      <details>
        <summary>Cambiar algo de esta cuenta</summary>

        <div class="acciones">
          <form method="POST" action="?/editar" use:enhance>
            <input type="hidden" name="id" value={u.id} />
            <div class="campo">
              <label for="nombre-{u.id}">Nombre</label>
              <input id="nombre-{u.id}" name="nombre" value={u.nombre} required />
            </div>
            <div class="campo">
              <label for="email-{u.id}">Email</label>
              <input id="email-{u.id}" name="email" type="email" value={u.email} required />
              <small class="subtitulo">Es con lo que entra. Cambiarlo cambia su forma de entrar.</small>
            </div>
            <button type="submit" class="secundario">Guardar nombre y email</button>
          </form>

          <form method="POST" action="?/rol" use:enhance>
            <input type="hidden" name="id" value={u.id} />
            <div class="campo">
              <label for="rol-{u.id}">Rol</label>
              <select id="rol-{u.id}" name="rol">
                <option value="miembro" selected={u.rol === 'miembro'}>Miembro</option>
                <option value="admin" selected={u.rol === 'admin'}>Administrador</option>
              </select>
              <small class="subtitulo">
                Un administrador sincroniza Calibre, importa, resuelve duplicados y da de
                alta a otras personas.
              </small>
            </div>
            <button type="submit" class="secundario">Cambiar el rol</button>
          </form>

          <form method="POST" action="?/localizacion" use:enhance>
            <input type="hidden" name="id" value={u.id} />
            <div class="campo">
              <label for="localizacion-{u.id}">Localización</label>
              <select id="localizacion-{u.id}" name="localizacionId">
                {#each data.localizaciones as h (h.id)}
                  <option value={h.id} selected={h.id === u.localizacionId}>{h.nombre}</option>
                {/each}
              </select>
              <small class="subtitulo">
                Mudar a alguien le cambia qué ejemplares ve y en qué sitios puede
                guardarlos. No es cosmético.
              </small>
            </div>
            <button type="submit" class="secundario">Mudar de localización</button>
          </form>

          <form method="POST" action="?/password" use:enhance>
            <input type="hidden" name="id" value={u.id} />
            <div class="campo">
              <label for="pass-{u.id}">Contraseña nueva</label>
              <input id="pass-{u.id}" name="password" type="password" minlength="8" required
                autocomplete="new-password" />
              <small class="subtitulo">
                Para cuando alguien la olvida: en esta casa no hay servidor de correo, así que
                la recuperación es que vos pongas una y se la digas. No se le cierran las
                sesiones que tenga abiertas.
              </small>
            </div>
            <button type="submit" class="secundario">Poner esta contraseña</button>
          </form>

          <form method="POST" action="?/activar" use:enhance>
            <input type="hidden" name="id" value={u.id} />
            <input type="hidden" name="activo" value={u.activo ? 'false' : 'true'} />
            <p class="subtitulo">
              {#if u.activo}
                Desactivar corta el acceso en la petición siguiente y no borra nada: sus
                lecturas, notas y ejemplares quedan como están.
              {:else}
                Reactivar le devuelve el acceso con la misma contraseña que tenía.
              {/if}
            </p>
            <button type="submit" class={u.activo ? 'peligro' : 'secundario'}>
              {u.activo ? 'Desactivar la cuenta' : 'Reactivar la cuenta'}
            </button>
          </form>
        </div>
      </details>
    </li>
  {/each}
</ul>

<Rotulo>Dar de alta</Rotulo>
{#if data.localizaciones.length === 0}
  <p class="vacio">
    Todavía no hay ninguna localización, y una cuenta necesita una. Creá la primera en
    «Localizaciones» y volvé acá.
  </p>
{:else}
  <!--
    La página tiene ahora seis formularios —el alta más los cinco de cada
    cuenta—, así que el de alta lleva nombre accesible: sin él, «el campo
    Nombre» es ambiguo tanto para un lector de pantalla como para cualquiera
    que automatice la pantalla.
  -->
  <form method="POST" action="?/crear" aria-label="Dar de alta una cuenta" use:enhance>
    <div class="campo">
      <label for="nombre">Nombre</label>
      <input id="nombre" name="nombre" value={rellenado('nombre')} required />
    </div>

    <div class="campo">
      <label for="email">Email</label>
      <input id="email" name="email" type="email" value={rellenado('email')} required />
    </div>

    <div class="campo">
      <label for="password">Contraseña inicial</label>
      <input id="password" name="password" type="password" minlength="8" required
        autocomplete="new-password" />
      <small class="subtitulo">Al menos 8 caracteres. Se la pasás a la persona en mano.</small>
    </div>

    <div class="campo">
      <label for="localizacionId">Localización</label>
      <select id="localizacionId" name="localizacionId" required>
        {#each data.localizaciones as h (h.id)}
          <option value={h.id}>{h.nombre}</option>
        {/each}
      </select>
    </div>

    <div class="campo">
      <label for="rol">Rol</label>
      <select id="rol" name="rol">
        <option value="miembro">Miembro</option>
        <option value="admin">Administrador</option>
      </select>
      <small class="subtitulo">
        Un administrador puede sincronizar Calibre, importar, resolver duplicados
        y dar de alta a otras personas.
      </small>
    </div>

    <button type="submit">Crear cuenta</button>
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
