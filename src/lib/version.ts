export const APP_VERSION: string = __APP_VERSION__;
export const IS_APP = Boolean((window as any).ambient?.isElectron) || '__TAURI_INTERNALS__' in window;
