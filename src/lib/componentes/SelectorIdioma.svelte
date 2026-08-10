<script lang="ts">
  /**
   * En qué idioma se ve la interfaz, en el Segmentado del sistema.
   *
   * Calcado de `SelectorTema`, incluido lo de NO usar `use:enhance`: el `lang`
   * del `<html>` lo pone `transformPageChunk` en el servidor, que solo
   * interviene cuando se renderiza el documento entero. Y acá el cambio ES la
   * página entera, así que una carga completa es lo correcto y no un coste.
   *
   * CADA NOMBRE VA EN SU PROPIO IDIOMA, y no traducido al idioma activo. Es lo
   * único que funciona para el caso que este control tiene que resolver: alguien
   * que quedó en un idioma que no entiende. «Spanish» no le sirve de nada a
   * quien solo lee castellano; «Español» sí.
   *
   * «Como el navegador» es la excepción y sí se traduce: no nombra un idioma,
   * describe una conducta, y quien la lee está viendo la app en un idioma que
   * eligió.
   */
  import { m } from '$lib/paraglide/messages.js';

  let { actual, volver }: { actual: 'es' | 'en' | null; volver: string } = $props();

  const OPCIONES = [
    { valor: '', texto: m.perfil_idioma_navegador() },
    { valor: 'es', texto: 'Español' },
    { valor: 'en', texto: 'English' }
  ];
</script>

<form method="POST" action="/idioma">
  <input type="hidden" name="volver" value={volver} />
  <nav class="segmentado" aria-label={m.perfil_idioma_rotulo()}>
    {#each OPCIONES as opcion (opcion.valor)}
      <!-- El nulo se compara contra la cadena vacía porque un `value` de
           formulario no puede ser nulo: el endpoint recibe '' y `cambiarIdioma`
           lo cae a NULL, que es su comportamiento por defecto para cualquier
           valor que no esté en la lista. -->
      <button
        type="submit"
        name="idioma"
        value={opcion.valor}
        class:activo={(actual ?? '') === opcion.valor}
        aria-pressed={(actual ?? '') === opcion.valor}
      >{opcion.texto}</button>
    {/each}
  </nav>
</form>
