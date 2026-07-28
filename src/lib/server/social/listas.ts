import { and, eq, or, asc } from 'drizzle-orm';
import { db } from '../db';
import { lista, listaItem, obra, usuario, type Lista, type Visibilidad } from '../db/schema';
import type { Usuario } from '../auth/session';

export async function crearLista(
  usuarioId: number,
  nombre: string,
  opciones: { descripcion?: string; visibilidad?: Visibilidad; colaborativa?: boolean } = {}
): Promise<Lista> {
  if (!nombre.trim()) throw new Error('La lista necesita un nombre.');
  const [creada] = await db.insert(lista).values({
    propietarioId: usuarioId,
    nombre: nombre.trim(),
    descripcion: opciones.descripcion ?? null,
    visibilidad: opciones.visibilidad ?? 'privada',
    colaborativa: opciones.colaborativa ?? false
  }).returning();
  return creada;
}

/**
 * Determina si un usuario puede ver los detalles de una lista. Los admins
 * pueden abrir listas privadas directamente, pero NO aparecen en listasVisibles.
 * Esta asimetría es deliberada: acceso directo para moderación, sin exponer
 * listas privadas en índices navegables.
 */
function puedeVer(l: Lista, u: Usuario): boolean {
  return l.propietarioId === u.id || l.visibilidad === 'familia' || u.rol === 'admin';
}

/**
 * Regla que no vive en el esquema porque depende de quién ejecuta: solo el
 * propietario agrega ítems, salvo que la lista sea colaborativa. Una lista
 * privada no es colaborativa para nadie más, aunque tenga el flag puesto.
 */
function puedeAgregar(l: Lista, u: Usuario): boolean {
  if (l.propietarioId === u.id) return true;
  return l.colaborativa && l.visibilidad === 'familia';
}

async function cargar(listaId: number): Promise<Lista> {
  const [l] = await db.select().from(lista).where(eq(lista.id, listaId)).limit(1);
  if (!l) throw new Error('No existe esa lista.');
  return l;
}

export async function agregarALista(u: Usuario, listaId: number, obraId: number, comentario?: string) {
  const l = await cargar(listaId);

  // Dos negativas distintas a propósito, en este orden:
  //
  // 1. Si ni siquiera podés VER la lista (privada y ajena), la respuesta es la
  //    misma que si el id no existiera — igual que en `quitarDeLista`. Un
  //    mensaje propio para "existe pero no es tuya" convertía esta función en
  //    un oráculo de existencia de ids: probando 1, 2, 3… se podía averiguar
  //    cuántas listas privadas hay en el sistema.
  // 2. Si la lista SÍ es visible (familiar, o propia) pero no acepta
  //    escrituras tuyas porque no es colaborativa, ahí el mensaje concreto es
  //    lo correcto: su existencia ya es pública para vos (aparece en
  //    `listasVisibles`), y esconderla detrás de "no existe" sería mentir.
  if (!puedeVer(l, u)) throw new Error('No existe esa lista.');
  if (!puedeAgregar(l, u)) throw new Error('No podés agregar libros a esa lista.');

  await db.insert(listaItem)
    .values({ listaId, obraId, agregadoPor: u.id, comentario: comentario ?? null })
    .onConflictDoNothing();
}

export async function quitarDeLista(u: Usuario, listaId: number, obraId: number) {
  const l = await cargar(listaId);
  if (!puedeVer(l, u)) throw new Error('No existe esa lista.');

  const [item] = await db.select().from(listaItem)
    .where(and(eq(listaItem.listaId, listaId), eq(listaItem.obraId, obraId))).limit(1);
  if (!item) throw new Error('Ese libro no está en la lista.');

  const propio = item.agregadoPor === u.id;
  if (!propio && l.propietarioId !== u.id && u.rol !== 'admin') {
    throw new Error('Solo podés quitar los libros que agregaste vos.');
  }

  await db.delete(listaItem)
    .where(and(eq(listaItem.listaId, listaId), eq(listaItem.obraId, obraId)));
}

export async function listasVisibles(paraUsuarioId: number): Promise<Lista[]> {
  return db.select().from(lista)
    .where(or(eq(lista.propietarioId, paraUsuarioId), eq(lista.visibilidad, 'familia')))
    .orderBy(asc(lista.nombre));
}

export async function verLista(u: Usuario, listaId: number) {
  const l = await cargar(listaId);
  if (!puedeVer(l, u)) return null;

  const items = await db.select({
    obraId: obra.id,
    titulo: obra.tituloCanonico,
    comentario: listaItem.comentario,
    agregadoPor: usuario.nombre
  })
    .from(listaItem)
    .innerJoin(obra, eq(obra.id, listaItem.obraId))
    .innerJoin(usuario, eq(usuario.id, listaItem.agregadoPor))
    .where(eq(listaItem.listaId, listaId))
    .orderBy(asc(listaItem.orden), asc(obra.tituloCanonico));

  return { lista: l, items };
}
