import { act } from "@testing-library/react";
import {
  cloneElement,
  createElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  use,
} from "react";

// A server component tree for jsdom, which cannot render an async component: each async element is replaced by its
// awaited output (resolveServerTree), or by a part that suspends until the test reveals it (holdServerTree). Only
// `children` props are walked.

/** Thrown when a tree holds no async element, so a test of a held data part cannot pass on a page without one. */
export class NoAsyncPartError extends Error {
  constructor() {
    super("the server tree holds no async component");
    this.name = "NoAsyncPartError";
  }
}

type AsyncComponent = (props: unknown) => Promise<ReactNode>;

function isAsyncComponent(type: unknown): type is AsyncComponent {
  return (
    typeof type === "function" && Object.prototype.toString.call(type) === "[object AsyncFunction]"
  );
}

function childrenOf(element: ReactElement<unknown>): ReactNode {
  const props = element.props;
  if (typeof props !== "object" || props === null || !("children" in props)) return undefined;
  const { children } = props;
  return isReactNode(children) ? children : undefined;
}

// Narrows the `children` prop read through `in`, which TypeScript types as unknown.
function isReactNode(value: unknown): value is ReactNode {
  return (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    typeof value === "boolean" ||
    Array.isArray(value) ||
    isValidElement(value) ||
    value instanceof Promise
  );
}

function withChildren(element: ReactElement<unknown>, children: ReactNode): ReactElement {
  return Array.isArray(children)
    ? cloneElement(element, undefined, ...children)
    : cloneElement(element, undefined, children);
}

function asElement(node: ReactNode): ReactElement {
  return isValidElement(node) ? node : createElement(Fragment, null, node);
}

interface Walk {
  asyncParts: number;
}

async function resolveNode(node: ReactNode, walk: Walk): Promise<ReactNode> {
  if (Array.isArray(node)) {
    return Promise.all(node.map((child: ReactNode) => resolveNode(child, walk)));
  }
  if (!isValidElement(node)) return node;
  const type: unknown = node.type;
  if (isAsyncComponent(type)) {
    walk.asyncParts += 1;
    return resolveNode(await type(node.props), walk);
  }
  const children = childrenOf(node);
  return children === undefined ? node : withChildren(node, await resolveNode(children, walk));
}

/** The tree with every async element replaced by its awaited output, recursively. */
export async function resolveServerTree(element: ReactElement): Promise<ReactElement> {
  const walk: Walk = { asyncParts: 0 };
  const resolved = await resolveNode(element, walk);
  if (walk.asyncParts === 0) throw new NoAsyncPartError();
  return asElement(resolved);
}

function HeldPart({ part }: { part: Promise<ReactNode> }): ReactNode {
  return use(part);
}

interface HeldPartSlot {
  element: ReactElement<unknown>;
  resolve: (output: ReactNode) => void;
}

function holdNode(node: ReactNode, slots: HeldPartSlot[]): ReactNode {
  if (Array.isArray(node)) return node.map((child: ReactNode) => holdNode(child, slots));
  if (!isValidElement(node)) return node;
  if (isAsyncComponent(node.type)) {
    let resolve: (output: ReactNode) => void = () => undefined;
    const part = new Promise<ReactNode>((settle) => {
      resolve = settle;
    });
    slots.push({ element: node, resolve });
    return createElement(HeldPart, { key: node.key, part });
  }
  const children = childrenOf(node);
  return children === undefined ? node : withChildren(node, holdNode(children, slots));
}

export interface HeldServerTree {
  tree: ReactElement;
  /** Resolves every held part with its awaited output and commits it. */
  reveal(): Promise<void>;
}

/** The tree with every async element replaced by a part that suspends until reveal(). */
export function holdServerTree(element: ReactElement): HeldServerTree {
  const slots: HeldPartSlot[] = [];
  const tree = asElement(holdNode(element, slots));
  if (slots.length === 0) throw new NoAsyncPartError();
  return {
    tree,
    async reveal(): Promise<void> {
      const outputs = await Promise.all(
        slots.map(({ element: held }) => resolveNode(held, { asyncParts: 0 })),
      );
      await act(async () => {
        for (const [index, slot] of slots.entries()) slot.resolve(outputs[index]);
      });
    },
  };
}
