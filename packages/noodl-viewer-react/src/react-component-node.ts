'use strict';

import React from 'react';
import ReactDOM from 'react-dom';

import type { TSFixme } from '../typings/global';
import { isPressHeld, notePress, pressKeys } from '@noodl/runtime/src/pressguard';

import { withNodeBoundary } from './kit-node-boundary';
import type {
  ComponentInstanceLike,
  DynamicPortEntry,
  GraphModelLike,
  GraphNodeModel,
  InputPortDefinition,
  InspectInfo,
  NodeContextLike,
  NodeDefinitionOptions,
  NodeInstance,
  NodeScopeLike,
  NodeSSRCompat,
  NodeVariant,
  OutputPortDefinition,
  PortLabelTruncationMode,
  PortType,
  StateTransition,
  Timer,
  VisualStateDefinition
} from '@noodl/types';

import { iconSourceProblem } from './components/visual/Icon/iconSourceProblem';
import DOMBoundingBoxObserver from './dom-boundingbox-oberver';
import { elementChanged as dragElementChanged } from './drag-drop';
import {
  cssPropertyName,
  DEFAULT_LAYER,
  defaultDeclarationsOf,
  type DefaultLayerInfo,
  type LayerableStyle
} from './default-style-layer';
import Layout, { scrollAlongLayout, type ParentLayout } from './layout';
import { explainStyleSources, type StyleSourceFinding } from './style-sources';
import mergeDeep from './mergedeep';
import NodeSharedPortDefinitions from './node-shared-port-definitions';
import transitionParameter from './node-transitions';
import type Styles from './styles';
import { syncKeyboardClick } from './keyboard-click';
// ===========================================================================
// The React node-definition API
//
// `createNodeFromReactComponent` is the bridge between two authoring models.
// A node author writes a *React* node definition ({@link ReactNodeDefinition})
// — a React component plus port declarations phrased in terms of React props
// and CSS — and this module compiles it into the *runtime* node definition
// (`NodeDefinitionOptions` from `@noodl/types`) that `defineNode` understands.
//
// The two models differ in one important way, and it is the reason this file
// exists: a runtime input port is a `set(value)` callback, whereas a React node
// declares *where the value goes* (`inputProps` → a React prop, `inputCss` → a
// style property) and lets this module synthesise the setter. Authors
// therefore never write `set` on `inputProps`/`inputCss`; it is generated onto
// the very object they wrote, in place. The types below mark those fields as
// generated rather than pretending they are absent.
//
// Types are declared here rather than in `@noodl/types` on purpose: this is a
// React-specific authoring surface, and `@noodl/types` is shared with the
// cloud runtime, which has neither React nor a DOM.
// ===========================================================================

/**
 * A style object as this module manipulates it.
 *
 * Deliberately *not* `React.CSSProperties`. Styles here are read and written by
 * computed name (`styleObject[p] = …`), and their values have already had units
 * appended (`'12px'`, `'translateX(-50%) …'`), so every useful property would
 * end up widened to `string` anyway. Claiming `CSSProperties` would assert a
 * precision this code does not have — and would reject the plain `{ display:
 * 'flex', flexDirection: 'column' }` literals that nodes actually write, whose
 * values widen to `string`.
 */
export type StyleObject = Record<string, any>;

/** The props a React node's component receives. */
export interface ReactNodeProps {
  /** Per-`styleTag` style objects, for nodes that style more than one element. */
  styles: Record<string, StyleObject>;
  [prop: string]: any;
}

/** The subset of `NodeContext` a visual node reaches for. */
export interface ReactNodeContext extends NodeContextLike {
  frameNumber: number;
  scheduleUpdate(): void;
  getDefaultValueForInput(nodeType: string, inputName: string): unknown;
  variants: {
    getVariant(typename: string, variantName: string): NodeVariant | undefined;
    [extra: string]: any;
  };
  /**
   * Project-wide colours, text styles and variants.
   *
   * `NodeContextLike` publishes only the two lookups every runtime has and marks it
   * optional, because the cloud runtime has no styles at all; in the browser viewer it is
   * always the full `Styles` service.
   */
  styles: Styles;
  /**
   * Records which node currently holds keyboard focus. Installed by `viewer.jsx`,
   * so it exists only in the browser viewer.
   */
  /** `false` when a Focus could not act because the node is not mounted (GAM-012, R13); see `focus-tracker.ts`. */
  setNodeFocused(node: ReactNodeInstance, focused: boolean): boolean | void;
  /**
   * Drops a node leaving the page from the focus tracker, firing nothing (GAM-012 fault 3). Installed by
   * `viewer.jsx`, so absent in any runtime without the browser viewer.
   */
  setNodeUnmounted?(node: ReactNodeInstance): void;
  /** True when the runtime is rendering inside the editor's canvas preview. */
  runningInCanvas?: boolean;
}

/**
 * The component instance that owns a node scope, as this file walks it.
 *
 * `@noodl/types` publishes the general shape as `ComponentInstanceLike`; this narrows the
 * two members `getVisualParentNode` walks — a React node's visual parent is a React node,
 * and the scope it came from is a React scope.
 */
export interface ComponentOwnerLike extends ComponentInstanceLike {
  parent?: ReactNodeInstance;
  parentNodeScope?: ReactNodeScope;
}

/** The subset of `NodeScope` a visual node reaches for. */
export interface ReactNodeScope extends NodeScopeLike {
  componentOwner: ComponentOwnerLike;
  context: ReactNodeContext;
}

/**
 * The graph-model entry behind a node, which is where variants and per-visual-
 * state parameters live.
 *
 * Absent on nodes the runtime synthesises rather than reads from the project —
 * a Router's page instances, for example. {@link ReactNodeInstance.setVisualStates}
 * checks for exactly that and gives up early.
 *
 * Slice 3 declared this shape locally because nothing published it. `@noodl/types` now
 * does, as `GraphNodeModel`, and the two were describing the same object — so this is an
 * alias rather than a second opinion. Kept as a name because this file and the nodes that
 * import from it read better with it.
 */
export type ReactNodeModel = GraphNodeModel;

/**
 * A transition in flight on one parameter.
 *
 * This is exactly a scheduler {@link Timer} — `node-transitions` populates
 * `_transitions` with `timerScheduler.createTimer(...)` results and calls `start()`
 * on them. It was previously declared here as its own `{ stop(): void }`, which was
 * a second, narrower description of the same object and made `start()` invisible.
 */
export type RunningTransition = Timer;

/**
 * A queued {@link ReactNodeInstance.withInnerComponent} action, with the drop callback the
 * outcome contract needs attached to it.
 *
 * The callback rides on the function rather than being queued beside it so that the existing
 * `_pendingInnerActions` array stays one list of callables — `_flushPendingInnerActions` calls
 * every entry unchanged, and a caller that passes no `onDropped` is byte-for-byte what it was.
 */
export type PendingInnerAction = ((inner: any) => void) & { _onDropped?: () => void };

/**
 * `this` inside every callback on a React node definition, and the type of
 * `props.noodlNode` in the React component the node renders.
 *
 * It is the runtime `NodeInstance` plus everything `createNodeFromReactComponent`
 * mixes in below — child management, styling, variants and visual states.
 *
 * The index signature is deliberate and load-bearing: `def.methods` puts
 * author-defined members straight onto the prototype, and `initialize` is free
 * to hang per-instance scratch state off `this`. Typing that away would make
 * roughly every node in the standard library fail to compile. It costs typo
 * detection on *undeclared* members only — the members declared here are still
 * checked.
 */
export interface ReactNodeInstance extends NodeInstance {
  context: ReactNodeContext;
  nodeScope: ReactNodeScope;
  model?: ReactNodeModel;

  // --- react plumbing -----------------------------------------------------
  /** Identity of this node's React element; changing it forces a full remount. */
  reactKey: string;
  /** The component `def.getReactComponent()` returned. */
  reactComponent: React.ComponentType<any> | string;
  /** The `NoodlReactComponent` wrapper instance. */
  reactComponentRef: NoodlReactComponent | null;
  /**
   * Whatever the *inner* component put in its `ref` — often, but not always, a
   * DOM node.
   *
   * `any` rather than `unknown`: node definitions call imperative methods on it
   * (`scrollToIndex`, `snapToPositionX`, `play`), and which methods exist is
   * decided by the component each node returns from `getReactComponent`. There
   * is no one type here, only a per-node contract the author holds.
   */
  innerReactComponentRef: any;
  /**
   * The node's root DOM element. Set either by the wrapper's ref callback (when
   * the inner component is a host element) or by the component itself calling
   * {@link setDOMElement} from a ref on its root — the contract every built-in
   * visual/control component follows now that findDOMNode is gone in React 19.
   */
  _domElement?: Element;
  /** The frame this node last rendered on; used to render at most once per frame. */
  renderedAtFrame: number;
  forceUpdateScheduled: boolean;

  props: ReactNodeProps;
  /** The node's own inline styles, applied to the root element. */
  style: StyleObject;
  /** Values pushed from React props, read back by the generated output getters. */
  outputPropValues: Record<string, unknown>;
  /** Styles parsed out of the `styleCss` input, so they can be removed on change. */
  customCssStyles?: Record<string, string>;
  /** P109 ISL-008 — style keys the author has written on this instance (`default-style-layer.ts`). */
  _authoredStyle?: Set<string>;
  /** P109 ISL-008 — input names whose setter has run on this instance. */
  _authoredInputs?: Set<string>;
  /** P109 ISL-008 — inputs the editor has cleared; their next set is the port's default, not the author's. */
  _inputsResetToDefault?: Set<string>;
  /** P109 ISL-008 — true while such a set runs, so `setStyle` un-records rather than records. */
  _settingDefault?: boolean;
  /** True when the node passes itself to its React component as a prop. */
  noodlNodeAsProp: boolean;

  // --- children -----------------------------------------------------------
  children: ReactNodeInstance[];
  parent?: ReactNodeInstance;
  childIndex: number;
  childrenCount: number;
  /** Memoised result of {@link renderChildren}; cleared whenever children change. */
  cachedChildren: React.ReactNode;
  /** How this node scrolled when `cachedChildren` was built (`renderChildren`). */
  _childrenScrollKey?: string;
  updateChildIndiciesScheduled: boolean;

  addChild(child: ReactNodeInstance, index?: number): void;
  removeChild(child: ReactNodeInstance): void;
  contains(node: ReactNodeInstance): boolean;
  getChildren(): ReactNodeInstance[];
  isChild(child: ReactNodeInstance): boolean;
  getChildRoot(): ReactNodeInstance;
  setChildIndex(index: number): void;
  updateChildIndices(): void;
  updateChildrenCount(): void;
  scheduleUpdateChildCountAndIndicies(): void;
  /** P107-C114 — count the children now; the queued count then finds nothing new and sends nothing. */
  updateChildCountAndIndiciesNow(): void;
  /** P107-C114 — a child was added or removed since the children were last counted. */
  childrenChangedSinceCount?: boolean;

  // --- mounting and rendering ---------------------------------------------
  /** Mirrors the `mounted` input. A false value keeps the node out of the tree. */
  wantsToBeMounted: boolean;
  didCallTriggerDidMount?: boolean;
  /**
   * Whether the node participates in frame-based layout — see
   * {@link ReactNodeDefinition.frame}, which nothing currently sets.
   */
  useFrame: boolean;

  render(): React.ReactElement | undefined;
  renderChildren(): React.ReactNode;
  forceUpdate(): void;
  /**
   * Change the layout this node lays its children out in. Always use this
   * rather than assigning `props.layout` — see the method for why.
   */
  setLayout(layout: ParentLayout): void;
  /** Re-key the node so React rebuilds its subtree from scratch. */
  _resetReactVirtualDOM(resetInput?: string): void;
  /** SSR only: fire `didMount` without a browser lifecycle to hang it off. */
  triggerDidMount(): void;

  // --- geometry -----------------------------------------------------------
  boundingBoxObserver: {
    addObserver(): void;
    removeObserver(): void;
    setTarget(element: HTMLElement | null): void;
    [extra: string]: any;
  };
  clientBoundingRect: Partial<DOMRect>;

