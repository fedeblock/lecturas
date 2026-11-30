<script lang="ts">
  import { page } from '$app/state';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import { m } from '$lib/paraglide/messages.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

</script>

<svelte:head><title>{m.admin_titulo()} · {page.data.nombreApp}</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>{m.admin_titulo()}</h1>
    <p class="bajada">
      {m.admin_bajada()}
    </p>
  </div>
</div>

<!--
  Tres grupos y no una pila de tarjetas con `margin-top` a mano: lo que se
  administra son los libros, las personas y el estado de la máquina, y quien
  entra ya sabe cuál de las tres cosas viene a hacer.
-->
<Rotulo>{m.admin_el_catalogo()}</Rotulo>
<ul class="lista-simple">
  <li>
    <a class="tarjeta fila" href="/admin/revision">
      <span>
        <strong>{m.admin_cola_revision()}</strong>
        <span class="subtitulo">{m.admin_cola_revision_ayuda()}</span>
      </span>
      <span class="conteo">{m.admin_casos({ cantidad: data.totalRevisiones })}</span>
    </a>
  </li>
  <li>
    <a class="tarjeta fila" href="/admin/catalogo">
      <span>
        <strong>{m.admin_sincronizar()}</strong>
        <span class="subtitulo">{m.admin_sincronizar_ayuda()}</span>
      </span>
      <span class="conteo">
        {#if data.totalHuerfanas > 0}{m.admin_huerfanas({ cantidad: data.totalHuerfanas })}{:else}{m.admin_al_dia()}{/if}
      </span>
    </a>
  </li>
  <li>
    <a class="tarjeta fila" href="/importar">
      <span>
        <strong>{m.admin_importar_csv()}</strong>
        <span class="subtitulo">{m.admin_importar_csv_ayuda()}</span>
      </span>
      <span class="conteo">
        {#if data.totalLotes > 0}{m.admin_lotes({ cantidad: data.totalLotes })}{:else}{m.admin_ninguno()}{/if}
      </span>
    </a>
  </li>
  <li>
    <a class="tarjeta fila" href="/sitios">
      <span>
        <strong>{m.sitios_titulo()}</strong>
        <span class="subtitulo">{m.admin_sitios_ayuda()}</span>
      </span>
    </a>
  </li>
</ul>

<Rotulo>{m.admin_las_personas()}</Rotulo>
<ul class="lista-simple">
  <li>
    <a class="tarjeta fila" href="/admin/usuarios">
      <span>
        <strong>{m.admin_cuentas()}</strong>
        <span class="subtitulo">{m.admin_cuentas_ayuda()}</span>
      </span>
      <span class="conteo">
        {m.admin_n_cuentas({ cantidad: data.cuentas })}{#if data.cuentasInactivas > 0}{m.admin_sin_acceso({ n: data.cuentasInactivas })}{/if}
      </span>
    </a>
  </li>
  <li>
    <a class="tarjeta fila" href="/admin/localizaciones">
      <span>
        <strong>{m.admin_localizaciones()}</strong>
        <span class="subtitulo">{m.admin_localizaciones_ayuda()}</span>
      </span>
      <span class="conteo">{m.admin_n_localizaciones({ cantidad: data.localizaciones })}</span>
    </a>
  </li>
</ul>

<!--
  Los dos avisos que hacen que algo no funcione, y solo cuando pasan. No hay
  amarillo de aviso en este sistema: lo que en otras aplicaciones sería un
  warning acá es un párrafo antes de la acción.
-->
{#if data.admins === 1}
  <p class="subtitulo">
    {m.admin_un_solo_admin_antes()} <strong>{m.admin_un_solo_admin_fuerte()}</strong>{m.admin_un_solo_admin_despues()}
  </p>
{/if}

{#if !data.calibreConfigurado}
  <p class="error">
    {m.admin_falta_calibre_antes()} <code>CALIBRE_LIBRARY_PATH</code> {m.admin_falta_calibre_despues()}
  </p>
{/if}
