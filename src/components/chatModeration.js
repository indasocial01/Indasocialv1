// Edit these patterns to change what the chat blocks before sending.
const restrictedContent = [
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/u,
  /@[\p{L}\p{N}_]+/u,
  /(?:^|[^\p{L}\p{N}])\+?[0-9](?:[\s().-]*[0-9]){9,14}(?![\p{L}\p{N}])/u,
  /(?:^|[^\p{L}\p{N}_-])(?:(?:whatsapp\.com|wa\.me|instagram\.com|instagr\.am|ig\.me)\.?(?![\p{L}\p{N}_.-])|(?:whatsapp|instagram):\/\/)/u,
];

export function hasRestrictedChatContent(message) {
  const normalizedMessage = message.normalize('NFKC').toLowerCase();
  return restrictedContent.some((pattern) => pattern.test(normalizedMessage));
}

export const chatAttachmentBucket = 'chat-attachments';
const chatAttachmentMaxBytes = 5 * 1024 * 1024;
const attachmentExtensions = {
  'application/pdf': /\.pdf$/i,
  'image/jpeg': /\.jpe?g$/i,
  'image/png': /\.png$/i,
  'image/webp': /\.webp$/i,
};

export const chatAttachmentAccept = Object.keys(attachmentExtensions).join(',');

export async function validateChatAttachment(file) {
  if (!attachmentExtensions[file.type]?.test(file.name)) {
    return 'Adjunta un archivo PDF, JPG, PNG o WebP.';
  }
  if (!file.size || file.size > chatAttachmentMaxBytes) {
    return 'El archivo debe tener contenido y pesar como máximo 5 MB.';
  }
  if (file.name.length > 180 || hasRestrictedChatContent(file.name)) {
    return 'Acorta el nombre del archivo y elimina cualquier dato de contacto.';
  }

  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = String.fromCharCode(...bytes);
  const signatures = {
    'application/pdf': ascii.startsWith('%PDF-'),
    'image/jpeg': bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
    'image/png': ascii.startsWith('\x89PNG\r\n\x1a\n'),
    'image/webp': ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP',
  };
  return signatures[file.type] ? '' : 'El contenido del archivo no coincide con su formato.';
}
