<script lang="ts">
  import { enhance } from '$app/forms';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

  let { data, form }: PageProps = $props();

  const plural = (n: number, uno: string, varios: string) =>
    `${n} ${n === 1 ? uno : varios}`;
</script>

<svelte:head><title>Localizaciones · Administración · BlockReads</title></svelte:head>

<p class="conteo"><a href="/admin">← Administración</a></p>
<h1>Localizaciones</h1>
<p class="subtitulo">
  Una localización es un lugar del mundo donde hay libros: la casa, la oficina, la
  consulta. Cada una tiene sus propios sitios y sus propios ejemplares.
  Casi siempre hay uno solo. Tener dos sirve para dos casas que comparten el
  catálogo de ebooks pero no los estantes.
</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.creado}<Aviso clave={form}>Localización «{form.creado}» creada.</Aviso>{/if}
{#if form?.renombrado}<Aviso clave={form}>Nombre cambiado.</Aviso>{/if}
{#if form?.borrado}<Aviso clave={form}>Localización borrada.</Aviso>{/if}

<Rotulo contador={data.localizaciones.length}>Las que hay</Rotulo>
{#if data.localizaciones.length === 0}
  <p class="vacio">
    Todavía no hay ninguna. Creá la primera acá abajo: sin una localización no se puede
    dar de alta ninguna cuenta.
  </p>
{:else}
  <ul class="lista-simple">
    {#each data.localizaciones as h (h.id)}
      <li class="tarjeta">
        <div class="fila">
          <strong>{h.nombre}</strong>
          <span class="conteo">
            {plural(h.cuentas, 'cuenta', 'cuentas')} · {plural(h.sitios, 'sitio', 'sitios')}
          </span>
        </div>

        <details>
          <summary>Cambiarle el nombre</summary>
          <form method="POST" action="?/renombrar" class="en-linea" use:enhance>
            <input type="hidden" name="id" value={h.id} />
            <label for="nombre-{h.id}">Nombre</label>
            <input id="nombre-{h.id}" name="nombre" value={h.nombre} required />
            <button type="submit" class="secundario">Guardar</button>
          </form>
        </details>

        <!--
          Borrar solo si no cuelga nada. Las dos guardas protegen cosas distintas y
          el mensaje del servidor dice cuánto falta: con cuentas, la aplicación no
          arranca desde una cuenta sin localización; con sitios, decidir qué pasa con
          los libros de dentro es lo que pide la pantalla de Sitios, y encadenarlo
          acá movería cuarenta libros sin que nadie lo pidiera.
        -->
        <details>
          <summary>Borrar «{h.nombre}»</summary>
          {#if h.cuentas > 0 || h.sitios > 0}
            <p class="subtitulo">
              No se puede todavía: tiene
              {#if h.cuentas > 0}{plural(h.cuentas, 'cuenta', 'cuentas')}{/if}{#if h.cuentas > 0 && h.sitios > 0}{' y '}{/if}{#if h.sitios > 0}{plural(h.sitios, 'sitio', 'sitios')}{/if}.
              {#if h.cuentas > 0}
                Mudá las cuentas desde <a href="/admin/usuarios">Cuentas</a>{/if}{#if h.cuentas > 0 && h.sitios > 0}, y borrá{:else if h.sitios > 0}Borrá{/if}{#if h.sitios > 0}
                los sitios desde <a href="/sitios">Sitios</a>{/if}.
            </p>
          {:else}
            <p class="subtitulo">
              Está vacía: sin cuentas ni sitios. Borrarla no se lleva ningún libro.
            </p>
            <form method="POST" action="?/borrar" use:enhance>
              <input type="hidden" name="id" value={h.id} />
              <button type="submit" class="peligro">Borrar la localización</button>
            </form>
          {/if}
        </details>
      </li>
    {/each}
  </ul>
{/if}

<Rotulo>Crear una</Rotulo>
<p class="subtitulo">
  Solo se borra una localización VACÍA: con cuentas dejaría a esas personas sin
  localización, y con sitios habría que decidir a dónde van los libros de dentro.
  Por eso arriba se ve cuánto cuelga de cada una — esa cifra dice qué falta vaciar.
</p>
<form method="POST" action="?/crear" use:enhance>
  <div class="campo">
    <label for="nombre">Nombre</label>
    <input id="nombre" name="nombre" placeholder="Casa de Villa Crespo" required />
  </div>
  <button type="submit">Crear localización</button>
</form>
