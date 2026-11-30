<script lang="ts">
  import { page } from '$app/state';
  import Lector from '$lib/componentes/Lector.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head><title>{data.titulo} · {page.data.nombreApp}</title></svelte:head>

<!--
  El `{#key}` no es decorativo. SvelteKit reutiliza la instancia de una página
  cuando solo cambia un parámetro de la ruta, así que ir de `/leer/12` a
  `/leer/13` no volvería a correr el `onMount` del lector: se vería el libro
  anterior con el título del nuevo. Con la clave, cada libro monta de cero.
-->
{#key data.ejemplarId}
  <Lector libro={data} />
{/key}
