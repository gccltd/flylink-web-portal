import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Coins,
  Copy,
  CreditCard,
  Database,
  QrCode,
  Share2,
  UserPlus,
  Wallet,
} from "lucide-react";
import { copyText } from "../../../shared/public/clipboard";
import {
  PortalReferralClientError,
  type PortalReferralClient,
  type PortalReferralProfile,
  type PortalReferralPerformance,
} from "./referral-client";
import { ReferralShareDialog, type ReferralDialogMode } from "./referral-share-dialog";

type Props = {
  locale: "zh" | "en";
  referralClient?: PortalReferralClient | null;
  sessionRef?: string | null;
  sessionGeneration?: number;
  onSessionInvalid?: () => void;
  onOpenWallet?: () => void;
};
type Snapshot = {
  owner: PortalReferralClient | null;
  profile: PortalReferralProfile;
  performance: PortalReferralPerformance;
};

// Cookie-backed sessions share a transport marker. The generation, not only
// that marker, isolates links, late reads, clipboard feedback and QR rendering.
export function ReferralRewardsPanel(props: Props) {
  return <ReferralRewardsContent key={`${props.sessionGeneration ?? 0}:${props.sessionRef ?? "none"}`} {...props} />;
}

function ReferralRewardsContent({ locale, referralClient = null, sessionRef = null, onSessionInvalid, onOpenWallet }: Props) {
  const zh = locale === "zh";
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "unavailable" | "error">("loading");
  const [failureCode, setFailureCode] = useState("");
  const [retryable, setRetryable] = useState(true);
  const [creating, setCreating] = useState(false);
  const [feedback, setFeedback] = useState<"" | "created" | "copied" | "copy_failed" | "qr_failed" | "share_failed">("");
  const [dialog, setDialog] = useState<ReferralDialogMode | null>(null);
  const [qrImage, setQrImage] = useState("");
  const [estimateInput, setEstimateInput] = useState("100");
  const [recordTab, setRecordTab] = useState<"invites" | "rewards">("invites");
  const epoch = useRef(0);
  const reads = useRef(false);
  const mutation = useRef(false);
  const controllers = useRef(new Set<AbortController>());
  const lastRead = useRef(0);
  const readRevision = useRef(0);
  const autoRefreshBlocked = useRef(false);
  const invalidSession = useRef(onSessionInvalid);
  useEffect(() => { invalidSession.current = onSessionInvalid; }, [onSessionInvalid]);
  const fail = useCallback((error: unknown) => {
    const known = error instanceof PortalReferralClientError;
    const code = known ? error.code : "referral_request_failed";
    setFailureCode(code);
    setRetryable(known ? error.retryable : true);
    autoRefreshBlocked.current = known && !error.retryable;
    setPhase(code === "not_found" ? "unavailable" : "error");
    setSnapshot(null);
    setDialog(null);
    setQrImage("");
    if (code === "invalid_session") invalidSession.current?.();
  }, []);

  const load = useCallback(async () => {
    if (!referralClient || !sessionRef) { setPhase("unavailable"); return; }
    if (reads.current || mutation.current) return;
    reads.current = true;
    lastRead.current = Date.now();
    const generation = epoch.current;
    const revision = readRevision.current;
    const abort = new AbortController();
    controllers.current.add(abort);
    try {
      const input = { sessionRef, signal: abort.signal };
      const [profile, performance] = await Promise.all([
        referralClient.getProfile(input), referralClient.getPerformance(input),
      ]);
      if (generation !== epoch.current || revision !== readRevision.current || abort.signal.aborted) return;
      setSnapshot({ owner: referralClient, profile, performance });
      setPhase("ready");
      setFailureCode("");
      autoRefreshBlocked.current = false;
    } catch (error) {
      if (generation === epoch.current && revision === readRevision.current && !abort.signal.aborted) fail(error);
    } finally {
      controllers.current.delete(abort);
      if (generation === epoch.current) reads.current = false;
    }
  }, [referralClient, sessionRef, fail]);

  useEffect(() => {
    epoch.current += 1;
    reads.current = false;
    mutation.current = false;
    autoRefreshBlocked.current = false;
    setSnapshot(null); setPhase("loading"); setCreating(false);
    setFeedback(""); setDialog(null); setQrImage(""); setEstimateInput("100"); setRecordTab("invites");
    void load();
    const refresh = () => {
      if (!autoRefreshBlocked.current && document.visibilityState === "visible" && navigator.onLine !== false && Date.now() - lastRead.current >= 5000) void load();
    };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    const pending = controllers.current;
    return () => {
      epoch.current += 1;
      for (const controller of pending) controller.abort();
      pending.clear();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  const current = snapshot?.owner === referralClient ? snapshot : null;
  const profile = current?.profile;
  const performance = current?.performance;
  const policy = profile?.policy;
  const attributionDays = profile?.attributionDays;
  const distributionAvailable = typeof attributionDays === "number" && Number.isSafeInteger(attributionDays) && attributionDays >= 1 && attributionDays <= 365;
  const link = profile?.eligible && distributionAvailable && profile.linkPath && /^\/r\/[A-Za-z0-9_-]{32}$/.test(profile.linkPath)
    ? new URL(profile.linkPath, "https://flinkvpn.com").href : "";

  useEffect(() => {
    let cancelled = false;
    setQrImage("");
    if (dialog === "qr" && link) {
      import("qrcode").then(({ default: qr }) => qr.toDataURL(link, { width: 224, margin: 2, errorCorrectionLevel: "M" }))
        .then((value) => { if (!cancelled) setQrImage(value); })
        .catch(() => { if (!cancelled) setFeedback("qr_failed"); });
    }
    return () => { cancelled = true; };
  }, [dialog, link]);

  async function createLink() {
    if (!referralClient || !sessionRef || mutation.current || !profile?.eligible || !distributionAvailable) return;
    mutation.current = true; setCreating(true); setFeedback("");
    // A background GET started before this mutation must not overwrite the
    // newly generated link, even if its response arrives after the POST.
    readRevision.current += 1;
    const generation = epoch.current;
    const abort = new AbortController();
    controllers.current.add(abort);
    try {
      const next = await referralClient.createLink({ sessionRef, signal: abort.signal });
      if (generation !== epoch.current || abort.signal.aborted) return;
      setSnapshot((value) => value?.owner === referralClient ? { ...value, profile: next } : value);
      setFeedback("created");
    } catch (error) {
      if (generation === epoch.current && !abort.signal.aborted) fail(error);
    } finally {
      controllers.current.delete(abort);
      if (generation === epoch.current) { mutation.current = false; setCreating(false); }
    }
  }
  const shareTitle = zh ? "飞连 FLINK VPN · 稳定高速的网络加速服务" : "FLINK VPN · Fast, stable network acceleration";
  const shareText = zh
    ? "我在用飞连 FLINK VPN，稳定、高速、安全的网络加速服务，多设备一键连接，推荐你也试试！通过我的链接注册："
    : "I'm using FLINK VPN — a fast, stable and secure network acceleration service with one-tap connection across devices. Register with my link:";
  async function copyLink() {
    // Copy the complete real link, even though the field only shows an
    // ellipsis of it.
    const generation = epoch.current;
    try {
      const copied = await copyText(link);
      if (generation === epoch.current) setFeedback(copied ? "copied" : "copy_failed");
    } catch { if (generation === epoch.current) setFeedback("copy_failed"); }
  }
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  async function shareLink() {
    const generation = epoch.current;
    try {
      await navigator.share({ title: shareTitle, text: shareText, url: link });
    } catch (error) {
      // User dismissed the system share sheet: stay silent.
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (generation === epoch.current) setFeedback("share_failed");
    }
  }
  const number = (value: number) => new Intl.NumberFormat(zh ? "zh-CN" : "en-US").format(value);
  const errorText = failureCode === "invalid_session"
    ? (zh ? "登录已过期，请重新登录。" : "Your session expired. Please sign in again.")
    : failureCode === "referral_account_ineligible"
      ? (zh ? "当前账户暂不能参与推荐活动。" : "This account cannot currently participate in referrals.")
      : failureCode === "referral_policy_unavailable"
        ? (zh ? "推荐活动暂未开放，请稍后再试。" : "The referral program is not open yet. Please try later.")
        : (zh ? "推荐奖励暂时无法加载，请稍后重试。" : "Referral rewards could not be loaded. Please try again later.");
  const feedbackText = {
    "": "", created: zh ? "推荐链接已生成，可复制分享。" : "Your referral link is ready to share.",
    copied: zh ? "链接已复制" : "Link copied",
    copy_failed: zh ? "复制失败，请选中链接手动复制。" : "Copy failed. Select the link and copy it manually.",
    qr_failed: zh ? "二维码暂时无法显示，可复制链接分享。" : "The QR code is unavailable. You can still copy the link.",
    share_failed: zh ? "分享失败，可复制链接分享。" : "Sharing failed. You can still copy the link.",
  }[feedback];

  // Every reward figure below is bound to the live policy. Nothing here
  // hard-codes a rate, a window or an observation period: if the server
  // policy ever disagrees with the concept values, the page shows the
  // server values and the mismatch is reported, not silently corrected.
  const ratePercent = policy ? number(policy.rateBps / 100) : null;
  const percent = (value: number) => new Intl.NumberFormat(zh ? "zh-CN" : "en-US", { style: "percent", maximumFractionDigits: 1 }).format(value);
  const overviewStats = performance && policy ? [
    { label: zh ? "有效注册" : "Attributed registrations", value: number(performance.registrations) },
    { label: zh ? "首次充值" : "First recharges", value: number(performance.firstRechargeConversions) },
    { label: zh ? "转化率" : "Conversion rate", value: percent(performance.conversionRate) },
    { label: zh ? "待确认奖励" : "Pending rewards", value: `${number(performance.pendingRewardCoins)} Coins` },
  ] : [];
  const steps = policy ? [
    { icon: Share2, label: zh ? "分享邀请链接" : "Share your invitation link", desc: zh ? "将你的专属邀请链接分享给好友。" : "Share your personal invitation link with friends." },
    { icon: UserPlus, label: zh ? "好友注册" : "Friend registers", desc: zh ? "好友通过链接完成注册。" : "Friends register through your link." },
    { icon: CreditCard, label: zh ? "首次充值" : "First recharge", desc: zh ? "好友完成首次充值。" : "Friends complete their first recharge." },
    { icon: Coins, label: zh ? "获得 Coins 奖励" : "Earn Coins rewards", desc: zh ? `根据符合条件的首次充值金额计算奖励（${ratePercent}%）。` : `Rewards are calculated from the eligible first recharge (${ratePercent}%).` },
  ] : [];
  const rules = policy ? [
    zh ? `好友通过链接注册并完成首次充值，你可获得其充值 Coins 的 ${ratePercent}% 作为奖励。` : `Earn ${ratePercent}% of the Coins credited by a referred friend's first recharge.`,
    zh ? `好友需在访问链接后 ${policy.attributionDays} 天内注册。` : `Friends must register within ${policy.attributionDays} days of visiting the link.`,
    zh ? `奖励观察期为 ${policy.confirmationDays} 天，通过核验后转为可用 Coins。` : `Rewards have a ${policy.confirmationDays}-day observation period and become available after verification.`,
    zh ? "奖励仅限首次充值，不重复计算。" : "Only the first recharge qualifies. Rewards are not recursive.",
    zh ? "退款可能撤销相应奖励。" : "Rewards may be reversed after a refund.",
    zh ? "待确认奖励暂不可消费。" : "Pending rewards cannot be spent.",
  ] : [];
  const estimateParsed = estimateInput.trim() === "" ? null : Number(estimateInput);
  const estimateValid = estimateParsed !== null && Number.isFinite(estimateParsed) && estimateParsed >= 0 && estimateParsed <= 1_000_000;
  const estimateInvalid = estimateInput.trim() !== "" && !estimateValid;
  const estimateCoins = policy && estimateValid && estimateParsed !== null
    ? (policy.rounding === "half_up"
      ? Math.round(estimateParsed * policy.rateBps / 10000)
      : Math.floor(estimateParsed * policy.rateBps / 10000))
    : null;
  const copyState = feedback === "copied" ? "copied" : feedback === "copy_failed" ? "copy_failed" : "idle";
  const pageTitle = zh ? "推荐邀请" : "Referral invitations";

  return <section className="portal-referral-center" aria-labelledby="portal-referral-title">
    {phase === "loading" ? <>
      <h1 id="portal-referral-title" className="portal-referral-center__fallback-title">{pageTitle}</h1>
      <p role="status">{zh ? "正在加载推荐奖励…" : "Loading referral rewards…"}</p>
    </> : null}
    {phase === "unavailable" ? <>
      <h1 id="portal-referral-title" className="portal-referral-center__fallback-title">{pageTitle}</h1>
      <p role="status">{zh ? "推荐活动暂未开放。" : "The referral program is not open yet."}</p>
    </> : null}
    {phase === "error" ? <>
      <h1 id="portal-referral-title" className="portal-referral-center__fallback-title">{pageTitle}</h1>
      <div className="portal-referral-center__notice" role="alert"><p>{errorText}</p>{retryable ? <button type="button" onClick={() => void load()}>{zh ? "重新加载" : "Try again"}</button> : null}</div>
    </> : null}
    {phase === "ready" && current ? <>
      <header className="portal-referral-head">
        <h1 id="portal-referral-title">{pageTitle}</h1>
        <p>{policy
          ? (zh
            ? <>邀请好友，获得奖励。好友注册并完成首次充值后，你可获得好友首充金额的 <span className="portal-referral-head__rate">{ratePercent}%</span> 作为奖励。</>
            : <>Invite friends and earn rewards. When a friend registers and completes their first recharge, you earn <span className="portal-referral-head__rate">{ratePercent}%</span> of that recharge.</>)
          : (zh ? "邀请好友注册，共享稳定高速的网络加速体验。" : "Invite friends to register and share fast, stable network acceleration.")}</p>
      </header>

      <div className={policy ? "portal-referral-columns" : "portal-referral-columns portal-referral-columns--single"}>
        <div className="portal-referral-main">
          <section className="portal-referral-overview" aria-label={zh ? "奖励数据概览" : "Reward overview"}>
            {policy ? <>
              <div className="portal-referral-overview__available">
                <span className="portal-referral-overview__icon" aria-hidden="true"><Database size={22} /></span>
                <div><p>{zh ? "可用奖励" : "Available rewards"}</p>
                <strong>{number(current.performance.availableRewardCoins)} Coins</strong></div>
              </div>
              <dl className="portal-referral-overview__stats">
                {overviewStats.map((stat) => <div key={stat.label}><dt>{stat.label}</dt><dd>{stat.value}</dd></div>)}
              </dl>
            </> : <dl className="portal-referral-overview__stats portal-referral-overview__stats--single">
              <div><dt>{zh ? "有效注册" : "Attributed registrations"}</dt><dd>{number(current.performance.registrations)}</dd></div>
            </dl>}
          </section>
          {policy ? <div className="portal-referral-summary">
            <span>{zh ? "好友首充合计" : "First recharge total"}：{number(current.performance.creditedFirstRechargeCoins)} Coins</span>
            <span>{zh ? "已撤销奖励" : "Reversed rewards"}：{number(current.performance.reversedRewardCoins)} Coins</span>
          </div> : <p className="portal-referral-note">{zh ? "奖励活动暂未开放。" : "The reward program is not open yet."}</p>}
          {policy && current.performance.reconciliationRequired ? <p className="portal-referral-note" role="status">{zh ? "部分奖励正在核对，确认后将更新。" : "Some rewards are being reviewed and will update after confirmation."}</p> : null}

          <section className="portal-referral-section" aria-labelledby="portal-referral-link-label">
            <h2 id="portal-referral-link-label">{zh ? "专属邀请链接" : "Your invitation link"}</h2>
            <p className="portal-referral-section__desc">{policy
              ? (zh ? `将你的邀请链接分享给好友，好友通过链接注册并完成首次充值后，你即可获得 ${ratePercent}% 奖励。` : `Share your invitation link with friends — earn ${ratePercent}% when they register and complete their first recharge.`)
              : (zh ? "专属链接长期保留，再次打开页面可继续使用。" : "Your personal link is saved and can be reused when you return.")}</p>
            {!profile?.eligible ? <p className="portal-referral-note">{zh ? "当前账户暂不能参与推荐活动。" : "This account cannot currently participate in referrals."}</p>
              : !distributionAvailable ? <p className="portal-referral-note">{zh ? "推荐链接暂未开放。" : "Referral links are not available yet."}</p>
              : null}
            {!policy && distributionAvailable ? <p className="portal-referral-note">{zh ? `好友需在访问链接后 ${attributionDays} 天内注册。` : `Friends must register within ${attributionDays} days of visiting the link.`}</p> : null}
            {link ? <>
              <div className="portal-referral-link-box">
                <input aria-labelledby="portal-referral-link-label" readOnly value={link} title={link} onFocus={(event) => event.currentTarget.select()} />
              </div>
              <div className="portal-referral-link-actions">
                <button type="button" className="portal-referral-btn portal-referral-btn--primary" onClick={() => void copyLink()}>
                  {feedback === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                  {feedback === "copied" ? (zh ? "已复制" : "Copied") : (zh ? "复制邀请链接" : "Copy invitation link")}
                </button>
                <button type="button" className="portal-referral-btn portal-referral-btn--secondary" onClick={() => setDialog("share")}>
                  <Share2 size={16} aria-hidden="true" />{zh ? "分享" : "Share"}
                </button>
                <button type="button" className="portal-referral-btn portal-referral-btn--secondary" onClick={() => setDialog("qr")}>
                  <QrCode size={16} aria-hidden="true" />{zh ? "显示二维码" : "Show QR code"}
                </button>
              </div>
            </> : <button className="portal-referral-btn portal-referral-btn--primary" type="button" disabled={creating || !profile?.eligible || !distributionAvailable} onClick={() => void createLink()}>{creating ? (zh ? "正在生成…" : "Creating…") : (zh ? "生成推荐链接" : "Create referral link")}</button>}
            {feedbackText ? <p className="portal-referral-note" role="status">{feedbackText}</p> : null}
          </section>

          {policy ? <section className="portal-referral-section portal-referral-records" aria-label={zh ? "邀请与奖励记录" : "Invitation and reward records"}>
            <div className="portal-referral-tabs" role="tablist" aria-label={zh ? "记录类型" : "Record type"}>
              <button type="button" role="tab" aria-selected={recordTab === "invites"} className={recordTab === "invites" ? "is-active" : ""} onClick={() => setRecordTab("invites")}>{zh ? "邀请记录" : "Invitations"}</button>
              <button type="button" role="tab" aria-selected={recordTab === "rewards"} className={recordTab === "rewards" ? "is-active" : ""} onClick={() => setRecordTab("rewards")}>{zh ? "奖励记录" : "Rewards"}</button>
            </div>
            {recordTab === "invites" ? <div role="tabpanel">
              <dl className="portal-referral-record-rows">
                <div><dt>{zh ? "有效注册" : "Attributed registrations"}</dt><dd>{number(current.performance.registrations)}</dd></div>
                <div><dt>{zh ? "首次充值" : "First recharges"}</dt><dd>{number(current.performance.firstRechargeConversions)}</dd></div>
                <div><dt>{zh ? "转化率" : "Conversion rate"}</dt><dd>{percent(current.performance.conversionRate)}</dd></div>
                <div><dt>{zh ? "好友首充合计" : "First recharge total"}</dt><dd>{number(current.performance.creditedFirstRechargeCoins)} Coins</dd></div>
              </dl>
              <p className="portal-referral-note">{zh ? "当前仅提供汇总数据，暂无逐条邀请明细。" : "Only summary data is available; per-invitation details are not provided yet."}</p>
            </div> : <div role="tabpanel">
              <dl className="portal-referral-record-rows">
                <div><dt>{zh ? "可用奖励" : "Available rewards"}</dt><dd>{number(current.performance.availableRewardCoins)} Coins</dd></div>
                <div><dt>{zh ? "待确认奖励" : "Pending rewards"}</dt><dd>{number(current.performance.pendingRewardCoins)} Coins</dd></div>
                <div><dt>{zh ? "已撤销奖励" : "Reversed rewards"}</dt><dd>{number(current.performance.reversedRewardCoins)} Coins</dd></div>
              </dl>
              <p className="portal-referral-note">{zh ? "当前仅提供汇总数据，暂无逐条奖励明细。" : "Only summary data is available; per-reward details are not provided yet."}</p>
              {onOpenWallet ? <button type="button" className="portal-referral-btn portal-referral-btn--secondary portal-referral-wallet-link" onClick={onOpenWallet}>
                <Wallet size={16} aria-hidden="true" />{zh ? "查看钱包明细" : "View Wallet activity"}<ChevronRight size={16} aria-hidden="true" />
              </button> : null}
            </div>}
          </section> : null}
        </div>

        {policy ? <aside className="portal-referral-aside">
          <section className="portal-referral-rate" aria-label={zh ? "奖励比例" : "Reward rate"}>
            <strong>{ratePercent}%</strong>
            <p>{zh ? `好友首次充值后，你可获得首充金额 ${ratePercent}% 的 Coins 奖励。` : `After a friend's first recharge, you earn ${ratePercent}% of it in Coins.`}</p>
          </section>

          <section className="portal-referral-section" aria-label={zh ? "如何获得奖励" : "How to earn rewards"}>
            <h2>{zh ? "如何获得奖励" : "How to earn rewards"}</h2>
            <ol className="portal-referral-steps">
              {steps.map((step) => {
                const Icon = step.icon;
                return <li className="portal-referral-step" key={step.label}>
                  <span className="portal-referral-step__icon" aria-hidden="true"><Icon size={17} /></span>
                  <div><p className="portal-referral-step__label">{step.label}</p>
                  <p className="portal-referral-step__desc">{step.desc}</p></div>
                </li>;
              })}
            </ol>
            <p className="portal-referral-note">{zh ? `奖励观察期为 ${policy.confirmationDays} 天，通过核验后转为可用 Coins，不会立即到账。` : `Rewards have a ${policy.confirmationDays}-day observation period and become available after verification — not immediately.`}</p>
          </section>

          <section className="portal-referral-section portal-referral-estimate" aria-labelledby="portal-referral-estimate-label">
            <h2 id="portal-referral-estimate-label">{zh ? "奖励预估" : "Reward estimate"}</h2>
            <p className="portal-referral-section__desc">{zh ? "预估你可以获得的奖励（基于好友首充金额）" : "Estimate the reward you can earn (based on a friend's first recharge)"}</p>
            <div className="portal-referral-estimate__row">
              <div className="portal-referral-estimate__input-wrap">
                <input
                  type="number"
                  min={0}
                  max={1_000_000}
                  step={1}
                  inputMode="decimal"
                  aria-label={zh ? "好友首充金额（Coins）" : "Friend's first recharge amount (Coins)"}
                  value={estimateInput}
                  onChange={(event) => setEstimateInput(event.currentTarget.value)}
                />
                <span aria-hidden="true">Coins</span>
              </div>
              <ArrowRight className="portal-referral-estimate__arrow" size={18} aria-hidden="true" />
              <div className="portal-referral-estimate__result" aria-live="polite">{estimateCoins === null ? "—" : `${number(estimateCoins)} Coins`}</div>
            </div>
            {estimateInvalid ? <p className="portal-referral-note" role="alert">{zh ? "请输入 0 至 1,000,000 之间的金额。" : "Enter an amount between 0 and 1,000,000."}</p> : null}
            <p className="portal-referral-note">{zh ? "仅为预估，奖励以好友实际首次充值结算为准。" : "Estimate only. Rewards settle on the friend's actual first recharge."}</p>
          </section>

          <section className="portal-referral-section" aria-labelledby="portal-referral-rules-label">
            <h2 id="portal-referral-rules-label">{zh ? "奖励规则" : "Reward rules"}</h2>
            <ul className="portal-referral-rules">
              {rules.slice(0, 3).map((rule) => <li className="portal-referral-rule" key={rule}>
                <span className="portal-referral-rule__check" aria-hidden="true"><Check size={11} /></span>
                <span>{rule}</span>
              </li>)}
            </ul>
            <details className="portal-referral-rules-more">
              <summary>{zh ? "更多规则" : "More rules"}</summary>
              <ul className="portal-referral-rules">
                {rules.slice(3).map((rule) => <li className="portal-referral-rule" key={rule}>
                  <span className="portal-referral-rule__check" aria-hidden="true"><Check size={11} /></span>
                  <span>{rule}</span>
                </li>)}
              </ul>
            </details>
          </section>
        </aside> : null}
      </div>
    </> : null}
    {dialog && link ? <ReferralShareDialog
      locale={locale}
      mode={dialog}
      link={link}
      qrImage={qrImage}
      qrFailed={feedback === "qr_failed"}
      canShare={canShare}
      copyState={copyState}
      shareFailed={feedback === "share_failed"}
      shareText={shareText}
      onModeChange={setDialog}
      onClose={() => setDialog(null)}
      onCopyLink={() => void copyLink()}
      onShare={() => void shareLink()}
    /> : null}
  </section>;
}
