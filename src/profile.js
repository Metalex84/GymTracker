export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_AVATAR_LENGTH = 100000;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function validBirthDate(value) {
  if (!value) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    && value >= '1900-01-01' && value <= today();
}

export function normalizeProfile(raw) {
  return {
    name: typeof raw?.name === 'string' ? raw.name.trim().slice(0, 80) : '',
    birthDate: validBirthDate(raw?.birthDate) ? (raw?.birthDate || '') : '',
    photo: typeof raw?.photo === 'string' && raw.photo.length <= MAX_AVATAR_LENGTH
      && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(raw.photo) ? raw.photo : '',
  };
}

export async function preparePhoto(file) {
  if (!PHOTO_TYPES.includes(file.type)) throw new Error('Elige una imagen JPG, PNG o WebP.');
  if (!file.size || file.size > MAX_PHOTO_BYTES) throw new Error('La foto debe ocupar como máximo 5 MB y no estar vacía.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('No se pudo abrir la imagen. Prueba con otra foto.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Este navegador no permite procesar la foto.');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (!side) throw new Error('La imagen no es válida.');
    context.fillStyle = '#242424';
    context.fillRect(0, 0, 256, 256);
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
    const photo = canvas.toDataURL('image/jpeg', 0.8);
    if (!normalizeProfile({ photo }).photo) throw new Error('No se pudo reducir la foto. Prueba con otra imagen.');
    return photo;
  } finally {
    URL.revokeObjectURL(url);
  }
}
