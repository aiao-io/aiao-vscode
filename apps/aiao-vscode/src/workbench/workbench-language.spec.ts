import { findLanguageByName } from '@aiao/code-editor';
import { describe, expect, it } from 'vitest';
import { editorLanguageForFile, languageIdForFile } from './workbench-language.js';

describe('按文件路径选择语言', () => {
  it.each([
    ['app/main.py', 'python', 'Python'],
    ['cmd/server.go', 'go', 'Go'],
    ['deploy.sh', 'shell', 'Shell Script'],
    ['src/App.tsx', 'tsx', 'TypeScript React'],
    ['vite.config.MTS', 'typescript', 'TypeScript'],
    ['docker/Dockerfile', 'dockerfile', 'Dockerfile'],
    ['.env.local', 'ini', 'Dotenv'],
    ['pyproject.toml', 'toml', 'TOML'],
    ['logo.svg', 'xml', 'XML']
  ])('%s', (path, name, label) => {
    expect(editorLanguageForFile(path)).toEqual({ name, label });
  });

  it.each(['LICENSE', 'Makefile', 'notes.unknown', 'bin/go', 'constructor', '__proto__', 'a.constructor'])(
    '没有对应语法的按纯文本编辑：%s',
    path => expect(editorLanguageForFile(path)).toEqual({ name: 'plaintext', label: '纯文本' })
  );

  it.each(
    `ts tsx js jsx vue json jsonc md css scss sass less html xml yaml toml ini conf sh ps1 py rb go rs java kt php c cpp cs swift lua sql tex dart`.split(
      ' '
    )
  )('CodeMirror 认得每一种语言名：.%s', extension => {
    const { name } = editorLanguageForFile(`file.${extension}`);
    expect(name === 'plaintext' ? null : findLanguageByName(name)).not.toBeNull();
  });

  it('没有扩展名的文件不拿整个文件名当扩展名', () => {
    expect(languageIdForFile('bin/go')).toBeUndefined();
    expect(languageIdForFile('.gitignore')).toBe('ignore');
  });
});
