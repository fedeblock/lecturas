import type { LayoutServerLoad } from './$types';
import { nombreApp } from '$lib/server/nombre';

// `locals.usuario` es la fila entera de la tabla `usuario`, hash de argon2
// incluido (`Usuario = typeof usuario.$inferSelect`). Todo lo que un `load`
// devuelve se serializa en el HTML que llega al navegador, así que nunca se
// pasa `locals.usuario` completo — solo los campos que la interfaz usa.
export const load: LayoutServerLoad = async ({ locals }) => ({
  nombreApp: nombreApp(),
  usuario: locals.usuario
    ? {
        id: locals.usuario.id,
        nombre: locals.usuario.nombre,
        rol: locals.usuario.rol,
        localizacionId: locals.usuario.localizacionId,
        // Solo el NOMBRE del fichero, que es lo que necesita el `<img>` para
        // decidir entre la foto y las iniciales. No revela nada: el fichero se
        // pide por `/avatar/[id]`, que exige sesión y no acepta este nombre como
        // parámetro.
        avatar: locals.usuario.avatar,
        // El tema viaja en la carga del layout para que el HTML del SERVIDOR ya
        // lleve `data-tema` puesto. Resuelto en el cliente habría un destello de
        // la paleta equivocada en cada carga, que es justo lo que no se le hace
        // a alguien que abre la app de noche.
        tema: locals.usuario.tema
      }
    : null
});
