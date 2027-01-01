import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Clock,
  Coins,
  Gift,
  Headset,
  Info,
  Lock,
  LockOpen,
  ReceiptText,
  Scale,
  ShoppingBag,
  Undo2,
  Zap
} from "lucide-react";

import {
  formatPortalDateTime,
  portalCoinTypeLabel,
  portalLedgerCategoryLabel
} from "../portal-commerce-presentation";
import type {
  PortalWalletLedgerCategory,
  PortalWalletLedgerEntry,
  PortalWalletStatus,
  PortalWalletSummary
} from "./api-contract";
import type {
  PortalWalletLedgerPageError,
  PortalWalletReadModel,
  ReadState
} from "./use-portal-wallet-read-model";
import {
  PortalRechargeDialog,
  PortalRechargeOffers,
  PortalRechargePaymentMethodSwitch,
  type PortalRechargeModel
} from "../recharge";
import {
  formatPortalRechargeCheckoutAmount,
  portalRechargeEffectivePaymentMethods,
  resolvePortalRechargePaymentMethod
} from "../recharge/portal-recharge-presentation";
import { PortalOrderDropdown } from "../orders/portal-order-dropdown";

export type PortalWalletPanelProps = {
  locale: "zh" | "en";
  model: PortalWalletReadModel;
  rechargeModel?: PortalRechargeModel;
  /*
   * Wallet/orders merge (2026-12-12): "查看全部" leaves the wallet for
   * the merged order-activity page. The panel no longer keeps its own
   * full-activity view; the merged page owns the full ledger list,
   * pagination and bucket detail. Callers that omit the callback keep
   * the recent-5 list only.
   */
  onOpenOrderActivity?: () => void;
  /*
   * Support summon (2026-12-12): the caller routes this to the global
   * support popup once the guide round lands, and to the existing
   * support view before that. The wallet never navigates by itself.
   */
  onOpenSupport?: () => void;
};

const RECENT_LEDGER_LIMIT = 5;

/*
 * Recent-bill type filter. The ledger API takes no category parameter,
 * so filtering is local over the already-loaded first page (25 rows);
 * switching the filter never issues a request. Groups only bucket the
 * real ledger categories — nothing is renamed into a status the
 * server did not report.
 */
type LedgerFilterId = "all" | "credit" | "consumed" | "held" | "expired";

const LEDGER_FILTER_CATEGORIES: Record<
  Exclude<LedgerFilterId, "all">,
  PortalWalletLedgerCategory[]
> = {
  credit: ["credit", "pending_to_available"],
  consumed: ["held_to_consumed", "giftcard_purchase_debit"],
  held: ["available_to_held", "held_to_available", "held_to_expired"],
  expired: [
    "available_to_expired",
    "pending_to_reversed",
    "available_to_reversed"
  ]
};

function ledgerFilterLabel(filter: LedgerFilterId, zh: boolean) {
  const labels = zh
    ? {
        all: "全部类型",
        credit: "Coins 入账",
        consumed: "消费完成",
        held: "订单预留",
        expired: "到期与撤回"
      }
    : {
        all: "All types",
        credit: "Coins credited",
        consumed: "Purchase completed",
        held: "Order reserved",
        expired: "Expired and reversed"
      };
  return labels[filter];
}

const LEDGER_CATEGORY_ICONS: Record<PortalWalletLedgerCategory, typeof Coins> = {
  credit: ArrowDownToLine,
  pending_to_available: CircleCheck,
  available_to_held: Lock,
  held_to_available: LockOpen,
  held_to_consumed: ShoppingBag,
  held_to_expired: Clock,
  available_to_expired: Clock,
  pending_to_reversed: Undo2,
  available_to_reversed: Undo2,
  giftcard_purchase_debit: Gift
};

function signedDelta(value: number) {
  return value > 0 ? `+${value}` : String(value);
}

function recentActivityDelta(entry: PortalWalletLedgerEntry) {
  if (entry.category === "credit") return entry.totalDeltaUnits;
  return entry.availableDeltaUnits !== 0
    ? entry.availableDeltaUnits
    : entry.totalDeltaUnits;
}

