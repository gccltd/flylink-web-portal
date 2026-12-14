import type { PortalSupportCategory } from "../../user-portal-types";
import type {
  PortalAssistantMessageInput,
  PortalSupportPlatform,
  PortalSupportUrgency,
} from "../support-client";

// AI support assistant shared types (2026-12-14). The browser only
// ever talks to the FlyLink BFF; model calls happen server-side in
// the Worker. No model key, relay key or account id exists here.

export type AssistantRespondFn = (input: {
  messages: PortalAssistantMessageInput[];
  signal: AbortSignal;
}) => Promise<Response>;

/** Ticket draft prepared by the assistant; created only on confirm. */
export type AssistantTicketPreview = {
  category: PortalSupportCategory;
  title: string;
  message: string;
  platform: PortalSupportPlatform | null;
  urgency: PortalSupportUrgency;
  relatedOrderId: string | null;
  relatedOrderKind: "commerce" | "recharge" | null;
};

export type AssistantToolStatus = {
  name: string;
  status: "running" | "done" | "error";
};

export const ASSISTANT_SUGGESTIONS = [
  { id: "buy-renew", zh: "如何购买或续费套餐？", en: "How do I buy or renew a plan?" },
  { id: "paid-not-arrived", zh: "付款后余额未到账怎么办？", en: "I paid but my balance did not arrive" },
  { id: "connection-fails", zh: "连接失败怎么办？", en: "What if the connection fails?" },
  { id: "reset-link", zh: "如何重置订阅链接？", en: "How do I reset my subscription link?" },
] as const;
