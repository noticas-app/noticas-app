// Servicios de push reales (Chrome, Firefox, Safari y Windows). El servidor
// envía peticiones a esta dirección: aceptar cualquiera permitiría usarlo para
// llamar a donde sea. La misma regla está en la base de datos
// (push_subscriptions_known_service).
const KNOWN_SERVICE =
  /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)\/[!-~]*$/;

export function isPushEndpoint(value: string) {
  return value.length <= 1000 && KNOWN_SERVICE.test(value);
}