function LedgerTable({
  entries,
  locale
}: {
  entries: PortalWalletLedgerEntry[];
  locale: PortalWalletPanelProps["locale"];
}) {
  const zh = locale === "zh";
  return (
    <div className="portal-wallet-ledger-wrap portal-wallet-ledger-wrap--overview">
      <table
        className="portal-wallet-ledger portal-wallet-ledger--overview"
        aria-label={zh ? "近期 Coins 钱包流水" : "Recent Coins Wallet activity"}
      >
        <thead>
          <tr>
            <th scope="col">{zh ? "交易类型" : "Transaction type"}</th>
            <th scope="col">{zh ? "资产类型" : "Asset type"}</th>
            <th scope="col">{zh ? "发生时间" : "Occurred at"}</th>
            <th scope="col">{zh ? "变动金额" : "Amount"}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const delta = recentActivityDelta(entry);
            const tone = delta > 0 ? "positive" : delta < 0 ? "negative" : "zero";
            const Icon = LEDGER_CATEGORY_ICONS[entry.category];
            return (
              <tr key={entry.entryRef}>
                <td>
                  <span
                    className={`portal-wallet-ledger-icon portal-wallet-ledger-icon--${tone}`}
                    aria-hidden="true"
                  >
                    <Icon size={16} strokeWidth={1.8} />
                  </span>
                  {portalLedgerCategoryLabel(entry.category, locale)}
                </td>
                <td>{portalCoinTypeLabel(entry.coinType, locale)}</td>
                <td>
                  <time dateTime={entry.occurredAt}>
                    {formatPortalDateTime(entry.occurredAt, locale)}
                  </time>
                </td>
                <td>
                  <span className={`portal-wallet-ledger-delta portal-wallet-ledger-delta--${tone}`}>
                    {signedDelta(delta)}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/*
 * Loading placeholders keep the target geometry (headline, composition
 * track, four buckets / five ledger rows) so real data lands without a
 * layout jump and no interim "0 Coins" is ever shown.
 */
function SummarySkeleton({ locale }: { locale: PortalWalletPanelProps["locale"] }) {
  const zh = locale === "zh";
  return (
    <div
      className="portal-wallet-skeleton"
      role="status"
      aria-busy="true"
      aria-label={zh ? "正在加载钱包余额" : "Loading Wallet balance"}
    >
      <span className="portal-wallet-skeleton__bar portal-wallet-skeleton__bar--label" />
      <span className="portal-wallet-skeleton__bar portal-wallet-skeleton__bar--value" />
      <span className="portal-wallet-skeleton__track" />
      <span className="portal-wallet-skeleton__buckets">
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className="portal-wallet-skeleton__bucket">
            <span className="portal-wallet-skeleton__bar portal-wallet-skeleton__bar--bucket-value" />
            <span className="portal-wallet-skeleton__bar portal-wallet-skeleton__bar--bucket-label" />
          </span>
        ))}
      </span>
    </div>
  );
}

function LedgerSkeleton({ locale }: { locale: PortalWalletPanelProps["locale"] }) {
  const zh = locale === "zh";
  return (
    <div
      className="portal-wallet-skeleton portal-wallet-skeleton--ledger"
      role="status"
      aria-busy="true"
      aria-label={zh ? "正在加载钱包流水" : "Loading Wallet activity"}
    >
      {[0, 1, 2, 3, 4].map((index) => (
        <span key={index} className="portal-wallet-skeleton__row" />
      ))}
    </div>
  );
}

function LedgerState({
  locale,
  model,
  filter
}: PortalWalletPanelProps & { filter: LedgerFilterId }) {
  const zh = locale === "zh";
  const state: ReadState<PortalWalletLedgerEntry[]> = model.ledger;
  if (state.phase === "loading") {
    return <LedgerSkeleton locale={locale} />;
  }
  if (state.phase === "empty") {
    return (
      <>
        <WalletRefreshNotice locale={locale} error={model.ledgerRefreshError} source="ledger" onRetry={model.retryLedger} />
        <div className="portal-wallet-state" role="status">
          {zh ? "暂无钱包流水。" : "No Wallet activity yet."}
        </div>
      </>
    );
  }
  if (state.phase === "unavailable" || state.phase === "error") {
    const unavailable = state.phase === "unavailable";
    return (
      <div
        className="portal-wallet-state"
        role={unavailable ? "status" : "alert"}
      >
        <p>
          {unavailable
            ? zh
              ? "钱包流水暂不可用。"
              : "Wallet activity is unavailable."
            : zh
              ? "钱包流水加载失败。"
              : "Wallet activity could not be loaded."}
        </p>
        {state.retryable ? (
          <button type="button" onClick={model.retryLedger}>
            {zh ? "重试流水" : "Retry activity"}
          </button>
        ) : null}
      </div>
    );
  }
  const visible = (filter === "all"
    ? state.value
    : state.value.filter((entry) =>
        LEDGER_FILTER_CATEGORIES[filter].includes(entry.category)
      )
  ).slice(0, RECENT_LEDGER_LIMIT);
  return (
    <>
      <WalletRefreshNotice locale={locale} error={model.ledgerRefreshError} source="ledger" onRetry={model.retryLedger} />
      {visible.length === 0 ? (
        <div className="portal-wallet-state" role="status">
          {zh
            ? "近期没有这一类型的账单。查看全部可浏览完整记录。"
            : "No recent bills of this type. View all for the full history."}
        </div>
      ) : (
        <LedgerTable entries={visible} locale={locale} />
      )}
    </>
  );
}

