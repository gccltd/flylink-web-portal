import type { ReactNode } from "react";
import { GiftOpeningExperience } from "../../gift-experience/GiftOpeningExperience";
import type { PortalGiftcardThemeSnapshot } from "./giftcard-theme";
import type { GiftExperienceFace } from "../../gift-experience/engine/gift-experience-engine";

type Props = {
  locale: "zh" | "en";
  theme?: PortalGiftcardThemeSnapshot | null;
  face: GiftExperienceFace;
  onOpened: () => void;
  openedActions?: ReactNode;
  mode?: "preview" | "claim-success";
  onExit?: () => void;
};

// Keep the visitor's next action inside the stage, including in native fullscreen.
export function PortalGiftcardUnbox({ locale, theme = null, face, onOpened, openedActions, mode = "preview", onExit }: Props) {
  return (
    <GiftOpeningExperience
      locale={locale}
      theme={theme}
      reward={face}
      mode={mode}
      onComplete={onOpened}
      onExit={onExit}
      openedActions={openedActions}
    />
  );
}
