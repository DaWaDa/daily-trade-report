import AsyncStorage from '@react-native-async-storage/async-storage';

export function getItem(key: string): Promise<string | null> {
  return AsyncStorage.getItem(key);
}

export function setItem(key: string, value: string): Promise<void> {
  return AsyncStorage.setItem(key, value);
}

export function removeItem(key: string): Promise<void> {
  return AsyncStorage.removeItem(key);
}