function walletStatusLabel(
  status: PortalWalletStatus,
  locale: PortalWalletPanelProps["locale"]
) {
  const labels = locale === "zh"
    ? {
        not_created: "待首次入账",
        active: "账户正常",
        frozen: "已冻结",
        closed: "已关闭"
      }
    : {
        not_created: "Awaiting first credit",
        active: "Account active",
        frozen: "Frozen",
        closed: "Closed"
      };
  return labels[status];
}

function WalletRefreshNotice({ locale, error, source, onRetry }: {
  locale: PortalWalletPanelProps["locale"];
  error?: PortalWalletLedgerPageError | null;
  source: "summary" | "ledger";
  onRetry: () => void;
}) {
  if (!error) return null;
  const zh = locale === "zh";
  const summary = source === "summary";
  return (
    <div className="portal-wallet-state" role={error.phase === "unavailable" ? "status" : "alert"}>
      <p>{summary
        ? zh ? "余额更新失败，当前为上次数据。" : "Balance update failed. Showing the last available data."
        : zh ? "账单更新失败，当前为上次数据。" : "Activity update failed. Showing the last available data."}</p>
      {error.retryable ? (
        <button type="button" onClick={onRetry}>
          {summary ? zh ? "重试余额" : "Retry balance" : zh ? "重试流水" : "Retry activity"}
        </button>
      ) : null}
    </div>
  );
}

