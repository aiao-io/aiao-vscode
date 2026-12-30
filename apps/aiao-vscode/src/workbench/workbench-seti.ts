import { languageIdForFile } from './workbench-language.js';
import {
  SETI_DEFAULT_ICON,
  SETI_EXTENSIONS,
  SETI_FILE_NAMES,
  SETI_ICONS,
  SETI_LANGUAGES
} from './workbench-seti-theme.js';

/** 文件图标：Seti 字体字形与颜色（对齐 VS Code 默认的 Seti 图标主题）。 */
export interface SetiIcon {
  readonly id: string;
  readonly glyph: string;
  readonly color: string;
}

/** 扩展名候选，最长优先：a.test.ts → test.ts、ts；.npmrc → npmrc。 */
function extensionCandidates(name: string): string[] {
  const parts = name.split('.');
  return parts.slice(1).map((_, index) => parts.slice(index + 1).join('.'));
}

function resolveIconId(name: string): string {
  const byName = SETI_FILE_NAMES[name];
  if (byName) return byName;
  const extension = extensionCandidates(name).find(candidate => SETI_EXTENSIONS[candidate]);
  if (extension) return SETI_EXTENSIONS[extension];
  const language = languageIdForFile(name);
  return (language && SETI_LANGUAGES[language]) || SETI_DEFAULT_ICON;
}

/** 按文件路径解析 Seti 图标：整个文件名 → 扩展名（长者优先）→ 语言 → 默认图标。 */
export function setiIconForFile(path: string): SetiIcon {
  const id = resolveIconId((path.split('/').at(-1) ?? path).toLowerCase());
  const [code, color] = SETI_ICONS[id];
  return { id, glyph: String.fromCodePoint(Number.parseInt(code, 16)), color };
}

/** 创建文件图标元素：装饰性字体字形，可访问名称由文件名承担。 */
export function createSetiIcon(path: string): HTMLSpanElement {
  const { id, glyph, color } = setiIconForFile(path);
  const icon = document.createElement('span');
  icon.className = 'wb-seti';
  icon.setAttribute('aria-hidden', 'true');
  icon.dataset['seti'] = id;
  icon.textContent = glyph;
  if (color) icon.style.color = color;
  return icon;
}
