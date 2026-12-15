/**
 * 把一组新建的节点「打补丁」到容器现有的子节点上：key 相同（且标签相同）的元素保留原节点，只同步属性、
 * 文本与子节点；没有 key、key 或标签对不上的才换成新节点。
 *
 * 资源管理器每次会话更新（预览编译完成、忙碌状态变化、切换活动文件）和 Git 刷新都会重新渲染。整体
 * `replaceChildren` 会让拖放落空：Chromium 把 drop 派给最后一次 dragover 命中的节点，这个节点若在 dragover
 * 与 drop 之间被换掉，drop 就落在已脱离 DOM 的旧节点上，落点（dockview 的 pane、树行）既收不到 drop 也收不到
 * dragleave——视图移不动，高亮一直残留。保留节点身份，拖放途中的重新渲染就不会把落点换掉。
 *
 * 保留原节点也就保留了它用 addEventListener 挂的监听器，调用方必须保证这些监听只依赖 key 能推出的数据；
 * 依赖其它数据的处理函数挂在 `onclick` / `ondblclick` 属性上，这里随补丁换成新节点的。
 * 表单状态（input 的 value 等属性）不同步：带输入框的行不要给 key，它们每次都换成新节点。
 */

/** 节点身份：返回 undefined 表示没有 key，顶层不复用。 */
export type PatchKey = (element: Element) => string | undefined;

/** 用 next 替换 parent 的子节点；key 相同的元素原地更新，节点身份不变。 */
export function patchChildren(parent: Element, next: readonly Node[], key: PatchKey): void {
  const reusable = new Map<string, Element>();
  for (const child of parent.children) {
    const id = key(child);
    if (id !== undefined && !reusable.has(id)) reusable.set(id, child);
  }
  let cursor: ChildNode | null = parent.firstChild;
  for (const fresh of next) {
    const id = fresh instanceof Element ? key(fresh) : undefined;
    const old = id === undefined ? undefined : reusable.get(id);
    let node: Node = fresh;
    if (old && id !== undefined && old.nodeName === fresh.nodeName) {
      reusable.delete(id);
      patchElement(old, fresh as Element, key);
      node = old;
    }
    if (node === cursor) cursor = cursor.nextSibling;
    else parent.insertBefore(node, cursor);
  }
  while (cursor) {
    const following: ChildNode | null = cursor.nextSibling;
    cursor.remove();
    cursor = following;
  }
}

function patchElement(old: Element, fresh: Element, key: PatchKey): void {
  for (const name of old.getAttributeNames()) if (!fresh.hasAttribute(name)) old.removeAttribute(name);
  for (const name of fresh.getAttributeNames()) {
    const value = fresh.getAttribute(name)!;
    if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  }
  // 依赖 key 以外数据的处理函数（如树行的 row.kind）挂在 on* 属性上：随补丁换成新节点的
  if (old instanceof HTMLElement && fresh instanceof HTMLElement) {
    old.onclick = fresh.onclick;
    old.ondblclick = fresh.ondblclick;
  }
  const children = [...fresh.childNodes];
  children.forEach((child, index) => {
    const current = old.childNodes[index];
    if (!current) old.append(child);
    else if (!sameShape(current, child, key)) old.replaceChild(child, current);
    else if (current instanceof Element) patchElement(current, child as Element, key);
    else if (current.nodeValue !== child.nodeValue) current.nodeValue = child.nodeValue;
  });
  while (old.childNodes.length > children.length) old.lastChild!.remove();
}

function sameShape(current: Node, fresh: Node, key: PatchKey): boolean {
  if (current.nodeType !== fresh.nodeType || current.nodeName !== fresh.nodeName) return false;
  return !(current instanceof Element) || key(current) === key(fresh as Element);
}