function SummaryState({
  locale,
  model,
  onOpenAssetGuide
}: PortalWalletPanelProps & { onOpenAssetGuide?: () => void }) {
  const zh = locale === "zh";
  const state = model.summary;
  if (state.phase === "loading") {
    return <SummarySkeleton locale={locale} />;
  }
  if (state.phase === "unavailable" || state.phase === "error") {
    const unavailable = state.phase === "unavailable";
    return (
      <div
        className="portal-wallet-state"
        role={unavailable ? "status" : "alert"}
      >
        <p>
          {unavailable
            ? zh
              ? "钱包余额暂不可用。"
              : "Wallet balance is unavailable."
            : zh
              ? "钱包余额加载失败。"
              : "Wallet balance could not be loaded."}
        </p>
        {state.retryable ? (
          <button type="button" onClick={model.retrySummary}>
            {zh ? "重试余额" : "Retry balance"}
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <>
      <WalletRefreshNotice locale={locale} error={model.summaryRefreshError} source="summary" onRetry={model.retrySummary} />
      {state.phase === "empty" ? (
        <p className="portal-wallet-state" role="status">
          {zh
            ? "尚无 Coins 入账。首次充值到账后，钱包将自动启用。"
            : "No Coins have been credited yet. Your Wallet will activate automatically after the first successful recharge."}
        </p>
      ) : null}
      <WalletSummary locale={locale} summary={state.value} onOpenAssetGuide={onOpenAssetGuide} />
    </>
  );
}

function WalletSummary({
  locale,
  summary,
  onOpenAssetGuide
}: {
  locale: PortalWalletPanelProps["locale"];
  summary: PortalWalletSummary;
  onOpenAssetGuide?: () => void;
}) {
  const zh = locale === "zh";
  /*
   * Composition denominator is purchased + bonus + reward available —
   * the same three buckets the server projection sums into
   * spendableUnits. Order reserves (heldUnits) and pending rewards
   * (pendingUnits) are reported separately and never enter the bar.
   */
  const composition = [
    {
      id: "paid",
      label: zh ? "已购可用" : "Purchased available",
      shortLabel: zh ? "已购" : "Purchased",
      value: summary.balances.paidCoins
    },
    {
      id: "bonus",
      label: zh ? "赠送可用" : "Bonus available",
      shortLabel: zh ? "赠送" : "Bonus",
      value: summary.balances.bonusCoins
    },
    {
      id: "reward",
      label: zh ? "奖励可用" : "Reward available",
      shortLabel: zh ? "奖励" : "Reward",
      value: summary.balances.rewardCoins
    }
  ] as const;
  const compositionTotal = composition.reduce(
    (sum, part) => sum + Math.max(0, part.value),
    0
  );
  const buckets = [
    ...composition,
    {
      id: "held",
      label: zh ? "订单预留" : "Order reserved",
      shortLabel: zh ? "订单预留" : "Order reserved",
      value: summary.heldUnits
    }
  ] as const;
  return (
    <>
      <div className="portal-wallet-spendable">
        <div className="portal-wallet-spendable__main">
          <span className="portal-wallet-spendable__label">
            {zh ? "可用余额" : "Spendable balance"}
            <CircleHelp
              aria-hidden="true"
              size={14}
              className="portal-wallet-spendable__hint"
            />
          </span>
          <span className="portal-wallet-spendable__value">
            <strong>{summary.spendableUnits}</strong>
            <span>Coins</span>
          </span>
        </div>
        <span
          className={`portal-wallet-status-pill portal-wallet-status-pill--${summary.status}`}
          role="status"
        >
          {summary.status === "active" ? (
            <Check aria-hidden="true" size={13} strokeWidth={3} />
          ) : null}
          {walletStatusLabel(summary.status, locale)}
        </span>
      </div>
      <div
        className="portal-wallet-composition"
        role="img"
        aria-label={zh
          ? `资产构成：${composition.map((part) => `${part.shortLabel} ${part.value} Coins`).join("，")}`
          : `Asset composition: ${composition.map((part) => `${part.shortLabel} ${part.value} Coins`).join(", ")}`}
      >
        {compositionTotal > 0
          ? composition
              .filter((part) => part.value > 0)
              .map((part) => {
                const percent = Math.min(
                  100,
                  Math.max(0, (part.value / compositionTotal) * 100)
                );
                return (
                  <span
                    key={part.id}
                    className={`portal-wallet-composition__segment portal-wallet-composition__segment--${part.id}`}
                    style={{ width: `${percent}%` }}
                    title={`${part.label} ${part.value} Coins`}
                  />
                );
              })
          : null}
      </div>
      <dl className="portal-wallet-balance-grid">
        {buckets.map((bucket) => (
          <div key={bucket.id}>
            <dd>{bucket.value}</dd>
            <dt>
              <span
                className={`portal-wallet-bucket-dot portal-wallet-bucket-dot--${bucket.id}`}
                aria-hidden="true"
              />
              {bucket.label}
            </dt>
          </div>
        ))}
      </dl>
      <div className="portal-wallet-pending-row">
        <p className="portal-wallet-pending-note">
          {zh ? "待确认奖励：" : "Pending rewards: "}
          <strong>{summary.pendingUnits ?? "—"}</strong>
          {zh
            ? " Coins，确认前不计入可用余额。"
            : " Coins — not counted in the spendable balance until confirmed."}
        </p>
        <button
          type="button"
          className="portal-wallet-asset-guide-link"
          onClick={() => onOpenAssetGuide?.()}
        >
          {zh ? "资产说明" : "Asset guide"}
          <ChevronRight aria-hidden="true" size={15} />
        </button>
      </div>
    </>
  );
}

/*
 * Right rail: the three wallet rules and the FAQ reuse only wording
 * already backed by the wallet guide / recharge dialog copy. No
 * expiry durations, credit timings or provider claims are invented.
 * The rule entries expand in place; the left column's "资产说明"
 * opens the first entry through ruleRequest so both surfaces share
 * one rules source.
 */
function WalletGuide({
  locale,
  onOpenSupport,
  ruleRequest
}: Pick<PortalWalletPanelProps, "locale" | "onOpenSupport"> & {
  ruleRequest?: { index: number; nonce: number } | null;
}) {
  const zh = locale === "zh";
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [openRule, setOpenRule] = useState<number | null>(null);
  const guideRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!ruleRequest) return;
    setOpenRule(ruleRequest.index);
    if (typeof guideRef.current?.scrollIntoView === "function") {
      guideRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [ruleRequest]);
  const rules = [
    {
      icon: Coins,
      title: zh ? "Coins 资产说明" : "Coins asset guide",
      description: zh
        ? "了解已购、赠送及奖励 Coins 的区别"
        : "How purchased, bonus and reward Coins differ",
      body: zh
        ? "已购 Coins 通过充值获得；赠送 Coins 可能有有效期；奖励 Coins 来自活动或推广奖励，待确认的奖励确认前不计入可用余额。"
        : "Purchased Coins come from recharge. Bonus Coins may have an expiry. Reward Coins come from promotions or referral rewards, and pending rewards do not count toward the spendable balance until confirmed."
    },
    {
      icon: Scale,
      title: zh ? "使用与抵扣规则" : "Usage and deduction rules",
      description: zh
        ? "了解 Coins 的适用范围及抵扣顺序"
        : "Where Coins apply and the deduction order",
      body: zh
        ? "商品可接受的 Coins 类型以商品详情为准；符合规则时，系统会优先使用较早到期的赠送 Coins。"
        : "Eligible Coin types are shown on each product. When the rules allow it, the system uses bonus Coins with an earlier expiry first."
    },
    {
      icon: CalendarClock,
      title: zh ? "有效期与订单预留" : "Expiry and order reserves",
      description: zh
        ? "了解资产有效期及订单占用说明"
        : "Asset expiry and how orders hold Coins",
      body: zh
        ? "赠送 Coins 可能有有效期。订单预留表示 Coins 正被订单处理占用，不是消费；订单处理完成后，预留会释放或转为消费，具体以订单状态为准。待确认奖励不等同于充值支付状态，充值进度请在订单中查看。"
        : "Bonus Coins may have an expiry. Order reserves mean Coins are being held while an order is processed, not a purchase; once the order finishes, the reserve is released or becomes a purchase, following the order status. Pending rewards are not recharge payment status. View recharge progress in Orders."
    }
  ];
  const faqs = [
    {
      question: zh ? "Coins 可以用来做什么？" : "What can Coins be used for?",
      answer: zh
        ? "Coins 可用于购买套餐商城中的商品；每个商品可接受的 Coins 类型以商品详情为准，符合规则时系统会优先使用较早到期的赠送 Coins。"
        : "Coins buy products in the plan marketplace. Eligible Coin types are shown on each product; when the rules allow it, bonus Coins with an earlier expiry are used first."
    },
    {
      question: zh ? "充值后多久到账？" : "How soon does a recharge arrive?",
      answer: zh
        ? "实际支付结果及 Coins 到账状态以系统为准；到账后余额会自动刷新，充值进度可在订单中查看。"
        : "The actual payment result and Coins credit status follow the system record. The balance refreshes automatically once credited, and recharge progress is visible in Orders."
    },
    {
      question: zh
        ? "已购、赠送和奖励 Coins 有什么区别？"
        : "How do purchased, bonus and reward Coins differ?",
      answer: zh
        ? "已购 Coins 通过充值获得；赠送 Coins 可能有有效期；奖励 Coins 来自活动或推广奖励，待确认的奖励确认前不计入可用余额。"
        : "Purchased Coins come from recharge. Bonus Coins may have an expiry. Reward Coins come from promotions or referral rewards, and pending rewards do not count toward the spendable balance until confirmed."
    },
    {
      question: zh ? "订单预留会占用多久？" : "How long are order reserves held?",
      answer: zh
        ? "订单预留表示 Coins 正被订单处理占用，不是消费；订单处理完成后，预留会释放或转为消费，具体以订单状态为准。"
        : "Order reserves are Coins held while an order is processed, not a purchase. Once the order finishes, the reserve is released or becomes a purchase, following the order status."
    },
    {
      question: zh ? "Coins 有有效期吗？" : "Do Coins expire?",
      answer: zh
        ? "赠送 Coins 可能有有效期；符合规则时，系统会优先使用较早到期的赠送 Coins。"
        : "Bonus Coins may have an expiry. When the rules allow it, the system uses bonus Coins with an earlier expiry first."
    }
  ];
  return (
    <aside
      ref={guideRef}
      aria-labelledby="portal-wallet-guide-heading"
      className="portal-wallet-guide"
    >
      <h3 id="portal-wallet-guide-heading" className="portal-wallet-guide__title">
        <span className="portal-wallet-guide__title-icon" aria-hidden="true">
          <Zap size={16} />
        </span>
        {zh ? "钱包使用指南" : "Wallet guide"}
      </h3>
      <div className="portal-wallet-guide__rules">
        {rules.map((rule, index) => {
          const Icon = rule.icon;
          const open = openRule === index;
          return (
            <div className="portal-wallet-guide__rule" key={rule.title}>
              <button
                type="button"
                className="portal-wallet-guide__rule-button"
                aria-expanded={open}
                aria-controls={`portal-wallet-rule-${index}`}
                onClick={() => setOpenRule(open ? null : index)}
              >
                <span className="portal-wallet-guide__rule-icon" aria-hidden="true">
                  <Icon size={19} strokeWidth={1.8} />
                </span>
                <span className="portal-wallet-guide__rule-text">
                  <strong>{rule.title}</strong>
                  <span>{rule.description}</span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  size={17}
                  className={open ? "portal-wallet-guide__rule-chevron--open" : "portal-wallet-guide__rule-chevron"}
                />
              </button>
              {open ? (
                <p id={`portal-wallet-rule-${index}`} className="portal-wallet-guide__rule-body">
                  {rule.body}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      <h4 className="portal-wallet-guide__faq-title">
        <CircleHelp aria-hidden="true" size={17} />
        {zh ? "常见问题" : "FAQ"}
      </h4>
      <div className="portal-wallet-guide__faq">
        {faqs.map((faq, index) => {
          const open = openFaq === index;
          return (
            <div className="portal-wallet-guide__faq-item" key={faq.question}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`portal-wallet-faq-${index}`}
                onClick={() => setOpenFaq(open ? null : index)}
              >
                <span>{faq.question}</span>
                <ChevronDown
                  aria-hidden="true"
                  size={16}
                  className={open ? "portal-wallet-guide__faq-chevron--open" : undefined}
                />
              </button>
              {open ? (
                <p id={`portal-wallet-faq-${index}`}>{faq.answer}</p>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="portal-wallet-guide__support">
        <span className="portal-wallet-guide__support-icon" aria-hidden="true">
          <Headset size={20} strokeWidth={1.8} />
        </span>
        <div>
          <strong>{zh ? "还有其他问题？" : "Still have questions?"}</strong>
          <p>
            {zh
              ? "我们的支持团队随时为您提供帮助。"
              : "Our support team is here to help."}
          </p>
        </div>
        <button
          type="button"
          className="portal-wallet-guide__support-button"
          aria-label={zh ? "联系支持中心" : "Contact support center"}
          onClick={() => onOpenSupport?.()}
        >
          {zh ? "联系支持中心" : "Contact support"}
          <ChevronRight aria-hidden="true" size={15} />
        </button>
      </div>
    </aside>
  );
}

export function PortalWalletPanel({
  locale,
  model,
  rechargeModel,
  onOpenOrderActivity,
  onOpenSupport
}: PortalWalletPanelProps) {
  const zh = locale === "zh";
  const [selectedOfferRef, setSelectedOfferRef] = useState<string | null>(null);
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilterId>("all");
  const [ruleRequest, setRuleRequest] = useState<{ index: number; nonce: number } | null>(null);
  /*
   * Double-submit guard for the capsule button: the recharge model
   * flips busy once creation starts, but two clicks in the same tick
   * must still create at most one order.
   */
  const rechargeSubmittingRef = useRef(false);
  /*
   * Returning from the merged order-activity page must resume the ledger
   * poll — but only when history browsing there paused it. The panel
   * remounts on every wallet visit, so a mount refresh covers the return
   * without any new navigation plumbing; an unpaused visit must not spend
   * an extra first-page read.
   */
  const retryLedgerOnMount = model.retryLedger;
  const ledgerAutoRefreshPausedOnMount = model.ledgerAutoRefreshPaused ?? false;
  useEffect(() => {
    if (ledgerAutoRefreshPausedOnMount) retryLedgerOnMount();
    // Mount-only: refresh once per wallet visit, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const offers = rechargeModel?.offers ?? [];
  /*
   * Default tier (Yi 2027-01-01): pinned to the 30 Coins tier
   * whenever the catalog carries one — the default never follows
   * catalog order. Only a catalog with no 30 Coins tier falls back
   * to its first offer. The derivation is synchronous off the loaded
   * catalog (selectedOfferRef starts null), so the first ready
   * render already shows 30 selected; no other tier is ever
   * selected first and then corrected.
   */
  const defaultOfferRef =
    offers.find((offer) => offer.paidCoinUnits === 30)?.offerRef ??
    offers[0]?.offerRef ??
    null;
  const effectiveOfferRef =
    selectedOfferRef && offers.some((offer) => offer.offerRef === selectedOfferRef)
      ? selectedOfferRef
      : defaultOfferRef;
  const selectedOffer =
    offers.find((offer) => offer.offerRef === effectiveOfferRef) ?? null;
  /*
   * Channel avoidance (Yi 2027-01-01): the payment switch only ever
   * offers the selected tier's effective methods — catalog methods
   * intersected with the tier rule at the single definition in
   * portal-recharge-presentation. A tier outside CNY 30 / 50 never
   * renders WeChat at all; a single remaining method renders no
   * switch. v1 offers declare no methods (channels unknown): the
   * effective list is empty for a different reason there, so every
   * rule below keys off what the tier actually declares.
   */
  const selectedTierMethods = selectedOffer
    ? portalRechargeEffectivePaymentMethods(selectedOffer)
    : [];
  const selectedTierDeclaresMethods =
    (selectedOffer?.paymentMethods.length ?? 0) > 0;
  /*
   * A v2 tier whose declared methods all filter out — WeChat-only
   * outside 30 / 50, or the last channel circuit-broken out of the
   * projection — has no usable channel. Never fake a switch: the
   * section says so and the capsule stays disabled.
   */
  const tierMethodsUnavailable =
    selectedTierDeclaresMethods && selectedTierMethods.length === 0;
  /*
   * Silent selection sync (Yi 2027-01-01): when the selected tier
   * cannot use the switch's current method, move the shared
   * selection to the tier's resolved method (Alipay first, the
   * resolvePortalRechargePaymentMethod order) with no prompt, toast
   * or extra copy (Yi 2027-01-01 also removed the static WeChat
   * note from the wallet — the rule is purely behavioral here).
   * Returning to a 30 / 50 tier restores the
   * WeChat option but never forces the selection back. The create
   * path resolves the same way, so the sync only aligns the shared
   * state with what a create would already use; v1 offers resolve
   * to undefined and skip the sync entirely. While the recharge
   * dialog is open it owns the shared selection (its own switch
   * spans the full catalog, e.g. picking WeChat before a 30 / 50
   * tier in the create_not_created recovery), so the panel never
   * syncs then; closing the dialog re-runs the sync against the
   * panel's tier and re-converges.
   */
  const resolvedTierMethod = selectedOffer
    ? resolvePortalRechargePaymentMethod(
        selectedOffer,
        rechargeModel?.selectedPaymentMethod
      )
    : undefined;
  const syncSelectPaymentMethod = rechargeModel?.selectPaymentMethod;
  const syncedPaymentMethod = rechargeModel?.selectedPaymentMethod;
  const rechargeDialogOpen = rechargeModel?.dialogOpen ?? false;
  useEffect(() => {
    if (rechargeDialogOpen) return;
    if (!resolvedTierMethod || !syncSelectPaymentMethod) return;
    if (resolvedTierMethod === syncedPaymentMethod) return;
    syncSelectPaymentMethod(resolvedTierMethod);
  }, [
    resolvedTierMethod,
    syncSelectPaymentMethod,
    syncedPaymentMethod,
    rechargeDialogOpen
  ]);

  const rechargeReady =
    Boolean(rechargeModel?.available) &&
    rechargeModel?.offersState.status === "ready" &&
    !rechargeModel?.unresolvedCreateOfferRef &&
    effectiveOfferRef !== null;

  const startRecharge = () => {
    if (!rechargeModel || !rechargeReady || !effectiveOfferRef) return;
    if (rechargeModel.busy || rechargeSubmittingRef.current) return;
    rechargeSubmittingRef.current = true;
    setSelectedOfferRef(effectiveOfferRef);
    rechargeModel.openDialog();
    void rechargeModel
      .createOrder(effectiveOfferRef)
      .finally(() => {
        rechargeSubmittingRef.current = false;
      });
  };

  return (
    <section
      className="portal-commerce-layout portal-commerce-layout--wallet"
      aria-label={zh ? "Coins 钱包" : "Coins Wallet"}
    >
      <div className="portal-wallet-overview">
        <div className="portal-wallet-overview__main">
          <div className="portal-wallet-overview__header">
            <h2>{zh ? "钱包余额" : "Wallet balance"}</h2>
            <p>
              {zh
                ? "管理您的 Coins 资产、充值及交易记录。"
                : "Manage your Coins assets, recharge and transaction history."}
            </p>
          </div>
          <section
            className="portal-wallet-balance-card"
            aria-label={zh ? "余额" : "Balance"}
          >
            <SummaryState
              locale={locale}
              model={model}
              onOpenAssetGuide={() =>
                setRuleRequest((current) => ({
                  index: 0,
                  nonce: (current?.nonce ?? 0) + 1
                }))
              }
            />
          </section>
          {rechargeModel?.available ? (
            <section
              className="portal-wallet-recharge"
              aria-labelledby="portal-wallet-recharge-heading"
            >
              <h3 id="portal-wallet-recharge-heading">{zh ? "充值 Coins" : "Recharge Coins"}</h3>
              {rechargeModel.unresolvedCreateOfferRef ? (
                <div className="portal-wallet-state" role="status">
                  <p>{zh
                    ? "有一笔充值订单待确认。未付款可放弃本次重新充值；若已经付款，请勿重复支付，先确认本次订单。"
                    : "A recharge attempt needs confirmation. If you have not paid, you can abandon it and recharge again; if you have already paid, do not pay again — check this attempt first."}</p>
                  <button type="button" disabled={rechargeModel.busy} onClick={rechargeModel.openDialog}>
                    {zh ? "确认本次充值订单" : "Check this recharge attempt"}
                  </button>
                  <button
                    type="button"
                    disabled={rechargeModel.busy}
                    onClick={() => rechargeModel.abandonCreateOrder?.()}
                  >
                    {zh ? "放弃本次，重新充值" : "Abandon this attempt and recharge again"}
                  </button>
                </div>
              ) : null}
              <>
                  <PortalRechargeOffers
                    variant="select"
                    locale={locale}
                    model={rechargeModel}
                    selectedOfferRef={effectiveOfferRef}
                    onSelect={setSelectedOfferRef}
                  />
                  {/*
                    Channel avoidance (Yi 2027-01-01, supersedes the
                    2026-12-25 greyed design): the switch receives
                    only the selected tier's effective methods, so a
                    method the tier cannot use is never rendered —
                    not greyed, not disabled. One remaining method
                    renders no switch at all.
                  */}
                  <PortalRechargePaymentMethodSwitch
                    locale={locale}
                    methods={selectedTierMethods}
                    model={rechargeModel}
                  />
                  {tierMethodsUnavailable ? (
                    <div className="portal-wallet-state" role="status">
                      <p>{zh
                        ? "该金额暂无可用的支付方式。"
                        : "No payment method is available for this amount right now."}</p>
                    </div>
                  ) : null}
                  <div className="portal-wallet-recharge__checkout">
                    <div className="portal-wallet-recharge__payable">
                      <span>{zh ? "应付金额" : "Amount due"}</span>
                      <strong>
                        {selectedOffer
                          ? formatPortalRechargeCheckoutAmount(selectedOffer)
                          : "—"}
                      </strong>
                    </div>
                    <span className="portal-wallet-recharge__divider" aria-hidden="true" />
                    <div className="portal-wallet-recharge__arrival">
                      <span>{zh ? "预计到账" : "Coins to receive"}</span>
                      <strong>
                        {selectedOffer
                          ? selectedOffer.bonusCoinUnits > 0
                            ? zh
                              ? `已购 ${selectedOffer.paidCoinUnits} + 赠送 ${selectedOffer.bonusCoinUnits} = 共 ${selectedOffer.paidCoinUnits + selectedOffer.bonusCoinUnits} Coins`
                              : `Purchased ${selectedOffer.paidCoinUnits} + bonus ${selectedOffer.bonusCoinUnits} = ${selectedOffer.paidCoinUnits + selectedOffer.bonusCoinUnits} Coins total`
                            : `${selectedOffer.paidCoinUnits} Coins`
                          : "—"}
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="portal-wallet-recharge__submit"
                      disabled={!rechargeReady || rechargeModel.busy || tierMethodsUnavailable}
                      aria-busy={rechargeModel.busy ? "true" : undefined}
                      onClick={startRecharge}
                    >
                      {rechargeModel.busy
                        ? zh ? "正在创建订单…" : "Creating order…"
                        : zh ? "立即充值" : "Recharge now"}
                    </button>
                  </div>
                  <p className="portal-wallet-recharge__note">
                    <Info aria-hidden="true" size={14} />
                    {zh
                      ? "支付成功后，Coins 将到账至您的账户。"
                      : "After payment succeeds, Coins are credited to your account."}
                  </p>
              </>
            </section>
          ) : null}
          <section
            className="portal-wallet-recent-activity"
            aria-labelledby="portal-wallet-ledger-heading"
          >
            <div className="portal-wallet-section-heading">
              <h3 id="portal-wallet-ledger-heading">
                <ReceiptText aria-hidden="true" size={19} strokeWidth={1.8} />
                {zh ? "交易记录" : "Transactions"}
              </h3>
              <div className="portal-wallet-section-heading__actions">
                <PortalOrderDropdown
                  className="portal-wallet-ledger-dropdown"
                  label={zh ? "账单类型" : "Bill type"}
                  value={ledgerFilter}
                  options={(
                    ["all", "credit", "consumed", "held", "expired"] as const
                  ).map((filter) => ({
                    value: filter,
                    label: ledgerFilterLabel(filter, zh)
                  }))}
                  onChange={setLedgerFilter}
                />
                <button
                  className="portal-wallet-view-all"
                  type="button"
                  onClick={() => onOpenOrderActivity?.()}
                >
                  {zh ? "查看全部" : "View all activity"}
                  <span aria-hidden="true">›</span>
                </button>
              </div>
            </div>
            <LedgerState locale={locale} model={model} filter={ledgerFilter} />
          </section>
        </div>
        <div className="portal-wallet-overview__rail">
          <WalletGuide
            locale={locale}
            onOpenSupport={onOpenSupport}
            ruleRequest={ruleRequest}
          />
        </div>
      </div>
      {rechargeModel?.dialogOpen ? (
        <PortalRechargeDialog
          locale={locale}
          model={rechargeModel}
          selectedOffer={rechargeModel.offers.find(offer => offer.offerRef === effectiveOfferRef)}
        />
      ) : null}
    </section>
  );
}
