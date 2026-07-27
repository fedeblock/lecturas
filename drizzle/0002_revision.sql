CREATE TABLE "lote_import" (
	"id" serial PRIMARY KEY NOT NULL,
	"usuario_id" integer NOT NULL,
	"origen" text NOT NULL,
	"nombre_archivo" text NOT NULL,
	"filas" integer DEFAULT 0 NOT NULL,
	"creado" timestamp with time zone DEFAULT now() NOT NULL,
	"revertido" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "revision_duplicado" (
	"id" serial PRIMARY KEY NOT NULL,
	"titulo" text NOT NULL,
	"autores" text NOT NULL,
	"isbn" text,
	"motivo" text NOT NULL,
	"candidatos" jsonb NOT NULL,
	"payload" jsonb NOT NULL,
	"resuelto" boolean DEFAULT false NOT NULL,
	"creado" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lote_import" ADD CONSTRAINT "lote_import_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "revision_pendiente_idx" ON "revision_duplicado" USING btree ("resuelto");