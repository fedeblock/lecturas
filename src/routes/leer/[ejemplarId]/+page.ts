/**
 * El lector no se renderiza en el servidor.
 *
 * `foliate-js/view.js` hace `customElements.define` al cargarse, y en Node no
 * existe `customElements`. Además no habría nada que prerrenderizar: el libro
 * lo baja el navegador y lo pinta dentro de un iframe.
 */
export const ssr = false;
