CREATE TYPE "public"."estado_ejemplar" AS ENUM('disponible', 'prestado', 'ausente');--> statement-breakpoint
CREATE TYPE "public"."tipo_ejemplar" AS ENUM('fisico', 'digital');--> statement-breakpoint
CREATE TABLE "ejemplar" (
	"id" serial PRIMARY KEY NOT NULL,
	"edicion_id" integer NOT NULL,
	"propietario_id" integer NOT NULL,
	"tipo" "tipo_ejemplar" NOT NULL,
	"ubicacion_id" integer,
	"calibre_book_id" integer,
	"formatos" text,
	"estado" "estado_ejemplar" DEFAULT 'disponible' NOT NULL,
	"nota_ejemplar" text,
	"lote_id" integer,
	"creado" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ejemplar_fisico_ck" CHECK ("ejemplar"."tipo" <> 'fisico' or ("ejemplar"."calibre_book_id" is null)),
	CONSTRAINT "ejemplar_digital_ck" CHECK ("ejemplar"."tipo" <> 'digital' or ("ejemplar"."ubicacion_id" is null and "ejemplar"."calibre_book_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "prestamo" (
	"id" serial PRIMARY KEY NOT NULL,
	"ejemplar_id" integer NOT NULL,
	"a_usuario_id" integer,
	"a_texto" text,
	"desde" timestamp with time zone DEFAULT now() NOT NULL,
	"hasta" timestamp with time zone,
	"nota" text
);
--> statement-breakpoint
ALTER TABLE "ejemplar" ADD CONSTRAINT "ejemplar_edicion_id_edicion_id_fk" FOREIGN KEY ("edicion_id") REFERENCES "public"."edicion"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ejemplar" ADD CONSTRAINT "ejemplar_propietario_id_usuario_id_fk" FOREIGN KEY ("propietario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ejemplar" ADD CONSTRAINT "ejemplar_ubicacion_id_ubicacion_id_fk" FOREIGN KEY ("ubicacion_id") REFERENCES "public"."ubicacion"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ejemplar" ADD CONSTRAINT "ejemplar_lote_id_lote_import_id_fk" FOREIGN KEY ("lote_id") REFERENCES "public"."lote_import"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prestamo" ADD CONSTRAINT "prestamo_ejemplar_id_ejemplar_id_fk" FOREIGN KEY ("ejemplar_id") REFERENCES "public"."ejemplar"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prestamo" ADD CONSTRAINT "prestamo_a_usuario_id_usuario_id_fk" FOREIGN KEY ("a_usuario_id") REFERENCES "public"."usuario"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ejemplar_calibre_uq" ON "ejemplar" USING btree ("calibre_book_id");--> statement-breakpoint
CREATE INDEX "ejemplar_edicion_idx" ON "ejemplar" USING btree ("edicion_id");--> statement-breakpoint
CREATE INDEX "ejemplar_ubicacion_idx" ON "ejemplar" USING btree ("ubicacion_id");--> statement-breakpoint
CREATE INDEX "ejemplar_lote_idx" ON "ejemplar" USING btree ("lote_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prestamo_abierto_uq" ON "prestamo" USING btree ("ejemplar_id") WHERE "prestamo"."hasta" is null;--> statement-breakpoint
CREATE INDEX "prestamo_ejemplar_idx" ON "prestamo" USING btree ("ejemplar_id");