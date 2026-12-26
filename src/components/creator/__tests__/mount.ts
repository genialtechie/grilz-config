import type { ReactNode } from 'react';
import createReconciler from 'react-reconciler';
import { DefaultEventPriority, LegacyRoot } from 'react-reconciler/constants';

// The repo has no DOM test setup. This mounts a component on plain objects (the reconciler react-three-fiber
// already brings), so a test can press its buttons and wait for its effects.

type Props = Record<string, unknown>;
const nothing = () => undefined;
/** What the components touch on an element, doing nothing. */
const element = () => ({ style: {} as Record<string, string>, focus: nothing, addEventListener: nothing, removeEventListener: nothing, setAttribute: nothing, removeAttribute: nothing, getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }), querySelector: () => null, closest: () => null });
export type Node = { type: string; props: Props; children: (Node | string)[]; text?: string } & ReturnType<typeof element>;
const make = (type: string, props: Props): Node => ({ type, props, children: [], ...element() });
const add = (parent: Node, child: Node | string) => {
  const at = parent.children.indexOf(child);
  if (at >= 0) parent.children.splice(at, 1);
  parent.children.push(child);
};
const insert = (parent: Node, child: Node | string, before: Node | string) => {
  const at = parent.children.indexOf(child);
  if (at >= 0) parent.children.splice(at, 1);
  parent.children.splice(parent.children.indexOf(before), 0, child);
};
const drop = (parent: Node, child: Node | string) => {
  parent.children.splice(parent.children.indexOf(child), 1);
};

const reconciler = createReconciler({
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  isPrimaryRenderer: true,
  noTimeout: -1,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  getRootHostContext: () => null,
  getChildHostContext: () => null,
  getPublicInstance: (node: unknown) => node,
  prepareForCommit: () => null,
  resetAfterCommit: nothing,
  preparePortalMount: nothing,
  shouldSetTextContent: () => false,
  createInstance: (type: string, props: Props) => make(type, props),
  createTextInstance: (text: string) => Object.assign(make('#text', {}), { text }),
  appendInitialChild: add,
  appendChild: add,
  appendChildToContainer: add,
  insertBefore: insert,
  insertInContainerBefore: insert,
  removeChild: drop,
  removeChildFromContainer: drop,
  clearContainer: (root: Node) => void (root.children = []),
  finalizeInitialChildren: () => false,
  prepareUpdate: () => true,
  commitUpdate: (node: Node, _payload: unknown, _type: string, _old: Props, next: Props) => void (node.props = next),
  commitTextUpdate: (node: Node, _old: string, next: string) => void (node.text = next),
  getCurrentEventPriority: () => DefaultEventPriority,
  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur: nothing,
  afterActiveInstanceBlur: nothing,
  prepareScopeUpdate: nothing,
  getInstanceFromScope: () => null,
  detachDeletedInstance: nothing,
} as unknown as Parameters<typeof createReconciler>[0]);

const words = (node: Node | string): string => (typeof node === 'string' ? node : node.type === '#text' ? node.text ?? '' : node.children.map(words).join(''));
const all = (node: Node): Node[] => [node, ...node.children.flatMap((child) => (typeof child === 'string' ? [] : all(child)))];

/** Lets promises, timers and effects run. */
export const settle = async (ms = 20) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  reconciler.flushPassiveEffects();
  await new Promise((resolve) => setTimeout(resolve, 5));
};

export const mount = (element: ReactNode) => {
  const root = make('#root', {});
  const container = reconciler.createContainer(root, LegacyRoot, null, false, null, '', nothing, null);
  reconciler.updateContainer(element, container, null, nothing);
  const find = (test: (node: Node) => boolean) => all(root).find(test);
  return {
    text: () => words(root),
    find,
    /** Taps the first button whose label or words start like this, as a browser would: a disabled one does nothing. */
    tap: async (label: string) => {
      const node = find((item) => item.type === 'button' && (String(item.props['aria-label'] ?? '').startsWith(label) || words(item).startsWith(label)));
      if (!node) throw new Error(`No button "${label}" in: ${words(root)}`);
      if (!node.props.disabled) (node.props.onClick as (event: unknown) => void)({ detail: 1 });
      await settle();
    },
    /** Types into the field with this id. */
    type: async (id: string, value: string) => {
      const node = find((item) => item.props.id === id);
      if (!node) throw new Error(`No #${id} in: ${words(root)}`);
      (node.props.onChange as (event: unknown) => void)({ target: { value } });
      await settle();
    },
    unmount: () => reconciler.updateContainer(null, container, null, nothing),
  };
};
