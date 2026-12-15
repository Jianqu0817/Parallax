export type Live2DPackage = {
  model: string;
  expression_map?: Record<string, string>;
  motion_map?: Record<string, string>;
};

type StageFocus = { x: number; y: number } | null;
type FocusChannel = {
  point: StageFocus;
  listeners: Set<(point: StageFocus) => void>;
};

const focusByStage = new WeakMap<Element, FocusChannel>();

function focusChannel(stage: Element) {
  let channel = focusByStage.get(stage);
  if (!channel) {
    channel = { point: null, listeners: new Set() };
    focusByStage.set(stage, channel);
  }
  return channel;
}

export function setStageFocus(stage: Element, point: StageFocus) {
  const channel = focusChannel(stage);
  channel.point = point;
  channel.listeners.forEach(listener => listener(point));
}

export function subscribeStageFocus(stage: Element, listener: (point: StageFocus) => void) {
  const channel = focusChannel(stage);
  channel.listeners.add(listener);
  listener(channel.point);
  return () => { channel.listeners.delete(listener); };
}

type CubismWindow = Window & { Live2DCubismCore?: unknown };
const coreURL = '/assets/live2d/live2dcubismcore.min.js';
let coreReady: Promise<void> | undefined;

export function loadCubismCore() {
  const hasCore = () => Boolean((window as CubismWindow).Live2DCubismCore);
  if (hasCore()) return Promise.resolve();

  // The installation supplies its own licensed script. Persona packages can never specify executable code.
  coreReady ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = coreURL;
    script.async = true;
    script.onload = () => hasCore() ? resolve() : reject(new Error('Cubism Core did not initialize.'));
    script.onerror = () => reject(new Error('Cubism Core was not available.'));
    document.head.appendChild(script);
  });
  return coreReady;
}

export function resolveModelAsset(
  directory: string,
  path: string,
  base?: string,
  originHref?: string,
) {
  if (!path || path.includes('\\')) throw new Error('Invalid Live2D asset path.');
  if (base !== undefined && base.includes('\\')) throw new Error('Invalid Live2D asset path.');
  if (/%2f|%5c/i.test(path)) throw new Error('Live2D asset escapes its character package.');

  const documentBase =
    originHref ??
    (typeof document !== 'undefined' && document.baseURI ? document.baseURI : undefined) ??
    (typeof location !== 'undefined' && location.href ? location.href : undefined) ??
    (typeof location !== 'undefined' && location.origin ? location.origin : undefined) ??
    'http://localhost/';

  const normalizedDir = directory.endsWith('/') ? directory : `${directory}/`;
  const packageURL = new URL(normalizedDir, documentBase);
  if (packageURL.search || packageURL.hash) {
    throw new Error('Invalid Live2D asset path.');
  }

  const baseURL = base === undefined || base === directory ? packageURL : new URL(base, packageURL);
  if (
    baseURL.origin !== packageURL.origin ||
    !baseURL.pathname.startsWith(packageURL.pathname) ||
    baseURL.search ||
    baseURL.hash ||
    /%2f|%5c/i.test(baseURL.pathname)
  ) {
    throw new Error('Live2D asset escapes its character package.');
  }

  const asset = new URL(path, baseURL);
  if (
    asset.origin !== packageURL.origin ||
    !asset.pathname.startsWith(packageURL.pathname) ||
    asset.search ||
    asset.hash ||
    /%2f|%5c/i.test(asset.pathname)
  ) {
    throw new Error('Live2D asset escapes its character package.');
  }
  return asset.href;
}
