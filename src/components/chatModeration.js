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

const startsWith = (prefix) => (header) => header.startsWith(prefix);
const riff = (type) => (header) => header.startsWith('RIFF') && header.slice(8, 12) === type;
const mediaBox = (header) => header.slice(4, 8) === 'ftyp';
const ebml = (type) => (header) => header.startsWith('\x1a\x45\xdf\xa3') && header.includes(type);
const compoundDocument = startsWith('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1');
const zipDocument = (marker) => (header) => header.startsWith('PK\x03\x04') && header.includes(marker);
const textDocument = (header) => !/[\x00-\x08\x0b\x0c\x0e-\x1a\x1c-\x1f]/.test(header);

const attachmentFormats = [
  ['jpg jpeg jfif', 'image/jpeg', startsWith('\xff\xd8\xff')],
  ['png', 'image/png', startsWith('\x89PNG\r\n\x1a\n')],
  ['webp', 'image/webp', riff('WEBP')],
  ['gif', 'image/gif', (header) => /^GIF8[79]a/.test(header)],
  ['bmp', 'image/bmp', startsWith('BM')],
  ['tif tiff', 'image/tiff', (header) => /^(II[\x2a\x2b]\x00|MM\x00[\x2a\x2b])/.test(header)],
  ['ico', 'image/x-icon', startsWith('\x00\x00\x01\x00')],
  ['avif', 'image/avif', (header) => mediaBox(header) && /avif|avis/.test(header)],
  ['heic', 'image/heic', (header) => mediaBox(header) && /heic|heix|hevc|hevx|mif1|msf1/.test(header)],
  ['heif', 'image/heif', mediaBox],
  ['mp3', 'audio/mpeg', (header) => header.startsWith('ID3') || /^\xff[\xe2\xe3\xf2\xf3\xfa\xfb]/.test(header)],
  ['wav', 'audio/wav', riff('WAVE')],
  ['flac', 'audio/flac', startsWith('fLaC')],
  ['ogg oga opus', 'audio/ogg', startsWith('OggS')],
  ['m4a', 'audio/mp4', mediaBox],
  ['aac', 'audio/aac', (header) => /^\xff[\xf0\xf1\xf8\xf9]/.test(header) || header.startsWith('ADIF')],
  ['aif aiff aifc', 'audio/aiff', (header) => header.startsWith('FORM') && /^AIF[FC]$/.test(header.slice(8, 12))],
  ['amr', 'audio/amr', startsWith('#!AMR')],
  ['mp4 m4v', 'video/mp4', mediaBox],
  ['mov', 'video/quicktime', (header) => /^(ftyp|moov|mdat|wide|free)$/.test(header.slice(4, 8))],
  ['webm', 'video/webm', ebml('\x42\x82\x84webm')],
  ['mkv', 'video/x-matroska', ebml('\x42\x82\x88matroska')],
  ['avi', 'video/x-msvideo', riff('AVI ')],
  ['mpeg mpg', 'video/mpeg', (header) => /^\x00\x00\x01[\xba\xb3]/.test(header)],
  ['3gp', 'video/3gpp', mediaBox],
  ['3g2', 'video/3gpp2', mediaBox],
  ['ogv', 'video/ogg', startsWith('OggS')],
  ['flv', 'video/x-flv', startsWith('FLV\x01')],
  ['wmv', 'video/x-ms-wmv', startsWith('\x30\x26\xb2\x75\x8e\x66\xcf\x11')],
  ['wma', 'audio/x-ms-wma', startsWith('\x30\x26\xb2\x75\x8e\x66\xcf\x11')],
  ['pdf', 'application/pdf', startsWith('%PDF-')],
  ['doc', 'application/msword', compoundDocument],
  ['xls', 'application/vnd.ms-excel', compoundDocument],
  ['ppt', 'application/vnd.ms-powerpoint', compoundDocument],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', zipDocument('word/document.xml')],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zipDocument('xl/workbook.xml')],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', zipDocument('ppt/presentation.xml')],
  ['odt', 'application/vnd.oasis.opendocument.text', zipDocument('mimetypeapplication/vnd.oasis.opendocument.text')],
  ['ods', 'application/vnd.oasis.opendocument.spreadsheet', zipDocument('mimetypeapplication/vnd.oasis.opendocument.spreadsheet')],
  ['odp', 'application/vnd.oasis.opendocument.presentation', zipDocument('mimetypeapplication/vnd.oasis.opendocument.presentation')],
  ['rtf', 'application/rtf', startsWith('{\\rtf')],
  ['txt md log', 'text/plain', textDocument],
  ['csv', 'text/csv', textDocument],
  ['tsv', 'text/tab-separated-values', textDocument],
];

const formatsByExtension = new Map(
  attachmentFormats.flatMap(([extensions, mime, matches]) =>
    extensions.split(' ').map((extension) => [extension, { mime, matches }])
  )
);

export const chatAttachmentAccept = [...formatsByExtension.keys()].map((extension) => '.' + extension).join(',');

export async function validateChatAttachment(file) {
  if (!file.size || file.size > chatAttachmentMaxBytes) {
    return { error: 'El archivo debe tener contenido y pesar como máximo 5 MB.' };
  }
  if (file.name.length > 180 || hasRestrictedChatContent(file.name)) {
    return { error: 'Acorta el nombre del archivo y elimina cualquier dato de contacto.' };
  }

  const extension = file.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
  const format = formatsByExtension.get(extension);
  if (!format) {
    return { error: 'Selecciona un formato de imagen, audio, video o documento admitido.' };
  }

  const headerBytes = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  const header = String.fromCharCode(...headerBytes);
  let content = header;
  if (header.startsWith('PK\x03\x04')) {
    content = new TextDecoder('latin1').decode(await file.arrayBuffer());
  } else if (format.mime.startsWith('text/')) {
    const encoding = header.startsWith('\xff\xfe') ? 'utf-16le' :
      header.startsWith('\xfe\xff') ? 'utf-16be' : 'utf-8';
    content = new TextDecoder(encoding).decode(await file.arrayBuffer());
  }
  if (!format.matches(content)) {
    return { error: 'El contenido del archivo no coincide con su formato.' };
  }

  return { extension, mime: format.mime };
}