  // --- styling ------------------------------------------------------------
  setStyle(newStyles: Record<string, any>, styleTag?: string): void;
  removeStyle(styles: string[], styleTag?: string): void;
  getStyle(style: string): unknown;
  updateAdvancedStyle(params: { content?: string }): void;
  getRef(): NoodlReactComponent | null;
  getDOMElement(): HTMLElement | null;
  /**
   * Root-element reporting contract: built-in components attach
   * `ref={(el) => props.noodlNode?.setDOMElement(el)}` on their root host
   * element. Keeps `_domElement` and the bounding-box observer in sync,
   * including the null on unmount.
   */
  setDOMElement(element: Element | null): void;
  /**
   * NDA-012 (Visual) A3 — run an action on the inner React component, deferring it until
   * there is one rather than dropping it. Use in place of
   * `this.innerReactComponentRef && this.innerReactComponentRef.doThing()`.
   *
   * @param onDropped ERG-001 §4 — called if the queue's 16-deep cap discards this action before
   * the node ever mounts. That is the one path on which an action here can end in silence, so a
   * caller holding an outcome token reports `Failure` from it rather than letting the invocation
   * vanish. Callers with no outcome to report omit it.
   */
  withInnerComponent(action: (inner: any) => void, onDropped?: () => void): void;
  /**
   * {@link withInnerComponent}, reporting the outcome contract's ports around it — ERG-001 §4.
   *
   * This is the shape every DV-viii Visual action has: defer to the inner component, then say
   * what happened. Seven of the eight Visual nodes with action inputs could not tell a graph
   * their action had finished, which is the largest single block the contract exists to close.
   *
   * `action` returns a **reason string** when the component declined to do anything (the shape
   * `Group`'s two scroll actions already use) and `undefined` when it acted; those become
   * `Failure` and `Done`. A discarded queue entry is `Failure` too, via `onDropped`.
   */
  outcomeOnInnerComponent(action: (inner: any) => string | void, options?: { code?: string }): void;
  /** Queued {@link withInnerComponent} actions; drained by the wrapper's ref callback. */
  _pendingInnerActions?: PendingInnerAction[];
  _flushPendingInnerActions(): void;
  /** The node this one renders inside, hopping out of the component if it is a root. */
  getVisualParentNode(): ReactNodeInstance | undefined;

  // --- variants and visual states -----------------------------------------
  variant?: NodeVariant;
  currentVisualStates?: string[];
  _transitions?: Record<string, RunningTransition>;

  setVariant(variant: NodeVariant): void;
  getParameter(name: string): unknown;
  getParametersForStates(states: string[]): Record<string, any>;
  setVisualStates(newStates: string[]): void;
  _getVisualStates(): string[];
  _getNewState(prevStates: string[] | undefined, newStates: string[]): string;
  _getDefaultTransition(state: string): StateTransition | undefined;
  _getStateTransition(state: string): Record<string, StateTransition>;
  _stopStateTransitions(): void;

  /**
   * True when the input's value arrives over a connection, in which case
   * variants and visual states must not overwrite it. Runtime internal.
   */
  _hasInputBeenSetFromAConnection(inputName: string): boolean;

  [extra: string]: any;
}

/** A callback an author writes on a React node definition. */
type ReactNodeCallback<TArgs extends any[] = any[], TResult = void> = (
  this: ReactNodeInstance,
  ...args: TArgs
) => TResult;

/**
 * An ordinary runtime input, declared on a React node.
 *
 * Structurally this is {@link InputPortDefinition} — the definition is passed
 * straight through to `defineNode` — but the callbacks run with the *React*
 * instance as `this`, and every one of them relies on it: `setStyle`,
 * `forceUpdate`, `innerReactComponentRef`, `props`. Declaring the runtime
 * `this` here would reject the node bodies this module exists to compile.
 */
export interface ReactInputDefinition extends Omit<InputPortDefinition, 'set' | 'valueChangedToTrue' | 'setUnitType'> {
  set?: ReactNodeCallback<[any]>;
  valueChangedToTrue?: ReactNodeCallback;
  setUnitType?: ReactNodeCallback<[string]>;
}

/** An ordinary runtime output, declared on a React node. See {@link ReactInputDefinition}. */
export interface ReactOutputDefinition
  extends Omit<OutputPortDefinition, 'get' | 'getter' | 'onFirstConnectionAdded' | 'onLastConnectionRemoved'> {
  get?: ReactNodeCallback<[], unknown>;
  /** @deprecated Historical spelling of {@link get}; still honoured. */
  getter?: ReactNodeCallback<[], unknown>;
  onFirstConnectionAdded?: ReactNodeCallback;
  onLastConnectionRemoved?: ReactNodeCallback;
}

/**
 * An input that writes a React prop.
 *
 * The value is stored at `this.props[name]`, or at `this.props[propPath][name]`
 * when {@link propPath} is set. A `type` of `'node'` is special: the connected
 * node is rendered and the resulting element passed as the prop.
 */
export interface ReactInputPropDefinition extends Omit<InputPortDefinition, 'set'> {
  /** Nests the prop one level down, e.g. `propPath: 'inputProps'`. */
  propPath?: string;
  /** Called after the prop is written. */
  onChange?: ReactNodeCallback<[any]>;
  /**
   * OVN1203-CIRCLESIZESILENT — for a plain (no units, not an icon) prop: a value this port cannot use. Return a
   * `{ code, message }` to refuse it, and the setter keeps the prop it had and raises that runtime error; return
   * nothing to let it through. Never called for `undefined` or `null`, which still clear the prop.
   */
  refuse?: (value: unknown, label: string) => { code: string; message: string } | null | undefined;
  /** Generated by this module. Authors do not write it. */
  set?: ReactNodeCallback<[any]>;
}

/**
 * An input that writes a CSS property.
 *
 * The value goes to `this.style`, or to `this.props.styles[styleTag]` when
 * {@link styleTag} is set — which is how a node styles more than one element.
 */
export interface ReactInputCssDefinition extends Omit<InputPortDefinition, 'set'> {
  /** The style property to write; defaults to the port's own name. */
  targetStyleProperty?: string;
  /** Marks the element (via a `noodl-style-tag` attribute) this style applies to. */
  styleTag?: string;
  /** Set `false` to declare a default for the editor without applying it at runtime. */
  applyDefault?: boolean;
  /** Called after the style is written. */
  onChange?: ReactNodeCallback<[any]>;
  /** Generated by this module. Authors do not write it. */
  set?: ReactNodeCallback<[any]>;
}

/**
 * An output driven by a React prop — a callback the component invokes.
 *
 * Either the port *is* the prop (the component calls `props.onClick()`), or
 * {@link props} declares a group of prop callbacks that all feed this one port.
 */
export interface ReactOutputPropDefinition extends Omit<OutputPortDefinition, 'get'> {
  /** Nests the prop one level down, matching {@link ReactInputPropDefinition.propPath}. */
  propPath?: string;
  /** Several prop callbacks handled together, keyed by prop name. */
  props?: Record<string, ReactNodeCallback>;
  /** Derives the port's value from the prop callback's arguments; defaults to the first. */
  getValue?: ReactNodeCallback<any[], unknown>;
  /** Called after the value is stored and the port flagged dirty. */
  onChange?: ReactNodeCallback<[any]>;
  /** Generated by this module for non-signal outputs. Authors do not write it. */
  get?: (this: ReactNodeInstance) => unknown;
  /**
   * P112 OWN-026 FIX-03 B: a signal routed through the runtime's press guard. Set by
   * `controls/utils.ts`'s `addTakenOnceWhileSaving`, which also adds the opt-out port.
   */
  takenOnceWhileSaving?: boolean;
}

/**
 * Frame-based layout opt-in.
 *
 * Nothing in the repository sets this, so `useFrame` is always false and the
 * `Layout.size`/`Layout.align` pass in {@link NoodlReactComponent.render} never
 * runs. Layout reaches nodes through `inputCss` and
 * `node-shared-port-definitions` instead.
 *
 * DEBT-006 decision (2026-07-25): **retained**. Deleting it would only save a
 * few dead branches in-repo, while third-party modules that define React nodes
 * could legitimately pass `frame` (the port-registration half works and is part
 * of the historical module API surface). Revisit if DEBT-008's module-compat
 * work establishes that no module can reach this path.
 */
export interface ReactNodeFrame {
  /** `true`, or an options object forwarded to `addDimensions`. */
  dimensions?: boolean | Record<string, unknown>;
  position?: boolean;
  margins?: boolean;
  padding?: boolean;
  align?: boolean;
}

/**
 * What an author passes to {@link createNodeFromReactComponent}.
 *
 * Fields not listed here are **not** forwarded to the runtime definition. One
 * is worth calling out because nodes in this repository set it and it does
 * nothing:
 *
 * - `category` — every React node is registered as `'Visual'`, regardless.
 *
 * (`deprecated` used to be dropped the same way; DEBT-006 forwards it, so
 * Form/Label now report themselves deprecated in the catalog.)
 */
export interface ReactNodeDefinition {
  /** Canonical type string, as it appears in project files. */
  name: string;
  /** Returns the React component to render. Called once per instance. */
  getReactComponent: ReactNodeCallback<[], React.ComponentType<any> | string>;

  displayName?: string;
  displayNodeName?: string;
  docs?: string;
  /**
   * URL of a documentation page for this node.
   *
   * 🔴 **Separate from {@link docs} on purpose (D10).** `docs` is one field over
   * two vocabularies — a URL on the 158 shipped nodes that carry one, the kit
   * author's own prose on a kit node — so a kit had no way to offer a link
   * without its sentence being rendered as an `href` that opens nothing.
   * Sniffing for `http` was considered and rejected: it encodes a guess about
   * the author's intent in a regex, and it mislabels a kit whose prose merely
   * opens with a URL. Two fields, two meanings, no guessing.
   */
  docsUrl?: string;
  allowChildren?: boolean;
  allowAsExportRoot?: boolean;
  singleton?: boolean;
  useVariants?: boolean;
  visualStates?: VisualStateDefinition[];
  usePortAsLabel?: string;
  portLabelTruncationMode?: PortLabelTruncationMode;
  connectionPanel?: unknown;
  nodeDoubleClickAction?: unknown;
  dynamicports?: DynamicPortEntry[];

  /** Passes the node itself to the React component as `props.noodlNode`. */
  noodlNodeAsProp?: boolean;
  /**
   * P109 ISL-009 — `true` for a node with no element of its own (Drag moves its child), which
   * therefore offers no Data Attributes list: an attribute it wrote would land on the child and
   * overwrite the child's own list.
   */
  noDataAttributes?: boolean;
  /** Set `false` to omit the standard `mounted` input. */
  mountedInput?: boolean;
  /** See {@link ReactNodeFrame} — currently unused. */
  frame?: ReactNodeFrame;

  /** Styles applied to every instance before any input is set. */
  defaultCss?: StyleObject;

  /** Ports written as ordinary runtime inputs, with their own `set`. */
  inputs?: Record<string, ReactInputDefinition>;
  /** Ports that write React props. */
  inputProps?: Record<string, ReactInputPropDefinition>;
  /** Ports that write CSS properties. */
  inputCss?: Record<string, ReactInputCssDefinition>;
  /** Ports written as ordinary runtime outputs, with their own `get`. */
  outputs?: Record<string, ReactOutputDefinition>;
  /** Ports driven by React prop callbacks. */
  outputProps?: Record<string, ReactOutputPropDefinition>;

  initialize?: ReactNodeCallback;
  methods?: Record<string, ReactNodeCallback<any[], any>>;
  getInspectInfo?: ReactNodeCallback<[], InspectInfo>;
  nodeScopeDidInitialize?: ReactNodeCallback;
  /** Runs once at registration, not per instance. */
  setup?: (context: ReactNodeContext, graphModel: GraphModelLike) => void;

  /** @deprecated Ignored — React nodes are always registered as `'Visual'`. */
  category?: string;
  /** Marks the node deprecated in the runtime definition and the catalog. */
  deprecated?: boolean;
  /** For a deprecated node: the type that replaced it (P107 R25). */
  replacedBy?: string;
  /** Server-side-rendering compatibility (RUN-002); forwarded to the runtime definition and the catalog. */
  ssr?: NodeSSRCompat;

  [extra: string]: unknown;
}

/**
 * What `createNodeFromReactComponent` returns: the shape
 * `NoodlRuntime.registerNode` expects for a definition that also needs
 * registration-time setup.
 */
export interface ReactNodeModule {
  node: NodeDefinitionOptions;
  setup?: (context: ReactNodeContext, graphModel: GraphModelLike) => void;
}

function addOutputPropHandler(
  node: ReactNodeInstance,
  propCallbacks: Record<string, ReactNodeCallback>,
  propPath?: string
) {
  const props = propPath ? node.props[propPath] : node.props;

  for (const propName in propCallbacks) {
    if (props[propName]) {
      const prevCb = props[propName];
      props[propName] = () => {
        prevCb();
        propCallbacks[propName].call(node);
      };
    } else {
      props[propName] = propCallbacks[propName].bind(node);
    }
  }
  node.forceUpdate();
}

/**
 * P112 OWN-026 FIX-03 B — a press signal routed through the runtime's press guard (`pressguard.ts`):
 * ignored while a save an earlier press started is waiting; noted otherwise, and an update is asked
 * for so the note is always cleared. `repeatWhileSaving` on the node turns the guard off.
 */
