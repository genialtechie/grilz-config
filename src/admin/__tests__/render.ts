import { act, type ReactNode } from 'react';
import { vi } from 'vitest';
// Ships with @react-three/fiber.
import Reconciler from 'react-reconciler';

// Runs components with their effects and no browser: the tree is plain objects,
// and a test calls the props (onChange, onClick) the way the browser would.

type Text = { text: string };
export type Node = { type: string; props: Record<string, unknown>; children: (Node | Text)[] };

const add = (parent: Node, child: Node | Text) => {
  parent.children = [...parent.children.filter((item) => item !== child), child];
};
const insert = (parent: Node, child: Node | Text, before: Node | Text) => {
  const rest = parent.children.filter((item) => item !== child);
  rest.splice(rest.indexOf(before), 0, child);
  parent.children = rest;
};
const remove = (parent: Node, child: Node | Text) => {
  parent.children = parent.children.filter((item) => item !== child);
};

const reconciler = (Reconciler as unknown as (host: object) => ReturnType<typeof Reconciler>)({
  supportsMutation: true,
  isPrimaryRenderer: true,
  noTimeout: -1,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  createInstance: (type: string, props: Record<string, unknown>): Node => ({ type, props, children: [] }),
  createTextInstance: (text: string): Text => ({ text }),
  appendInitialChild: add,
  appendChild: add,
  appendChildToContainer: add,
  insertBefore: insert,
  insertInContainerBefore: insert,
  removeChild: remove,
  removeChildFromContainer: remove,
  clearContainer: (root: Node) => { root.children = []; },
  prepareUpdate: () => true,
  commitUpdate: (node: Node, _payload: unknown, _type: string, _before: unknown, props: Record<string, unknown>) => { node.props = props; },
  commitTextUpdate: (node: Text, _before: string, text: string) => { node.text = text; },
  resetTextContent: () => undefined,
  finalizeInitialChildren: () => false,
  shouldSetTextContent: () => false,
  getRootHostContext: () => null,
  getChildHostContext: () => null,
  getPublicInstance: (node: Node) => node,
  prepareForCommit: () => null,
  resetAfterCommit: () => undefined,
  preparePortalMount: () => undefined,
  getCurrentEventPriority: () => 16,
  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur: () => undefined,
  afterActiveInstanceBlur: () => undefined,
  prepareScopeUpdate: () => undefined,
  getInstanceFromScope: () => null,
  detachDeletedInstance: () => undefined,
});

const all = (node: Node | Text): Node[] => ('text' in node ? [] : [node, ...node.children.flatMap(all)]);
export const textOf = (node: Node | Text): string => ('text' in node ? node.text : node.children.map(textOf).join(''));

/** What the components read from the page. Call before rendering; undo with vi.unstubAllGlobals(). */
export const stubPage = () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', { innerWidth: 400, location: { origin: 'https://vvslab.test', hash: '', search: '' }, addEventListener: () => undefined, removeEventListener: () => undefined, setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args), clearTimeout: (timer: number) => clearTimeout(timer) });
  vi.stubGlobal('document', { title: '' });
};

export async function mount(element: ReactNode) {
  const root: Node = { type: 'root', props: {}, children: [] };
  const container = reconciler.createContainer(root, 1, null, false, null, '', (error: Error) => { throw error; }, null);
  const settle = (work: () => unknown = () => undefined, ms = 20) =>
    act(async () => {
      await work();
      await new Promise((done) => setTimeout(done, ms));
    });
  const render = (next: ReactNode) => settle(() => { reconciler.updateContainer(next, container, null, null); });
  await render(element);
  const find = (type: string, match: (node: Node) => boolean = () => true) => all(root).filter((node) => node.type === type && match(node));
  return {
    render,
    settle,
    find,
    text: () => textOf(root),
    /** The button with this text. */
    button: (label: string) => find('button', (node) => textOf(node).trim() === label)[0],
    /** Calls an event prop. */
    fire: (node: Node, name: string, event: Record<string, unknown> = {}) => settle(() => (node.props[name] as (event: unknown) => unknown)({ preventDefault: () => undefined, ...event })),
  };
}
