// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { validateCollection, type DocumentText } from './knowledge'

// Binary envelope: versioned magic | salt | nonce | authenticated ciphertext.
// The KDF work factor is fixed by the format, never supplied by the file.
const utf8 = new TextEncoder()
const magic = utf8.encode('SENTRA-KB-1')
const header = magic.length + 16 + 12
export const MAX_ARCHIVE = 6 * 1024 * 1024

async function keyFor(secret: string, salt: Uint8Array<ArrayBuffer>) {
  if (!globalThis.crypto?.subtle) throw new Error('Encrypted files require HTTPS or localhost.')
  if (secret.trim().length < 12 || secret.length > 256) throw new Error('Use a passphrase of 12–256 characters.')
  const material = await crypto.subtle.importKey('raw', utf8.encode(secret), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, hash: 'SHA-256', iterations: 600000 },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function seal(docs: DocumentText[], secret: string) {
  if (!docs.length) throw new Error('Select at least one document.')
  const bytes = utf8.encode(JSON.stringify(validateCollection(docs)))
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await keyFor(secret, salt)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: magic }, key, bytes)
  return new Blob([magic, salt, iv, data], { type: 'application/octet-stream' })
}

export async function unseal(file: Blob, secret: string) {
  if (file.size < header + 16 || file.size > MAX_ARCHIVE) throw new Error('Invalid collection size.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!magic.every((byte, i) => bytes[i] === byte)) throw new Error('Unsupported collection format.')
  const key = await keyFor(secret, bytes.slice(magic.length, magic.length + 16))
  let clear
  try {
    clear = await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: bytes.slice(header - 12, header), additionalData: magic,
    }, key, bytes.slice(header))
  } catch {
    throw new Error('Cannot open collection. Check the passphrase and file.')
  }
  return validateCollection(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(clear)))
}
