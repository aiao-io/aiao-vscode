/** 一个文件原来的 BOM 与换行方式。 */
export interface EditorTextFormat {
  readonly bom: string;
  readonly eol: '\n' | '\r\n' | '\r';
}

const count = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0;

/**
 * 读出文件的 BOM 与换行方式；混用时取较多的一种，没有换行时沿用 `previous`（清空文件再输入仍是原来的换行）。
 */
export function editorTextFormat(text: string, previous?: EditorTextFormat): EditorTextFormat {
  const windows = count(text, /\r\n/g);
  const mac = count(text, /\r/g) - windows;
  const unix = count(text, /\n/g) - windows;
  const most = Math.max(windows, mac, unix);
  return {
    // 拼接出来的文件开头可能不止一个 BOM，全部留在编辑器外面。
    bom: /^\uFEFF*/.exec(text)![0],
    eol:
      most === 0 ? (previous?.eol ?? '\n')
      : unix === most ? '\n'
      : windows === most ? '\r\n'
      : '\r'
  };
}

/** 只统一换行。编辑器交回的文本用它：正文开头可能就是一个 BOM，去掉的话编辑器会被整篇重设，丢掉撤销记录。 */
export const toLineFeeds = (text: string): string => text.replace(/\r\n?/g, '\n');

/** 交给编辑器的文本：不带 BOM，换行一律是 LF。两种编辑器各自改写 BOM 与换行，不能把原文直接交给它们。 */
export function toEditorText(text: string): string {
  return toLineFeeds(text.replace(/^\uFEFF+/, ''));
}

/** 编辑后的文本换回文件原来的 BOM 与换行，改一行不会变成改了整个文件。 */
export function fromEditorText(text: string, { bom, eol }: EditorTextFormat): string {
  return bom + (eol === '\n' ? text : text.replace(/\n/g, eol));
}

/** 约定用制表符缩进的语言；Makefile 的命令行用空格会直接报错。 */
const TAB_LANGUAGES = new Set(['go', 'makefile']);

/** 新输入的缩进跟着文件走：已有制表符缩进的继续用制表符，看不出来时按语言的惯例，其余用偏好里的空格数。 */
export function editorIndentUnit(text: string, languageId: string | undefined, preference: string): string {
  const tabs = count(text, /^\t/gm);
  const spaces = count(text, /^ {2}/gm);
  if (tabs !== spaces) return tabs > spaces ? '\t' : preference;
  return languageId && TAB_LANGUAGES.has(languageId) ? '\t' : preference;
}
