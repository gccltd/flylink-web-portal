import {
  Suspense, lazy, useEffect, useMemo, useRef, useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Check, ChevronRight, Copy, Gift, Link2, Mail, QrCode, RefreshCw, ShieldCheck, Sparkles, X,
} from "lucide-react";
import type { PortalCoinCommerceClient } from "../commerce/api-contract";
import {
  PortalGiftcardClientError,
  type PortalGiftcardClient,
  type PortalGiftcardErrorCode,
  type PortalGiftcardMyGift,
  type PortalGiftcardMyGifts,
  type PortalGiftcardPreview,
  type PortalGiftcardPurchase,
  type PortalGiftcardReissue,
} from "./giftcard-client";
import {
  GIFTCARD_MALL_APPEARANCES,
  giftcardMallAppearanceOf,
  giftcardMallDisplayName,
  giftcardMallFriendBenefit,
  giftcardMallProductOf,
  giftcardMallTrafficLabel,
  type GiftcardMallAppearance,
  type GiftcardMallAppearanceId,
  type GiftcardMallCategory,
  type GiftcardMallProduct,
} from "./giftcard-mall-model";
import { PortalGiftcardPanel } from "./portal-giftcard-panel";

// Gift card mall (P1 + P1-R2 visual pass, data-driven).
//
// Honesty boundaries (P0 audit, 2026-12-14; reaffirmed R2):
// - Products/prices/traffic come from the real server catalog
//   (commerce listOffers). No catalog -> honest empty state, never
//   hardcoded sample products in production. The catalog carries no
//   original-price field, so no strikethrough price is rendered and
//   no price is ever derived by a frontend multiplier.
// - Purchase / my-gifts / reissue are wired to the real backend
//   (2026-12-14): paid Coins only, buyer cannot redeem, 90-day claim
//   window, claim link + QR minted only from a confirmed purchase
//   response. There is still no server reward-ratio config in
//   production (rewardConfig is never passed by the page), so the
//   banner/card reward units read 待接入 instead of invented
//   折扣/奖励 percentages.
// - Only three appearances have a backend snapshot id
//   (tech-future / cute-flink / black-gold); the other three are
//   labelled 待接入 and cannot run the Nova dynamic preview.
// - Redemption is the existing panel, untouched: the 兑换 tab renders
//   PortalGiftcardPanel with the same props the page always passed,
//   and a captured claim code still lands straight on that tab.
// - Drawer/theme dialogs portal to document.body (with the shell
//   theme layer) so the portal topbar cannot cover the drawer head.
// - The Nova opening preview is lazy-loaded on demand; three.js
//   never enters the first-screen bundle.

const GiftOpeningExperience = lazy(() =>
  import("../../gift-experience/GiftOpeningExperience").then((module) => ({
    default: module.GiftOpeningExperience,
  })));

export type GiftcardMallRewardConfig = {
  /** e.g. 20 for 8折. Only ever supplied from server config. */
  discountPercent: number;
  recipientRewardPercent: number;
  buyerRewardPercent: number;
};

type Props = {
  locale: "zh" | "en";
  giftcardClient?: PortalGiftcardClient | null;
  commerceClient?: Pick<PortalCoinCommerceClient, "listOffers"> | null;
  sessionRef?: string | null;
  sessionGeneration?: number;
  initialCode?: string | null;
  alreadyOpened?: boolean;
  preview?: PortalGiftcardPreview | null;
  onOpened?: () => void;
  accountLabel?: string;
  onCodeConsumed?: () => void;
  onSessionInvalid?: () => void;
  onOpenWallet?: () => void;
  onOpenSupport?: () => void;
  onWalletMutation?: () => void;
  onOpenOverview?: () => void;
  onCredited?: (summary: string) => void;
  /** Server reward config; null/absent = ratios not shown. */
  rewardConfig?: GiftcardMallRewardConfig | null;
};

type Tab = "mall" | "redeem" | "mine";
type CatalogState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "error" }
  | { status: "ready"; products: GiftcardMallProduct[] };

const CATEGORIES: { id: GiftcardMallCategory | "all"; zh: string; en: string }[] = [
  { id: "all", zh: "全部", en: "All" },
  { id: "month", zh: "月卡", en: "Monthly" },
  { id: "quarter", zh: "季卡", en: "Quarterly" },
  { id: "year", zh: "年卡", en: "Yearly" },
  { id: "limited", zh: "限定", en: "Limited" },
];

function categoryLabel(category: GiftcardMallCategory, zh: boolean): string {
  return CATEGORIES.find((item) => item.id === category)?.[zh ? "zh" : "en"] ?? category;
}

function appearanceStatus(appearance: GiftcardMallAppearance, zh: boolean): string {
  if (appearance.snapshotThemeId) return zh ? "已接入" : "Available";
  return zh ? "待接入" : "Coming soon";
}

/** Same claim-link shape the redemption panel already copies. */
function claimLinkOf(code: string): string {
  return `${window.location.origin}/#portal=redeem&code=${code}`;
}

function formatClaimDate(iso: string, zh: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(zh ? "zh-CN" : "en-US", {
    year: "numeric", month: "short", day: "numeric",
  });
}

const PENDING_GIFT_STATUSES = new Set(["pending", "unclaimed", "issued"]);

function giftStatusLabel(item: PortalGiftcardMyGift, zh: boolean): string {
  if (item.status === "claimed" || item.claimedAt) return zh ? "已领取" : "Claimed";
  if (item.status === "expired" || Date.parse(item.claimEndAt) <= Date.now()) {
    return zh ? "已过期" : "Expired";
  }
  if (PENDING_GIFT_STATUSES.has(item.status)) return zh ? "待领取" : "Pending";
  return item.status;
}

function isReissuable(item: PortalGiftcardMyGift): boolean {
  return PENDING_GIFT_STATUSES.has(item.status) && !item.claimedAt
    && Date.parse(item.claimEndAt) > Date.now();
}

