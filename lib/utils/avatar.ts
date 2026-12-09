export const MAX_AVATAR_BYTES = 3 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export function validateAvatarFile(file: File): string | null {
  if (!file.type.startsWith("image/") || (file.type && !ALLOWED_IMAGE_TYPES.has(file.type))) {
    return "Please choose a JPEG, PNG, WebP, or GIF image.";
  }
  if (file.size > MAX_AVATAR_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return `Profile picture is ${sizeMb} MB, but the maximum size is 3 MB.`;
  }
  return null;
}
