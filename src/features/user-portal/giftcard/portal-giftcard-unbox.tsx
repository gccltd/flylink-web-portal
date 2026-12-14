import { GiftOpeningExperience } from "../../gift-experience/GiftOpeningExperience";
import type { PortalGiftcardThemeSnapshot } from "./giftcard-theme";
import type { GiftExperienceFace } from "../../gift-experience/engine/gift-experience-engine";

type Props = {
  locale: "zh" | "en";
  theme?: PortalGiftcardThemeSnapshot | null;
  /** Dynamic card face (real preview face value; never baked art). */
  face: GiftExperienceFace;
  /** Fired once when the unboxing settles (or is skipped). */
  onOpened: () => void;
  /** Continue button on the settled fullscreen card (landing reopens
   *  the sign-in dialog). The stage hides itself either way. */
  onDismiss?: () => void;
};

// Thin adapter: the claim flow keeps its existing contract
// (open -> onOpened -> auth dialog / confirm; nothing credited
// before confirm) while the Nova experience lives in
// src/features/gift-experience (P1 component + engine, P2 snapshot
// mapping). Mode "preview" = manual open, no state-machine change.
export function PortalGiftcardUnbox({ locale, theme = null, face, onOpened, onDismiss }: Props) {
  return (
    <GiftOpeningExperience
      locale={locale}
      theme={theme}
      reward={face}
      mode="preview"
      onComplete={onOpened}
      onExit={onDismiss}
    />
  );
}
