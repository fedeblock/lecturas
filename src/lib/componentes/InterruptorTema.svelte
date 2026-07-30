<script lang="ts">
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
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect width="20" height="14" x="2" y="3" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  </button>

  <button
    type="submit" name="tema" value="dia"
    class:activo={actual === 'dia'}
    aria-pressed={actual === 'dia'}
    aria-label="Siempre claro"
    title="Siempre claro"
  >
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  </button>

  <button
    type="submit" name="tema" value="noche"
    class:activo={actual === 'noche'}
    aria-pressed={actual === 'noche'}
    aria-label="Siempre oscuro"
    title="Siempre oscuro"
  >
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  </button>
</form>
