import { createContext, useContext } from "react";

/** Whether this account's own organization can use the hosted app here, when the deployment bills. */
export type CloudOffer = { access: boolean; trialAvailable: boolean };

/** The address that shows the account's computers again, including when it last chose the hosted app. */
export const CHOOSE_PLACE_PATH = "/app?choose=1";

/**
 * Where a signed-in account works on this site. On a portal deployment it is one of its
 * computers (the portal) or, when the deployment bills, the hosted app; elsewhere always the app.
 */
export interface AppPlace {
  portal: boolean;
  inCloud: boolean;
  /** Present when the hosted app is offered beside the account's computers. */
  cloud?: CloudOffer & { open: () => void };
}

export const AppPlaceContext = createContext<AppPlace | null>(null);

/** `null` outside the signed-in app routes. */
export function useAppPlace(): AppPlace | null {
  return useContext(AppPlaceContext);
}
