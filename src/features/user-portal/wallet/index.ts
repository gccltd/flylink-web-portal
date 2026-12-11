export * from "./api-contract";
// LOAD-P1-01: PortalWalletPanel is intentionally NOT re-exported here.
// The barrel is imported by the eager client factory, so a re-export
// would pin the panel into the first-screen chunk and defeat its
// React.lazy split in user-portal-page.tsx. Import the panel directly
// from "./portal-wallet-panel" instead.
export {
  createPortalWalletClient,
  PortalWalletClientError
} from "./wallet-client";
export {
  usePortalWalletReadModel,
  type PortalWalletReadModel,
  type ReadState,
  type UsePortalWalletReadModelInput
} from "./use-portal-wallet-read-model";
