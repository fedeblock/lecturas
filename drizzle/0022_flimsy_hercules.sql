CREATE TABLE "recomendacion" (
	"id" serial PRIMARY KEY NOT NULL,
	"obra_id" integer NOT NULL,
	"de_usuario_id" integer NOT NULL,
	"a_usuario_id" integer NOT NULL,
	"mensaje" text NOT NULL,
	"creado" timestamp with time zone DEFAULT now() NOT NULL,
	"vista_en" timestamp with time zone,
	CONSTRAINT "recomendacion_no_a_si_mismo_ck" CHECK ("recomendacion"."de_usuario_id" <> "recomendacion"."a_usuario_id")
);
--> statement-breakpoint
ALTER TABLE "recomendacion" ADD CONSTRAINT "recomendacion_obra_id_obra_id_fk" FOREIGN KEY ("obra_id") REFERENCES "public"."obra"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recomendacion" ADD CONSTRAINT "recomendacion_de_usuario_id_usuario_id_fk" FOREIGN KEY ("de_usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recomendacion" ADD CONSTRAINT "recomendacion_a_usuario_id_usuario_id_fk" FOREIGN KEY ("a_usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recomendacion_abierta_uq" ON "recomendacion" USING btree ("de_usuario_id","a_usuario_id","obra_id") WHERE "recomendacion"."vista_en" is null;--> statement-breakpoint
CREATE INDEX "recomendacion_para_idx" ON "recomendacion" USING btree ("a_usuario_id");