function purchaseErrorCopy(code: PortalGiftcardErrorCode, zh: boolean): string {
  switch (code) {
    case "insufficient_paid_coins":
      return zh
        ? "已购 Coins 余额不足，未扣费。赠送币和奖励币不能购买礼品卡，请充值已购 Coins 后再试。"
        : "Not enough purchased Coins; nothing was charged. Bonus/reward Coins cannot buy gift cards — top up purchased Coins and try again.";
    case "offer_unavailable":
      return zh
        ? "该商品暂不可购买，未扣费。请换一个商品或外观再试。"
        : "That offer is unavailable; nothing was charged. Choose another product or appearance.";
    case "not_enabled":
      return zh ? "礼品卡购买暂未开放，未扣费。" : "Gift card purchase is not open yet; nothing was charged.";
    case "invalid_session":
      return zh ? "登录状态已失效，请重新登录后再购买。" : "Your session has expired. Sign in again to buy.";
    case "rate_limited":
      return zh ? "操作过于频繁，请稍后再试。" : "Too many attempts. Try again later.";
    case "gift_not_found":
      return zh ? "没有找到这张赠礼记录。" : "That gift record was not found.";
    default:
      return zh
        ? "购买请求失败，结果未确认。请重试——重试同一订单不会重复扣费。"
        : "The purchase request failed and the result is unconfirmed. Retry — retrying the same order will not charge twice.";
  }
}

type PurchaseState =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "success"; purchase: PortalGiftcardPurchase; emailStatus?: "sent" | "failed" }
  | { kind: "error"; code: PortalGiftcardErrorCode };

type MyGiftsState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; data: PortalGiftcardMyGifts }
  | { kind: "error"; code: PortalGiftcardErrorCode };

type ReissueState =
  | { kind: "confirming" }
  | { kind: "sending" }
  | { kind: "done"; result: PortalGiftcardReissue }
  | { kind: "error"; code: PortalGiftcardErrorCode };

/** Claim link + copy + QR, shared by purchase success and reissue. */
function ClaimLinkBlock(props: { code: string; zh: boolean; copyKey: string;
  copiedKey: string | null; onCopied: (key: string | null) => void }) {
  const { code, zh } = props;
  const link = claimLinkOf(code);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    import("qrcode")
      .then(({ default: QRCode }) => QRCode.toDataURL(link, {
        width: 224, margin: 2, errorCorrectionLevel: "M",
      }))
      .then((url) => { if (!cancelled) setQrDataUrl(url); })
      .catch(() => { if (!cancelled) setQrDataUrl(null); });
    return () => { cancelled = true; };
  }, [link]);
  return (
    <div className="portal-giftmall__claim">
      <div className="portal-giftmall__claim-link">
        <input readOnly value={link} aria-label={zh ? "领取链接" : "Claim link"}
          onFocus={(event) => event.currentTarget.select()} />
        <button type="button" className="is-secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(link)
              .then(() => props.onCopied(props.copyKey))
              .catch(() => props.onCopied(null));
          }}>
          {props.copiedKey === props.copyKey
            ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {props.copiedKey === props.copyKey
            ? (zh ? "已复制" : "Copied") : (zh ? "复制领取链接" : "Copy claim link")}
        </button>
      </div>
      {qrDataUrl ? (
        <img className="portal-giftmall__claim-qr" src={qrDataUrl}
          alt={zh ? "领取二维码" : "Claim QR code"} width={168} height={168} />
      ) : null}
    </div>
  );
}

// In-flight catalog requests are deduped per client + session so a
// StrictMode double-mount (or a tab round-trip mid-flight) issues a
// single listOffers call. Settled promises are dropped: the next
// mount always refetches, nothing stale is served.
type ListOffers = Pick<PortalCoinCommerceClient, "listOffers">["listOffers"];
const catalogInflight = new WeakMap<object, Map<string, ReturnType<ListOffers>>>();

function listOffersDeduped(
  client: Pick<PortalCoinCommerceClient, "listOffers">,
  sessionRef: string,
): ReturnType<ListOffers> {
  let bySession = catalogInflight.get(client);
  if (!bySession) {
    bySession = new Map();
    catalogInflight.set(client, bySession);
  }
  const existing = bySession.get(sessionRef);
  if (existing) return existing;
  const promise = client.listOffers({ sessionRef });
  bySession.set(sessionRef, promise);
  const clear = () => {
    if (bySession.get(sessionRef) === promise) bySession.delete(sessionRef);
  };
  promise.then(clear, clear);
  return promise;
}

/** Wide (2.6:1) card face: formal theme art + dynamic business text. */
function CardFace(props: {
  appearance: GiftcardMallAppearance;
  headline: string;
  tag: string;
  zh: boolean;
  className?: string;
}) {
  const { appearance, headline, tag, zh } = props;
  return (
    <div className={`portal-giftmall__face ${props.className ?? ""}`}
      style={{ background: appearance.gradient }}>
      <img src={appearance.art} alt="" aria-hidden="true"
        loading="lazy" decoding="async" width={640} height={246} />
      <div className="portal-giftmall__face-shade" aria-hidden="true" />
      <div className="portal-giftmall__face-text">
        <span>Flink · {zh ? "礼品卡" : "Gift Card"}</span>
        <strong>{headline}</strong>
      </div>
      <em>{tag}</em>
    </div>
  );
}

