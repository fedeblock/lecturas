import { db } from '../../src/lib/server/db';
import { hogar, usuario, ubicacion } from '../../src/lib/server/db/schema';
import { hashearPassword } from '../../src/lib/server/auth/password';

// Se llama desde el globalSetup de Playwright, con DATABASE_URL ya apuntando
// a lecturas_e2e (ver global-setup.ts). Usa el mismo `db` que usaría la app:
// así el seed y el servidor bajo prueba comparten exactamente la misma base.
export async function sembrarE2E() {
  const [casa] = await db.insert(hogar).values({ nombre: 'Casa de Fede' }).returning();
  await db.insert(usuario).values({
    nombre: 'Fede', email: 'fede@ejemplo.com',
    hashPassword: await hashearPassword('secreto123'), rol: 'admin', hogarId: casa.id
  });
  await db.insert(ubicacion).values({ hogarId: casa.id, nombre: 'Living, estante 3' });
}
