CREATE TABLE "enlace_acceso" (
  "usuario_id" integer PRIMARY KEY NOT NULL REFERENCES "usuario"("id") ON DELETE CASCADE,
  "hash_token" text NOT NULL,
  "expira" timestamp with time zone NOT NULL,
  "creado" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "enlace_acceso_hash_uq" ON "enlace_acceso" ("hash_token");
