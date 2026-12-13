import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  CircleHelp,
  Clock,
  Headset,
  Info,
  ShoppingCart,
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
  type PortalRechargeModel
} from "../recharge";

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
  consumed: ["held_to_consumed"],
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
            <th scope="col">{zh ? "类型" : "Type"}</th>
            <th scope="col">{zh ? "描述" : "Description"}</th>
            <th scope="col">{zh ? "发生时间" : "Occurred at"}</th>
            <th scope="col">{zh ? "变动" : "Change"}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const delta = recentActivityDelta(entry);
            const tone = delta > 0 ? "positive" : delta < 0 ? "negative" : "zero";
            return (
              <tr key={entry.entryRef}>
                <td>
                  <span
                    className={`portal-wallet-ledger-sign portal-wallet-ledger-sign--${tone}`}
                    aria-hidden="true"
                  >
                    {delta < 0 ? "−" : "+"}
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

function LedgerState({
  locale,
  model,
  filter
}: PortalWalletPanelProps & { filter: LedgerFilterId }) {
  const zh = locale === "zh";
  const state: ReadState<PortalWalletLedgerEntry[]> = model.ledger;
  if (state.phase === "loading") {
    return (
      <div className="portal-wallet-state" role="status" aria-live="polite">
        {zh ? "正在加载钱包流水…" : "Loading Wallet activity…"}
      </div>
    );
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
  model
}: PortalWalletPanelProps) {
  const zh = locale === "zh";
  const state = model.summary;
  if (state.phase === "loading") {
    return (
      <div className="portal-wallet-state" role="status" aria-live="polite">
        {zh ? "正在加载钱包余额…" : "Loading Wallet balance…"}
      </div>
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
      <WalletSummary locale={locale} summary={state.value} />
    </>
  );
}

function WalletSummary({
  locale,
  summary
}: {
  locale: PortalWalletPanelProps["locale"];
  summary: PortalWalletSummary;
}) {
  const zh = locale === "zh";
  /*
   * Four real buckets under the spendable headline. Pending rewards
   * are reported separately below and never counted into the
   * spendable balance; the order reserve is Coins held by an order
   * in flight, not a completed purchase.
   */
  const buckets = [
    {
      id: "paid",
      label: zh ? "已购可用" : "Purchased available",
      value: summary.balances.paidCoins
    },
    {
      id: "bonus",
      label: zh ? "赠送可用" : "Bonus available",
      value: summary.balances.bonusCoins
    },
    {
      id: "reward",
      label: zh ? "奖励可用" : "Reward available",
      value: summary.balances.rewardCoins
    },
    {
      id: "held",
      label: zh ? "订单预留" : "Order reserved",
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
      <dl className="portal-wallet-balance-grid">
        {buckets.map((bucket) => (
          <div key={bucket.id}>
            <dd>{bucket.value}</dd>
            <dt>{bucket.label}</dt>
          </div>
        ))}
      </dl>
      <p className="portal-wallet-pending-note">
        {zh ? "待确认奖励 " : "Pending rewards "}
        <strong>{summary.pendingUnits ?? "—"}</strong>
        {zh
          ? "，确认前不计入可用余额；订单预留是订单处理中的占用，不是消费。"
          : " — not counted in the spendable balance until confirmed. Order reserves are held by orders in flight, not purchases."}
      </p>
    </>
  );
}

/*
 * Right rail: the three wallet rules and the FAQ reuse only wording
 * already backed by the wallet guide / recharge dialog copy. No
 * expiry durations, credit timings or provider claims are invented.
 */
function WalletGuide({
  locale,
  onOpenSupport
}: Pick<PortalWalletPanelProps, "locale" | "onOpenSupport">) {
  const zh = locale === "zh";
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const rules = [
    {
      icon: Zap,
      title: zh ? "Coins 有何区别？" : "Coins types",
      body: zh
        ? "已购 Coins 通过充值获得；赠送 Coins 可能有有效期；奖励 Coins 来自活动或推广奖励。"
        : "Purchased Coins come from recharge. Bonus Coins may have an expiry. Reward Coins come from promotions or referral rewards."
    },
    {
      icon: ShoppingCart,
      title: zh ? "系统如何使用 Coins？" : "How Coins are used",
      body: zh
        ? "商品可接受的 Coins 类型以商品详情为准；符合规则时，系统会优先使用较早到期的赠送 Coins。"
        : "Eligible Coin types are shown on each product. When the rules allow it, the system uses bonus Coins with an earlier expiry first."
    },
    {
      icon: Clock,
      title: zh ? "订单预留与待确认是什么？" : "Order reserves and pending rewards",
      body: zh
        ? "订单预留表示 Coins 正被订单处理占用；待确认奖励不等同于充值支付状态。充值进度请在订单中查看。"
        : "Order reserves mean Coins are being held while an order is processed. Pending rewards are not recharge payment status. View recharge progress in Orders."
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
      aria-labelledby="portal-wallet-guide-heading"
      className="portal-wallet-guide"
    >
      <h3 id="portal-wallet-guide-heading" className="portal-wallet-guide__title">
        <span className="portal-wallet-guide__title-icon" aria-hidden="true">
          <Zap size={16} />
        </span>
        {zh ? "钱包规则指南" : "Wallet guide"}
      </h3>
      <ol className="portal-wallet-guide__rules">
        {rules.map((rule) => {
          const Icon = rule.icon;
          return (
            <li key={rule.title}>
              <span className="portal-wallet-guide__rule-icon" aria-hidden="true">
                <Icon size={17} />
              </span>
              <div>
                <strong>{rule.title}</strong>
                <p>{rule.body}</p>
              </div>
            </li>
          );
        })}
      </ol>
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
          <Headset size={20} />
        </span>
        <div>
          <strong>{zh ? "还有其他问题？" : "Still have questions?"}</strong>
          <p>
            {zh
              ? "前往支持中心，我们将随时为你提供帮助。"
              : "Head to the support center and we will help you there."}
          </p>
        </div>
        <button
          type="button"
          className="portal-wallet-guide__support-button"
          onClick={() => onOpenSupport?.()}
        >
          {zh ? "前往支持中心" : "Open support center"}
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
  const effectiveOfferRef =
    selectedOfferRef && offers.some((offer) => offer.offerRef === selectedOfferRef)
      ? selectedOfferRef
      : offers[0]?.offerRef ?? null;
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
            <h2>{zh ? "账户总览" : "Account overview"}</h2>
            <p>
              {zh
                ? "查看账户余额、充值 Coins、交易记录及使用规则。"
                : "View your balance, recharge Coins, and review activity and rules."}
            </p>
          </div>
          <section
            className="portal-wallet-balance-card"
            aria-label={zh ? "余额" : "Balance"}
          >
            <SummaryState locale={locale} model={model} />
          </section>
          {rechargeModel?.available ? (
            <section
              className="portal-wallet-recharge"
              aria-labelledby="portal-wallet-recharge-heading"
            >
              <h3 id="portal-wallet-recharge-heading">{zh ? "充值 Coins" : "Recharge Coins"}</h3>
              <p className="portal-wallet-recharge__hint">
                {zh
                  ? "选择充值额度，确认金额后完成支付。"
                  : "Choose an amount, confirm it, then complete payment."}
              </p>
              {rechargeModel.unresolvedCreateOfferRef ? (
                <div className="portal-wallet-state" role="status">
                  <p>{zh ? "有一笔充值订单待确认，请先查看进度。" : "A recharge attempt needs confirmation. Check its progress first."}</p>
                  <button type="button" disabled={rechargeModel.busy} onClick={rechargeModel.openDialog}>
                    {zh ? "确认本次充值订单" : "Check this recharge attempt"}
                  </button>
                </div>
              ) : (
                <>
                  <PortalRechargeOffers
                    variant="select"
                    locale={locale}
                    model={rechargeModel}
                    selectedOfferRef={effectiveOfferRef}
                    onSelect={setSelectedOfferRef}
                  />
                  <div className="portal-wallet-recharge__actions">
                    <button
                      type="button"
                      className="portal-wallet-recharge__submit"
                      disabled={!rechargeReady || rechargeModel.busy}
                      aria-busy={rechargeModel.busy ? "true" : undefined}
                      onClick={startRecharge}
                    >
                      {rechargeModel.busy
                        ? zh ? "正在创建订单…" : "Creating order…"
                        : zh ? "立即充值" : "Recharge now"}
                    </button>
                    <p className="portal-wallet-recharge__note">
                      <Info aria-hidden="true" size={14} />
                      {zh
                        ? "支付成功后，Coins 将到账至您的账户。"
                        : "After payment succeeds, Coins are credited to your account."}
                    </p>
                  </div>
                </>
              )}
            </section>
          ) : null}
          <section
            className="portal-wallet-recent-activity"
            aria-labelledby="portal-wallet-ledger-heading"
          >
            <div className="portal-wallet-section-heading">
              <h3 id="portal-wallet-ledger-heading">
                {zh ? "近期账单明细" : "Recent Wallet activity"}
              </h3>
              <div className="portal-wallet-section-heading__actions">
                <label className="portal-wallet-ledger-filter">
                  <span className="portal-wallet-visually-hidden">
                    {zh ? "账单类型" : "Bill type"}
                  </span>
                  <select
                    aria-label={zh ? "账单类型" : "Bill type"}
                    value={ledgerFilter}
                    onChange={(event) =>
                      setLedgerFilter(event.target.value as LedgerFilterId)
                    }
                  >
                    {(["all", "credit", "consumed", "held", "expired"] as const).map(
                      (filter) => (
                        <option key={filter} value={filter}>
                          {ledgerFilterLabel(filter, zh)}
                        </option>
                      )
                    )}
                  </select>
                  <ChevronDown aria-hidden="true" size={14} />
                </label>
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
          <WalletGuide locale={locale} onOpenSupport={onOpenSupport} />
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
