# foliate-js, copiada

Origen: https://github.com/johnfactotum/foliate-js
Commit: `78914aef4466eb960965702401634c2cb348e9b1` (2026-05-01)
Licencia: MIT (`LICENSE`, incluida). `vendor/zip.js` es BSD-3-Clause y
`vendor/fflate.js` es MIT, ambas con su cabecera intacta.

## Por qué copiada y no una dependencia

El autor no publica en npm: «since there's no release yet, it is recommended
that you include the library as a git submodule in your project». El paquete
`foliate-js` que **sí** está en npm lo publica `shmandadi`, tiene una única
versión (1.0.1, abril de 2025) y no se actualizó nunca: no es del autor.

Y el README avisa: *«This library itself is not stable. Expect it to break and
the API to change at any time.»* Contra una API declarada inestable, copiar clava
la versión y ningún `npm update` la mueve.

Efecto lateral buscado: no toca `package.json`.

## Qué se copió

Solo lo que hace falta para EPUB, MOBI y FB2:

    view.js  epubcfi.js  progress.js  text-walker.js  overlayer.js
    paginator.js  fixed-layout.js
    epub.js  mobi.js  fb2.js  comic-book.js
    search.js  tts.js
    vendor/zip.js  vendor/fflate.js

Quedaron fuera `pdf.js` y `vendor/pdfjs` (13 de los 17 MB del repo), `tests/`,
`reader.html`/`reader.js`/`ui/` —que son la demo—, `dict.js`, `opds.js`,
`quote-image.js`, `uri-template.js` y la configuración de rollup.

`comic-book.js`, `search.js` y `tts.js` no se usan hoy: se copiaron porque
`view.js` los importa dinámicamente y quitarlos obligaría a más parches que los
kilobytes que ahorran.

## La cabecera `@ts-nocheck`

Todos los `.js` copiados abren con `// @ts-nocheck`. El proyecto tiene
`checkJs: true`, y esto es JavaScript de otra gente escrito sin tipos:
comprobarlo son 1600 errores sobre código que no mantenemos.

Excluir la carpeta en `tsconfig.json` **no alcanza**, y conviene saberlo antes
de intentarlo: `exclude` saca ficheros de la lista raíz, pero TypeScript sigue
comprobando lo que se importa desde un fichero que sí está incluido. La
exclusión está puesta igual —evita que se comprueben sueltos— y la cabecera es
lo que hace el trabajo.

Al actualizar hay que volver a ponerla:

```sh
for f in $(find src/lib/vendor/foliate-js -name '*.js'); do
  head -1 "$f" | grep -q '@ts-nocheck' ||
    { printf '// @ts-nocheck — librería de terceros, ver LEEME.md\n' | cat - "$f" > "$f.tmp" && mv "$f.tmp" "$f"; }
done
```

## El único parche local

En `view.js`, dentro de `makeBook`, la rama de PDF hacía
`await import('./pdf.js')`. Como ese fichero no está copiado, Vite fallaría al
resolverlo **al construir**, aunque en ejecución no se llegue nunca. La rama
ahora lanza `UnsupportedTypeError`. Está marcada con un comentario
`PARCHE LOCAL` en el sitio.

Es el único cambio respecto del original. Para actualizar: copiar la lista de
arriba desde un commit nuevo y volver a aplicarlo.
