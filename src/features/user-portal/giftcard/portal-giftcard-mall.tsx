import {
  Suspense, lazy, useEffect, useMemo, useRef, useState,
} from "react";
import {
  Gift, Link2, Package, QrCode, ShieldCheck, Sparkles, X,
} from "lucide-react";
import type { PortalCoinCommerceClient } from "../commerce/api-contract";
import type { PortalGiftcardClient } from "./giftcard-client";
import {
  GIFTCARD_MALL_APPEARANCES,
  giftcardMallAppearanceOf,
  giftcardMallProductOf,
  type GiftcardMallAppearanceId,
  type GiftcardMallCategory,
  type GiftcardMallProduct,
} from "./giftcard-mall-model";
import { PortalGiftcardPanel } from "./portal-giftcard-panel";

// Gift card mall (P1 UI, data-driven prototype).
//
// Honesty boundaries (P0 audit, 2026-12-14):
// - Products/prices/traffic come from the real server catalog
//   (commerce listOffers). No catalog -> honest empty state, never
//   hardcoded sample products in production.
// - There is no gift-purchase / issuance / my-gifts backend yet and
//   no server reward-ratio config. The banner therefore shows no
//   invented discount/reward percentages, the confirm step cannot
//   place an order or mint a link/QR, and 我的赠礼 shows the frame
//   with an explicit 未接入 note instead of fabricated numbers.
// - Redemption is the existing panel, untouched: the 兑换 tab renders
//   PortalGiftcardPanel with the same props the page always passed,
//   and a captured claim code still lands straight on that tab.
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
  const [delivery, setDelivery] = useState<"link" | "qr">("link");
  const [previewOpen, setPreviewOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!commerceClient || !sessionRef) {
      setCatalog({ status: "unavailable" });
      return;
    }
    let cancelled = false;
    setCatalog({ status: "loading" });
    commerceClient.listOffers({ sessionRef }).then((offers) => {
      if (!cancelled) {
        setCatalog({ status: "ready", products: offers.map(giftcardMallProductOf) });
      }
    }).catch(() => {
      if (!cancelled) setCatalog({ status: "error" });
    });
    return () => { cancelled = true; };
  }, [commerceClient, sessionRef]);

  useEffect(() => {
    if (!selected) return;
    drawerRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const products = useMemo(() => {
    if (catalog.status !== "ready") return [];
    return category === "all"
      ? catalog.products
      : catalog.products.filter((item) => item.category === category);
  }, [catalog, category]);

  const appearance = giftcardMallAppearanceOf(appearanceId);

  function openDrawer(product: GiftcardMallProduct) {
    setSelected(product);
    setStep(1);
    setDelivery("link");
  }

  const tabs: { id: Tab; zh: string; en: string }[] = [
    { id: "mall", zh: "礼品卡商城", en: "Gift Mall" },
    { id: "redeem", zh: "礼品卡兑换", en: "Redeem" },
    { id: "mine", zh: "我的赠礼", en: "My Gifts" },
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
              zh ? "已赠送" : "Sent",
              zh ? "待领取" : "Pending",
              zh ? "已领取" : "Claimed",
              zh ? "累计奖励" : "Rewards",
            ].map((label) => (
              <div key={label} className="portal-giftmall__stat">
                <span>{label}</span>
                <strong>—</strong>
              </div>
            ))}
          </div>
          <p className="portal-giftmall__notice" role="status">
            {zh
              ? "我的赠礼记录接口尚未接入，接入后这里会显示你赠送的礼品卡与领取状态。"
              : "My-gifts records are not connected yet; your sent cards and claim status will appear here once they are."}
          </p>
        </div>
      ) : null}

      {tab === "mall" ? (
        <>
          <div className="portal-giftmall__banner">
            <div>
              <strong>{zh ? "购买礼品卡 · 赠好友 · 赢奖励" : "Buy a gift card · gift a friend · earn rewards"}</strong>
              <p>
                {rewardConfig
                  ? (zh
                    ? `赠礼享 ${100 - rewardConfig.discountPercent}% 价格，好友领取奖励 ${rewardConfig.recipientRewardPercent}%，购买者奖励 ${rewardConfig.buyerRewardPercent}%。`
                    : `${rewardConfig.discountPercent}% off gifting, ${rewardConfig.recipientRewardPercent}% recipient reward, ${rewardConfig.buyerRewardPercent}% buyer reward.`)
                  : (zh
                    ? "优惠与奖励比例以活动规则为准，服务端配置接入后在此展示。"
                    : "Discount and reward rates follow the campaign rules and will show here once server config is connected.")}
              </p>
              <p className="portal-giftmall__banner-note">
                <ShieldCheck aria-hidden="true" />
                {zh ? "礼品卡仅限赠送其他账户使用，不能兑换到购买者本人账户。" : "Gift cards can only be redeemed by another account, not the buyer."}
              </p>
            </div>
            <Gift aria-hidden="true" className="portal-giftmall__banner-icon" />
          </div>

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
            <p className="portal-giftmall__notice" role="status">
              {zh ? "正在读取商品目录…" : "Loading the catalog…"}
            </p>
          ) : catalog.status !== "ready" || products.length === 0 ? (
            <p className="portal-giftmall__notice" role="status">
              {catalog.status === "error"
                ? (zh ? "商品目录读取失败，请稍后重试。" : "Could not load the catalog. Try again later.")
                : (zh ? "暂无可赠送的商品，商品目录接入后在此展示。" : "No giftable products yet; they will appear here once the catalog is connected.")}
            </p>
          ) : (
            <div className="portal-giftmall__grid">
              {products.map((product) => (
                <article key={product.offerRef} className="portal-giftmall__card">
                  <div className="portal-giftmall__card-face"
                    style={{ background: appearance.gradient }}>
                    <span>Flink · {zh ? "礼品卡" : "Gift Card"}</span>
                    <strong>
                      {product.trafficGb !== null
                        ? `${product.trafficGb}GB${product.category === "limited" ? "" : zh ? "/月" : "/mo"}`
                        : (zh ? product.titleZh : product.titleEn)}
                    </strong>
                    <em>{categoryLabel(product.category, zh)}</em>
                  </div>
                  <h3>{zh ? product.titleZh : product.titleEn}</h3>
                  <p>{zh ? product.summaryZh : product.summaryEn}</p>
                  <p className="portal-giftmall__meta">
                    {product.durationDays
                      ? (zh ? `${product.durationDays} 天` : `${product.durationDays} days`)
                      : product.neverExpires
                        ? (zh ? "不过期" : "Never expires")
                        : ""}
                    {product.discountBasisPoints > 0
                      ? (zh
                        ? ` · 服务端折扣 ${product.discountBasisPoints / 100}%`
                        : ` · ${product.discountBasisPoints / 100}% server discount`)
                      : ""}
                  </p>
                  <div className="portal-giftmall__card-foot">
                    <strong>{product.priceCoins} Coins</strong>
                    <button type="button" onClick={() => openDrawer(product)}>
                      {zh ? "赠送" : "Gift"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}

      {selected ? (
        <div className="portal-giftmall__scrim" onClick={() => setSelected(null)}>
          <div ref={drawerRef} tabIndex={-1} role="dialog" aria-modal="true"
            aria-label={zh ? "购买礼品卡" : "Buy a gift card"}
            className="portal-giftmall__drawer"
            onClick={(event) => event.stopPropagation()}>
            <div className="portal-giftmall__drawer-head">
              <h3>{zh ? "赠送礼品卡" : "Gift this card"}</h3>
              <button type="button" aria-label={zh ? "关闭" : "Close"}
                onClick={() => setSelected(null)}>
                <X aria-hidden="true" />
              </button>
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

            <div className="portal-giftmall__preview"
              style={{ background: appearance.gradient }}>
              <span>Flink · {zh ? "礼品卡" : "Gift Card"}</span>
              <strong>
                {selected.trafficGb !== null
                  ? `${selected.trafficGb}GB${selected.category === "limited" ? "" : zh ? "/月" : "/mo"}`
                  : (zh ? selected.titleZh : selected.titleEn)}
              </strong>
              <em>{zh ? selected.titleZh : selected.titleEn} · {selected.priceCoins} Coins</em>
            </div>
            <button type="button" className="portal-giftmall__preview-btn"
              onClick={() => setPreviewOpen(true)}>
              <Sparkles aria-hidden="true" />
              {zh ? "预览开箱效果" : "Preview the opening"}
            </button>

            {step === 1 ? (
              <div className="portal-giftmall__appearances" role="group"
                aria-label={zh ? "选择包装外观" : "Choose packaging"}>
                {GIFTCARD_MALL_APPEARANCES.map((item) => (
                  <button key={item.id} type="button"
                    aria-pressed={appearanceId === item.id}
                    className={appearanceId === item.id ? "is-active" : undefined}
                    onClick={() => setAppearanceId(item.id)}>
                    <span style={{ background: item.gradient }} aria-hidden="true" />
                    {zh ? item.nameZh : item.nameEn}
                  </button>
                ))}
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
                <p>
                  {zh
                    ? "好友打开链接或扫码即可领取；仅限赠送其他账户使用。"
                    : "Your friend opens the link or scans the code to claim; another account only."}
                </p>
              </div>
            ) : null}

            {step === 3 ? (
              <div className="portal-giftmall__confirm">
                <dl>
                  <div><dt>{zh ? "商品" : "Product"}</dt>
                    <dd>{zh ? selected.titleZh : selected.titleEn}</dd></div>
                  <div><dt>{zh ? "包装" : "Packaging"}</dt>
                    <dd>{zh ? appearance.nameZh : appearance.nameEn}</dd></div>
                  <div><dt>{zh ? "赠送方式" : "Delivery"}</dt>
                    <dd>{delivery === "link" ? (zh ? "链接" : "Link") : (zh ? "二维码" : "QR code")}</dd></div>
                  <div><dt>{zh ? "价格" : "Price"}</dt>
                    <dd>{selected.priceCoins} Coins</dd></div>
                </dl>
                <p className="portal-giftmall__notice" role="status">
                  <Package aria-hidden="true" />
                  {zh
                    ? "赠礼购买尚未接入支付与发卡，接入后可在此确认订单并生成赠送链接/二维码。现在不会扣费，也不会生成礼品卡。"
                    : "Gift purchase is not connected to payment or issuance yet. Nothing is charged and no card is created here."}
                </p>
              </div>
            ) : null}

            <div className="portal-giftmall__drawer-foot">
              {step > 1 ? (
                <button type="button" className="is-secondary"
                  onClick={() => setStep((step - 1) as 1 | 2)}>
                  {zh ? "上一步" : "Back"}
                </button>
              ) : null}
              {step < 3 ? (
                <button type="button" className="is-primary"
                  onClick={() => setStep((step + 1) as 2 | 3)}>
                  {zh ? "下一步" : "Next"}
                </button>
              ) : (
                <button type="button" className="is-primary" disabled>
                  {zh ? "确认订单（未接入）" : "Confirm order (not connected)"}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {previewOpen && selected ? (
        <Suspense fallback={null}>
          <GiftOpeningExperience
            locale={locale}
            theme={appearance.previewThemeId}
            mode="preview"
            reward={{
              headline: selected.trafficGb !== null
                ? `${selected.trafficGb}GB${selected.category === "limited" ? "" : zh ? "/月" : "/mo"}`
                : (zh ? selected.titleZh : selected.titleEn),
              detail: zh ? selected.titleZh : selected.titleEn,
              badge: zh ? "赠礼预览" : "Gift preview",
            }}
            onExit={() => setPreviewOpen(false)}
            continueLabel={zh ? "返回" : "Back"}
            showExit
          />
        </Suspense>
      ) : null}
    </section>
  );
}
