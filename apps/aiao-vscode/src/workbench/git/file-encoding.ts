/**
 * 把字节解码为编辑器文本：严格的 UTF-8 且不含 NUL 就是文本，不看扩展名（与 {@link gitFileVersion} 同一标准）。
 * 其余字节保持原样，保存时不会被改坏。BOM 与换行留在文本里。
 */
export function decodeFileBytes(bytes: Uint8Array): string | Uint8Array<ArrayBuffer> {
  if (bytes.includes(0)) return new Uint8Array(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return new Uint8Array(bytes);
  }
}

/** 编辑器文本（或二进制字节）的统一 UTF-8 编码。 */
export function encodeFileBytes(value: string | Uint8Array): Uint8Array {
  return typeof value === 'string' ? new TextEncoder().encode(value) : value;
}
