CREATE TABLE "lista" (
	"id" serial PRIMARY KEY NOT NULL,
	"propietario_id" integer NOT NULL,
	"nombre" text NOT NULL,
	"descripcion" text,
	"visibilidad" "visibilidad" DEFAULT 'privada' NOT NULL,
	"colaborativa" boolean DEFAULT false NOT NULL,
	"creada" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lista_item" (
	"lista_id" integer NOT NULL,
	"obra_id" integer NOT NULL,
	"agregado_por" integer NOT NULL,
	"orden" integer DEFAULT 0 NOT NULL,
	"comentario" text,
	CONSTRAINT "lista_item_lista_id_obra_id_pk" PRIMARY KEY("lista_id","obra_id")
);
--> statement-breakpoint
ALTER TABLE "lista" ADD CONSTRAINT "lista_propietario_id_usuario_id_fk" FOREIGN KEY ("propietario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lista_item" ADD CONSTRAINT "lista_item_lista_id_lista_id_fk" FOREIGN KEY ("lista_id") REFERENCES "public"."lista"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lista_item" ADD CONSTRAINT "lista_item_obra_id_obra_id_fk" FOREIGN KEY ("obra_id") REFERENCES "public"."obra"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lista_item" ADD CONSTRAINT "lista_item_agregado_por_usuario_id_fk" FOREIGN KEY ("agregado_por") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lista_propietario_idx" ON "lista" USING btree ("propietario_id");