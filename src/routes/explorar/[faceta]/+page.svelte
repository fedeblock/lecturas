<script lang="ts">
  import Explorar from '$lib/componentes/Explorar.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<Explorar datos={data.datos} />
