<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const fecha = (d: Date | string | null) =>
    d === null ? '—' : new Date(d).toLocaleDateString('es-AR');

  // `form` es la unión de todo lo que devuelven las dos acciones, y solo las
  // ramas de error del alta traen los campos escritos. Mismo patrón que usa
  // /admin con `'resumen' in form`.
  const rellenado = (campo: 'nombre' | 'email') =>
    form && campo in form ? String((form as Record<string, unknown>)[campo] ?? '') : '';
</script>

<svelte:head><title>Usuarios · BlockReads</title></svelte:head>

<h1>Usuarios</h1>
<p class="subtitulo">
  Dar de alta una cuenta es una decisión de confianza: quien entra ve todos los
  libros de la casa, sus ubicaciones y las notas marcadas como familiares.
</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.creado}<p class="exito">Cuenta creada para {form.creado}.</p>{/if}

<h2>Dar de alta</h2>
<form method="POST" action="?/crear" use:enhance>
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
    <label for="hogarId">Hogar</label>
    <select id="hogarId" name="hogarId" required>
      {#each data.hogares as h (h.id)}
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

<h2 style="margin-top:1.5rem">Actividad</h2>
<ul class="lista-simple">
  {#each data.usuarios as u (u.id)}
    <li class="tarjeta" class:inactivo={!u.activo}>
      <div class="fila">
        <span>
          <strong>{u.nombre}</strong>
          <span class="subtitulo">{u.email} · {u.hogarNombre}</span>
        </span>
        <span>
          {#if u.rol === 'admin'}<span class="chip">Admin</span>{/if}
          {#if !u.activo}<span class="chip">Desactivada</span>{/if}
        </span>
      </div>

      <ul class="cifras">
        <li><strong>{u.terminados}</strong> terminados</li>
        <li><strong>{u.leyendo}</strong> leyendo</li>
        <li><strong>{u.pendientes}</strong> pendientes</li>
        <li><strong>{u.abandonados}</strong> abandonados</li>
        <li>
          <strong>{u.valoracionMedia === null ? '—' : u.valoracionMedia.toFixed(1)}</strong>
          valoración media
        </li>
        <!-- Solo el número: el contenido de una nota privada no sale de acá. -->
        <li><strong>{u.notas}</strong> notas</li>
      </ul>

      <p class="subtitulo">
        Última actividad: {fecha(u.ultimaActividad)} · Cuenta creada: {fecha(u.creado)}
      </p>

      <form method="POST" action="?/activar" use:enhance>
        <input type="hidden" name="id" value={u.id} />
        <input type="hidden" name="activo" value={u.activo ? 'false' : 'true'} />
        <button type="submit" class="secundario">
          {u.activo ? 'Desactivar' : 'Reactivar'}
        </button>
      </form>
    </li>
  {/each}
</ul>

<style>
  /* Las cuentas desactivadas siguen en la lista —son las que hay que poder
     revisar— pero no compiten visualmente con las activas. */
  .inactivo {
    opacity: 0.6;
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
</style>
