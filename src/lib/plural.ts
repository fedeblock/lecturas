/**
 * «1 marca» / «3 marcas», en un solo lugar.
 *
 * La regla estaba escrita a mano en tres sitios —`AccionesLector`, y dos veces
 * en la ficha de obra— con el mismo comentario copiado («nunca "marca(s)"»).
 * Tres copias de una regla de idioma se separan a la primera que alguien
 * cambie el texto o agregue un cuarto contador.
 *
 * Sigue sin haber `Intl.PluralRules`: el español solo distingue uno de todo lo
 * demás, y el cero lleva plural («0 marcas»). Una condición basta.
 */
export function plural(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}
