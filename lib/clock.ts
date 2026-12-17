/**
 * La hora del servidor vista desde el navegador. El reloj del teléfono puede
 * estar adelantado o atrasado: la diferencia se mide con cada hora nueva que
 * manda el servidor. Una hora más vieja (una pantalla guardada, al volver
 * atrás) no cuenta. La demora de la red solo puede atrasar este reloj, nunca
 * adelantarlo. Solo para efectos: en el primer pintado se usa la hora recibida.
 */
let latest = 0;
let offset = 0;

export function syncServerClock(serverNow: number) {
  if (serverNow <= latest) return;
  latest = serverNow;
  offset = serverNow - Date.now();
}

export function serverTime() {
  return Date.now() + offset;
}