export function PortalGiftcardMall(props: Props) {
  const { locale, commerceClient = null, sessionRef = null, rewardConfig = null } = props;
  const zh = locale === "zh";
  // A captured claim code must land on redemption exactly as before.
  const [tab, setTab] = useState<Tab>(props.initialCode ? "redeem" : "mall");
  const [catalog, setCatalog] = useState<CatalogState>({ status: "loading" });
  const [category, setCategory] = useState<GiftcardMallCategory | "all">("all");
  const [selected, setSelected] = useState<GiftcardMallProduct | null>(null);
  const [appearanceId, setAppearanceId] = useState<GiftcardMallAppearanceId>("tech-future");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [delivery, setDelivery] = useState<"link" | "qr" | "email">("link");
  const [giftEmailAddr, setGiftEmailAddr] = useState("");
  const [giftMessage, setGiftMessage] = useState("");
  const [themePreviewId, setThemePreviewId] = useState<GiftcardMallAppearanceId | null>(null);
  const [novaPreview, setNovaPreview] = useState<{
    appearanceId: GiftcardMallAppearanceId;
    product: GiftcardMallProduct | null;
  } | null>(null);
  const [purchaseState, setPurchaseState] = useState<PurchaseState>({ kind: "idle" });
  const [myGiftsState, setMyGiftsState] = useState<MyGiftsState>({ kind: "idle" });
  const [reissueStates, setReissueStates] = useState<Record<string, ReissueState>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  // One Idempotency-Key per confirm fingerprint: double clicks and
  // retries of the same order replay instead of charging twice.
  const purchaseKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const purchaseInFlightRef = useRef(false);
  const reissueKeysRef = useRef<Record<string, string>>({});
  const reissueInFlightRef = useRef<Set<string>>(new Set());
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const scrollBeforePreviewRef = useRef<{
    windowY: number;
    scrollers: { element: Element; top: number }[];
  } | null>(null);

  useEffect(() => {
    if (!commerceClient || !sessionRef) {
      setCatalog({ status: "unavailable" });
      return;
    }
    let cancelled = false;
    setCatalog({ status: "loading" });
    listOffersDeduped(commerceClient, sessionRef).then((offers) => {
      if (!cancelled) {
        setCatalog({ status: "ready", products: offers.map(giftcardMallProductOf) });
      }
    }).catch(() => {
      if (!cancelled) setCatalog({ status: "error" });
    });
    return () => { cancelled = true; };
  }, [commerceClient, sessionRef]);

  const giftcardClient = props.giftcardClient ?? null;
  const myGiftsWired = Boolean(giftcardClient?.myGifts && sessionRef);

  async function loadMyGifts(silent = false) {
    if (!giftcardClient?.myGifts || !sessionRef) return;
    if (!silent) setMyGiftsState({ kind: "loading" });
    try {
      const data = await giftcardClient.myGifts({ sessionRef });
      setMyGiftsState({ kind: "ready", data });
    } catch (error) {
      const code = error instanceof PortalGiftcardClientError ? error.code : "request_failed";
      if (code === "invalid_session") props.onSessionInvalid?.();
      // A silent refresh failure keeps the list already on screen.
      if (!silent) setMyGiftsState({ kind: "error", code });
    }
  }

  useEffect(() => {
    if (tab === "mine" && myGiftsWired && myGiftsState.kind === "idle") {
      void loadMyGifts();
    }
    // loadMyGifts reads current props; refetch is driven by tab + idle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, myGiftsWired, myGiftsState.kind]);

  useEffect(() => {
    if (selected) drawerRef.current?.focus();
  }, [selected]);

  useEffect(() => {
    if (!selected && !themePreviewId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || novaPreview) return;
      if (themePreviewId) closeThemePreview();
      else if (!purchaseInFlightRef.current) closeDrawer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const products = useMemo(() => {
    if (catalog.status !== "ready") return [];
    return category === "all"
      ? catalog.products
      : catalog.products.filter((item) => item.category === category);
  }, [catalog, category]);

  const appearance = giftcardMallAppearanceOf(appearanceId);
  const themePreview = themePreviewId ? giftcardMallAppearanceOf(themePreviewId) : null;
  const novaAppearance = novaPreview
    ? giftcardMallAppearanceOf(novaPreview.appearanceId)
    : null;

  // 预计奖励 wording: an estimate from server config when present,
  // otherwise an explicit 待接入 — never an invented number, and
  // 预计 is always distinguished from actual 到账.
  const buyerRewardText = rewardConfig
    ? (zh
      ? `预计 ${rewardConfig.buyerRewardPercent}% 资源奖励（以实际到账为准）`
      : `Est. ${rewardConfig.buyerRewardPercent}% resource reward (actual credit governs)`)
    : (zh ? "待接入（奖励规则未配置）" : "Not connected (no reward rules yet)");
  const buyerRewardShort = rewardConfig
    ? (zh ? `预计 ${rewardConfig.buyerRewardPercent}%` : `Est. ${rewardConfig.buyerRewardPercent}%`)
    : (zh ? "待接入" : "Pending");

  function openDrawer(product: GiftcardMallProduct) {
    setSelected(product);
    setStep(1);
    setDelivery("link");
    setGiftEmailAddr("");
    setGiftMessage("");
    setPurchaseState({ kind: "idle" });
    setCopiedKey(null);
  }

  function closeDrawer() {
    if (purchaseInFlightRef.current) return;
    setSelected(null);
    setPurchaseState({ kind: "idle" });
  }

  async function confirmPurchase() {
    if (!selected || purchaseInFlightRef.current) return;
    const themeId = appearance.snapshotThemeId;
    if (!themeId || !giftcardClient?.purchase || !sessionRef) return;
    const fingerprint = `${selected.offerRef}:${themeId}`;
    if (purchaseKeyRef.current?.fingerprint !== fingerprint) {
      purchaseKeyRef.current = {
        fingerprint,
        key: `giftcard-purchase-${crypto.randomUUID()}`,
      };
    }
    purchaseInFlightRef.current = true;
    setPurchaseState({ kind: "submitting" });
    try {
      const purchase = await giftcardClient.purchase({
        sessionRef,
        offerRef: selected.offerRef,
        themeId,
        idempotencyKey: purchaseKeyRef.current.key,
      });
      purchaseKeyRef.current = null;
      let emailStatus: "sent" | "failed" | undefined;
      if (delivery === "email" && giftcardClient.giftEmail) {
        try {
          await giftcardClient.giftEmail({
            sessionRef, code: purchase.code,
            email: giftEmailAddr.trim(), message: giftMessage.trim(),
          });
          emailStatus = "sent";
        } catch { emailStatus = "failed"; }
      }
      setPurchaseState({ kind: "success", purchase, emailStatus });
      props.onWalletMutation?.();
      // The sent list changed; refetch next time 我的赠礼 opens.
      setMyGiftsState({ kind: "idle" });
    } catch (error) {
      const code = error instanceof PortalGiftcardClientError ? error.code : "request_failed";
      if (code === "invalid_session") props.onSessionInvalid?.();
      // Keep the key: retrying this confirm replays, never re-charges.
      setPurchaseState({ kind: "error", code });
    } finally {
      purchaseInFlightRef.current = false;
    }
  }

  async function confirmReissue(item: PortalGiftcardMyGift) {
    if (!giftcardClient?.reissue || !sessionRef) return;
    if (reissueInFlightRef.current.has(item.purchaseRef)) return;
    reissueKeysRef.current[item.purchaseRef] ??=
      `giftcard-reissue-${crypto.randomUUID()}`;
    reissueInFlightRef.current.add(item.purchaseRef);
    setReissueStates((prev) => ({ ...prev, [item.purchaseRef]: { kind: "sending" } }));
    try {
      const result = await giftcardClient.reissue({
        sessionRef,
        purchaseRef: item.purchaseRef,
        idempotencyKey: reissueKeysRef.current[item.purchaseRef],
      });
      delete reissueKeysRef.current[item.purchaseRef];
      setReissueStates((prev) => ({ ...prev, [item.purchaseRef]: { kind: "done", result } }));
      void loadMyGifts(true);
    } catch (error) {
      const code = error instanceof PortalGiftcardClientError ? error.code : "request_failed";
      if (code === "invalid_session") props.onSessionInvalid?.();
      setReissueStates((prev) => ({ ...prev, [item.purchaseRef]: { kind: "error", code } }));
    } finally {
      reissueInFlightRef.current.delete(item.purchaseRef);
    }
  }

  function openThemePreview(id: GiftcardMallAppearanceId, anchor?: Element | null) {
    // Appearance choice is decoupled from products: selecting a theme
    // never touches the catalog filter or a chosen product.
    // Remember every scrollable ancestor (the portal shell scrolls an
    // inner region on mobile) so closing restores the exact position.
    const scrollers: { element: Element; top: number }[] = [];
    let node = anchor?.parentElement ?? null;
    while (node) {
      if (node.scrollHeight > node.clientHeight && node.scrollTop > 0) {
        scrollers.push({ element: node, top: node.scrollTop });
      }
      node = node.parentElement;
    }
    scrollBeforePreviewRef.current = { windowY: window.scrollY, scrollers };
    setAppearanceId(id);
    setThemePreviewId(id);
  }

  function closeThemePreview() {
    setThemePreviewId(null);
    const saved = scrollBeforePreviewRef.current;
    scrollBeforePreviewRef.current = null;
    if (saved) {
      // The overlay never unmounts the page; restoring explicitly
      // keeps the reader exactly where they opened the preview.
      requestAnimationFrame(() => {
        try {
          window.scrollTo(0, saved.windowY);
          for (const { element, top } of saved.scrollers) element.scrollTop = top;
        } catch { /* non-browser env */ }
      });
    }
  }

  const tabs: { id: Tab; zh: string; en: string }[] = [
    { id: "mall", zh: "礼品卡商城", en: "Gift Mall" },
    { id: "redeem", zh: "礼品卡兑换", en: "Redeem" },
    { id: "mine", zh: "我的赠礼", en: "My Gifts" },
  ];

  const bannerBenefits = [
    {
      label: zh ? "赠礼折扣" : "Gift discount",
      value: rewardConfig
        ? (zh ? `享 ${100 - rewardConfig.discountPercent}% 价格` : `${rewardConfig.discountPercent}% off`)
        : (zh ? "待接入" : "Pending"),
    },
    {
      label: zh ? "好友权益" : "Friend benefit",
      value: rewardConfig
        ? (zh ? `${rewardConfig.recipientRewardPercent}% 领取奖励` : `${rewardConfig.recipientRewardPercent}% claim reward`)
        : (zh ? "所赠套餐权益" : "Gifted plan benefit"),
    },
    {
      label: zh ? "购买者奖励" : "Buyer reward",
      value: rewardConfig
        ? (zh ? `${rewardConfig.buyerRewardPercent}% 资源奖励` : `${rewardConfig.buyerRewardPercent}% resource reward`)
        : (zh ? "待接入" : "Pending"),
    },
  ];

  return (
    <section className="portal-giftmall" aria-label={zh ? "礼品卡商城" : "Gift card mall"}>
      <div className="portal-giftmall__head">
        <div>
          <h2>{zh ? "礼品卡商城" : "Gift Card Mall"}</h2>
          <p>{zh ? "购买优惠礼品卡赠送他人" : "Buy a gift card and send it to someone else"}</p>
        </div>
        <div className="portal-giftmall__tabs" role="tablist"
          aria-label={zh ? "礼品卡" : "Gift cards"}>
          {tabs.map((item) => (
            <button key={item.id} type="button" role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? "is-active" : undefined}
              onClick={() => setTab(item.id)}>
              {zh ? item.zh : item.en}
            </button>
          ))}
        </div>
      </div>

      {tab === "redeem" ? (
        <PortalGiftcardPanel
          locale={locale}
          giftcardClient={props.giftcardClient ?? null}
          sessionRef={sessionRef}
          sessionGeneration={props.sessionGeneration}
          initialCode={props.initialCode ?? null}
          alreadyOpened={props.alreadyOpened}
          preview={props.preview}
          onOpened={props.onOpened}
          accountLabel={props.accountLabel}
          onCodeConsumed={props.onCodeConsumed}
          onSessionInvalid={props.onSessionInvalid}
          onOpenWallet={props.onOpenWallet}
          onOpenSupport={props.onOpenSupport}
          onWalletMutation={props.onWalletMutation}
          onOpenOverview={props.onOpenOverview}
          onCredited={props.onCredited}
        />
      ) : null}

      {tab === "mine" ? (
        <div className="portal-giftmall__mine">
          <div className="portal-giftmall__stats">
            {[
              { label: zh ? "已赠送" : "Sent",
                value: myGiftsState.kind === "ready" ? myGiftsState.data.stats.sent : "—" },
              { label: zh ? "待领取" : "Pending",
                value: myGiftsState.kind === "ready" ? myGiftsState.data.stats.pending : "—" },
              { label: zh ? "已领取" : "Claimed",
                value: myGiftsState.kind === "ready" ? myGiftsState.data.stats.claimed : "—" },
              // Reward rules are still not configured server-side;
              // this stays an honest 待接入, never an invented number.
              { label: zh ? "累计奖励" : "Rewards", value: zh ? "待接入" : "Pending" },
            ].map((stat) => (
              <div key={stat.label} className="portal-giftmall__stat">
                <span>{stat.label}</span>
                <strong>{stat.value}</strong>
              </div>
            ))}
          </div>
          {!myGiftsWired ? (
            <p className="portal-giftmall__notice" role="status">
              {zh
                ? "我的赠礼记录接口尚未接入，接入后这里会显示你赠送的礼品卡与领取状态。"
                : "My-gifts records are not connected yet; your sent cards and claim status will appear here once they are."}
            </p>
          ) : myGiftsState.kind === "loading" || myGiftsState.kind === "idle" ? (
            <p className="portal-giftmall__notice" role="status" aria-busy="true">
              {zh ? "正在读取我的赠礼…" : "Loading your gifts…"}
            </p>
          ) : myGiftsState.kind === "error" ? (
            <div className="portal-giftmall__notice" role="alert">
              <span>{myGiftsState.code === "not_enabled"
                ? (zh ? "我的赠礼暂未开放。" : "My gifts is not open yet.")
                : (zh ? "我的赠礼读取失败，请稍后重试。" : "Could not load your gifts. Try again later.")}</span>
              <button type="button" className="is-secondary"
                onClick={() => void loadMyGifts()}>
                <RefreshCw aria-hidden="true" />
                {zh ? "重试" : "Retry"}
              </button>
            </div>
          ) : myGiftsState.data.items.length === 0 ? (
            <p className="portal-giftmall__notice" role="status">
              {zh
                ? "你还没有赠送过礼品卡。在商城购买后，赠礼记录与领取状态会显示在这里。"
                : "You have not sent any gift cards yet. Purchases will appear here with their claim status."}
            </p>
          ) : (
            <ul className="portal-giftmall__mine-list">
              {myGiftsState.data.items.map((item) => {
                const reissue = reissueStates[item.purchaseRef];
                return (
                  <li key={item.purchaseRef} className="portal-giftmall__mine-item">
                    <div className="portal-giftmall__mine-main">
                      <div>
                        <strong>{item.title}</strong>
                        <span>
                          {zh
                            ? `${item.priceCoins} Coins · 购买于 ${formatClaimDate(item.createdAt, zh)}`
                            : `${item.priceCoins} Coins · bought ${formatClaimDate(item.createdAt, zh)}`}
                        </span>
                        <span>
                          {item.claimedAt
                            ? (zh
                              ? `领取于 ${formatClaimDate(item.claimedAt, zh)}`
                              : `Claimed ${formatClaimDate(item.claimedAt, zh)}`)
                            : (zh
                              ? `领取截止 ${formatClaimDate(item.claimEndAt, zh)}`
                              : `Claim by ${formatClaimDate(item.claimEndAt, zh)}`)}
                        </span>
                      </div>
                      <em className="portal-giftmall__mine-status">
                        {giftStatusLabel(item, zh)}
                      </em>
                    </div>
                    {isReissuable(item) && giftcardClient?.reissue ? (
                      <div className="portal-giftmall__mine-actions">
                        {reissue?.kind === "confirming" ? (
                          <>
                            <span role="status">
                              {zh
                                ? "重新生成后，旧领取链接将立即失效。确认重新生成？"
                                : "The old claim link stops working immediately. Regenerate?"}
                            </span>
                            <button type="button" className="is-primary"
                              onClick={() => void confirmReissue(item)}>
                              {zh ? "确认重新生成" : "Regenerate"}
                            </button>
                            <button type="button" className="is-secondary"
                              onClick={() => setReissueStates((prev) => {
                                const next = { ...prev };
                                delete next[item.purchaseRef];
                                return next;
                              })}>
                              {zh ? "取消" : "Cancel"}
                            </button>
                          </>
                        ) : (
                          <button type="button" className="is-secondary"
                            disabled={reissue?.kind === "sending"}
                            onClick={() => setReissueStates((prev) => ({
                              ...prev, [item.purchaseRef]: { kind: "confirming" },
                            }))}>
                            <RefreshCw aria-hidden="true" />
                            {reissue?.kind === "sending"
                              ? (zh ? "正在重新生成…" : "Regenerating…")
                              : (zh ? "重新生成领取链接" : "Regenerate claim link")}
                          </button>
                        )}
                      </div>
                    ) : null}
                    {reissue?.kind === "error" ? (
                      <p className="portal-giftmall__error" role="alert">
                        {purchaseErrorCopy(reissue.code, zh)}
                      </p>
                    ) : null}
                    {reissue?.kind === "done" ? (
                      <div className="portal-giftmall__reissued">
                        <p role="status">
                          {zh
                            ? `新领取链接已生成，旧链接已失效。领取截止 ${formatClaimDate(reissue.result.claimEndAt, zh)}，请把新链接发给朋友。`
                            : `New claim link created; the old one no longer works. Claim by ${formatClaimDate(reissue.result.claimEndAt, zh)}.`}
                        </p>
                        <ClaimLinkBlock code={reissue.result.code} zh={zh}
                          copyKey={`reissue:${item.purchaseRef}`}
                          copiedKey={copiedKey} onCopied={setCopiedKey} />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {tab === "mall" ? (
        <>
          <div className="portal-giftmall__banner">
            <div className="portal-giftmall__banner-main">
              <img src="/assets/giftcard-themes/tech-future.webp" alt=""
                aria-hidden="true" loading="lazy" decoding="async"
                width={144} height={144} />
              <div>
                <strong>{zh ? "购买礼品卡 · 赠好友 · 赢奖励" : "Buy a gift card · gift a friend · earn rewards"}</strong>
                <p>
                  {rewardConfig
                    ? (zh
                      ? "优惠与奖励按服务端活动配置展示，购买时以确认订单为准。"
                      : "Discounts and rewards follow the server campaign config; the confirmed order governs.")
                    : (zh
                      ? "优惠与奖励比例以活动规则为准，服务端配置接入后在此展示。"
                      : "Discount and reward rates follow the campaign rules and will show here once server config is connected.")}
                </p>
                <p className="portal-giftmall__banner-note">
                  <ShieldCheck aria-hidden="true" />
                  {zh ? "仅限赠送其他账户，本人不可兑换。" : "For another account only; the buyer cannot redeem it."}
                </p>
              </div>
            </div>
            <ul className="portal-giftmall__banner-benefits">
              {bannerBenefits.map((item) => (
                <li key={item.label}>
                  <span>{item.label}</span>
                  <strong>{item.value}</strong>
                </li>
              ))}
            </ul>
          </div>

          <ol className="portal-giftmall__flow"
            aria-label={zh ? "赠礼流程" : "Gifting flow"}>
            {[zh ? "选择套餐" : "Choose a plan",
              zh ? "选择包装" : "Choose packaging",
              zh ? "购买并赠送" : "Buy and gift"].map((label, index) => (
              <li key={label}>
                <span aria-hidden="true">{index + 1}</span>
                {label}
                {index < 2 ? <ChevronRight aria-hidden="true" /> : null}
              </li>
            ))}
            <li className="portal-giftmall__flow-note">
              {zh ? "仅扣已购 Coins，赠送币/奖励币不能购买" : "Purchased Coins only; bonus/reward Coins cannot buy"}
            </li>
          </ol>

          <div className="portal-giftmall__filters" role="group"
            aria-label={zh ? "商品分类" : "Categories"}>
            {CATEGORIES.map((item) => (
              <button key={item.id} type="button"
                aria-pressed={category === item.id}
                className={category === item.id ? "is-active" : undefined}
                onClick={() => setCategory(item.id)}>
                {zh ? item.zh : item.en}
              </button>
            ))}
          </div>

          {catalog.status === "loading" ? (
            <div className="portal-giftmall__grid" aria-busy="true"
              aria-label={zh ? "正在读取商品目录" : "Loading the catalog"}>
              {[0, 1, 2].map((index) => (
                <div key={index} className="portal-giftmall__card portal-giftmall__card--skeleton"
                  aria-hidden="true">
                  <div className="portal-giftmall__face portal-giftmall__skeleton-block" />
                  <div className="portal-giftmall__skeleton-line is-title" />
                  <div className="portal-giftmall__skeleton-line" />
                  <div className="portal-giftmall__skeleton-line" />
                  <div className="portal-giftmall__skeleton-line is-button" />
                </div>
              ))}
            </div>
          ) : catalog.status !== "ready" || products.length === 0 ? (
            <p className="portal-giftmall__notice" role="status">
              {catalog.status === "error"
                ? (zh ? "商品目录读取失败，请稍后重试。" : "Could not load the catalog. Try again later.")
                : (zh ? "暂无可赠送的商品，商品目录接入后在此展示。" : "No giftable products yet; they will appear here once the catalog is connected.")}
            </p>
          ) : (
            <div className="portal-giftmall__grid">
              {products.map((product) => {
                const name = giftcardMallDisplayName(product, zh);
                return (
                  <article key={product.offerRef} className="portal-giftmall__card">
                    <CardFace appearance={appearance} zh={zh}
                      headline={giftcardMallTrafficLabel(product, zh)}
                      tag={categoryLabel(product.category, zh)} />
                    <h3>{name}</h3>
                    <div className="portal-giftmall__price">
                      <strong>{product.priceCoins}</strong>
                      <span>Coins</span>
                      {product.discountBasisPoints > 0 ? (
                        <em>{zh
                          ? `服务端折扣 ${product.discountBasisPoints / 100}%`
                          : `${product.discountBasisPoints / 100}% server discount`}</em>
                      ) : null}
                    </div>
                    <dl className="portal-giftmall__benefits">
                      <div>
                        <dt>{zh ? "好友获得" : "Friend gets"}</dt>
                        <dd>{giftcardMallFriendBenefit(product, zh)}</dd>
                      </div>
                      <div>
                        <dt>{zh ? "你的预计奖励" : "Your est. reward"}</dt>
                        <dd>{buyerRewardText}</dd>
                      </div>
                    </dl>
                    <button type="button" className="portal-giftmall__buy"
                      aria-label={zh ? `选择包装并购买 ${name}` : `Choose packaging and buy ${name}`}
                      onClick={() => openDrawer(product)}>
                      <Gift aria-hidden="true" />
                      {zh ? "选择包装并购买" : "Choose packaging & buy"}
                    </button>
                  </article>
                );
              })}
            </div>
          )}

          <div className="portal-giftmall__themes">
            <div className="portal-giftmall__themes-head">
              <h3>{zh ? "礼品卡外观" : "Card appearances"}</h3>
              <p>{zh
                ? "六种包装外观与商品独立选择，点击查看完整卡面；待接入外观的动态预览暂不可用。"
                : "Six appearances, chosen independently of the product. Tap for the full card face; dynamic preview is unavailable for pending appearances."}</p>
            </div>
            <div className="portal-giftmall__themes-grid">
              {GIFTCARD_MALL_APPEARANCES.map((item) => {
                const name = zh ? item.nameZh : item.nameEn;
                const status = appearanceStatus(item, zh);
                return (
                  <button key={item.id} type="button"
                    aria-pressed={appearanceId === item.id}
                    aria-label={zh ? `${name}外观预览（${status}）` : `${name} appearance preview (${status})`}
                    className={appearanceId === item.id ? "is-active" : undefined}
                    onClick={(event) => openThemePreview(item.id, event.currentTarget)}>
                    <span className="portal-giftmall__theme-thumb"
                      style={{ background: item.gradient }}>
                      <img src={item.art} alt="" aria-hidden="true"
                        loading="lazy" decoding="async" width={320} height={200} />
                      <em aria-hidden="true">{zh ? "点击预览" : "Preview"}</em>
                    </span>
                    <span className="portal-giftmall__theme-meta">
                      <strong>{name}</strong>
                      <em className={item.snapshotThemeId ? "is-ready" : "is-pending"}>{status}</em>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      ) : null}

      {themePreview ? createPortal(
        <div className="portal-v2-shell portal-giftmall-portal">
        <div className="portal-giftmall__scrim portal-giftmall__scrim--center"
          onClick={closeThemePreview}>
          <div role="dialog" aria-modal="true"
            aria-label={zh
              ? `${themePreview.nameZh}完整卡面预览`
              : `${themePreview.nameEn} full card preview`}
            className="portal-giftmall__theme-dialog"
            onClick={(event) => event.stopPropagation()}>
            <div className="portal-giftmall__drawer-head">
              <h3>{zh ? themePreview.nameZh : themePreview.nameEn}</h3>
              <button type="button" aria-label={zh ? "关闭" : "Close"}
                onClick={closeThemePreview}>
                <X aria-hidden="true" />
              </button>
            </div>
            <CardFace appearance={themePreview} zh={zh}
              headline={zh ? themePreview.nameZh : themePreview.nameEn}
              tag={appearanceStatus(themePreview, zh)} />
            <p className="portal-giftmall__theme-note">
              {themePreview.snapshotThemeId
                ? (zh
                  ? "此外观已接入，可预览动态开箱效果；外观与商品独立选择，任意套餐都可搭配。"
                  : "This appearance is connected and can preview the dynamic opening; it pairs with any plan.")
                : (zh
                  ? "此外观的后端快照尚未注册，动态开箱预览待接入；当前仅展示卡面效果，不会生成礼品卡。"
                  : "This appearance has no backend snapshot yet, so the dynamic opening preview is pending; this only shows the card face.")}
            </p>
            <div className="portal-giftmall__theme-actions">
              <button type="button" className="is-secondary"
                disabled={!themePreview.snapshotThemeId}
                onClick={() => setNovaPreview({
                  appearanceId: themePreview.id, product: null,
                })}>
                <Sparkles aria-hidden="true" />
                {themePreview.snapshotThemeId
                  ? (zh ? "动态开箱预览" : "Dynamic opening preview")
                  : (zh ? "动态开箱预览（待接入）" : "Dynamic preview (pending)")}
              </button>
              <button type="button" className="is-primary" onClick={closeThemePreview}>
                {zh ? "使用此外观" : "Use this appearance"}
              </button>
            </div>
          </div>
        </div>
        </div>, document.body) : null}

      {selected ? createPortal(
        <div className="portal-v2-shell portal-giftmall-portal">
        <div className="portal-giftmall__scrim" onClick={closeDrawer}>
          <div ref={drawerRef} tabIndex={-1} role="dialog" aria-modal="true"
            aria-label={zh ? "购买礼品卡" : "Buy a gift card"}
            className="portal-giftmall__drawer"
            onClick={(event) => event.stopPropagation()}>
            <div className="portal-giftmall__drawer-head">
              <h3>{zh ? "赠送礼品卡" : "Gift this card"}</h3>
              <button type="button" aria-label={zh ? "关闭" : "Close"}
                onClick={closeDrawer}>
                <X aria-hidden="true" />
              </button>
            </div>

            <div className="portal-giftmall__drawer-body">
              <div className="portal-giftmall__drawer-product">
                <div>
                  <strong>{giftcardMallDisplayName(selected, zh)}</strong>
                  <span>{giftcardMallFriendBenefit(selected, zh)}</span>
                </div>
                <div className="portal-giftmall__price">
                  <strong>{selected.priceCoins}</strong>
                  <span>Coins</span>
                </div>
              </div>

              <ol className="portal-giftmall__steps">
                {[zh ? "选择包装" : "Packaging", zh ? "赠送方式" : "Delivery", zh ? "确认订单" : "Confirm"].map(
                  (label, index) => (
                    <li key={label} aria-current={step === index + 1 ? "step" : undefined}
                      className={step === index + 1 ? "is-active" : undefined}>
                      {index + 1}. {label}
                    </li>
                  ))}
              </ol>

              <CardFace appearance={appearance} zh={zh}
                headline={giftcardMallTrafficLabel(selected, zh)}
                tag={zh ? appearance.nameZh : appearance.nameEn} />
              <button type="button" className="portal-giftmall__preview-btn"
                disabled={!appearance.snapshotThemeId}
                onClick={() => setNovaPreview({
                  appearanceId: appearance.id, product: selected,
                })}>
                <Sparkles aria-hidden="true" />
                {appearance.snapshotThemeId
                  ? (zh ? "预览动态开箱效果" : "Preview the dynamic opening")
                  : (zh ? "动态开箱预览（此外观待接入）" : "Dynamic preview (appearance pending)")}
              </button>

              {step === 1 ? (
                <div className="portal-giftmall__appearances" role="group"
                  aria-label={zh ? "选择包装外观" : "Choose packaging"}>
                  {GIFTCARD_MALL_APPEARANCES.map((item) => {
                    const name = zh ? item.nameZh : item.nameEn;
                    const status = appearanceStatus(item, zh);
                    const active = appearanceId === item.id;
                    return (
                      <button key={item.id} type="button"
                        aria-pressed={active}
                        aria-label={`${name}（${status}）`}
                        className={active ? "is-active" : undefined}
                        onClick={() => { setAppearanceId(item.id); setPurchaseState({ kind: "idle" }); }}>
                        <span className="portal-giftmall__theme-thumb"
                          style={{ background: item.gradient }}>
                          <img src={item.art} alt="" aria-hidden="true"
                            loading="lazy" decoding="async" width={320} height={200} />
                          {active ? (
                            <em className="portal-giftmall__check" aria-hidden="true">
                              <Check aria-hidden="true" />
                            </em>
                          ) : null}
                        </span>
                        <span className="portal-giftmall__theme-meta">
                          <strong>{name}</strong>
                          <em className={item.snapshotThemeId ? "is-ready" : "is-pending"}>{status}</em>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {step === 2 ? (
                <div className="portal-giftmall__delivery" role="group"
                  aria-label={zh ? "赠送方式" : "Delivery method"}>
                  <button type="button" aria-pressed={delivery === "link"}
                    className={delivery === "link" ? "is-active" : undefined}
                    onClick={() => setDelivery("link")}>
                    <Link2 aria-hidden="true" />
                    {zh ? "链接赠送" : "Share link"}
                  </button>
                  <button type="button" aria-pressed={delivery === "qr"}
                    className={delivery === "qr" ? "is-active" : undefined}
                    onClick={() => setDelivery("qr")}>
                    <QrCode aria-hidden="true" />
                    {zh ? "二维码赠送" : "QR code"}
                  </button>
                  <button type="button" aria-pressed={delivery === "email"}
                    className={delivery === "email" ? "is-active" : undefined}
                    onClick={() => setDelivery("email")}>
                    <Mail aria-hidden="true" />
                    {zh ? "邮箱赠送" : "Email"}
                  </button>
                  {delivery === "email" ? (
                    <div className="portal-giftmall__email-fields">
                      <label>{zh ? "朋友邮箱" : "Friend's email"}
                        <input type="email" value={giftEmailAddr}
                          placeholder="friend@example.com"
                          onChange={(e) => setGiftEmailAddr(e.target.value)} />
                      </label>
                      <label>{zh ? "留言（可选，最多 200 字）" : "Message (optional, max 200)"}
                        <input value={giftMessage} maxLength={200}
                          placeholder={zh ? "例如：生日快乐！" : "e.g. Happy birthday!"}
                          onChange={(e) => setGiftMessage(e.target.value)} />
                      </label>
                      <p>{zh ? "购买成功后自动把领取链接发到该邮箱；邮箱只是投递方式，对方不必用该邮箱注册，谁拿到链接谁领取。" : "After purchase the claim link is emailed there; the address does not restrict claiming."}</p>
                    </div>
                  ) : null}
                  <p>
                    {zh
                      ? "好友打开链接或扫码即可领取；仅限赠送其他账户，本人不可兑换。"
                      : "Your friend opens the link or scans the code to claim; another account only."}
                  </p>
                </div>
              ) : null}

              {step === 3 && purchaseState.kind !== "success" ? (
                <div className="portal-giftmall__confirm">
                  <dl>
                    <div><dt>{zh ? "商品" : "Product"}</dt>
                      <dd>{giftcardMallDisplayName(selected, zh)}</dd></div>
                    <div><dt>{zh ? "包装" : "Packaging"}</dt>
                      <dd>{zh ? appearance.nameZh : appearance.nameEn}
                        {`（${appearanceStatus(appearance, zh)}）`}</dd></div>
                    <div><dt>{zh ? "赠送方式" : "Delivery"}</dt>
                      <dd>{delivery === "link" ? (zh ? "链接" : "Link") : delivery === "qr" ? (zh ? "二维码" : "QR code") : `${zh ? "邮箱" : "Email"} ${giftEmailAddr.trim()}`}</dd></div>
                    <div><dt>{zh ? "好友权益" : "Friend benefit"}</dt>
                      <dd>{giftcardMallFriendBenefit(selected, zh)}</dd></div>
                    <div><dt>{zh ? "你的预计奖励" : "Your est. reward"}</dt>
                      <dd>{buyerRewardText}</dd></div>
                    <div><dt>{zh ? "目录价" : "Catalog price"}</dt>
                      <dd>{selected.priceCoins} Coins</dd></div>
                  </dl>
                  <p className="portal-giftmall__notice" role="status">
                    <ShieldCheck aria-hidden="true" />
                    {zh
                      ? `确认后将从你的已购 Coins（paid）中扣除 ${selected.priceCoins} Coins；赠送币和奖励币不能购买礼品卡。仅限赠送其他账户，本人不可兑换；好友须在 90 天内领取，过期未领取将失效。`
                      : `Confirming deducts ${selected.priceCoins} purchased Coins (paid) only; bonus and reward Coins cannot buy gift cards. Another account only — the buyer cannot redeem it — and your friend must claim within 90 days.`}
                  </p>
                  {!appearance.snapshotThemeId ? (
                    <p className="portal-giftmall__error" role="alert">
                      {zh
                        ? `「${appearance.nameZh}」外观待接入，暂不能用此外观购买。请返回第一步换一个已接入外观。`
                        : `The ${appearance.nameEn} appearance is not connected yet and cannot be purchased. Go back and choose an available appearance.`}
                    </p>
                  ) : null}
                  {purchaseState.kind === "error" ? (
                    <div className="portal-giftmall__error" role="alert">
                      <span>{purchaseErrorCopy(purchaseState.code, zh)}</span>
                      {purchaseState.code === "insufficient_paid_coins" && props.onOpenWallet ? (
                        <button type="button" className="is-secondary"
                          onClick={() => { closeDrawer(); props.onOpenWallet?.(); }}>
                          {zh ? "去充值" : "Top up"}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {purchaseState.kind === "success" ? (
                <div className="portal-giftmall__success">
                  <p className="portal-giftmall__success-head" role="status">
                    <Check aria-hidden="true" />
                    {zh
                      ? `购买成功，已扣除 ${purchaseState.purchase.priceCoins} 已购 Coins。把领取链接或二维码发给朋友即可。`
                      : `Purchased — ${purchaseState.purchase.priceCoins} purchased Coins deducted. Send the claim link or QR code to your friend.`}
                  </p>
                  {purchaseState.emailStatus ? (
                    <p className="portal-giftmall__notice" role="status">
                      {purchaseState.emailStatus === "sent"
                        ? (zh ? `领取邮件已发送到 ${giftEmailAddr.trim()}。` : `Claim email sent to ${giftEmailAddr.trim()}.`)
                        : (zh ? "邮件发送失败，购买已成功不回滚；请复制下方领取链接手动发给朋友。" : "Email failed; purchase succeeded. Copy the claim link below instead.")}
                    </p>
                  ) : null}
                  <ClaimLinkBlock code={purchaseState.purchase.code} zh={zh}
                    copyKey="purchase" copiedKey={copiedKey} onCopied={setCopiedKey} />
                  <p className="portal-giftmall__notice" role="status">
                    <ShieldCheck aria-hidden="true" />
                    {zh
                      ? `领取截止 ${formatClaimDate(purchaseState.purchase.claimEndAt, zh)}（90 天内）。仅限赠送其他账户，本人不可兑换；谁持有链接谁就能领取，请勿转发给无关的人。链接丢失可在「我的赠礼」重新生成（旧链接失效）。`
                      : `Claim by ${formatClaimDate(purchaseState.purchase.claimEndAt, zh)} (within 90 days). Another account only; whoever holds the link can claim, so do not forward it. Lost it? Regenerate in My Gifts (the old link stops working).`}
                  </p>
                </div>
              ) : null}
            </div>

            <div className="portal-giftmall__drawer-foot">
              <dl className="portal-giftmall__drawer-summary">
                <div>
                  <dt>{zh ? "预计支付" : "Est. payment"}</dt>
                  <dd>{selected.priceCoins} Coins</dd>
                </div>
                <div>
                  <dt>{zh ? "好友权益" : "Friend benefit"}</dt>
                  <dd>{giftcardMallTrafficLabel(selected, zh)}</dd>
                </div>
                <div>
                  <dt>{zh ? "预计奖励" : "Est. reward"}</dt>
                  <dd>{buyerRewardShort}</dd>
                </div>
              </dl>
              <div className="portal-giftmall__drawer-actions">
                {purchaseState.kind === "success" ? (
                  <>
                    <button type="button" className="is-secondary"
                      onClick={() => { closeDrawer(); setTab("mine"); }}>
                      {zh ? "查看我的赠礼" : "View my gifts"}
                    </button>
                    <button type="button" className="is-primary" onClick={closeDrawer}>
                      {zh ? "完成" : "Done"}
                    </button>
                  </>
                ) : (
                  <>
                    {step > 1 ? (
                      <button type="button" className="is-secondary"
                        disabled={purchaseState.kind === "submitting"}
                        onClick={() => {
                          setPurchaseState({ kind: "idle" });
                          setStep((step - 1) as 1 | 2);
                        }}>
                        {zh ? "上一步" : "Back"}
                      </button>
                    ) : null}
                    {step < 3 ? (
                      <button type="button" className="is-primary"
                        disabled={step === 2 && delivery === "email"
                          && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(giftEmailAddr.trim())}
                        onClick={() => setStep((step + 1) as 2 | 3)}>
                        {zh ? "下一步" : "Next"}
                      </button>
                    ) : (
                      <button type="button" className="is-primary"
                        disabled={!appearance.snapshotThemeId
                          || !giftcardClient?.purchase || !sessionRef
                          || purchaseState.kind === "submitting"}
                        onClick={() => void confirmPurchase()}>
                        {purchaseState.kind === "submitting"
                          ? (zh ? "正在购买…" : "Purchasing…")
                          : !appearance.snapshotThemeId
                            ? (zh ? "此外观待接入，不能购买" : "Appearance pending — cannot buy")
                            : (zh
                              ? `确认订单 · 扣 ${selected.priceCoins} 已购 Coins`
                              : `Confirm · ${selected.priceCoins} purchased Coins`)}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
        </div>, document.body) : null}

      {novaPreview && novaAppearance?.snapshotThemeId ? (
        <Suspense fallback={null}>
          <GiftOpeningExperience
            locale={locale}
            theme={novaAppearance.snapshotThemeId}
            mode="preview"
            reward={{
              headline: novaPreview.product
                ? giftcardMallTrafficLabel(novaPreview.product, zh)
                : (zh ? novaAppearance.nameZh : novaAppearance.nameEn),
              detail: novaPreview.product
                ? giftcardMallDisplayName(novaPreview.product, zh)
                : (zh ? "礼品卡外观预览" : "Gift card appearance preview"),
              badge: zh ? "赠礼预览" : "Gift preview",
            }}
            onExit={() => setNovaPreview(null)}
            continueLabel={zh ? "返回" : "Back"}
            showExit
          />
        </Suspense>
      ) : null}
    </section>
  );
}
