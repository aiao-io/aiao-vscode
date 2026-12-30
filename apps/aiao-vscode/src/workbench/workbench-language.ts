/** VS Code 内置语言按扩展名的归属：文件图标与编辑器语法共用这一张表。 */
const LANGUAGE_BY_EXTENSION: Readonly<Record<string, string>> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescriptreact',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascriptreact',
  json: 'json',
  jsonc: 'jsonc',
  jsonl: 'jsonl',
  md: 'markdown',
  markdown: 'markdown',
  css: 'css',
  scss: 'scss',
  sass: 'sass',
  less: 'less',
  html: 'html',
  htm: 'html',
  xml: 'xml',
  svg: 'xml',
  vue: 'vue',
  yml: 'yaml',
  yaml: 'yaml',
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  ps1: 'powershell',
  py: 'python',
  rb: 'ruby',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  php: 'php',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  swift: 'swift',
  lua: 'lua',
  sql: 'sql',
  tex: 'latex',
  dart: 'dart',
  toml: 'toml',
  ini: 'ini',
  properties: 'properties',
  conf: 'properties',
  cfg: 'properties',
  gitignore: 'ignore',
  npmignore: 'ignore',
  dockerignore: 'ignore',
  eslintignore: 'ignore',
  prettierignore: 'ignore'
};

/** 靠整个文件名确定语言的少数文件。 */
const LANGUAGE_BY_FILE_NAME: Readonly<Record<string, string>> = {
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  gnumakefile: 'makefile',
  '.env': 'dotenv'
};

/** 按文件路径取 VS Code 语言标识；整个文件名优先于扩展名，不认识的返回 undefined。 */
export function languageIdForFile(path: string): string | undefined {
  const name = (path.split('/').at(-1) ?? path).toLowerCase();
  const byName = LANGUAGE_BY_FILE_NAME[name];
  if (byName) return byName;
  if (name.startsWith('.env.')) return 'dotenv';
  const dot = name.lastIndexOf('.');
  return dot === -1 ? undefined : LANGUAGE_BY_EXTENSION[name.slice(dot + 1)];
}

/** 两种编辑器认得的语言名（按 CodeMirror 的叫法，Monaco 的不同处在 monaco-editor.ts 换算）与状态栏名称。 */
const EDITOR_LANGUAGES: Readonly<Record<string, readonly [name: string, label: string]>> = {
  typescript: ['typescript', 'TypeScript'],
  typescriptreact: ['tsx', 'TypeScript React'],
  javascript: ['javascript', 'JavaScript'],
  javascriptreact: ['jsx', 'JavaScript React'],
  vue: ['vue', 'Vue'],
  json: ['json', 'JSON'],
  jsonc: ['json', 'JSON with Comments'],
  markdown: ['markdown', 'Markdown'],
  css: ['css', 'CSS'],
  scss: ['scss', 'SCSS'],
  sass: ['sass', 'Sass'],
  less: ['less', 'Less'],
  html: ['html', 'HTML'],
  xml: ['xml', 'XML'],
  yaml: ['yaml', 'YAML'],
  toml: ['toml', 'TOML'],
  ini: ['ini', 'Ini'],
  properties: ['ini', 'Properties'],
  dotenv: ['ini', 'Dotenv'],
  shellscript: ['shell', 'Shell Script'],
  powershell: ['powershell', 'PowerShell'],
  python: ['python', 'Python'],
  ruby: ['ruby', 'Ruby'],
  go: ['go', 'Go'],
  rust: ['rust', 'Rust'],
  java: ['java', 'Java'],
  kotlin: ['kotlin', 'Kotlin'],
  php: ['php', 'PHP'],
  c: ['c', 'C'],
  cpp: ['cpp', 'C++'],
  csharp: ['csharp', 'C#'],
  swift: ['swift', 'Swift'],
  lua: ['lua', 'Lua'],
  sql: ['sql', 'SQL'],
  latex: ['latex', 'LaTeX'],
  dart: ['dart', 'Dart'],
  dockerfile: ['dockerfile', 'Dockerfile']
};

/** 编辑器按哪种语言高亮，以及状态栏显示的名称；没有对应语法的一律是纯文本，照样能编辑。 */
export function editorLanguageForFile(path: string): { readonly name: string; readonly label: string } {
  const [name, label] = EDITOR_LANGUAGES[languageIdForFile(path) ?? ''] ?? ['plaintext', '纯文本'];
  return { name, label };
}
