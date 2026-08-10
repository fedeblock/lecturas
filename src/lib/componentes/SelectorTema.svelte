<script lang="ts">
  /**
   * Las tres opciones de paleta, en el Segmentado del sistema.
   *
   * Es un componente y no marcado repetido porque aparece en dos pantallas —el
   * inicio y «Tu cuenta»— y las dos tienen que ofrecer exactamente lo mismo.
   *
   * SIN `use:enhance`, y es a propósito: el `data-tema` del `<html>` lo pone
   * `transformPageChunk` en el servidor, que solo interviene cuando se renderiza
   * el documento entero. Con `enhance` la acción corría y la paleta no cambiaba
   * hasta recargar a mano. Además acá el cambio ES la página entera, así que una
   * carga completa es lo correcto y no un coste.
   */
  import { m } from '$lib/paraglide/messages.js';

  let { actual, volver }: { actual: 'sistema' | 'dia' | 'noche'; volver: string } = $props();

  const OPCIONES = [
    { valor: 'sistema', texto: m.tema_sistema() },
    { valor: 'dia', texto: m.tema_dia() },
    { valor: 'noche', texto: m.tema_noche() }
  ];
</script>

<form method="POST" action="/tema">
  <input type="hidden" name="volver" value={volver} />
  <nav class="segmentado selector-tema" aria-label={m.tema_rotulo()}>
    {#each OPCIONES as opcion (opcion.valor)}
      <button
        type="submit"
        name="tema"
        value={opcion.valor}
        class:activo={actual === opcion.valor}
        aria-pressed={actual === opcion.valor}
      >{opcion.texto}</button>
    {/each}
  </nav>
</form>
