<script lang="ts">
  import { page } from '$app/state';
  import { NOMBRE_POR_DEFECTO, partirMarca } from '$lib/nombre';

  // El nombre es el de la instalación y no se traduce. Va compuesto con la
  // tipografía del producto: el sistema no tiene logotipo.
  const marca = $derived(partirMarca(page.data.nombreApp ?? NOMBRE_POR_DEFECTO));
</script>

{#if marca.apagado}<span class="block">{marca.apagado}</span>{/if}{marca.pleno}
