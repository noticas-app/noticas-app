// Crea las dos cuentas invitadas y su espacio compartido.
// Uso: node --env-file=.env.local scripts/setup-space.mjs ivan@correo.com "Iván" laura@correo.com "Laura"
// Requiere NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY. Ejecutar UNA vez, desde tu computador.
import { createClient } from "@supabase/supabase-js";

const [emailA, nameA, emailB, nameB] = process.argv.slice(2);
if (!emailA || !nameA || !emailB || !nameB) {
  console.error('Uso: node --env-file=.env.local scripts/setup-space.mjs correoA "NombreA" correoB "NombreB"');
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY"); process.exit(1); }
const admin = createClient(url, key, { auth: { persistSession: false } });

async function ensureUser(email, displayName) {
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { display_name: displayName } });
  if (!error) return data.user.id;
  // Si ya existe, lo buscamos.
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const found = list?.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (!found) throw error;
  return found.id;
}

const a = await ensureUser(emailA, nameA);
const b = await ensureUser(emailB, nameB);
// Una persona puede estar en varios espacios: se evita duplicar el de esta pareja.
const { data: memberships, error: e0 } = await admin.from("space_members").select("space_id, user_id").in("user_id", [a, b]);
if (e0) throw e0;
const shared = memberships.find((m) => m.user_id === a && memberships.some((o) => o.user_id === b && o.space_id === m.space_id));
if (shared) { console.log("Esas dos cuentas ya comparten un espacio:", shared.space_id); process.exit(0); }
const { data: space, error: e1 } = await admin.from("spaces").insert({ created_by: a, name: "Nuestro rinconcito" }).select("id").single();
if (e1) throw e1;
const { error: e2 } = await admin.from("space_members").insert([{ space_id: space.id, user_id: a }, { space_id: space.id, user_id: b }]);
if (e2) throw e2;
console.log("Listo. Espacio creado:", space.id);
