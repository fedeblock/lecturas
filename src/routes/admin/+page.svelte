<script lang="ts">
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  // Singular y plural escritos a mano: nunca «caso(s)».
  const plural = (n: number, uno: string, varios: string) =>
    `${n} ${n === 1 ? uno : varios}`;
</script>

<svelte:head><title>Administración · BlockReads</title></svelte:head>

<div class="cabecera-pantalla">
  <div class="titulo">
    <h1>Administración</h1>
    <p class="bajada">
      Los libros, las personas y el estado de la máquina. Es para una persona y
      de vez en cuando, y por eso no está en la barra.
    </p>
  </div>
</div>

<!--
  Tres grupos y no una pila de tarjetas con `margin-top` a mano: lo que se
  administra son los libros, las personas y el estado de la máquina, y quien
  entra ya sabe cuál de las tres cosas viene a hacer.
-->
<Rotulo>El catálogo</Rotulo>
<ul class="lista-simple">
  <li>
    <a class="tarjeta fila" href="/admin/revision">
      <span>
        <strong>Cola de revisión</strong>
        <span class="subtitulo">Ediciones que el resolvedor no supo unir o separar</span>
      </span>
      <span class="conteo">{plural(data.totalRevisiones, 'caso', 'casos')}</span>
    </a>
  </li>
  <li>
    <a class="tarjeta fila" href="/admin/catalogo">
      <span>
        <strong>Sincronizar y mantener</strong>
        <span class="subtitulo">Traer Calibre, revertir una importación, ver ediciones sin ejemplares</span>
      </span>
      <span class="conteo">
        {#if data.totalHuerfanas > 0}{plural(data.totalHuerfanas, 'huérfana', 'huérfanas')}{:else}al día{/if}
      </span>
    </a>
  </li>
  <li>
    <a class="tarjeta fila" href="/importar">
      <span>
        <strong>Importar un CSV</strong>
        <span class="subtitulo">De Goodreads, StoryGraph o similar</span>
      </span>
      <span class="conteo">
        {#if data.totalLotes > 0}{plural(data.totalLotes, 'lote', 'lotes')}{:else}ninguno{/if}
      </span>
    </a>
  </li>
  <li>
    <a class="tarjeta fila" href="/sitios">
      <span>
        <strong>Sitios</strong>
        <span class="subtitulo">Los estantes y cajas donde viven los libros físicos</span>
      </span>
    </a>
  </li>
</ul>

<Rotulo>Las personas</Rotulo>
<ul class="lista-simple">
  <li>
    <a class="tarjeta fila" href="/admin/usuarios">
      <span>
        <strong>Cuentas</strong>
        <span class="subtitulo">Alta, rol, localización, contraseña y actividad de cada una</span>
      </span>
      <span class="conteo">
        {plural(data.cuentas, 'cuenta', 'cuentas')}{#if data.cuentasInactivas > 0}, {data.cuentasInactivas} sin acceso{/if}
      </span>
    </a>
  </li>
  <li>
    <a class="tarjeta fila" href="/admin/localizaciones">
      <span>
        <strong>Localizaciones</strong>
        <span class="subtitulo">Cada localización tiene sus sitios y sus ejemplares</span>
      </span>
      <span class="conteo">{plural(data.localizaciones, 'localización', 'localizaciones')}</span>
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
    Hay <strong>una sola cuenta de administración</strong>. Si se pierde su contraseña,
    recuperarla pide entrar al servidor por consola. Nombrar a otra persona
    administradora en «Cuentas» es más barato que ese día.
  </p>
{/if}

{#if !data.calibreConfigurado}
  <p class="error">
    Falta <code>CALIBRE_LIBRARY_PATH</code> en el entorno: la sincronización va a fallar
    hasta que esté.
  </p>
{/if}
