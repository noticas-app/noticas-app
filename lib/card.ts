// «Nosotros»: qué lleva la ficha de cada persona. Las claves y las medidas son
// las mismas que exige la base (is_valid_card_fields, hoy en
// supabase/migrations/20261224000003_nosotros_campos.sql): si cambian aquí,
// cambian allá con una migración nueva.
export const CARD_SHORT_MAX = 80;
export const CARD_LONG_MAX = 300;
export const CARD_EXTRAS_MAX = 10;
export const CARD_EXTRA_LABEL_MAX = 40;
export const CARD_EXTRA_VALUE_MAX = 200;
export const CARD_BIRTHDAY_MIN = "1900-01-01";

export type CardField = { key: string; label: string; long?: boolean; date?: boolean };
export type CardGroup = { id: string; title: string; fields: CardField[] };

export const CARD_GROUPS: CardGroup[] = [
  { id: "sobre-mi", title: "Sobre mí", fields: [
    { key: "birthday", label: "Cumpleaños", date: true },
    { key: "nickname", label: "Apodo" },
    { key: "zodiac", label: "Signo" },
    { key: "birthplace", label: "Lugar de nacimiento" },
  ] },
  { id: "antojos", title: "Antojos", fields: [
    { key: "food", label: "Comida" },
    { key: "fruit", label: "Fruta" },
    { key: "juice", label: "Jugo" },
    { key: "drink", label: "Bebida" },
    { key: "dessert", label: "Postre" },
    { key: "ice_cream", label: "Helado" },
    { key: "candy", label: "Dulce" },
    { key: "restaurant", label: "Restaurante" },
    { key: "disliked_food", label: "Lo que no me gusta comer", long: true },
  ] },
  { id: "gustos", title: "Gustos", fields: [
    { key: "color", label: "Color" },
    { key: "flower", label: "Flor" },
    { key: "song", label: "Canción" },
    { key: "artist", label: "Artista" },
    { key: "movie", label: "Película" },
    { key: "series", label: "Serie" },
    { key: "book", label: "Libro" },
    { key: "animal", label: "Animal" },
    { key: "favorite_plan", label: "Plan favorito" },
  ] },
  { id: "regalos", title: "Para regalos", fields: [
    { key: "shirt_size", label: "Talla de camisa" },
    { key: "pants_size", label: "Talla de pantalón" },
    { key: "shoe_size", label: "Talla de zapatos" },
    { key: "ring_size", label: "Talla de anillo" },
    { key: "perfume", label: "Perfume" },
    { key: "wishlist", label: "Algo que quiero hace rato", long: true },
  ] },
  { id: "corazon", title: "Mi corazón", fields: [
    { key: "makes_me_happy", label: "Qué me hace feliz", long: true },
    { key: "bothers_me", label: "Qué me molesta", long: true },
    { key: "comfort_me", label: "Cómo consolarme", long: true },
    { key: "love_language", label: "Cómo me gusta que me demuestren amor", long: true },
  ] },
  { id: "miedos", title: "Miedos y límites", fields: [
    { key: "fears", label: "A qué le tengo miedo", long: true },
    { key: "dislikes", label: "Lo que no me gusta", long: true },
    { key: "makes_me_sad", label: "Qué me pone triste", long: true },
    { key: "stresses_me", label: "Qué me estresa", long: true },
    { key: "never_do", label: "Algo que nunca me hagas", long: true },
  ] },
  { id: "discutimos", title: "Cuando discutimos", fields: [
    { key: "when_angry", label: "Cómo me pongo cuando me enojo", long: true },
    { key: "need_when_angry", label: "Qué necesito en ese momento", long: true },
  ] },
  { id: "cuidarnos", title: "Para cuidarnos", fields: [
    { key: "allergies", label: "Alergias", long: true },
    { key: "calms_me", label: "Qué me calma", long: true },
  ] },
  { id: "historia", title: "Mi historia", fields: [
    { key: "important_people", label: "Las personas más importantes para mí", long: true },
    { key: "childhood_memory", label: "Un recuerdo bonito de mi infancia", long: true },
    { key: "proud_of", label: "Algo que me da orgullo", long: true },
  ] },
  { id: "dia-a-dia", title: "Día a día", fields: [
    { key: "sleep_schedule", label: "¿Madrugo o trasnocho?", long: true },
    { key: "wake_me", label: "Cómo me gusta que me despierten", long: true },
  ] },
  { id: "suenos", title: "Sueños", fields: [
    { key: "dream_trip", label: "Viaje soñado", long: true },
    { key: "goal", label: "Una meta", long: true },
    { key: "with_you", label: "Algo que quiero vivir contigo", long: true },
  ] },
  { id: "de-ti", title: "De ti", fields: [
    { key: "like_about_you", label: "Lo que más me gusta de ti", long: true },
    { key: "favorite_memory_with_you", label: "Mi recuerdo favorito contigo", long: true },
  ] },
];

/** «Lo tuyo»: el grupo de lo que cada quien se inventa. */
export const CARD_EXTRAS_GROUP = { id: "lo-tuyo", title: "Lo tuyo" } as const;

export const CARD_FIELDS = new Map(CARD_GROUPS.flatMap((g) => g.fields).map((f) => [f.key, f]));

export const cardFieldMax = (field: CardField) => (field.long ? CARD_LONG_MAX : CARD_SHORT_MAX);

type Extra = { label: string; value: string };

/**
 * Junta lo guardado con lo que la persona cambió entre lo que vio (`base`) y lo
 * que dejó (`next`). La misma regla que `merge_card_extras` en la base.
 */
export function mergeExtras(current: Extra[], base: Extra[], next: Extra[]): Extra[] {
  const has = (list: Extra[], item: Extra) => list.some((e) => e.label === item.label && e.value === item.value);
  return [
    // Fuera lo que ya quitaron en otro lado y aquí no se tocó.
    ...next.filter((e) => !(has(base, e) && !has(current, e))),
    // Lo que se agregó en otro lado desde que se abrió.
    ...current.filter((e) => !has(base, e) && !has(next, e)),
  ];
}
