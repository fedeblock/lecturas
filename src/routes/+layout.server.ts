import type { LayoutServerLoad } from './$types';

// `locals.usuario` es la fila entera de la tabla `usuario`, hash de argon2
// incluido (`Usuario = typeof usuario.$inferSelect`). Todo lo que un `load`
// devuelve se serializa en el HTML que llega al navegador, así que nunca se
// pasa `locals.usuario` completo — solo los campos que la interfaz usa.
export const load: LayoutServerLoad = async ({ locals }) => ({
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
        avatar: locals.usuario.avatar
      }
    : null
});
