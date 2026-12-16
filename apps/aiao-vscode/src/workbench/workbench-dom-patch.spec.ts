// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { patchChildren } from './workbench-dom-patch.js';

const key = (element: Element) => element.getAttribute('data-key') ?? undefined;

function element(html: string): Element {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return template.content.firstElementChild!;
}

function container(html: string): HTMLElement {
  const parent = document.createElement('div');
  parent.innerHTML = html;
  document.body.replaceChildren(parent);
  return parent;
}

describe('patchChildren', () => {
  it('key 相同的元素保留原节点，只同步属性、文本和子节点', () => {
    const parent = container(
      '<button data-key="a" class="x" aria-current="false"><span class="icon"></span><span>旧</span></button>'
    );
    const kept = parent.firstElementChild!;
    const icon = kept.firstElementChild!;
    patchChildren(
      parent,
      [
        element(
          '<button data-key="a" aria-current="true" title="t"><span class="icon down"></span><span>新</span></button>'
        )
      ],
      key
    );
    expect(parent.firstElementChild).toBe(kept);
    expect(kept.firstElementChild).toBe(icon);
    expect(kept.outerHTML).toBe(
      '<button data-key="a" aria-current="true" title="t"><span class="icon down"></span><span>新</span></button>'
    );
  });

  it('保留原节点的同时换上新节点的 onclick / ondblclick（它们依赖 key 以外的数据）', () => {
    const parent = container('');
    const old = document.createElement('button');
    old.dataset['key'] = 'a';
    old.onclick = vi.fn();
    old.ondblclick = vi.fn();
    parent.append(old);
    const fresh = document.createElement('button');
    fresh.dataset['key'] = 'a';
    const click = vi.fn();
    fresh.onclick = click;
    patchChildren(parent, [fresh], key);
    expect(parent.firstElementChild).toBe(old);
    expect(old.onclick).toBe(click);
    expect(old.ondblclick).toBeNull();
  });

  it('没有 key、key 不同或标签不同的换成新节点，多余的旧节点移除', () => {
    const parent = container(
      '<div>无 key</div><button data-key="a"></button><span data-key="b"></span><i data-key="c"></i>'
    );
    const fresh = [
      element('<div>无 key</div>'),
      element('<button data-key="z"></button>'),
      element('<div data-key="b"></div>')
    ];
    patchChildren(parent, fresh, key);
    expect([...parent.children]).toEqual(fresh);
  });

  it('按 key 重排时复用原节点，只移动位置不对的', () => {
    const parent = container('<p data-key="a"></p><p data-key="b"></p><p data-key="c"></p>');
    const [a, b, c] = [...parent.children];
    patchChildren(
      parent,
      [element('<p data-key="c"></p>'), element('<p data-key="new"></p>'), element('<p data-key="a"></p>')],
      key
    );
    expect(parent.children[0]).toBe(c);
    expect(parent.children[2]).toBe(a);
    expect(b!.isConnected).toBe(false);
    expect([...parent.children].map(child => child.getAttribute('data-key'))).toEqual(['c', 'new', 'a']);
  });

  it('嵌套子节点 key 不同不复用，换成新节点', () => {
    const parent = container('<div data-key="row"><button data-key="x"></button></div>');
    const row = parent.firstElementChild!;
    const inner = row.firstElementChild!;
    patchChildren(parent, [element('<div data-key="row"><button data-key="y"></button></div>')], key);
    expect(parent.firstElementChild).toBe(row);
    expect(row.firstElementChild).not.toBe(inner);
    expect(row.firstElementChild!.getAttribute('data-key')).toBe('y');
  });
});
