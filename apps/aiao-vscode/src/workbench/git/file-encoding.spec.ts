import { describe, expect, it } from 'vitest';
import { decodeFileBytes, encodeFileBytes } from './file-encoding.js';

const encode = (text: string) => new TextEncoder().encode(text);

describe('文件字节与编辑器文本', () => {
  it.each([
    ['脚本', '#!/bin/sh\necho 你好\n'],
    ['空文件', ''],
    ['BOM 与 CRLF', '\uFEFFecho off\r\nrem 结束\r\n'],
    ['混用换行、末尾没有换行', 'a\r\nb\nc\rd'],
    ['替换字符本身', '\uFFFD'],
    ['补充平面字符', '𠮷👩‍💻']
  ])('严格的 UTF-8 是文本，来回转换字节不变：%s', (_, text) => {
    const bytes = encode(text);
    expect(decodeFileBytes(bytes)).toBe(text);
    expect(encodeFileBytes(decodeFileBytes(bytes))).toEqual(bytes);
  });

  it.each([
    ['GBK 编码的中文', [0xc4, 0xe3, 0xba, 0xc3]],
    ['Latin-1', [0x63, 0x61, 0x66, 0xe9]],
    ['UTF-16', [0xff, 0xfe, 0x41, 0x00]],
    ['夹着 NUL 的 ASCII', [0x41, 0x00, 0x42]],
    ['截断的 UTF-8', [0xe4, 0xbd]],
    ['PNG 文件头', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]]
  ])('其余内容留下原字节，不当成文本：%s', (_, values) => {
    const bytes = Uint8Array.from(values);
    const decoded = decodeFileBytes(bytes);
    expect(decoded).toEqual(bytes);
    expect(decoded).not.toBe(bytes);
    expect(encodeFileBytes(decoded)).toEqual(bytes);
  });
});
