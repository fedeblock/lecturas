<script lang="ts">
  import Icono from './Icono.svelte';
  /**
   * El interruptor de paleta del riel, en tres iconos: sol, luna y monitor.
   *
   * §7 del handout dice «cero iconos» y designa **Lucide a 1.5px de trazo** como
   * la sustitución coherente si alguna vez hace falta. Es la segunda vez —la
   * primera fue la lupa de la barra— y por el mismo motivo: en el riel no hay
   * sitio para tres etiquetas de texto, y «Como el sistema / Siempre claro /
   * Siempre oscuro» ocuparía más alto que los cinco destinos juntos.
   *
   * El texto NO desaparece, se mueve al lector de pantalla: cada botón lleva su
   * `aria-label` completo, y `aria-pressed` dice cuál está puesto. La versión con
   * palabras sigue existiendo en el inicio, que es por donde se llega en un
   * teléfono, donde el riel no está.
   *
   * Los paths son de Lucide (ISC), en línea para no sumar una dependencia entera
   * por tres iconos.
   */
  let { actual, volver }: { actual: 'sistema' | 'dia' | 'noche'; volver: string } = $props();
</script>

<form method="POST" action="/tema" class="interruptor-tema">
  <input type="hidden" name="volver" value={volver} />

  <button
    type="submit" name="tema" value="sistema"
    class:activo={actual === 'sistema'}
    aria-pressed={actual === 'sistema'}
    aria-label="Como el sistema"
    title="Como el sistema"
  >
    <Icono nombre="monitor" />
  </button>

  <button
    type="submit" name="tema" value="dia"
    class:activo={actual === 'dia'}
    aria-pressed={actual === 'dia'}
    aria-label="Siempre claro"
    title="Siempre claro"
  >
    <Icono nombre="sol" />
  </button>

  <button
    type="submit" name="tema" value="noche"
    class:activo={actual === 'noche'}
    aria-pressed={actual === 'noche'}
    aria-label="Siempre oscuro"
    title="Siempre oscuro"
  >
    <Icono nombre="luna" />
  </button>
</form>