export function guardedPressHandler(
  node: Pick<ReactNodeInstance, '_internal' | 'context' | 'sendSignalOnOutput'>,
  name: string
): () => void {
  return () => {
    if (!node._internal.repeatWhileSaving) {
      const keys = pressKeys(node, name);
      if (isPressHeld(keys)) return;
      notePress(keys);
      if (node.context) node.context.scheduleUpdate();
    }
    node.sendSignalOnOutput(name);
  };
}

function addPrimitiveOutputPropHandler(node: ReactNodeInstance, name: string, output: ReactOutputPropDefinition) {
  let prop;

  if (output.type === 'signal' && output.takenOnceWhileSaving) {
    prop = guardedPressHandler(node, name);
  } else if (output.type === 'signal') {
    prop = () => {
      node.sendSignalOnOutput(name);
    };
  } else {
    prop = (...args: any[]) => {
      node.outputPropValues[name] = output.getValue ? output.getValue.call(node, ...args) : args[0];
      node.flagOutputDirty(name);
      output.onChange && output.onChange.call(node, node.outputPropValues[name]);
    };
  }

  addOutputPropHandler(node, { [name]: prop }, output.propPath);
}

/**
 * AIB-001 — is this value a design-token reference rather than a magnitude?
 *
 * A units-typed input normally carries `{ value, unit }` and is rendered as
 * `value + unit`. A `var(--token)` string is already a complete CSS value and
 * must reach the style untouched: fitting it with a unit produces
 * `var(--space-4)px`, and reading `.value` off it produces `undefined`. Both
 * failures are silent, which is why they survived — and the authoring prompt
 * asks the model for this exact form on every spacing, radius and font-size
 * port it sets.
 *
 * Provably inert for existing projects: no units-typed parameter in any of the
 * 35 projects in this repository is a `var(` string.
 */
function isTokenReference(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('var(');
}

/**
 * FLD-004 (b) — is `{ value, unit }` a magnitude that can be concatenated into CSS?
 *
 * 🔴 Found by DRIVING, not by reading, and it is a THIRD copy of the unit merge. `setInputValue`
 * guards its merge with `isNaN`; the inputCss setter coerces a bare value into the default unit;
 * and `Node.queueInputValue`'s first-update consolidation wraps an incoming non-object in *the
 * unit of the value it is overwriting* — `"tall"` arriving on a port holding `{value: 120, unit:
 * 'px'}` becomes `{value: "tall", unit: "px"}` — **with no numeric check at all**. That sailed
 * straight past the `.value !== undefined` test above and was emitted as `"tallpx"`: invalid CSS,
 * dropped by the browser with no error anywhere, and the authored `120px` gone with it. Exactly
 * the same disappearance as the `delete` this branch was written to stop, one shape further out.
 *
 * Guarded here rather than at the three merge sites because this is where they converge, and a
 * fourth copy of "is this a number" is how the first three came about.
 *
 * A unit-LESS port is left exactly as it was: `units: ['']` exists for line-height, where a bare
 * `1.4` is the whole point and the concatenation is a no-op. Only a value that is about to have a
 * real unit stuck on the end of it has to be a number.
 */
function dimensionIsUsable(value: { value?: unknown; unit?: string }): boolean {
  if (!value.unit) return true;
  const magnitude = value.value;
  if (typeof magnitude === 'number') return Number.isFinite(magnitude);
  if (typeof magnitude === 'string') return magnitude.trim() !== '' && Number.isFinite(Number(magnitude));
  return false;
}

/**
 * GAM-003 (P78 D62), R3 session 2 — a size that is empty rather than wrong.
 *
 * `NaN` (bare, or merged into the port's unit) and `{value: null}` are what a units port receives
 * from an Expression that has not answered, or answered over an input that never arrived. Richard
 * ruled both empty, silently, accepting that a real `0/0` in an author's expression also goes quiet
 * here. `Infinity`, `{unit}` alone and `{value: "tall"}` are not empty and are still refused by
 * FLD-004 (b).
 */
function isEmptyMagnitude(value: unknown): boolean {
  if (typeof value === 'number') return Number.isNaN(value);
  if (!value || typeof value !== 'object' || !('value' in value)) return false;
  const magnitude = (value as { value?: unknown }).value;
  return magnitude === null || (typeof magnitude === 'number' && Number.isNaN(magnitude));
}

/** Diagnostic key namespace for an icon port that was handed something it cannot draw. */
const ICON_SOURCE_DIAGNOSTIC = 'visual/icon-source-not-an-icon';

/** A port type is a bare string or `{ name }`; this is the name, or `null`. */
function portTypeNameOf(type: unknown): string | null {
  if (!type) return null;
  const name = typeof type === 'string' ? type : (type as { name?: string }).name;
  return typeof name === 'string' ? name.toLowerCase() : null;
}

function defineRegularInputProp(input: ReactInputPropDefinition, name: string) {
  if (!input.type) throw new Error(`input ${name} is missing a type`);

  // FB-019 AC3. An icon port is the one structured type with no cast row of its own, so the
  // only value that can arrive over a wire comes from a `*` output and has been checked by
  // nobody. Reported at the port rather than in `IconGlyph`: here the port has a name and the
  // node has an id, the check runs once per set instead of once per render, and `setDiagnostic`
  // is a setter — the statement that raises the warning is the one that clears it.
  if (portTypeNameOf(input.type) === 'icon') {
    input.set = function (value) {
      const props = input.propPath ? this.props[input.propPath] : this.props;
      const problem = iconSourceProblem(value, input.displayName || name);
      this.setDiagnostic(ICON_SOURCE_DIAGNOSTIC + '/' + name, problem);

      // Dropped rather than passed on, so a value the renderer cannot draw behaves like a port
      // that was never set — an empty span still takes its `iconSize` in layout, which is the
      // half of this defect that looks like a rendering bug rather than a wiring one.
      if (value !== undefined && !problem) {
        props[name] = value;
      } else {
        delete props[name];
      }
      if (input.onChange) {
        input.onChange.call(this, value);
      }
      this.forceUpdate();
    };
  } else if ((input.type as PortType).units) {
    input.set = function (value) {
      const props = input.propPath ? this.props[input.propPath] : this.props;
      // AIB-001: see the matching guard in the inputCss loop below. Here the
      // failure was quieter still — a token reference has no `.value`, so the
      // prop was DELETED and the property fell back to its default.
      if (isTokenReference(value)) {
        props[name] = value;
      } else if (value && (value as { value?: unknown }).value !== undefined && dimensionIsUsable(value)) {
        props[name] = value.value + value.unit;
      } else if (value === undefined || value === null || isEmptyMagnitude(value)) {
        // GAM-003 (P78 D62), R3: a size nobody has computed yet is empty, not a mistake. An
        // Expression that has not answered seeds `null`, which the runtime merges into the port's
        // unit as `{value: null}`; one computed over an unset input gives `NaN`, bare or merged.
        // All three clear, silently, exactly like the bare `null` below.
        //
        // The explicit empty, and the one the editor sends when a parameter is cleared. The
        // Empty-Value Contract's `null` clears; `undefined` here keeps the sibling setters'
        // shipped meaning, because this is also the path the property panel uses to remove a
        // value and abstaining there would leave a cleared parameter on screen until reload.
        delete props[name];
      } else {
        // FLD-004 (b), #26 — a value that is not a dimension at all: a bare number that did not
        // merge into the port's unit, a string, an object with no magnitude in it.
        //
        // 🔴 It used to fall into the `delete` above, which removed the property AND the DECLARED
        // DEFAULT with it, so one bad value on a wire cost the author the static value they had
        // authored as well — *"accepted, then silently discarded"*, the exact third state #26 is
        // about, and the reason the reporter's Group went to 100% rather than staying where they
        // had put it. Abstaining keeps what is there, which is what every other port in the
        // runtime does with a value it cannot use.
        //
        // Said out loud rather than swallowed, on `sizeMode`'s precedent a few lines away in
        // `node-shared-port-definitions.ts`: a port that quietly ignores a live connection is the
        // defect, not the fix. Raised from here, where the port has a name and the node has an id.
        this.raiseRuntimeError(
          'dimensions/not-a-dimension',
          `"${input.displayName || name}" was sent ${JSON.stringify(value)}, which is not a size. A size is a ` +
            'number (read in the unit the port is using, or its default unit when it holds none), or a {value, unit} ' +
            'object. The previous value is kept.'
        );
      }
      if (input.onChange) {
        input.onChange.call(this, value);
      }
      this.forceUpdate();
    };
  } else {
    input.set = function (value) {
      const props = input.propPath ? this.props[input.propPath] : this.props;
      // OVN1203-CIRCLESIZESILENT — a port that declares what it cannot use keeps what it has and says why, rather
      // than handing the component a value it draws as nothing (FLD-004's rule for units ports, opted into here).
      const refused = input.refuse && value !== undefined && value !== null ? input.refuse(value, input.displayName || name) : null;
      if (refused) {
        this.raiseRuntimeError(refused.code, refused.message);
        return;
      }
      if (value !== undefined) {
        props[name] = value;
      } else {
        delete props[name];
      }
      if (input.onChange) {
        input.onChange.call(this, value);
      }
      this.forceUpdate();
    };
  }
}

/**
 * GAM-017 (P78 D70), R17 — a signal declared as a prop.
 *
 * It used to log "Signals not supported as a react prop" when the kit registered, and was registered
 * anyway with the runtime's no-op setter: the port showed in the editor, took a wire, and did nothing.
 * Rocket School's Race Track turned its Burst into a number that rises because of it.
 *
 * A prop cannot hold an event, so the pulse becomes a count: the prop starts at 0 (seeded where the
 * defaults are) and goes up by one on each pulse, and the node re-renders. A component reacts with
 * `useEffect(() => { if (props.play) … }, [props.play])`. That is the pattern kits already wrote by
 * hand through `inputs` + `valueChangedToTrue`; this is the same thing, declared where the author
 * reached for it first.
 *
 * `valueChangedToTrue`, not `set`: the runtime makes a port with one a signal in the editor and gives
 * every instance its own edge detector, so a held `true` counts once.
 */
function defineSignalInputProp(input: ReactInputPropDefinition, name: string) {
  const authored = input.valueChangedToTrue;
  delete input.set;
  input.valueChangedToTrue = function () {
    const node = this as unknown as ReactNodeInstance;
    const props = input.propPath ? node.props[input.propPath] : node.props;
    props[name] = (typeof props[name] === 'number' ? props[name] : 0) + 1;
    if (authored) authored.call(this);
    node.forceUpdate();
  };
}

/**
 * P109 ISL-009 — "A data-* list" (Richard, 2026-10-02). A node could not carry a name for a test, so
 * the garden's drives found everything by styling class (499 `querySelector`s). Every visual node now
 * lists `data-*` attributes by name, and each listed name becomes an input whose value — typed or
 * wired — is written on the element, in server render too.
 *
 * The names are the rule's, carried as data on the node definition so the editor, the catalog and
 * the door read this exact sentence and pattern: `data-` keeps the list away from behaviour
 * (`onclick`) and from ACC-006's `aria-*`/`role`.
 */
export const DATA_ATTRIBUTE_NAME_PATTERN = '^data-[a-z0-9][a-z0-9._-]*$';
const DATA_ATTRIBUTE_NAME = new RegExp(DATA_ATTRIBUTE_NAME_PATTERN);
const DATA_ATTRIBUTES_PARAMETER = 'dataAttributes';

/**
 * The `namedports/derived` rule every visual node declares: one string input per listed name, the
 * port named exactly as the attribute. Derived by the editor on read (`dynamicPortRules.ts`), so it
 * never competes with a node's own `sendDynamicPorts` (Page Stack, Router, Text Input).
 */
export const DATA_ATTRIBUTES_RULE: DynamicPortEntry = {
  name: 'namedports/derived',
  parameter: DATA_ATTRIBUTES_PARAMETER,
  accept: {
    pattern: DATA_ATTRIBUTE_NAME_PATTERN,
    rule: 'a data attribute name: "data-", then a lowercase letter or digit, then lowercase letters, digits, ".", "_" or "-"',
    example: 'data-testid'
  },
  port: {
    name: '{{*}}',
    displayName: '{{*}}',
    type: 'string',
    plug: 'input',
    group: 'Data Attributes',
    description: 'Written on this element as {{*}}'
  }
};

/** The names a `dataAttributes` value lists, read the way the editor's stringlist writes it. */
function listedDataAttributeNames(value: unknown): string[] {
  if (value === undefined || value === null || value === '') return [];
  const names = Array.isArray(value) ? value.map((v) => String(v)) : typeof value === 'string' ? value.split(',') : [];
  return names.filter((name) => DATA_ATTRIBUTE_NAME.test(name));
}

