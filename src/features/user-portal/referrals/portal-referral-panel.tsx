import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Calculator,
  Check,
  ChevronRight,
  ClipboardList,
  Coins,
  Copy,
  CreditCard,
  Gift,
  Link2,
  QrCode,
  Share2,
  Star,
  UserPlus,
  Users,
  Wallet,
  Zap,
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

// Lightweight inline illustration for the hero: a gift box with coins. Pure
// SVG, no external asset, decorative only; the copy column never overlaps it.
function ReferralHeroArt() {
  return (
    <svg viewBox="0 0 320 220" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="rr-gift" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
        <linearGradient id="rr-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fde68a" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <ellipse cx="160" cy="188" rx="118" ry="14" fill="#c7d2fe" opacity="0.55" />
      <ellipse cx="160" cy="108" rx="138" ry="84" fill="none" stroke="#818cf8" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="3 6" />
      <circle cx="66" cy="152" r="20" fill="url(#rr-gold)" />
      <circle cx="66" cy="152" r="13" fill="none" stroke="#fff7ed" strokeWidth="2" />
      <circle cx="256" cy="64" r="16" fill="url(#rr-gold)" />
      <circle cx="256" cy="64" r="10" fill="none" stroke="#fff7ed" strokeWidth="2" />
      <ellipse cx="138" cy="60" rx="24" ry="12" fill="#c4b5fd" transform="rotate(-24 138 60)" />
      <ellipse cx="182" cy="60" rx="24" ry="12" fill="#a78bfa" transform="rotate(24 182 60)" />
      <rect x="86" y="96" width="148" height="86" rx="10" fill="url(#rr-gift)" />
      <rect x="76" y="76" width="168" height="28" rx="10" fill="#8b5cf6" />
      <rect x="148" y="76" width="24" height="106" fill="#ddd6fe" opacity="0.85" />
      <circle cx="160" cy="74" r="8" fill="#7c3aed" />
      <path d="M262 118 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 Z" fill="#fbbf24" />
      <path d="M52 94 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2 Z" fill="#818cf8" />
    </svg>
  );
}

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
    setFeedback(""); setDialog(null); setQrImage(""); setEstimateInput("100");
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
  const stats = performance ? [
    { icon: Users, label: zh ? "有效注册" : "Attributed registrations", value: number(performance.registrations) },
    ...(policy ? [
      { icon: CreditCard, label: zh ? "首次充值人数" : "First recharges", value: number(performance.firstRechargeConversions) },
      { icon: Coins, label: zh ? "待确认奖励" : "Pending rewards", value: `${number(performance.pendingRewardCoins)} Coins` },
      { icon: Star, label: zh ? "可用奖励" : "Available rewards", value: `${number(performance.availableRewardCoins)} Coins` },
    ] : []),
  ] : [];
  const steps = policy ? [
    { icon: Share2, label: zh ? "分享链接" : "Share your link", desc: zh ? "将你的邀请链接分享给好友" : "Share your invitation link with friends" },
    { icon: UserPlus, label: zh ? "好友注册" : "Friend registers", desc: zh ? "好友通过链接完成注册" : "Friends register through your link" },
    { icon: CreditCard, label: zh ? "首次充值" : "First recharge", desc: zh ? "好友完成首次充值" : "Friends complete their first recharge" },
    { icon: Coins, label: zh ? "获得 Coins 奖励" : "Earn Coins rewards", desc: zh ? `获得好友首充金额的 ${ratePercent}%` : `Earn ${ratePercent}% of a friend's first recharge` },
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

  return <section className="portal-referral-center" aria-labelledby="portal-referral-hero-title">
    {phase === "loading" ? <>
      <h1 id="portal-referral-hero-title" className="portal-referral-center__fallback-title">{zh ? "邀请奖励中心" : "Referral rewards"}</h1>
      <p role="status">{zh ? "正在加载推荐奖励…" : "Loading referral rewards…"}</p>
    </> : null}
    {phase === "unavailable" ? <>
      <h1 id="portal-referral-hero-title" className="portal-referral-center__fallback-title">{zh ? "邀请奖励中心" : "Referral rewards"}</h1>
      <p role="status">{zh ? "推荐活动暂未开放。" : "The referral program is not open yet."}</p>
    </> : null}
    {phase === "error" ? <>
      <h1 id="portal-referral-hero-title" className="portal-referral-center__fallback-title">{zh ? "邀请奖励中心" : "Referral rewards"}</h1>
      <div className="portal-referral-center__notice" role="alert"><p>{errorText}</p>{retryable ? <button type="button" onClick={() => void load()}>{zh ? "重新加载" : "Try again"}</button> : null}</div>
    </> : null}
    {phase === "ready" && current ? <>
      <header className="portal-referral-hero">
        <div className="portal-referral-hero__copy">
          <p className="portal-referral-hero__badge"><Gift size={16} aria-hidden="true" />{zh ? "邀请奖励中心" : "Referral rewards"}</p>
          <h1 id="portal-referral-hero-title" className="portal-referral-hero__title">{zh ? "邀请好友，共享奖励" : "Invite friends, share rewards"}</h1>
          <p className="portal-referral-hero__subtitle">
            {policy
              ? (zh
                ? <>邀请好友注册并完成首次充值，即可获得好友首充金额的 <span className="portal-referral-hero__rate">{ratePercent}%</span> 作为奖励！</>
                : <>Invite friends to register and complete their first recharge to earn <span className="portal-referral-hero__rate">{ratePercent}%</span> of their first recharge as a reward!</>)
              : (zh ? "邀请好友注册，共享稳定高速的网络加速体验。" : "Invite friends to register and share fast, stable network acceleration.")}
          </p>
        </div>
        <div className="portal-referral-hero__art" aria-hidden="true"><ReferralHeroArt /></div>
      </header>

      <section aria-label={zh ? "推广指标" : "Referral metrics"}>
        <dl className="portal-referral-stats">
          {stats.map((stat) => {
            const Icon = stat.icon;
            return <div className="portal-referral-stat" key={stat.label}>
              <span className="portal-referral-stat__icon" aria-hidden="true"><Icon size={20} /></span>
              <div className="portal-referral-stat__body"><dt>{stat.label}</dt><dd>{stat.value}</dd></div>
            </div>;
          })}
        </dl>
        {policy ? <div className="portal-referral-summary">
          <span>{zh ? "好友首充合计" : "First recharge total"}：{number(current.performance.creditedFirstRechargeCoins)} Coins</span>
          <span>{zh ? "充值转化率" : "Recharge conversion"}：{new Intl.NumberFormat(zh ? "zh-CN" : "en-US", { style: "percent", maximumFractionDigits: 1 }).format(current.performance.conversionRate)}</span>
          <span>{zh ? "已撤销奖励" : "Reversed rewards"}：{number(current.performance.reversedRewardCoins)} Coins</span>
        </div> : <p>{zh ? "奖励活动暂未开放。" : "The reward program is not open yet."}</p>}
        {policy && current.performance.reconciliationRequired ? <p role="status">{zh ? "部分奖励正在核对，确认后将更新。" : "Some rewards are being reviewed and will update after confirmation."}</p> : null}
      </section>

      <section className="portal-referral-card" aria-labelledby="portal-referral-link-label">
        <div className="portal-referral-card__head">
          <h2 id="portal-referral-link-label"><Link2 size={18} aria-hidden="true" />{zh ? "我的推荐链接" : "My referral link"}</h2>
          <p>{policy
            ? (zh ? `专属邀请链接，分享给好友注册并充值，即可获得 ${ratePercent}% 奖励。` : `Your personal invitation link. Share it with friends — earn ${ratePercent}% when they register and recharge.`)
            : (zh ? "专属链接长期保留，再次打开页面可继续使用。" : "Your personal link is saved and can be reused when you return.")}</p>
        </div>
        {!profile?.eligible ? <p>{zh ? "当前账户暂不能参与推荐活动。" : "This account cannot currently participate in referrals."}</p>
          : !distributionAvailable ? <p>{zh ? "推荐链接暂未开放。" : "Referral links are not available yet."}</p>
          : null}
        {!policy && distributionAvailable ? <p>{zh ? `好友需在访问链接后 ${attributionDays} 天内注册。` : `Friends must register within ${attributionDays} days of visiting the link.`}</p> : null}
        {link ? <div className="portal-referral-link-row">
          <div className="portal-referral-link-box">
            <input aria-labelledby="portal-referral-link-label" readOnly value={link} title={link} onFocus={(event) => event.currentTarget.select()} />
          </div>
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
        </div> : <button className="portal-referral-btn portal-referral-btn--primary" type="button" disabled={creating || !profile?.eligible || !distributionAvailable} onClick={() => void createLink()}>{creating ? (zh ? "正在生成…" : "Creating…") : (zh ? "生成推荐链接" : "Create referral link")}</button>}
        {feedbackText ? <p role="status">{feedbackText}</p> : null}
      </section>

      {policy ? <>
        <div className="portal-referral-flow">
          <section className="portal-referral-card" aria-label={zh ? "如何获得奖励" : "How to earn rewards"}>
            <div className="portal-referral-card__head">
              <h2><Zap size={18} aria-hidden="true" />{zh ? "如何获得奖励" : "How to earn rewards"}</h2>
            </div>
            <ol className="portal-referral-steps">
              {steps.map((step, index) => {
                const Icon = step.icon;
                return <li className="portal-referral-step" key={step.label}>
                  <span className="portal-referral-step__icon" aria-hidden="true"><Icon size={20} /></span>
                  <p className="portal-referral-step__label">{step.label}</p>
                  <p className="portal-referral-step__desc">{step.desc}</p>
                  {index < steps.length - 1 ? <ChevronRight className="portal-referral-step__arrow" size={18} aria-hidden="true" /> : null}
                </li>;
              })}
            </ol>
            <p className="portal-referral-note">{zh ? `奖励观察期为 ${policy.confirmationDays} 天，通过核验后转为可用 Coins，不会立即到账。` : `Rewards have a ${policy.confirmationDays}-day observation period and become available after verification — not immediately.`}</p>
          </section>

          <section className="portal-referral-card portal-referral-estimate" aria-labelledby="portal-referral-estimate-label">
            <div className="portal-referral-card__head">
              <h2 id="portal-referral-estimate-label"><Calculator size={18} aria-hidden="true" />{zh ? "奖励预估" : "Reward estimate"}</h2>
              <p>{zh ? "预估你可以获得的奖励（基于好友首充金额）" : "Estimate the reward you can earn (based on a friend's first recharge)"}</p>
            </div>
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
            {estimateInvalid ? <p role="alert">{zh ? "请输入 0 至 1,000,000 之间的金额。" : "Enter an amount between 0 and 1,000,000."}</p> : null}
            <p className="portal-referral-note">{zh ? "仅为预估，奖励以好友实际首次充值结算为准。" : "Estimate only. Rewards settle on the friend's actual first recharge."}</p>
          </section>
        </div>

        <section className="portal-referral-card" aria-labelledby="portal-referral-rules-label">
          <div className="portal-referral-card__head">
            <h2 id="portal-referral-rules-label"><ClipboardList size={18} aria-hidden="true" />{zh ? "奖励规则" : "Reward rules"}</h2>
          </div>
          <ul className="portal-referral-rules">
            {rules.map((rule) => <li className="portal-referral-rule" key={rule}>
              <span className="portal-referral-rule__check" aria-hidden="true"><Check size={12} /></span>
              <span>{rule}</span>
            </li>)}
          </ul>
          {onOpenWallet ? <div className="portal-referral-rules__footer">
            <button type="button" className="portal-referral-btn portal-referral-btn--secondary portal-referral-wallet-link" onClick={onOpenWallet}>
              <Wallet size={16} aria-hidden="true" />{zh ? "查看钱包明细" : "View Wallet activity"}<ChevronRight size={16} aria-hidden="true" />
            </button>
          </div> : null}
        </section>
      </> : null}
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
