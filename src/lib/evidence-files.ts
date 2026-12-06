import {
  BYTES_PER_MB,
  EVIDENCE_CONTENT_TYPE,
  EVIDENCE_FILE_EXTENSION,
  EVIDENCE_FILE_EXTENSIONS,
  EVIDENCE_FILE_MAX_BYTES,
  EVIDENCE_FILE_NAME_MAX_LENGTH,
  type EvidenceFileExtension,
} from '@/lib/constants';
import {ValidationError} from '@/lib/services/errors';

/**
 * [95] S03: an uploaded evidence file is untrusted. Its name is cut to its last part and cleaned (no path, no control
 * characters, nothing a header or a disk could read as more), its extension must be one of the accepted types, its
 * bytes must start the way that type does, and it must fit the size cap. Nothing in it is ever run or shown inline.
 */

export type CheckedFile = {fileName: string; contentType: string; bytes: Uint8Array};

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
/** Anything but letters, digits, dot, dash, underscore and space becomes an underscore. */
const UNSAFE_NAME_CHARACTERS = /[^A-Za-z0-9._ -]+/g;
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
/** DOCX and XLSX are ZIP archives. */
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const NUL = 0;

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((byte, index) => bytes[index] === byte);

/** Text files: UTF-8 with no NUL byte, so nothing binary passes as text. */
function isText(bytes: Uint8Array): boolean {
  if (bytes.includes(NUL)) {
    return false;
  }
  try {
    new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

const MATCHES: Record<EvidenceFileExtension, (bytes: Uint8Array) => boolean> = {
  [EVIDENCE_FILE_EXTENSION.pdf]: (bytes) => startsWith(bytes, PDF),
  [EVIDENCE_FILE_EXTENSION.png]: (bytes) => startsWith(bytes, PNG),
  [EVIDENCE_FILE_EXTENSION.jpg]: (bytes) => startsWith(bytes, JPEG),
  [EVIDENCE_FILE_EXTENSION.jpeg]: (bytes) => startsWith(bytes, JPEG),
  [EVIDENCE_FILE_EXTENSION.docx]: (bytes) => startsWith(bytes, ZIP),
  [EVIDENCE_FILE_EXTENSION.xlsx]: (bytes) => startsWith(bytes, ZIP),
  [EVIDENCE_FILE_EXTENSION.csv]: isText,
  [EVIDENCE_FILE_EXTENSION.txt]: isText,
};

/** The file name to keep: its last path part, cleaned, with an accepted extension. `../../etc/passwd` is refused. */
export function cleanFileName(value: unknown): {fileName: string; extension: EvidenceFileExtension} {
  if (typeof value !== 'string') {
    throw new ValidationError('The file needs a name');
  }
  const lastPart = value.split(/[\\/]/).at(-1) ?? '';
  const cleaned = lastPart
    .normalize('NFKC')
    .replace(UNSAFE_NAME_CHARACTERS, '_')
    .replace(/^[.\s_-]+/, '')
    .trim();
  const dot = cleaned.lastIndexOf('.');
  const extension = EVIDENCE_FILE_EXTENSIONS.find((allowed) => allowed === cleaned.slice(dot + 1).toLowerCase());
  if (dot <= 0 || !extension) {
    throw new ValidationError(`The file must be one of: ${EVIDENCE_FILE_EXTENSIONS.join(', ')}`);
  }
  const stem = cleaned.slice(0, dot).slice(0, EVIDENCE_FILE_NAME_MAX_LENGTH - extension.length - 1);
  return {fileName: `${stem}.${extension}`, extension};
}

/** The file's bytes from base64 text: anything that is not strict base64, empty, or over the cap is refused. */
function decode(value: unknown): Uint8Array {
  const text = typeof value === 'string' ? value.replace(/\s/g, '') : null;
  if (!text || text.length % 4 !== 0 || !BASE64.test(text)) {
    throw new ValidationError('The file must be sent as base64 (contentBase64)');
  }
  const bytes = new Uint8Array(Buffer.from(text, 'base64'));
  if (bytes.length === 0) {
    throw new ValidationError('The file is empty');
  }
  if (bytes.length > EVIDENCE_FILE_MAX_BYTES) {
    throw new ValidationError(`The file is larger than ${EVIDENCE_FILE_MAX_BYTES / BYTES_PER_MB} MB`);
  }
  return bytes;
}

/** S03: the name, type and bytes of an uploaded file, checked; the type kept is the one its extension and bytes agree on. */
export function checkEvidenceFile(input: {name?: unknown; contentBase64?: unknown}): CheckedFile {
  const {fileName, extension} = cleanFileName(input.name);
  const bytes = decode(input.contentBase64);
  if (!MATCHES[extension](bytes)) {
    throw new ValidationError(`The file's content is not a ${extension.toUpperCase()} file`);
  }
  return {fileName, contentType: EVIDENCE_CONTENT_TYPE[extension], bytes};
}
