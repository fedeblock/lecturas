CREATE TABLE "calibre_espejo" (
	"calibre_book_id" integer PRIMARY KEY NOT NULL,
	"huella" text NOT NULL,
	"visto" timestamp with time zone DEFAULT now() NOT NULL
);
