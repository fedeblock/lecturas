CREATE TABLE "trabajo_indexacion_semantica" (
	"edicion_id" integer PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"intentos" integer DEFAULT 0 NOT NULL,
	"proximo_intento" timestamp with time zone DEFAULT now() NOT NULL,
	"reservado_hasta" timestamp with time zone,
	"token_reclamacion" text,
	"ultimo_error" text,
	"creado" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trabajo_indexacion_semantica" ADD CONSTRAINT "trabajo_indexacion_semantica_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trabajo_indexacion_semantica_pendiente_idx" ON "trabajo_indexacion_semantica" USING btree ("proximo_intento","reservado_hasta");