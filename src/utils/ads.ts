export const AD_IDS = {
  appId: 'ca-app-pub-5153449828839989~9821148999',
  banner: 'ca-app-pub-5153449828839989/5540315177',
  interstitial: 'ca-app-pub-5153449828839989/5313084465',
  nativeAdvanced: 'ca-app-pub-5153449828839989/5690332299',
  appOpen: 'ca-app-pub-5153449828839989/3064168952',
} as const;

export const ADS_ENABLED = import.meta.env.VITE_ENABLE_ADS === 'true';

export interface NativeAdsBridge {
  isAdsEnabled?: () => boolean;
  initialize?: () => void;
  showInterstitial?: () => boolean;
  preloadInterstitial?: () => void;
  showBanner?: (visible: boolean) => void;
  showAppOpen?: () => boolean;
  setNativeHomeAdRect?: (
    topDp: number,
    leftDp: number,
    widthDp: number,
    heightDp: number,
    visible: boolean
  ) => void;
  hideNativeHomeAd?: () => void;
  getNativeHomeAdLoaded?: () => boolean;
  getNativeHomeAdHeightDp?: () => number;
}

export interface NativeHomeAdState {
  loaded: boolean;
  heightDp: number;
}

declare global {
  interface Window {
    FSAdsBridge?: NativeAdsBridge;
    __fsOnNativeAdState?: (loaded: boolean, heightDp: number) => void;
  }
}

let lastInterstitialAt = 0;
let initialized = false;
const adListeners = new Set<(state: NativeHomeAdState) => void>();
let currentNativeAdState: NativeHomeAdState = { loaded: false, heightDp: 0 };

function getBridge(): NativeAdsBridge | null {
  if (!ADS_ENABLED || typeof window === 'undefined') return null;
  const b = window.FSAdsBridge;
  if (!b) return null;
  if (typeof b.isAdsEnabled === 'function' && !b.isAdsEnabled()) return null;
  return b;
}

export function isNativeAdsAvailable(): boolean {
  return getBridge() !== null;
}

export function initAds(): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;
  window.__fsOnNativeAdState = (loaded: boolean, heightDp: number) => {
    currentNativeAdState = {
      loaded: Boolean(loaded),
      heightDp: loaded ? Math.max(0, Number(heightDp) || 0) : 0,
    };
    adListeners.forEach((cb) => cb(currentNativeAdState));
  };
  const bridge = getBridge();
  if (!bridge) return;
  try {
    bridge.initialize?.();
    if (bridge.getNativeHomeAdLoaded?.()) {
      currentNativeAdState = {
        loaded: true,
        heightDp: Math.max(0, bridge.getNativeHomeAdHeightDp?.() || 120),
      };
    }
  } catch {
    // ignore native bridge failures
  }
}

export function subscribeNativeHomeAdState(
  listener: (state: NativeHomeAdState) => void
): () => void {
  adListeners.add(listener);
  listener(currentNativeAdState);
  return () => {
    adListeners.delete(listener);
  };
}

export function showInterstitialAd(): boolean {
  const bridge = getBridge();
  if (!bridge) return false;
  const now = Date.now();
  // Avoid double-firing when closing a game and immediately exiting the emulator tab
  if (now - lastInterstitialAt < 1500) return false;
  try {
    const shown = Boolean(bridge.showInterstitial?.());
    if (shown) {
      lastInterstitialAt = now;
    }
    return shown;
  } catch {
    return false;
  }
}

export function showBannerAd(visible: boolean): void {
  const bridge = getBridge();
  if (!bridge) return;
  try {
    bridge.showBanner?.(visible);
  } catch {
    // ignore
  }
}

export function showAppOpenAd(): boolean {
  const bridge = getBridge();
  if (!bridge) return false;
  try {
    return Boolean(bridge.showAppOpen?.());
  } catch {
    return false;
  }
}

export function setNativeHomeAdRect(
  topDp: number,
  leftDp: number,
  widthDp: number,
  heightDp: number,
  visible: boolean
): void {
  const bridge = getBridge();
  if (!bridge) return;
  try {
    if (!visible || widthDp <= 0 || heightDp <= 0) {
      bridge.hideNativeHomeAd?.();
      return;
    }
    bridge.setNativeHomeAdRect?.(
      Math.round(topDp),
      Math.round(leftDp),
      Math.round(widthDp),
      Math.round(heightDp),
      true
    );
  } catch {
    // ignore
  }
}

export function hideNativeHomeAd(): void {
  const bridge = getBridge();
  if (!bridge) return;
  try {
    bridge.hideNativeHomeAd?.();
  } catch {
    // ignore
  }
}
