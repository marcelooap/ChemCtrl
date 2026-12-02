/**
 * Reduz fotos de câmera/galeria antes do upload no Storage.
 * Evita timeouts (ex.: Supabase 544 DatabaseTimeout) em arquivos muito grandes.
 */

const MAX_DIMENSION = 1920;
const JPEG_QUALITY = 0.82;
/** Só reencoda se passar deste tamanho (fotos pequenas seguem como estão). */
const COMPRESS_IF_LARGER_THAN_BYTES = 400 * 1024;

function loadImageElement(objectUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('decode_failed'));
    img.src = objectUrl;
  });
}

function canvasToJpegBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('blob_failed'))),
      'image/jpeg',
      quality
    );
  });
}

/**
 * @param {File|Blob} file
 * @returns {Promise<File|Blob>}
 */
export async function compressImageForUpload(file) {
  if (!file || typeof file.size !== 'number') return file;

  const mime = (file.type || '').toLowerCase();
  if (!mime.startsWith('image/')) return file;
  if (mime === 'image/gif' || mime === 'image/svg+xml') return file;
  if (file.size <= COMPRESS_IF_LARGER_THAN_BYTES) return file;

  let objectUrl;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await loadImageElement(objectUrl);

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, width, height);
    const blob = await canvasToJpegBlob(canvas, JPEG_QUALITY);

    if (!blob || blob.size >= file.size) return file;

    const baseName = file.name && file.name.includes('.')
      ? file.name.replace(/\.[^.]+$/, '')
      : 'foto';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
  } catch {
    return file;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}