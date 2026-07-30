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
  let { actual, volver }: { actual: 'sistema' | 'dia' | 'noche'; volver: string } = $props();

  const OPCIONES = [
    { valor: 'sistema', texto: 'Como el sistema' },
    { valor: 'dia', texto: 'Siempre claro' },
    { valor: 'noche', texto: 'Siempre oscuro' }
  ] as const;
</script>

<form method="POST" action="/tema">
  <input type="hidden" name="volver" value={volver} />
  <nav class="segmentado selector-tema" aria-label="Tema">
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
