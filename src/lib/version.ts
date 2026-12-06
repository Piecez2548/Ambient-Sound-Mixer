export const APP_VERSION: string = __APP_VERSION__;
export const IS_APP = Boolean((window as any).ambient?.isElectron) || '__TAURI_INTERNALS__' in window;
/** The Android app: the web app in a window, without the desktop extras (tray, window buttons, updates). */
export const IS_MOBILE_APP = '__TAURI_INTERNALS__' in window && /Android|iPhone|iPad/i.test(navigator.userAgent);
