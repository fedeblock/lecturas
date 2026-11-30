<script lang="ts">
  import { page } from '$app/state';
  import { enhance } from '$app/forms';
  import { m } from '$lib/paraglide/messages.js';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import type { PageProps } from './$types';
  import Aviso from '$lib/componentes/Aviso.svelte';

  let { data, form }: PageProps = $props();

</script>

<svelte:head><title>{m.admin_loc_titulo()} · {m.admin_titulo()} · {page.data.nombreApp}</title></svelte:head>

<p class="conteo"><a href="/admin">{m.admin_volver()}</a></p>
<h1>{m.admin_loc_titulo()}</h1>
<p class="subtitulo">
  {m.admin_loc_bajada()}
</p>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.creado}<Aviso clave={form}>{m.admin_loc_creada({ nombre: form.creado })}</Aviso>{/if}
{#if form?.renombrado}<Aviso clave={form}>{m.admin_loc_nombre_cambiado()}</Aviso>{/if}
{#if form?.borrado}<Aviso clave={form}>{m.admin_loc_borrada()}</Aviso>{/if}

<Rotulo contador={data.localizaciones.length}>{m.admin_loc_las_que_hay()}</Rotulo>
{#if data.localizaciones.length === 0}
  <p class="vacio">
    {m.admin_loc_ninguna()}
  </p>
{:else}
  <ul class="lista-simple">
    {#each data.localizaciones as h (h.id)}
      <li class="tarjeta">
        <div class="fila">
          <strong>{h.nombre}</strong>
          <span class="conteo">
            {m.admin_n_cuentas({ cantidad: h.cuentas })} · {m.admin_n_sitios({ cantidad: h.sitios })}
          </span>
        </div>

        <details>
          <summary>{m.admin_loc_renombrar()}</summary>
          <form method="POST" action="?/renombrar" class="en-linea" use:enhance>
            <input type="hidden" name="id" value={h.id} />
            <label for="nombre-{h.id}">{m.campo_nombre()}</label>
            <input id="nombre-{h.id}" name="nombre" value={h.nombre} required />
            <button type="submit" class="secundario">{m.accion_guardar()}</button>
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
          <summary>{m.admin_loc_borrar_nombre({ nombre: h.nombre })}</summary>
          {#if h.cuentas > 0 || h.sitios > 0}
            <p class="subtitulo">
              {m.admin_loc_no_se_puede({
                que: [
                  h.cuentas > 0 ? m.admin_n_cuentas({ cantidad: h.cuentas }) : null,
                  h.sitios > 0 ? m.admin_n_sitios({ cantidad: h.sitios }) : null
                ].filter(Boolean).join(m.admin_loc_y())
              })}
            </p>
            {#if h.cuentas > 0}
              <p class="subtitulo">
                {m.admin_loc_muda_cuentas()} <a href="/admin/usuarios">{m.admin_cuentas()}</a>.
              </p>
            {/if}
            {#if h.sitios > 0}
              <p class="subtitulo">
                {m.admin_loc_borra_sitios()} <a href="/sitios">{m.sitios_titulo()}</a>.
              </p>
            {/if}
          {:else}
            <p class="subtitulo">
              {m.admin_loc_vacia()}
            </p>
            <form method="POST" action="?/borrar" use:enhance>
              <input type="hidden" name="id" value={h.id} />
              <button type="submit" class="peligro">{m.admin_loc_borrar()}</button>
            </form>
          {/if}
        </details>
      </li>
    {/each}
  </ul>
{/if}

<Rotulo>{m.admin_loc_crear_una()}</Rotulo>
<p class="subtitulo">
  {m.admin_loc_borrar_ayuda()}
</p>
<form method="POST" action="?/crear" use:enhance>
  <div class="campo">
    <label for="nombre">{m.campo_nombre()}</label>
    <input id="nombre" name="nombre" placeholder={m.admin_loc_nombre_ejemplo()} required />
  </div>
  <button type="submit">{m.admin_loc_crear()}</button>
</form>
