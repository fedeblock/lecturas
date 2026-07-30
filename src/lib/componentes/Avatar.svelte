<script lang="ts">
  /**
   * La cara de una persona, o sus iniciales si no puso ninguna.
   *
   * **Sin avatar no hay silueta genérica.** El sistema de diseño no tiene
   * iconos, y una silueta gris igual para las cinco personas de la casa no
   * distingue a nadie: es el mismo razonamiento por el que una edición sin
   * portada cae a `Lomo` y no al libro rojo de Calibre. Las iniciales sí
   * distinguen, y se leen a 24px.
   *
   * Es un CUADRADO con el radio de 3px del sistema, no un círculo. Un círculo
   * es la convención de otras aplicaciones; acá todo es papel apoyado sobre la
   * mesa con un filete de 1px, y una foto redonda sería el único elemento del
   * producto con una forma propia.
   */
  let {
    nombre,
    usuarioId,
    avatar = null,
    tamano = 'ficha'
  }: {
    nombre: string;
    /** Para pedir el fichero. Sin esto solo se dibujan las iniciales. */
    usuarioId?: number | null;
    /** Nombre del fichero en el volumen, o null. */
    avatar?: string | null;
    /** 24px en una fila, 44px en una ficha, 96px en la cabecera del perfil. */
    tamano?: 'fila' | 'ficha' | 'cabecera';
  } = $props();

  /**
   * Una o dos letras: la del nombre y la del primer apellido si lo hay.
   *
   * Se toma del texto tal como se muestra —los nombres conservan su idioma— y
   * se descartan las partículas: «María de los Ángeles» da MA y no MD.
   */
  const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'van', 'von', 'da', 'di', 'du']);

  const iniciales = $derived(
    (nombre ?? '')
      .split(/\s+/)
      .filter((p) => p.length > 0 && !PARTICULAS.has(p.toLowerCase()))
      .slice(0, 2)
      .map((p) => [...p][0]!.toUpperCase())
      .join('') || '?'
  );
</script>

<!--
  El `?v={avatar}` no lo lee el servidor: está para que la URL CAMBIE cuando cambia
  la foto. El endpoint responde con `cache-control: private, max-age=3600` sobre
  `/avatar/{id}`, que es una URL estable, así que al subir una foto nueva el
  navegador seguía sirviendo la vieja de su caché —hasta una hora— mientras la
  pantalla decía «Avatar actualizado.». El nombre del fichero es un hex nuevo en
  cada subida, así que sirve de versión sin agregar nada al modelo. Y la hora de
  caché se conserva, que es lo que hace que una lista de veinte miembros no pida
  veinte imágenes en cada visita.
-->
{#if avatar && usuarioId}
  <img
    class="avatar {tamano}"
    src="/avatar/{usuarioId}?v={avatar}"
    alt="Avatar de {nombre}"
    width={tamano === 'cabecera' ? 96 : tamano === 'ficha' ? 44 : 24}
    height={tamano === 'cabecera' ? 96 : tamano === 'ficha' ? 44 : 24}
    loading="lazy"
  />
{:else}
  <!-- aria-hidden y no un alt: el nombre siempre está al lado, y un lector de
       pantalla leyendo «ER» antes de «Elena Ríos» solo estorba. -->
  <span class="avatar iniciales {tamano}" aria-hidden="true">{iniciales}</span>
{/if}
