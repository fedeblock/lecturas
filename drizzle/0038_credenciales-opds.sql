CREATE TABLE "opds_credencial" (
  "id" serial PRIMARY KEY NOT NULL,
  "usuario_id" integer NOT NULL REFERENCES "usuario"("id") ON DELETE CASCADE,
  "nombre" text NOT NULL,
  "hash_clave" text NOT NULL,
  "creado" timestamp with time zone DEFAULT now() NOT NULL,
  "revocado_en" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "opds_credencial_hash_uq" ON "opds_credencial" ("hash_clave");
--> statement-breakpoint
CREATE INDEX "opds_credencial_usuario_idx" ON "opds_credencial" ("usuario_id");
