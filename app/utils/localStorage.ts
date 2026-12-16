import type { TranslationSettings, FinishedImage } from '@/types';

const SETTINGS_KEY = 'manga-translator-settings';
const FINISHED_IMAGES_KEY = 'manga-translator-finished-images';

export const loadSettings = (): Partial<TranslationSettings> => {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    return stored ? JSON.parse(stored) : {};
  } catch (error) {
    console.warn('Failed to load settings from localStorage:', error);
    return {};
  }
};

export const saveSettings = (settings: TranslationSettings): void => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn('Failed to save settings to localStorage:', error);
  }
};

export const loadFinishedImages = (): FinishedImage[] => {
  try {
    const stored = localStorage.getItem(FINISHED_IMAGES_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    // Only return items that have a valid string or Blob result
    return parsed.filter((item: any) => item && (item.result instanceof Blob || (typeof item.result === 'string' && item.result.length > 0)));
  } catch (error) {
    console.warn('Failed to load finished images from localStorage:', error);
    return [];
  }
};

export const saveFinishedImages = (images: FinishedImage[]): void => {
  try {
    // Blobs cannot be JSON.stringified directly into localStorage, filter them or keep in-memory
    const storable = (images || []).filter(img => img && typeof img.result === 'string');
    localStorage.setItem(FINISHED_IMAGES_KEY, JSON.stringify(storable.slice(-20)));
  } catch (error) {
    console.warn('Failed to save finished images to localStorage:', error);
  }
};

export const addFinishedImage = (image: FinishedImage): void => {
  try {
    // If it's a blob, we don't save to localStorage (session only), otherwise save
    if (typeof image.result === 'string') {
      const existing = loadFinishedImages();
      const updated = [image, ...existing];
      saveFinishedImages(updated);
    }
  } catch (error) {
    console.warn('Failed to add finished image to localStorage:', error);
  }
};
