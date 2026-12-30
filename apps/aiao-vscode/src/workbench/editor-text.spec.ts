import { describe, expect, it } from 'vitest';
import { editorIndentUnit, editorTextFormat, fromEditorText, toEditorText } from './editor-text.js';

describe('编辑器文本与文件原文', () => {
  it.each([
    'one\ntwo\n',
    'one\r\ntwo\r\n',
    'one\rtwo\r',
    '\uFEFFone\r\ntwo',
    '\uFEFF\uFEFFone',
    '\uFEFF',
    '',
    'single'
  ])('换行一致的文件原样往返：%j', text => {
    const edited = toEditorText(text);
    expect(edited).not.toMatch(/[\r\uFEFF]/);
    expect(fromEditorText(edited, editorTextFormat(text))).toBe(text);
  });

  it('混用换行时按较多的一种保存', () => {
    expect(editorTextFormat('a\r\nb\r\nc\n').eol).toBe('\r\n');
    expect(editorTextFormat('a\r\nb\nc\n').eol).toBe('\n');
    expect(editorTextFormat('a\rb\rc\r\n').eol).toBe('\r');
    expect(editorTextFormat('a\r\nb\n').eol).toBe('\n');
  });

  it('没有换行时沿用原来的换行，单独打开时用 LF', () => {
    expect(editorTextFormat('', editorTextFormat('a\r\nb')).eol).toBe('\r\n');
    expect(editorTextFormat('').eol).toBe('\n');
  });
});

describe('新输入的缩进', () => {
  it.each([
    ['已有制表符缩进', 'a:\n\tb\n\tc\n', undefined, '\t'],
    ['已有空格缩进', 'func main() {\n    run()\n}\n', 'go', '    '],
    ['制表符居多', '\ta\n\tb\n  c\n', 'python', '\t'],
    ['Go 新文件', 'package main\n', 'go', '\t'],
    ['Makefile 新文件', '', 'makefile', '\t'],
    ['其他新文件', '', 'python', '    ']
  ])('%s', (_, text, language, expected) => {
    expect(editorIndentUnit(text, language, '    ')).toBe(expected);
  });
});
