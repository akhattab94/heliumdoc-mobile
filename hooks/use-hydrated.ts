import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False only while a pre-built web page is taking over in the browser. Pre-built pages know nothing about the link's
 * parameters, so anything that depends on them must wait, or the first draw will not match the page.
 */
export const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);
