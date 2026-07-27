import type { Usuario } from '$lib/server/auth/session';

declare global {
  namespace App {
    interface Locals {
      usuario: Usuario | null;
    }
  }
}

export {};