/**
 * Put the listed attributes on `props.dom`, the channel every built-in component spreads on its
 * root element, and take off any it no longer lists. A listed name with no value is written
 * empty: listing it is what puts it there.
 */
function applyDataAttributes(node: ReactNodeInstance): void {
  const names = node._dataAttributeNames || [];
  const values = node._dataAttributeValues || {};
  const dom = { ...(node.props.dom || {}) };
  for (const key of Object.keys(dom)) if (key.startsWith('data-')) delete dom[key];
  for (const name of names) {
    const value = values[name];
    dom[name] = value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
  node.props.dom = dom;
  node.forceUpdate();
  syncDataAttributesOnElement(node);
}

/**
 * Make the element the node reports carry exactly the listed attributes — for a component that
 * does not spread `props.dom` on its root, which is every kit component that predates the list.
 * Built-ins already render them (and in server render); for them this finds nothing to change.
 *
 * Only names this function set itself are ever removed, so a `data-*` the element got from
 * anywhere else (the runtime's own `data-ndl-*`, a kit's markup) is left alone. Client-only: there
 * is no element during server render, and a kit node's attribute is therefore not in its HTML.
 */
function syncDataAttributesOnElement(node: ReactNodeInstance): void {
  if (typeof document === 'undefined' || !node._dataAttributeNames) return;
  const el = node.getDOMElement() as Element | null;
  if (!el || typeof el.setAttribute !== 'function') return;
  const want: Record<string, string> = {};
  const dom = node.props.dom || {};
  for (const name of node._dataAttributeNames as string[]) if (name in dom) want[name] = String(dom[name]);
  for (const name of (node._appliedDataAttributes as string[]) || []) if (!(name in want)) el.removeAttribute(name);
  for (const name of Object.keys(want)) if (el.getAttribute(name) !== want[name]) el.setAttribute(name, want[name]);
  node._appliedDataAttributes = Object.keys(want);
}

/**
 * Claim a `data-*` input the moment something names one — a saved parameter (`setVariant` asks
 * `registerInputIfNeeded` for each) or a wire. Installed per instance, chained onto whatever the
 * node already answers, so a node's own dynamic ports (Page Stack's `pageComp-…`) are untouched.
 *
 * ⚠️ Not a `registerInputIfNeeded` method on the definition: the catalog generator calls any type
 * with one `runtime-discovered`, and that switches off GAM-019's unknown-port checks on all 27
 * visual types. These ports are declared — by {@link DATA_ATTRIBUTES_RULE} — and the catalog says so.
 */
function claimDataAttributeInputs(node: ReactNodeInstance): void {
  const own = node.registerInputIfNeeded;
  node.registerInputIfNeeded = function (this: ReactNodeInstance, name: string) {
    if (!this.hasInput(name) && DATA_ATTRIBUTE_NAME.test(name)) {
      this.registerInput(name, {
        set(value: unknown) {
          const self = this as unknown as ReactNodeInstance;
          self._dataAttributeValues = { ...(self._dataAttributeValues || {}), [name]: value };
          if ((self._dataAttributeNames || []).includes(name)) applyDataAttributes(self);
        }
      });
      return;
    }
    return own ? own.call(this, name) : undefined;
  };
}

/** P109 ISL-009 — the alignments `Scroll Align` offers, as `scrollIntoView` spells them. */
const SCROLL_ALIGNMENTS = ['nearest', 'start', 'center', 'end'] as const;
type ScrollAlignment = (typeof SCROLL_ALIGNMENTS)[number];

/**
 * P109 ISL-009 ("Signal on every node", Richard 2026-10-02) — scroll whatever holds this node's
 * element until the element can be seen. Returns why it did nothing, or `undefined`.
 *
 * Two holders, because they scroll differently:
 * - A Group with Native Scroll off moves its content with iScroll's transform, which the
 *   browser's `scrollIntoView` cannot see. The nearest such Group that contains the element is
 *   asked through its own `iScroll.scrollToElement` (offset `true` centres, `0` aligns the start,
 *   which is as close as iScroll comes to `nearest`).
 * - Everything else — the page's own scroll, a Group scrolling the native way, nested native
 *   scrollers — is the browser's `scrollIntoView`, which scrolls every scrolling ancestor.
 */
function scrollNodeIntoView(node: ReactNodeInstance, align: ScrollAlignment): string | undefined {
  const element = node.getDOMElement();
  if (!element || typeof element.scrollIntoView !== 'function') {
    return 'this element has no rendered DOM element — it may not be mounted';
  }
  for (let parent = node.getVisualParentNode(); parent; parent = parent.getVisualParentNode()) {
    const inner = parent.innerReactComponentRef as
      | { iScroll?: { scrollToElement(el: Element, time: number, x: number | boolean, y: number | boolean): void }; scrollRef?: { current?: HTMLElement | null } }
      | null
      | undefined;
    if (inner && inner.iScroll && inner.scrollRef?.current?.contains(element)) {
      const offset = align === 'center' ? true : 0;
      inner.iScroll.scrollToElement(element, 300, offset, offset);
      // The Group may itself be below the fold: bring it into view in whatever holds it too.
      inner.scrollRef.current.scrollIntoView({ behavior: scrollBehavior(), block: 'nearest', inline: 'nearest' });
      return undefined;
    }
  }
  element.scrollIntoView({ behavior: scrollBehavior(), block: align, inline: align });
  return undefined;
}

/**
 * Run a requested Scroll Into View, reporting why it did nothing through the failure channel.
 *
 * 🔴 It waits for the element, not for the inner component's ref. `withInnerComponent` waits for
 * `innerReactComponentRef`, which only a class component sets: a Page (or any function component
 * that reports its root through `setDOMElement`) never sets it, so the scroll queued for ever and
 * said nothing. Found by the deployed drive's fourth arm.
 */
function runScrollIntoView(node: ReactNodeInstance): void {
  const align: ScrollAlignment = SCROLL_ALIGNMENTS.includes(node._scrollIntoViewAlign) ? node._scrollIntoViewAlign : 'nearest';
  const reason = scrollNodeIntoView(node, align);
  if (reason) node.raiseRuntimeError('visual/scroll-into-view-failed', `Scroll Into View did nothing: ${reason}`);
}

/** Smooth, unless the person asked their system for reduced motion. */
function scrollBehavior(): ScrollBehavior {
  const reduce =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return reduce ? 'auto' : 'smooth';
}

function flattenArray(target: React.ReactNode[], array: React.ReactNode[]) {
  for (const e of array) {
    if (Array.isArray(e)) {
      flattenArray(target, e);
    } else if (e !== undefined) {
      target.push(e);
    }
  }
}

/** Props the wrapper itself needs; anything else is forwarded to the inner component. */
export interface NoodlReactComponentProps {
  noodlNode: ReactNodeInstance;
  /** Styling contributed by the *React* parent, which wins over the node's own. */
  style?: React.CSSProperties;
  [prop: string]: any;
}

/**
 * Exported for DEF-027's spec, which renders it inside a real `Drag` to grade the className
 * merge at the seam. Nothing outside this module constructs it — the node's own `render` is
 * still the only production caller.
 */
export class NoodlReactComponent extends React.Component<NoodlReactComponentProps> {
  componentDidMount() {
    // P109 ISL-009 — the element may have arrived through the wrapper's own ref (a host-element
    // inner component), which does not pass through `setDOMElement`'s pending check first.
    const node = this.props.noodlNode;
    if (node._pendingScrollIntoView && node.getDOMElement()) {
      node._pendingScrollIntoView = false;
      runScrollIntoView(node);
    }
    syncDataAttributesOnElement(node);
    // During SSR (server) and SSR hydration (client pre-settle), triggerDidMount()
    // already sent this node's didMount before React committed; sending it again on
    // commit would double-fire user graphs. The flag is cleared on unmount below so
    // a genuine remount fires didMount normally.
    if (this.props.noodlNode.didCallTriggerDidMount) return;
    this.props.noodlNode.sendSignalOnOutput('didMount');
  }

  componentDidUpdate() {
    // P109 ISL-009 — a list or value change re-renders through here.
    syncDataAttributesOnElement(this.props.noodlNode);
  }

  componentWillUnmount() {
    this.props.noodlNode.didCallTriggerDidMount = false;
    this.props.noodlNode.sendSignalOnOutput('willUnmount');
    //Remove
    const noodlNode = this.props.noodlNode;
    // P107-D30 (P109 ISL-031) — a control's states go with its element (controls/utils.ts `_leftPage`)
    noodlNode._leftPage?.();
    // P107-C81 (P109 ISL-038) — a file drop zone's drag goes with its element (node-shared-port-definitions.ts `fileDropDark`)
    noodlNode._fileDropLeftPage?.();
    // GAM-012 fault 3 — leaving the page is not a Blur. Every node is dropped from the focus list
    // here; `Group.tsx` used to send a Blur instead, and the tracker could not tell the two apart.
    noodlNode.context.setNodeUnmounted?.(noodlNode);
    if (noodlNode.currentVisualStates) {
      const statesToRemove = ['hover', 'pressed', 'focused'];
      const vs = noodlNode.currentVisualStates.filter((s) => !statesToRemove.includes(s));
      noodlNode.setVisualStates(vs);
    }
  }

  render() {
    //So the props are a bit tricky here...
    //this.props consist of:
    // - the props passed by the ReactComponentNode.render() function, just {noodlNode}
    // - any additional third party props coming from the parent react component.
    //E.g. the drag node adds event handlers, style, and className to this.props.

    const { noodlNode, style, ...otherProps } = this.props;

    let finalStyle = noodlNode.style;

    //check if there's additional styling from the react parent
    //if so, we need to combine it with the style from the Noodl node
    //let the extra style take priority over the noodl style, if they share some attributes
    //this is wrapped in an if for performance reasons, "..." is quite slow
    if (style) {
      finalStyle = {
        ...noodlNode.style, //styling from the noodl node
        ...style //styling from the react component parent
      };
    }

    const props: Record<string, any> = {
      ref: (ref: unknown) => {
        noodlNode.innerReactComponentRef = ref;
        // NDA-012 (Visual) A3. Actions that arrived before the component existed run now —
        // this is the moment the null-ref guards were losing them at.
        if (ref) noodlNode._flushPendingInnerActions();
        // When the inner component is itself a host element this ref IS the
        // root DOM node. Class/function components report their root through
        // setDOMElement instead (their own root ref commits before this one,
        // so this must not clobber what they already set).
        if (ref instanceof Element || (ref && typeof ref === 'object' && (ref as Node).nodeType === 1)) {
          noodlNode.setDOMElement(ref as Element);
        }
      },
      style: finalStyle,
      //the noodl props coming from the node
      //some components actually have a "style" used for something other than css,
      //so make sure this comes after the "style" prop above, so it can overwrite it
      //(e.g. Jesper's Icon Material UI)
      ...noodlNode.props,

      //otherProps can be empty, but some react components add additional props to their children
      ...otherProps
    };

    /**
     * DEF-027. A React parent that injects a `className` **adds** to the node's own; it does not
     * replace it. `style` above is deliberately the other way round (the parent wins, see
     * `NoodlReactComponentProps`) because two parents disagreeing about a css property must
     * resolve to one value. Class names do not disagree — they accumulate — so the spread's
     * last-one-wins was silently discarding the author's.
     *
     * The node that made this visible is `Drag`: `react-draggable` clones its child with
     * `clsx(children.props.className || '', 'react-draggable', …)`, and the child it clones is
     * *this* wrapper element, whose props are only `{key, noodlNode, ref}` (see the node's
     * `render`). So the library's own merge has nothing to see, it hands down a bare
     * `react-draggable`, and `...otherProps` then overwrote the `cssClassName` the author set.
     * The element reaching the DOM carried `react-draggable` and nothing else: accepted at the
     * door, stored in the graph, surviving the deploy, and simply absent at runtime.
     *
     * Fixed here rather than in `Drag.tsx` because the discarding is the spread's, not the
     * node's — a repair naming `Drag` would leave any future wrapper with the same hole. `Drag`
     * is the only child-cloning node in the viewer today (it holds the sole `cloneElement`), so
     * the sweep D28 asked for has an answer, and it is one.
     */
    if (otherProps.className && noodlNode.props.className) {
      props.className = `${noodlNode.props.className} ${otherProps.className}`;
    }

    if (noodlNode.noodlNodeAsProp) {
      props.noodlNode = noodlNode;

      //nodes that want the noodlNode also get the parent layout
      //since it's used by all built in nodes for layout purposes
      const parent = noodlNode.getVisualParentNode();
      if (parent && parent.props.layout) {
        props.parentLayout = parent.props.layout;
      }
      // P109 ISL-052: a percentage along the axis a parent scrolls is of the visible window (layout.ts `scrollAxisPercent`)
      const parentScroll = parent ? scrollAlongLayout(parent.props, parent.style) : undefined;
      if (parentScroll) props.parentScroll = parentScroll;
    }

    //optimization. This is used by forceUpdate() to only render this node once per frame.
    noodlNode.renderedAtFrame = noodlNode.context.frameNumber;

    if (noodlNode.useFrame) {
      if (props.textStyle !== undefined) {
        // Apply text style
        props.style = finalStyle = Object.assign({}, props.textStyle, finalStyle);
      }
      Layout.size(finalStyle, props);
      Layout.align(finalStyle, props);

      /*  if(finalStyle.opacity === 0) {
                finalStyle.pointerEvents = 'none';
            }*/
    }

    // P109-S22-BUILTINBOUNDARY: a node that throws while drawing loses itself, not the page
    return withNodeBoundary(noodlNode, React.createElement(noodlNode.reactComponent, props, noodlNode.renderChildren()));
  }
}

function setStylesOnDOMNode(rootElement: HTMLElement, styles: Record<string, any>, styleTag?: string) {
  let element = rootElement;

  if (styleTag) {
    //check if the root element has the style tag, if not, find the child that does
    if (element.getAttribute('noodl-style-tag') !== styleTag) {
      element = rootElement.querySelector<HTMLElement>(`[noodl-style-tag=${styleTag}]`);
    }
  }

  if (!element) return;

  for (const p in styles) {
    element.style[p] = styles[p];
  }
}

// --- the compiled side -----------------------------------------------------
// Same ports as `@noodl/types` describes, but with `this` bound to the React
// node instance rather than the bare runtime one. Declaring the assembled
// object with these types is what gives every method below a checked `this`
// without a single annotation inside the literal.

interface CompiledInputDefinition extends Omit<InputPortDefinition, 'set'> {
  set?: ReactNodeCallback<[any]>;
}

interface CompiledOutputDefinition
  extends Omit<OutputPortDefinition, 'get' | 'onFirstConnectionAdded' | 'onLastConnectionRemoved'> {
  get?: (this: ReactNodeInstance) => unknown;
  onFirstConnectionAdded?: ReactNodeCallback;
  onLastConnectionRemoved?: ReactNodeCallback;
}

interface CompiledReactNodeDefinition extends NodeDefinitionOptions {
  initialize: ReactNodeCallback;
  inputs: Record<string, CompiledInputDefinition>;
  outputs: Record<string, CompiledOutputDefinition>;
  methods: Record<string, ReactNodeCallback<any[], any>>;
}

let reactKeyCounter = 0;

function createNodeFromReactComponent(def: ReactNodeDefinition): ReactNodeModule {
  // visual frame props
  const { frame } = def;
  if (frame !== undefined) {
    if (frame.dimensions) {
      NodeSharedPortDefinitions.addDimensions(def, typeof frame.dimensions === 'object' ? frame.dimensions : undefined);
    }

    if (frame.position) NodeSharedPortDefinitions.addTransformInputs(def);

    if (frame.margins) NodeSharedPortDefinitions.addMarginInputs(def);

    if (frame.padding) NodeSharedPortDefinitions.addPaddingInputs(def);

    if (frame.align) NodeSharedPortDefinitions.addAlignInputs(def);

    //  NodeSharedPortDefinitions.addSharedVisualInputs(ReactComponentNode);

    // NodeSharedPortDefinitions.addPointerEventOutputs(ReactComponentNode);
  }

  const {
    initialize,
    inputs,
    inputProps,
    inputCss,
    outputs,
    outputProps,
    dynamicports,
    defaultCss = {},
    methods
  } = def;

  //assign default values to style
  const startStyle: StyleObject = Object.assign({}, defaultCss);
  const startStyles: Record<string, StyleObject> = {};

  for (const name in inputCss) {
    const input = inputCss[name];

    const hasDefault = input.hasOwnProperty('default') && input.applyDefault !== false;
    if (input.styleTag && !startStyles.hasOwnProperty(input.styleTag)) {
      startStyles[input.styleTag] = {};
    }

    if (hasDefault) {
      const type = input.type as PortType;
      // CN-006: the same guard as `input.set` below, on the half AIB-001 did not
      // reach. AIB-001 fixed the path a *set parameter* takes; a port's declared
      // `default` never goes through it, so a units-typed port defaulting to a
      // token was fitted with the unit here and emitted as `var(--space-3)px`.
      // That is exactly what ✅ D8 asks a scaffold to emit, so the ruling landed
      // on the one path still broken — silently, because invalid CSS is dropped
      // without an error and the parameter still reads back as the right token.
      const value = type.units && !isTokenReference(input.default) ? input.default + type.defaultUnit : input.default;
      if (input.styleTag) {
        startStyles[input.styleTag][name] = value;
      } else {
        startStyle[name] = value;
      }
    }
  }

  function boundingBoxObserverCallback(this: ReactNodeInstance, attribute: string, rect: DOMRect) {
    this.clientBoundingRect = rect;
    if (attribute === 'x') {
      this.flagOutputDirty('screenPositionX');
    } else if (attribute === 'y') {
      this.flagOutputDirty('screenPositionY');
    } else if (attribute === 'width') {
      this.flagOutputDirty('boundingWidth');
    } else if (attribute === 'height') {
      this.flagOutputDirty('boundingHeight');
    }
  }

  const useVariants = def.useVariants !== undefined ? def.useVariants : true;

  const ReactComponentNode: CompiledReactNodeDefinition = {
    name: def.name,
    docs: def.docs,
    docsUrl: def.docsUrl,
    displayNodeName: def.displayNodeName || def.displayName,
    category: 'Visual',
    deprecated: def.deprecated,
    replacedBy: def.replacedBy,
    ssr: def.ssr,
    allowChildren: def.allowChildren === undefined ? true : def.allowChildren, //default to true
    visualStates: def.visualStates,
    allowAsExportRoot: def.allowAsExportRoot,
    singleton: def.singleton,
    useVariants,
    usePortAsLabel: def.usePortAsLabel,
    portLabelTruncationMode: def.portLabelTruncationMode,
    connectionPanel: def.connectionPanel,
    nodeDoubleClickAction: def.nodeDoubleClickAction,
    initialize() {
      this.reactKey = 'key' + reactKeyCounter;
      reactKeyCounter++;

      this.children = [];
      if (hasChildCountOutput) {
        this.childrenCount = 0;
      }

      this.props = { styles: {} };
      if (!def.noDataAttributes) claimDataAttributeInputs(this as unknown as ReactNodeInstance);
      this.outputPropValues = {};
      this.style = Object.assign({}, startStyle);
      // P109 ISL-008 — what the author has set on THIS instance, so a render can tell a default (written to the
      // defaults sheet, the weakest rule on the page) from a value the author chose (inline, as it always was).
      // On the style object under a symbol, so it survives every component's `{ ...props.style }` and never
      // reaches the DOM. See `default-style-layer.ts`.
      this._authoredStyle = new Set<string>();
      this._authoredInputs = new Set<string>();
      const layer: DefaultLayerInfo = {
        start: startStyle,
        authoredStyle: this._authoredStyle,
        authoredInputs: this._authoredInputs
      };
      (this.style as LayerableStyle)[DEFAULT_LAYER] = layer;

      for (const styleTag in startStyles) {
        this.props.styles[styleTag] = Object.assign({}, startStyles[styleTag]);
      }
      this.childIndex = 0;
      this.clientBoundingRect = {};
      this.noodlNodeAsProp = def.noodlNodeAsProp ? true : false;

      const pollDelay = this.context && this.context.runningInCanvas ? 300 : 0;
      this.boundingBoxObserver = new DOMBoundingBoxObserver(boundingBoxObserverCallback.bind(this), pollDelay);

      this.wantsToBeMounted = true;

      this.useFrame = !!frame;

      //assign default values to props
      for (const name in inputProps) {
        const input = inputProps[name];
        if (input.propPath && !this.props.hasOwnProperty(input.propPath)) {
          this.props[input.propPath] = {};
        }

        const props = input.propPath ? this.props[input.propPath] : this.props;

        if (input.type === 'signal') {
          // GAM-017: a signal prop is a pulse count, and 0 is "not pulsed yet".
          props[name] = 0;
        } else if (input.hasOwnProperty('default')) {
          // Only the object form of a port type carries units; the bare-name form
          // never does, so reading through it is safe and yields undefined.
          const type = input.type as PortType;
          // CN-006 — the `inputProps` twin of the `inputCss` guard above. Same
          // defect, different destination: this one reaches the component as a
          // prop rather than the style object, so a token default arrived as the
          // string `var(--text-sm)px` for the component to do nothing useful
          // with.
          if (type.defaultUnit && input.default !== undefined && !isTokenReference(input.default)) {
            props[name] = input.default + type.defaultUnit;
          } else {
            props[name] = input.default;
          }
        }
      }

      //set ut props that send data on noodl outputs
      for (const outputName in outputProps) {
        const output = outputProps[outputName];
        if (output.propPath && !this.props.hasOwnProperty(output.propPath)) {
          this.props[output.propPath] = {};
        }

        if (!output.props) {
          addPrimitiveOutputPropHandler(this, outputName, output);
        } else {
          addOutputPropHandler(this, output.props, output.propPath);
        }
      }

      this.reactComponentRef = null;
      this.reactComponent = def.getReactComponent.call(this);

      if (initialize) {
        initialize.call(this);
      }
    },
    getInspectInfo: def.getInspectInfo,
    nodeScopeDidInitialize: def.nodeScopeDidInitialize,
    // P109 ISL-009 — every visual node also declares the Data Attributes rule.
    dynamicports: def.noDataAttributes ? dynamicports : [...(dynamicports || []), DATA_ATTRIBUTES_RULE],
    // P88 GAM-019 — NDA-017 §2's field was dropped here, so Text Input's `runOnValueChange` never
    // reached `defineNode`: its Run On Value Change checkbox was not a declared port, not in the
    // catalog and not in the panel, while a saved `runOnChange-startValue` still worked through
    // `defineNode`'s lazy `registerInputIfNeeded` claim. Forwarded so `defineNode` synthesises it.
    runOnValueChange: def.runOnValueChange as NodeDefinitionOptions['runOnValueChange'],
    inputs: {
      cssClassName: {
        index: 100010,
        displayName: 'CSS Class',
        group: 'Advanced HTML',
        type: 'string',
        default: '',
        description: 'Extra CSS class names to put on this element, for styling from a stylesheet you supply',
        set(value) {
          this.props.className = value;
          this.forceUpdate();
        }
      },
      styleCss: {
        index: 100011,
        displayName: 'CSS Style',
        group: 'Advanced HTML',
        type: {
          name: 'string',
          codeeditor: 'text',
          allowEditOnly: true
        },
        default: '/* background-color: red; */',
        description: 'Raw CSS declarations applied to this element, overriding the styling ports above',
        set(value) {
          this.updateAdvancedStyle({ content: value });
        }
      },
      dataAttributes: {
        index: 100015,
        displayName: 'Data Attributes',
        group: 'Data Attributes',
        type: { name: 'stringlist', allowEditOnly: true },
        description: 'data-* names (data-testid) for tests and scripts to find this element by; each gets a value input',
        set(value) {
          const node = this as unknown as ReactNodeInstance;
          node._dataAttributeNames = listedDataAttributeNames(value);
          applyDataAttributes(node);
        }
      },
      /*
       * P109 ISL-009 — "Signal on every node" (Richard, 2026-10-02). Group's own Scroll To Element
       * shows only when Native Scroll is off, and nothing could scroll the page; the island's
       * Functions reached into `document` instead. Every visual node now scrolls itself into view,
       * in whatever holds it. Held until the element exists, like Group's actions; during server
       * render there is nothing to scroll and nothing is said.
       */
      scrollIntoView: {
        index: 100020,
        displayName: 'Scroll Into View',
        group: 'Scroll Into View',
        type: 'signal',
        description: 'Scrolls the page, or the scrolling Group holding this element, until the element can be seen',
        valueChangedToTrue() {
          if (typeof document === 'undefined') return;
          const node = this as unknown as ReactNodeInstance;
          node.scheduleAfterInputsHaveUpdated(() => {
            // Held until the element exists; presses before then coalesce into one scroll.
            if (node.getDOMElement()) runScrollIntoView(node);
            else node._pendingScrollIntoView = true;
          });
        }
      },
      scrollIntoViewAlign: {
        index: 100021,
        displayName: 'Scroll Align',
        group: 'Scroll Into View',
        type: {
          name: 'enum',
          enums: [
            { label: 'Nearest edge', value: 'nearest' },
            { label: 'Start', value: 'start' },
            { label: 'Center', value: 'center' },
            { label: 'End', value: 'end' }
          ]
        },
        default: 'nearest',
        description: 'Where Scroll Into View leaves the element: Nearest edge moves only as far as needed',
        set(value) {
          (this as unknown as ReactNodeInstance)._scrollIntoViewAlign = value;
        }
      }
    },
    outputs: {
      /*
       * SIG-003 — `Advanced`, not the absence of a group.
       *
       * These three are the largest single source of `Other` in the library: 27
       * `childIndex`, 27 `this` and 12 `childrenCount` reached the connection
       * popup with no `group`, and `ConnectionBar` renders an ungrouped port
       * under `Other` — so a beginner opening any visual node found a heading
       * nobody chose. `Advanced` is the honest subject: they describe this
       * element's place in the tree and a reference to the node itself, not
       * anything the node is *for*, and it keeps `Values` meaning "the things
       * this node is about".
       */
      childIndex: {
        group: 'Advanced',
        displayName: 'Child Index',
        type: 'number',
        description: "This element's position among its parent's children, counting from 0",
        get() {
          return this.childIndex;
        }
      },
      this: {
        group: 'Advanced',
        displayName: 'This',
        type: 'reference',
        description: 'A reference to this node itself, for ports that take a node rather than a value',
        get() {
          return this;
        }
      },
      screenPositionX: {
        group: 'Bounding Box',
        displayName: 'Screen Position X',
        type: 'number',
        description: "Distance in pixels from the left edge of the window to this element's left edge",
        get() {
          return this.clientBoundingRect.x;
        },
        onFirstConnectionAdded() {
          this.boundingBoxObserver.addObserver();
        },
        onLastConnectionRemoved() {
          this.boundingBoxObserver.removeObserver();
        }
      },
      screenPositionY: {
        group: 'Bounding Box',
        displayName: 'Screen Position Y',
        type: 'number',
        description: "Distance in pixels from the top edge of the window to this element's top edge",
        get() {
          return this.clientBoundingRect.y;
        },
        onFirstConnectionAdded() {
          this.boundingBoxObserver.addObserver();
        },
        onLastConnectionRemoved() {
          this.boundingBoxObserver.removeObserver();
        }
      },
      boundingWidth: {
        group: 'Bounding Box',
        displayName: 'Width',
        type: 'number',
        description: 'Width this element actually ended up with after layout, in pixels',
        get() {
          return this.clientBoundingRect.width;
        },
        onFirstConnectionAdded() {
          this.boundingBoxObserver.addObserver();
        },
        onLastConnectionRemoved() {
          this.boundingBoxObserver.removeObserver();
        }
      },
      boundingHeight: {
        group: 'Bounding Box',
        displayName: 'Height',
        type: 'number',
        description: 'Height this element actually ended up with after layout, in pixels',
        get() {
          return this.clientBoundingRect.height;
        },
        onFirstConnectionAdded() {
          this.boundingBoxObserver.addObserver();
        },
        onLastConnectionRemoved() {
          this.boundingBoxObserver.removeObserver();
        }
      },
      didMount: {
        group: 'Mounted',
        displayName: 'Did Mount',
        type: 'signal',
        description: 'Fires once this element has been added to the page and can be measured'
      },
      willUnmount: {
        group: 'Mounted',
        displayName: 'Will Unmount',
        type: 'signal',
        description: 'Fires just before this element is removed from the page, while it still exists'
      }
    },
    methods: {
      updateAdvancedStyle(params) {
        //remove previous styles first
        if (this.customCssStyles) {
          this.removeStyle(Object.keys(this.customCssStyles));
          this.customCssStyles = undefined;
        }

        let style;
        let errorMessage = '';

        let rawCss = (params.content || '').replace('\n', '');

        // strip away comments
        let css = '';
        while (rawCss.length) {
          let nextComment = rawCss.indexOf('/*');
          if (nextComment === -1) {
            nextComment = rawCss.length;
          }
          css += rawCss.substring(0, nextComment);
          rawCss = rawCss.substring(nextComment);

          if (rawCss.length) {
            //were inside a comment
            let endComment = rawCss.indexOf('*/');
            if (endComment === -1) endComment = rawCss.length;
            rawCss = rawCss.substring(endComment + 2);
          }
        }
        function trim(s) {
          return s.replace(/^\s+|\s+$/gm, '');
        }

        const styles = css
          .split(';')
          .map(trim)
          .filter((s) => s.length);

        style = {};
        for (const s of styles) {
          const parts = s.split(':').map(trim);

          if (s.indexOf('\n') !== -1) {
            errorMessage += 'Missing semicolon: ' + s.split('\n')[0];
          } else if (parts.length !== 2) {
            errorMessage += 'Syntax error: ' + s;
          } else {
            const nameParts = parts[0].split('-');
            for (let i = 1; i < nameParts.length; i++) {
              nameParts[i] = nameParts[i][0].toUpperCase() + nameParts[i].substring(1);
            }
            style[nameParts.join('')] = parts[1];
          }
        }

        if (errorMessage) {
          this.context.editorConnection.sendWarning(this.nodeScope.componentOwner.name, this.id, 'css-parse-waring', {
            message: 'Error in CSS Style<br>' + errorMessage
          });
        } else {
          this.context.editorConnection.clearWarning(this.nodeScope.componentOwner.name, this.id, 'css-parse-waring');
          style && this.setStyle(style);
          this.customCssStyles = style;
        }
      },
      setChildIndex(index) {
        this.childIndex = index;
        this.flagOutputDirty('childIndex');
      },
      updateChildIndices() {
        let indexOffset = 0;
        for (let i = 0; i < this.children.length; i++) {
          const child = this.children[i];
          if (child.name === 'For Each' || child.name === 'Component Children') {
            indexOffset--;
          }
          child.setChildIndex && child.setChildIndex(i + indexOffset);
        }
      },
      updateChildrenCount() {
        let count = 0;
        this.children.forEach((child) => {
          if (child?.model?.type === 'For Each') {
            count += child.model.children.length;
          } else {
            count++;
          }
        });
        this.childrenCount = count;
        this.flagOutputDirty('childrenCount');
      },
      addChild(child, index) {
        if (index === undefined) {
          index = this.children.length;
        }

        child.parent = this;
        this.children.splice(index, 0, child);
        this.cachedChildren = undefined;
        this.scheduleUpdateChildCountAndIndicies();
        this.forceUpdate();
      },
      removeChild(child) {
        const index = this.children.indexOf(child);
        if (index !== -1) {
          this.children.splice(index, 1);
          child.parent = undefined;

          this.cachedChildren = undefined;
          this.scheduleUpdateChildCountAndIndicies();
          this.forceUpdate();
        }
      },
      contains(node) {
        //breadth first
        const index = this.children.indexOf(node);
        if (index !== -1) return true;

        return this.children.some((child) => child.contains && child.contains(node));
      },
      scheduleUpdateChildCountAndIndicies() {
        this.childrenChangedSinceCount = true;
        if (this.updateChildIndiciesScheduled) return;
        this.updateChildIndiciesScheduled = true;
        this.scheduleAfterInputsHaveUpdated(() => {
          if (this.childrenChangedSinceCount) this.updateChildCountAndIndiciesNow();
          this.updateChildIndiciesScheduled = false;
        });
      },
      /**
       * P109 ISL-048 (P107-C114). The queued count runs at the node's next update — a frame later for a change made after the
       * frame's last update (a Component Stack building its page when it mounts at a frame's paint). A node that publishes what the
       * change means at once (the stack's Stack Depth) counts here beside it; the queued count then sends nothing twice.
       */
      updateChildCountAndIndiciesNow() {
        this.childrenChangedSinceCount = false;
        this.updateChildIndices();
        if (hasChildCountOutput) {
          this.updateChildrenCount();
        }
      },
      getChildren() {
        return this.children;
      },
      isChild(child) {
        return this.children.indexOf(child) !== -1;
      },
      getChildRoot() {
        return this;
      },
      setLayout(layout) {
        if (this.props.layout === layout) return;
        this.props.layout = layout;

        // Children read this as `parentLayout` in their own render (see the
        // `noodlNodeAsProp` block in `render`), and `renderChildren` memoises
        // the elements it built from it. Re-rendering only ourselves would hand
        // React those same elements back, so the children would keep laying
        // themselves out for the layout we just left — a percentage width
        // stays a flex-grow after a switch to column, and stays a plain width
        // after a switch to row, which makes the first child eat the row.
        // Dropping the memo is what makes the children recompute.
        this.cachedChildren = undefined;
        this.forceUpdate();
      },
      forceUpdate() {
        if (this.forceUpdateScheduled === true) return;
        this.forceUpdateScheduled = true;

        this.context.eventEmitter.once('frameEnd', () => {
          this.forceUpdateScheduled = false;

          if (this.renderedAtFrame === this.context.frameNumber) {
            return;
          }

          this.reactComponentRef && this.reactComponentRef.setState({});
        });
        this.context.scheduleUpdate();
      },
      /**
       * DEF-037. The editor changed a parameter, so re-run render rather than trusting the
       * declaration `setStyle` patched onto the DOM — a component that *derives* properties
       * from a style value (Text's `textOverflow`, Checkbox's `width`/`height`) only recomputes
       * them in render. `forceUpdate` is already frame-debounced, so a burst of parameter
       * changes costs one render.
       *
       * ⚠️ Not `_resetReactVirtualDOM`: that remounts and would discard focus, scroll and
       * video state on every keystroke in the property panel.
       */
      _rerenderReactNode() {
        this.forceUpdate();
      },
      _resetReactVirtualDOM(resetInput?: string) {
        // P109 ISL-008 — the runtime is about to set this input to its declared default (the author cleared it).
        if (resetInput) {
          if (!this._inputsResetToDefault) this._inputsResetToDefault = new Set<string>();
          this._inputsResetToDefault.add(resetInput);
        }
        //reset the react key to force a full re-render
        //this can be required since we're editing the DOM tree, without React knowing
        //and can confuse React in certain cases
        this.reactKey = 'key' + reactKeyCounter;
        reactKeyCounter++;
        const parent = this.getVisualParentNode();
        if (parent) {
          parent.cachedChildren = undefined;
          parent.forceUpdate();
        }
      },
      /** Added for SSR Support */
      triggerDidMount() {
        if (this.wantsToBeMounted && !this.didCallTriggerDidMount) {
          this.didCallTriggerDidMount = true;

          if (this.hasOutput('didMount')) {
            this.sendSignalOnOutput('didMount');
          }

          // HACK: This is requried for the Page Router.
          if (this.props.didMount) {
            this.props.didMount();
          }

          // HACK: Repeater... same as above
          if (this.didMount) {
            this.didMount();
          }
        }

        this.children.forEach((child) => {
          // TODO: Repeater is missing triggerDidMount
          child.triggerDidMount && child.triggerDidMount();
        });
      },
      render() {
        if (!this.wantsToBeMounted) {
          return;
        }

        //these props will only be sent when this component
        //is added to the react tree. Further updates will only call
        //render on the NoodlReactComponent, so make sure these props
        //don't need to change over the lifetime of this node
        return React.createElement(NoodlReactComponent, {
          key: this.reactKey,
          noodlNode: this,
          ref: (ref) => {
            this.reactComponentRef = ref;
            if (ref) {
              // P109 ISL-009 — React attaches this ref AFTER the wrapper's `componentDidMount`, so a
              // third-party component that reports no root (a kit's plain function component) has no
              // reachable element until now. Found in the editor's preview: the kit Badge listed
              // `data-testid` and its element never got it. A held Scroll Into View waited the same way.
              syncDataAttributesOnElement(this);
              if (this._pendingScrollIntoView && this.getDOMElement()) {
                this._pendingScrollIntoView = false;
                runScrollIntoView(this);
              }
              // Built-ins and host elements have already reported their root
              // via setDOMElement (child refs commit first), which also set
              // the observer target. The deferred fallback only matters for
              // third-party components, where getDOMElement() may need the
              // findDOMNode escape hatch on the React 18 runtime.
              if (!this._domElement) {
                requestAnimationFrame(() => {
                  if (!this._domElement) {
                    this.boundingBoxObserver.setTarget(this.getDOMElement());
                  }
                });
              }
            } else if (!this._domElement) {
              this.boundingBoxObserver.setTarget(null);
            }
          }
        });
      },
      renderChildren() {
        // The children read how this node scrolls as `parentScroll` (above), so a change to it drops the memo as `setLayout`
        // does for the layout — Enable Scroll, Native platform scroll and Wrap arrive as plain props, with no setter to do it.
        const scrollKey = scrollAlongLayout(this.props, this.style);
        if (scrollKey !== this._childrenScrollKey) {
          this._childrenScrollKey = scrollKey;
          this.cachedChildren = undefined;
        }
        if (!this.cachedChildren) {
          let c = this.children.map((child) => child.render());

          let children = [];
          flattenArray(children, c);

          if (children.length === 0) {
            children = null;
          } else if (children.length === 1) {
            //some components expects a single child only, and won't handle arrays
            //and React.Children.only() throws an error on an array with only one child
            children = children[0];
          }

          this.cachedChildren = children;
        }

        return this.cachedChildren;
      },
      setStyle(newStyles, styleTag) {
        //this method will try to set css styles directly on the
        //raw DOM elements, circumventing React.
        //However, there's some layout and align attributes that are dependent
        //on each other and need to go through additional processing.
        //This function will detect those and trigger everything to run through the
        //React component when necessary.

        //TODO: move all these checks to the inputs themselves
        //so the set-method of e.g. marginLeft can do the check and either
        //set the style directly on the dom node, or trigger a react render
        const styleObject = styleTag ? this.props.styles[styleTag] : this.style;

        const settingDefault = !styleTag && this._settingDefault;
        for (const p in newStyles) {
          styleObject[p] = newStyles[p];
          // P109 ISL-008 — anything written through here is the author's (a parameter, a wire, a variant, CSS Style),
          // except a cleared parameter going back to its default, which is a default again.
          if (!styleTag && this._authoredStyle) {
            if (settingDefault) this._authoredStyle.delete(p);
            else this._authoredStyle.add(p);
          }
        }

        const domElement = this.getDOMElement();
        if (!domElement) return;

        // A default is not written inline. Patching the DOM directly would leave the old inline value React no
        // longer knows it owns; a render removes it and moves the value into the defaults class.
        if (settingDefault) {
          this.forceUpdate();
          return;
        }

        let forceUpdate = false;

        if (!styleTag) {
          if (newStyles.hasOwnProperty('opacity')) {
            //opacity change between zero and non-zero can toggle pointer events
            //to be treated differently, so make sure to force update during those transitions

            //note: properties in domElement.style are all strings
            forceUpdate =
              newStyles.hasOwnProperty('opacity') &&
              ((domElement.style.opacity === '0' && newStyles.opacity > 0) ||
                (domElement.style.opacity !== '0' && newStyles.opacity === 0));
          }
          if (newStyles.transform) {
            let transform = newStyles.transform;

            const parent = this.getVisualParentNode();
            //three ways we can be position absolute:
            //1. user explicitly set this node to absolute
            //2. parent has no layout, which translate into no flexDirection
            //3. there is no parent, meaning we're a root in the root component
            if (this.style.position === 'absolute' || !parent || !parent.style.flexDirection) {
              if (this.props.alignX === 'center' && !(domElement.style.marginLeft && domElement.style.marginRight))
                transform = 'translateX(-50%) ' + transform;
              if (this.props.alignY === 'center' && !(domElement.style.marginTop && domElement.style.marginBottom))
                transform = 'translateY(-50%) ' + transform;
            }

            newStyles.transform = transform;
          }

          const marginsChanged =
            newStyles.hasOwnProperty('marginLeft') ||
            newStyles.hasOwnProperty('marginRight') ||
            newStyles.hasOwnProperty('marginTop') ||
            newStyles.hasOwnProperty('marginBottom');
          const sizeInPercent =
            (this.props.width && this.props.width[this.props.width.length - 1] === '%') ||
            (this.props.height && this.props.height[this.props.height.length - 1] === '%');
          if (sizeInPercent && marginsChanged) {
            forceUpdate = true;
          }

          if (newStyles.position || newStyles.flexDirection || newStyles.clip) {
            forceUpdate = true;
          }

          // P107-C79: Pointer Events goes through the render, so the component's own rule (an element at Opacity 0 takes no
          // pointer) has the last word. A patch here was never written back: React writes a style only when ITS value changes,
          // and at Opacity 0 it renders `none` before and after, so an invisible element kept the patched `auto`.
          if (newStyles.hasOwnProperty('pointerEvents')) {
            forceUpdate = true;
          }
        } else {
          /**
           * DEF-037 — a tagged port has no safety net at all, so it gets a render.
           *
           * 🔴 **Every check above is inside `if (!styleTag)`.** A port carrying a `styleTag`
           * could therefore only ever re-render through its own `onChange`, which made each
           * one a defect waiting to be noticed by hand — and that is exactly what happened:
           * Radio Button's `Width`/`Height` carry the `onChange` and **Checkbox's, declared
           * identically, do not**.
           *
           * A tagged style is by construction one the *component* re-reads at render onto
           * some inner element (`props.styles[tag]`), which is the whole derived-sibling
           * class. The hot path the DOM patch was built for — a wire animating `opacity` or
           * `transform` per frame — is untagged and keeps it.
           */
          forceUpdate = true;
        }

        if (forceUpdate) {
          this.forceUpdate();
        } else {
          setStylesOnDOMNode(domElement, newStyles, styleTag);
        }
      },
      removeStyle(styles, styleTag) {
        const styleObject = styleTag ? this.props.styles[styleTag] : this.style;

        for (const p of styles) {
          delete styleObject[p];
        }

        const domElement = this.getDOMElement();

        let forceUpdate = false;
        if (!styleTag && domElement) {
          const forceUpdateAttributes = {
            marginTop: true,
            marginBottom: true,
            marginLeft: true,
            marginRight: true
          };

          for (const p of styles) {
            if (forceUpdateAttributes[p]) forceUpdate = true;
          }
        }

        // P107-C79: a removed Pointer Events is left to the render too (see setStyle) — blanking it on the element would undo
        // the `none` the component draws at Opacity 0.
        const rendered = !styleTag && styles.includes('pointerEvents');
        if (rendered && domElement) forceUpdate = true;

        if (domElement) {
          //deleting styles is done by setting them to an empty string
          const newStyles = {};
          for (const p of styles) {
            if (rendered && p === 'pointerEvents') continue;
            newStyles[p] = '';
          }
          setStylesOnDOMNode(domElement, newStyles, styleTag);
        }

        if (forceUpdate) {
          this.forceUpdate();
        }
      },
      getStyle(style) {
        return this.style[style];
      },
      getRef() {
        return this.reactComponentRef;
      },
      setDOMElement(element) {
        this._domElement = element || undefined;
        if (this.boundingBoxObserver) {
          this.boundingBoxObserver.setTarget((element as HTMLElement) || null);
        }
        // P109 ISL-009 — a Scroll Into View that arrived before the element did.
        if (element && this._pendingScrollIntoView) {
          this._pendingScrollIntoView = false;
          runScrollIntoView(this);
        }
        if (element) syncDataAttributesOnElement(this);
        if (element) dragElementChanged(this, element as HTMLElement); // P107-C77 — a Draggable's new element (a remount, a new Tag) takes the keyboard too
        syncKeyboardClick(this); // P121-TWO003-GROUPKEYBOARD — so does the element of a node whose Click is wired, and an old one gives it back
      },
      /**
       * NDA-012 (Visual) check A3 — run an imperative action on the inner React component,
       * or hold it until there is one.
       *
       * The idiom this replaces is
       * `this.innerReactComponentRef && this.innerReactComponentRef.play()`, and it is not a
       * guard so much as a coin toss: the ref is assigned by React's ref callback, which
       * commits *after* the graph update that delivered the signal. A `Play` or a
       * `Scroll To Element` that arrives in the frame the node mounts therefore hits a null
       * ref and is dropped, with nothing logged and no output to say so.
       *
       * `scheduleAfterInputsHaveUpdated` — which `Group`'s `Scroll To Index` uses and its
       * `Scroll To Element` does not — narrows the window but does not close it: it defers to
       * the end of the graph update, still before React commits. Waiting for the ref itself is
       * the only thing that actually answers the question, so this queues and the ref callback
       * flushes.
       *
       * ⚠️ A node that never mounts would otherwise accumulate for ever, so the queue is
       * capped. An author holding a button down against an unmounted node should not grow the
       * heap, and replaying two hundred queued `Play`s at mount would be its own defect.
       */
      withInnerComponent(action, onDropped) {
        if (this.innerReactComponentRef) {
          action(this.innerReactComponentRef);
          return;
        }
        if (!this._pendingInnerActions) this._pendingInnerActions = [];
        if (this._pendingInnerActions.length >= 16) {
          const dropped = this._pendingInnerActions.shift();
          // ERG-001 §4. The cap is right — replaying two hundred queued `Play`s at mount would
          // be its own defect — but until now a dropped action was the *only* way an action here
          // could end in silence, which is precisely the class the outcome contract closes. A
          // caller that owns an outcome token says so, and the drop reports `Failure` rather
          // than vanishing. Callers with no outcome to report pass nothing and behave as before.
          if (dropped && dropped._onDropped) dropped._onDropped();
        }
        if (onDropped) (action as PendingInnerAction)._onDropped = onDropped;
        this._pendingInnerActions.push(action);
      },
      outcomeOnInnerComponent(action, options) {
        const outcome = this.beginOutcome();
        const code = (options && options.code) || 'visual/action-failed';
        this.withInnerComponent(
          (inner) => {
            const reason = action(inner);
            // The imperative call has already run, so its effects are in place before the
            // outcome lands — "the outcome is the last thing an action does".
            if (typeof reason === 'string') {
              this.reportOutcome(outcome, 'failure', { code, message: reason });
            } else {
              this.reportOutcome(outcome, 'done');
            }
          },
          () => {
            this.reportOutcome(outcome, 'failure', {
              code: 'visual/action-dropped',
              message:
                'This action waited for the element to exist and was discarded after 16 more ' +
                'arrived behind it, so it never ran — the element has not mounted'
            });
          }
        );
      },
      /** Called by the wrapper's ref callback once the inner component exists. */
      _flushPendingInnerActions() {
        const pending = this._pendingInnerActions;
        if (!pending || pending.length === 0) return;
        // Cleared *before* running, so an action that queues another does not re-enter this
        // list while it is being drained.
        this._pendingInnerActions = [];
        for (const action of pending) action(this.innerReactComponentRef);
      },
      getDOMElement() {
        // Built-ins report their root through setDOMElement; host-element
        // inner components are caught by the wrapper's ref callback.
        if (this._domElement) {
          return this._domElement as HTMLElement;
        }

        // ⚠️ `typeof Element !== 'undefined'` is load-bearing, not defensive noise: `instanceof`
        // against an undeclared global is a `ReferenceError`, not `false`, and this accessor is
        // reached from nodes that declare SSR `safe` (`Group`'s `Scroll To Element` is the one
        // that found it). Without the guard, asking a node for its element anywhere without a
        // DOM throws instead of answering "there isn't one".
        const hasDOM = typeof Element !== 'undefined';

        const innerRef = this.innerReactComponentRef;
        if (innerRef && hasDOM && innerRef instanceof Element) {
          return innerRef as HTMLElement;
        }

        // Third-party module components that neither render a host root nor
        // forward a ref: on the React 18 runtime findDOMNode still exists and
        // restores the pre-19 behaviour. On React 19 it is undefined and such
        // components simply have no reachable root (documented behavioural
        // difference).
        const ref = this.getRef();
        if (!ref) return null;

        if (hasDOM && ref instanceof Element) {
          return ref as unknown as HTMLElement;
        }

        const findDOMNode = (ReactDOM as TSFixme).findDOMNode;
        if (typeof findDOMNode === 'function') {
          try {
            // eslint-disable-next-line react/no-find-dom-node -- deliberate: only reachable on the React 18 runtime, where it restores pre-19 behaviour for third-party components; undefined (and skipped) on React 19
            return findDOMNode(ref);
          } catch (e) {
            return null;
          }
        }

        return null;
      },
      getVisualParentNode() {
        if (this.parent) return this.parent;

        //we're a root
        let component = this.nodeScope.componentOwner;
        while (!component.parent && component.parentNodeScope) {
          component = component.parentNodeScope.componentOwner;
        }

        return component ? component.parent : undefined;
      },
      setVariant(variant) {
        //stop any state transitions that are currently running
        this._stopStateTransitions();

        this.variant = variant;

        const parameters = {};
        //apply base variant parameters
        variant && mergeDeep(parameters, variant.parameters);

        //apply base node parameters
        mergeDeep(parameters, this.model.parameters);

        //and then states, if any
        if (this.currentVisualStates) {
          const stateParameters = this.getParametersForStates(this.currentVisualStates);
          mergeDeep(parameters, stateParameters);
        }

        const parametersToSet = Object.keys(parameters).filter((p) => !this._hasInputBeenSetFromAConnection(p));

        for (const inputName of parametersToSet) {
          this.registerInputIfNeeded(inputName);

          if (this.hasInput(inputName)) {
            this.queueInput(inputName, parameters[inputName]);
          }
        }
      },
      getParameter(name) {
        if (this.model.parameters.hasOwnProperty(name)) {
          return this.model.parameters[name];
        } else if (this.variant && this.variant.parameters.hasOwnProperty(name)) {
          return this.variant.parameters[name];
        } else {
          return this.context.getDefaultValueForInput(this.model.type, name);
        }
      },
      getParametersForStates(states) {
        const params = {};

        //1. Get the parameters from the variant
        //2. Then override with all local values from the node's neutral state (so a color in neutral will override all states from the variant)
        //3. then apply the node specific state parameters

        //1. Apply variant states
        if (this.variant) {
          for (const state of states) {
            if (this.variant.stateParameters && this.variant.stateParameters.hasOwnProperty(state)) {
              mergeDeep(params, this.variant.stateParameters[state]);
            }
          }
        }

        //2. Override with local values from the nodes neutral state
        for (const param in params) {
          if (this.model.parameters.hasOwnProperty(param)) {
            if (isObject(params[param])) {
              mergeDeep(params[param], this.model.parameters[param]);
            } else {
              params[param] = this.model.parameters[param];
            }
          }
        }
        // mergeDeep(params, this.model.parameters);

        //3. Apply node specific state paramters
        if (this.model.stateParameters) {
          for (const state of states) {
            if (this.model.stateParameters.hasOwnProperty(state)) {
              mergeDeep(params, this.model.stateParameters[state]);
            }
          }
        }

        return params;
      },
      _getNewState(prevStates, newStates) {
        const addedStates = newStates.filter((value) => !(prevStates || []).includes(value));
        const newState = addedStates.length ? addedStates[0] : 'neutral';

        return newState === '' ? 'neutral' : newState;
      },
      _getDefaultTransition(state) {
        if (
          this.model.defaultStateTransitions &&
          this.model.defaultStateTransitions[state] &&
          this.model.defaultStateTransitions[state].curve
        ) {
          return this.model.defaultStateTransitions[state];
        } else if (
          this.variant &&
          this.variant.defaultStateTransitions &&
          this.variant.defaultStateTransitions[state] &&
          this.variant.defaultStateTransitions[state].curve
        ) {
          return this.variant.defaultStateTransitions[state];
        }
      },
      _getStateTransition(state) {
        let transitions = {};

        if (this.model.stateTransitions && this.model.stateTransitions[state]) {
          Object.assign(transitions, this.model.stateTransitions[state]);
        }

        if (this.variant && this.variant.stateTransitions && this.variant.stateTransitions[state]) {
          Object.assign(transitions, this.variant.stateTransitions[state]);
        }

        return transitions;
      },
      setVisualStates(newStates) {
        if (!this.model) {
          //this node has probably been generated by a router or similar, and is an internal node without a model
          //those nodes can't have visual states
          return;
        }

        const statesAreEqual =
          this.currentVisualStates &&
          newStates.length === this.currentVisualStates.length &&
          newStates.every((val, index) => val === this.currentVisualStates[index]);
        if (statesAreEqual) return;

        const prevStateParams = this.currentVisualStates ? this.getParametersForStates(this.currentVisualStates) : {};
        const newStateParams = this.getParametersForStates(newStates);

        const newState = this._getNewState(this.currentVisualStates, newStates);

        this.currentVisualStates = newStates;

        const newValues = {};

        //all params that were in the old states, but not in the new states, needs to be reset back to original state
        for (const param in prevStateParams) {
          if (!newStateParams.hasOwnProperty(param) && !this._hasInputBeenSetFromAConnection(param)) {
            const value = this.getParameter(param);
            if (value !== undefined) {
              newValues[param] = this.getParameter(param);
            }
          }
        }

        for (const param in newStateParams) {
          if (!this._hasInputBeenSetFromAConnection(param) && newStateParams[param] !== undefined) {
            newValues[param] = newStateParams[param];
          }
        }

        const defaultTransition = this._getDefaultTransition(newState);
        const stateTransition = this._getStateTransition(newState);

        for (const param in newValues) {
          if (stateTransition[param] && stateTransition[param].curve) {
            transitionParameter(this, param, newValues[param], stateTransition[param]);
          } else if (!stateTransition[param] && defaultTransition) {
            transitionParameter(this, param, newValues[param], defaultTransition);
          } else {
            //stop any running transition
            if (this._transitions && this._transitions[param]) {
              this._transitions[param].stop();
              delete this._transitions[param];
            }

            this.queueInput(param, newValues[param]);
          }
        }
      },
      _getVisualStates() {
        return this.currentVisualStates || [];
      },
      _stopStateTransitions() {
        if (!this._transitions) return;

        for (const name in this._transitions) {
          this._transitions[name].stop();
          delete this._transitions[name];
        }
      }
    }
  };

  // P109 ISL-009 — a node with no element of its own offers no list (see `noDataAttributes`).
  if (def.noDataAttributes) delete ReactComponentNode.inputs.dataAttributes;

  if (useVariants) {
    ReactComponentNode.inputs.variant = {
      displayName: 'Variant',
      group: 'General',
      description: 'Name of a saved variant of this node type to apply, replacing the styling set here',
      type: {
        name: 'string',
        allowConnectionsOnly: true
      },
      set(variantName) {
        if (this.variant && this.variant.name === variantName) return;
        const variant = this.context.variants.getVariant(this.model.type, variantName);
        variant && this.setVariant(variant);
      }
    };
  }

  if (def.mountedInput !== false) {
    ReactComponentNode.inputs.mounted = {
      displayName: 'Mounted',
      index: 9999,
      type: 'boolean',
      group: 'General',
      description: 'Removes the element from the page entirely when false, unlike Visible which leaves its space behind. Wired, it counts as true until the first value arrives, so set it to false here to start hidden (a lock, a private screen)',
      default: true,
      set(value) {
        value = value ? true : false;
        if (this.wantsToBeMounted !== value) {
          this.wantsToBeMounted = value;
          //either we have a direct parent, or we're a root and need to tell
          //the parent of the component instance instead
          const parent = this.getVisualParentNode();
          if (parent) {
            parent.cachedChildren = undefined;
            parent.forceUpdate();
          }
        }
      }
    };
  }

  const hasChildCountOutput = ReactComponentNode.allowChildren || ReactComponentNode.displayName;

  if (hasChildCountOutput) {
    ReactComponentNode.outputs.childrenCount = {
      group: 'Advanced', // SIG-003 — see `childIndex` above
      displayName: 'Children Count',
      type: 'number',
      description: 'How many child elements are currently mounted inside this one',
      get() {
        return this.childrenCount;
      }
    };
  }

  //regular inputs
  for (const name in inputs) {
    ReactComponentNode.inputs[name] = inputs[name];
  }

  //inputs that set react props
  for (const inputName in inputProps) {
    const input = inputProps[inputName];
    if (input.type === 'node') {
      input.type = 'reference';
      input.set = function (value) {
        const props = input.propPath ? this.props[input.propPath] : this.props;
        if (value !== undefined) {
          props[inputName] = value.render();
        } else {
          delete props[inputName];
        }
        this.forceUpdate();
      };
    } else {
      if (input.type === 'signal') {
        defineSignalInputProp(input, inputName);
      } else {
        defineRegularInputProp(input, inputName);
      }
    }

    ReactComponentNode.inputs[inputName] = input;
  }

  //inputs that set a css attribute
  for (const name in inputCss) {
    const input = inputCss[name];
    const styleTargetName = input.targetStyleProperty || name;
    // See the note in `initialize`: units only ever appear on the object form.
    const type = input.type as PortType;

    if (type.units) {
      input.set = function (value) {
        // AIB-001: a design-token reference is already a complete CSS value.
        // Without this it fell into the line below, was fitted with the port's
        // default unit and emitted as `var(--space-4)px` — invalid CSS, dropped
        // by the browser with no error anywhere. The authoring prompt instructs
        // the model to write exactly this form for spacing and radius, so every
        // on-system value it produced for a units port silently did nothing.
        if (isTokenReference(value)) {
          this.setStyle({ [styleTargetName]: value }, input.styleTag);
          if (input.onChange) input.onChange.call(this, value);
          return;
        }

        // P107-C62 (ISL-026, ruled "Remove the style"): null is empty, as undefined is — `typeof null` is
        // 'object', so `.value` was read off it and the setter threw
        if (value === null || value === undefined) {
          this.removeStyle([styleTargetName], input.styleTag);
          if (input.onChange) input.onChange.call(this, value);
          return;
        }

        if (typeof value !== 'object' && type.defaultUnit) {
          value = { value, unit: type.defaultUnit };
        }

        if (typeof value === 'object' && value.value !== undefined) {
          //this is a value with a unit
          this.setStyle({ [styleTargetName]: value.value + value.unit }, input.styleTag);
        } else if (value !== undefined) {
          //value without a unit. One example is line height, that can be unitless
          this.setStyle({ [styleTargetName]: value }, input.styleTag);
        } else {
          //value is undefined, so just reset the style
          this.removeStyle([styleTargetName], input.styleTag);
        }
        if (input.onChange) {
          input.onChange.call(this, value);
        }
      };
    } else {
      input.set = function (value) {
        if (value !== undefined) {
          this.setStyle({ [styleTargetName]: value }, input.styleTag);
        } else {
          this.removeStyle([styleTargetName], input.styleTag);
        }
        if (input.onChange) {
          input.onChange.call(this, value);
        }
      };
    }

    ReactComponentNode.inputs[name] = input;
  }

  //regular outputs
  for (const name in outputs) {
    ReactComponentNode.outputs[name] = outputs[name];
  }

  //outputs triggered by react props
  for (const name in outputProps) {
    const output = outputProps[name];

    if (output.type !== 'signal') {
      output.get = function () {
        return this.outputPropValues[name];
      };
    }

    ReactComponentNode.outputs[name] = output;
  }

  for (const name in methods) {
    ReactComponentNode.methods[name] = methods[name];
  }

  // P109 ISL-008 — each port that writes a CSS property on the root element, by the property it writes. The panel's
  // "your stylesheet decides this" note asks the canvas about exactly these (`style-sources.ts`). Tagged ports are
  // an inner element's, which no author class reaches.
  const styleTargets: Record<string, string> = {};
  for (const name in inputCss) {
    const input = inputCss[name];
    if (input.styleTag) continue;
    styleTargets[name] = cssPropertyName(input.targetStyleProperty || name);
  }
  for (const name of ['width', 'height']) {
    if (inputProps && inputProps[name]) styleTargets[name] = name;
  }
  if (!ReactComponentNode.methods.explainStyleSources) {
    ReactComponentNode.methods.explainStyleSources = function (this: ReactNodeInstance): StyleSourceFinding[] {
      const element = this.getDOMElement();
      if (!element) return [];
      const customCss: Record<string, string> = {};
      for (const key in this.customCssStyles || {}) customCss[cssPropertyName(key)] = String(this.customCssStyles![key]);
      return explainStyleSources({
        element,
        styleTargets,
        defaults: defaultDeclarationsOf(element),
        customCss
      });
    };
  }

  // P109 ISL-008 — a setter that runs is the author speaking: a parameter stored in the project, a connection, a
  // variant, a visual state. A default the runtime seeds never runs one. Recorded per instance, by input name, so
  // `layerDefaults` keeps every value derived from it inline (`default-style-layer.ts` LAYOUT_SOURCES).
  for (const name in ReactComponentNode.inputs) {
    const input = ReactComponentNode.inputs[name] as { set?: (this: ReactNodeInstance, value: unknown) => void };
    const set = input && input.set;
    if (typeof set !== 'function' || (set as { __isl008Authored?: boolean }).__isl008Authored) continue;
    const recording = function (this: ReactNodeInstance, value: unknown) {
      // The editor cleared this parameter and the runtime is restoring the port's default
      // (`node.ts` `_onNodeModelParameterUpdated`): a default again, as it would be after a reload.
      if (this._inputsResetToDefault && this._inputsResetToDefault.has(name)) {
        this._inputsResetToDefault.delete(name);
        if (this._authoredInputs) this._authoredInputs.delete(name);
        this._settingDefault = true;
        try {
          return set.call(this, value);
        } finally {
          this._settingDefault = false;
        }
      }
      if (this._authoredInputs) this._authoredInputs.add(name);
      return set.call(this, value);
    };
    (recording as { __isl008Authored?: boolean }).__isl008Authored = true;
    input.set = recording;
  }

  return {
    node: ReactComponentNode,
    setup: def.setup
  };
}

function isObject(item) {
  return item && typeof item === 'object' && !Array.isArray(item);
}

export { createNodeFromReactComponent };
