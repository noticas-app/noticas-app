// Lo que se está escribiendo y aún no se guarda, en este dispositivo. Todas las
// claves empiezan por «noticas:» y se borran al cerrar sesión por cualquier vía.
const PREFIX = "noticas:";

export function readDraft<T>(key: string, isValid: (value: unknown) => value is T): T | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return isValid(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

export function removeDraft(key: string) {
  try { localStorage.removeItem(key); } catch {}
}

export function clearDrafts() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
  } catch {}
}
