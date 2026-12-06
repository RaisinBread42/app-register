import {createHash} from 'node:crypto';

/** SHA-256 of a string or of bytes (an uploaded file, [95]), as 64 lowercase hex characters. */
export function sha256Hex(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}
