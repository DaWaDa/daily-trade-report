/**
 * Web storage. The native AsyncStorage module is null in the browser and throws
 * "Native module is null, cannot access legacy storage", so web uses localStorage.
 */
const memory = new Map<string, string>();

function browserStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export async function getItem(key: string): Promise<string | null> {
  const storage = browserStorage();
  if (!storage) return memory.get(key) ?? null;
  try {
    return storage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

export async function setItem(key: string, value: string): Promise<void> {
  memory.set(key, value);
  const storage = browserStorage();
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // Private mode and full storage still leave the in-memory copy for this session.
  }
}

export async function removeItem(key: string): Promise<void> {
  memory.delete(key);
  const storage = browserStorage();
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore quota and privacy-mode failures.
  }
}
