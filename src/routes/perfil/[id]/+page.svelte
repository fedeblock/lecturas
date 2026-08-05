<script lang="ts">
  import Avatar from '$lib/componentes/Avatar.svelte';
  import Rotulo from '$lib/componentes/Rotulo.svelte';
  import Actividad from '$lib/componentes/Actividad.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head><title>{data.perfil.nombre}</title></svelte:head>

<!-- Toda pantalla abre igual: nombre, una línea de qué es y la raya. Acá el
     nombre es el de la persona, y la bajada su bio. -->
<div class="cabecera-pantalla">
  <div class="titulo cabecera-perfil">
    <Avatar
      nombre={data.perfil.nombre}
      usuarioId={data.perfil.id}
      avatar={data.perfil.avatar}
      tamano="cabecera"
    />
    <div>
      <h1>{data.perfil.nombre}</h1>
      {#if data.perfil.bio}<p class="bajada">{data.perfil.bio}</p>{/if}
      <!-- Las cifras cuentan solo lo VISIBLE: decir «40 notas» de las que 38 son
           privadas es contarle a alguien algo que no puede ver. Lo resuelve
           `verPerfilPublico`, no esta plantilla. -->
      <p class="bajada dato">
        {data.perfil.terminados} terminados · {data.perfil.leyendo} leyendo ·
        {data.perfil.listas} listas · {data.perfil.notas} notas
      </p>
    </div>
  </div>
</div>

<Rotulo>Su actividad</Rotulo>
{#if data.eventos.length === 0}
  <p class="vacio">Todavía no hay nada que contar.</p>
{:else}
  <!-- `mostrarActor={false}`: todos los renglones son de la misma persona, y
       repetir su nombre y su cara treinta veces no informa de nada. -->
  <Actividad eventos={data.eventos} mostrarActor={false} />
{/if}

<!-- Un enlace y no un botón con `fetch`: el resto del producto son formularios y
     enlaces, y así esto funciona con JS apagado. Sin cursor no hay más páginas,
     y el enlace no aparece. -->
{#if data.cursor}
  <p class="mas"><a href="?cursor={data.cursor}">Cargar más →</a></p>
{/if}

<style>
  .cabecera-perfil {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
  }

  .cabecera-perfil h1 {
    margin: 0;
  }

  .mas {
    margin: 1rem 0 0;
  }
</style>
