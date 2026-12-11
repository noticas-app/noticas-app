// Genera las claves VAPID para Web Push. Uso: node scripts/generate-vapid.mjs
import { generateVAPIDKeys } from "web-push";
const { publicKey, privateKey } = generateVAPIDKeys();
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}`);
