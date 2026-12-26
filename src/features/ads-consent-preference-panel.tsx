import { useEffect, useRef, useState } from "react";
import {
  clearAdsClickData,
  clearPortalAdsServerConsent,
  isAdsClickBindingEnabled,
  readAdsUserDataConsent,
  setAdsUserDataConsent,
  setPortalAdsServerConsent,
  type AdsUserDataConsent
} from "./ads-attribution";
import type { PortalAdsConsentClient } from "./ads-attribution-contract";
import { updateAdsConsent } from "./ads-gtag";

type PanelLocale = "zh" | "en" | "auto";
type PanelSurface = "site" | "portal";

// Explicit consent state machine (portal surface reads the server
// account decision; the site surface reads the browser cookie):
// - loading:      silent read in flight, nothing is shown
// - not_selected: server confirmed no decision yet -> first prompt
// - allowed / denied: server confirmed decision -> never auto-prompt
// - unavailable:  read failed; measurement stays off and the UI must
//                 NOT pretend the user has not selected yet
// - unsupported:  no consent surface; no fake controls are shown
export type AdsConsentPhase =
  | "loading"
  | "not_selected"
  | "allowed"
  | "denied"
  | "unavailable"
  | "unsupported";

type Visibility = "hidden" | "visible" | "closing";

// Visual delay before the first prompt floats in, after the page has
// settled and the real server state is known. This is not a read
// timeout: a slow read simply delays (or prevents) the prompt.
const AUTO_SHOW_DELAY_MS = 1000;
const CLOSE_ANIMATION_MS = 200;
const DISMISSED_STORAGE_PREFIX = "flylink-ads-consent-dismissed-v1:";

function detectLocale(): "zh" | "en" {
  const documentLanguage = typeof document === "undefined" ? "" : document.documentElement.lang;
  const browserLanguage = typeof navigator === "undefined" ? "" : navigator.language;
  return (documentLanguage || browserLanguage).toLowerCase().startsWith("zh") ? "zh" : "en";
}

function phaseFromDecision(decision: AdsUserDataConsent): AdsConsentPhase {
  return decision === "granted" ? "allowed" : decision === "denied" ? "denied" : "not_selected";
}

// Session-scoped "closed with X" marker. It only suppresses the
// automatic prompt for this browser session; it never represents a
// consent decision (the server record is the only source of truth).
// The account key is hashed so no raw account identifier is stored.
function dismissedStorageKey(accountKey: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < accountKey.length; index += 1) {
    hash ^= accountKey.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${DISMISSED_STORAGE_PREFIX}${hash.toString(16)}`;
}

function readDismissed(accountKey: string): boolean {
  try {
    return window.sessionStorage.getItem(dismissedStorageKey(accountKey)) === "1";
  } catch {
    return false;
  }
}

function writeDismissed(accountKey: string): void {
  try {
    window.sessionStorage.setItem(dismissedStorageKey(accountKey), "1");
  } catch {
    // Storage unavailable: the in-memory ref still suppresses the
    // prompt for this mount.
  }
}

// Registration handoff: the registration page records the site-surface
// choice it just made (session-scoped, 30 min) so the portal can adopt
// a granted cookie only for the account that was just created in this
// browser session -- never inherit another person's granted cookie on
// a shared browser. Denied adoption is always safe.
export const ADS_CONSENT_HANDOFF_KEY = "flylink-ads-consent-handoff-v1";
const HANDOFF_MAX_AGE_MS = 30 * 60 * 1000;

export function writeAdsConsentHandoff(decision: "granted" | "denied"): void {
  try {
    window.sessionStorage.setItem(
      ADS_CONSENT_HANDOFF_KEY, JSON.stringify({ decision, at: Date.now() }));
  } catch { /* adoption simply will not happen */ }
}

function readAdsConsentHandoff(): "granted" | "denied" | null {
  try {
    const raw = window.sessionStorage.getItem(ADS_CONSENT_HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { decision?: unknown; at?: unknown };
    if ((parsed.decision !== "granted" && parsed.decision !== "denied")
      || typeof parsed.at !== "number"
      || Date.now() - parsed.at > HANDOFF_MAX_AGE_MS) return null;
    return parsed.decision;
  } catch { return null; }
}

function ShieldIcon({ phase }: { phase: AdsConsentPhase }) {
  return (
    <svg
      className={`ads-consent-panel__icon ads-consent-panel__icon--${phase}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 3.2 5 5.6v5.2c0 4.4 2.9 7.6 7 9.4 4.1-1.8 7-5 7-9.4V5.6L12 3.2Z" />
      {phase === "allowed" ? <path d="m9.2 11.8 2 2 3.6-3.9" /> : null}
      {phase === "denied" ? <path d="m9.6 9.6 4.8 4.8M14.4 9.6l-4.8 4.8" /> : null}
      {phase === "unavailable" || phase === "unsupported" ? (
        <>
          <path d="M12 8.4v4.4" />
          <path d="M12 15.8h.01" />
        </>
      ) : null}
    </svg>
  );
}

export function AdsConsentPreferencePanel({
  locale = "auto",
  surface = "site",
  sessionRef,
  accountKey,
  adsConsentClient,
  openSignal = 0
}: {
  locale?: PanelLocale;
  surface?: PanelSurface;
  sessionRef?: string;
  // Distinguishes accounts sharing one transport session ref, so an
  // account switch re-reads the server decision and the session
  // dismissal never leaks across accounts. Never rendered.
  accountKey?: string;
  adsConsentClient?: PortalAdsConsentClient;
  // Increment to reopen the prompt from the footer entry; the real
  // server state is re-read on every manual open.
  openSignal?: number;
}) {
  const enabled = isAdsClickBindingEnabled();
  const [phase, setPhase] = useState<AdsConsentPhase>(
    () => surface === "portal" ? "loading" : phaseFromDecision(readAdsUserDataConsent())
  );
  const [visibility, setVisibility] = useState<Visibility>(
    () => surface === "site" && readAdsUserDataConsent() === "unknown" ? "visible" : "hidden"
  );
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [resolvedLocale, setResolvedLocale] = useState<"zh" | "en">(
    () => locale === "auto" ? detectLocale() : locale
  );
  const requestVersionRef = useRef(0);
  // A resume event must not race with an in-flight account-consent write.
  const pendingConsentWriteRef = useRef(false);
  // Once the user closes the prompt with X, automatic prompts stop
  // for this session; the footer entry can still reopen it manually.
  const dismissedRef = useRef(false);
  const manualOpenRef = useRef(false);
  const visibilityRef = useRef<Visibility>(visibility);
  visibilityRef.current = visibility;
  const autoShowTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const refreshRef = useRef<((mode: "manual" | "retry") => void) | null>(null);
  const lastOpenSignalRef = useRef(openSignal);

  const dismissalKey = accountKey || sessionRef || "site";

  useEffect(() => {
    if (locale !== "auto") {
      setResolvedLocale(locale);
      return undefined;
    }
    const syncLocale = () => setResolvedLocale(detectLocale());
    syncLocale();
    if (typeof MutationObserver === "undefined" || typeof document === "undefined") return undefined;
    const observer = new MutationObserver(syncLocale);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["lang"]
    });
    return () => observer.disconnect();
  }, [locale]);

  useEffect(() => () => {
    if (autoShowTimerRef.current !== null) window.clearTimeout(autoShowTimerRef.current);
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;

    const scheduleAutoShow = () => {
      if (dismissedRef.current || manualOpenRef.current) return;
      if (autoShowTimerRef.current !== null) window.clearTimeout(autoShowTimerRef.current);
      autoShowTimerRef.current = window.setTimeout(() => {
        autoShowTimerRef.current = null;
        if (!dismissedRef.current && !manualOpenRef.current) {
          setVisibility("visible");
        }
      }, AUTO_SHOW_DELAY_MS);
    };
    const hideNow = () => {
      if (autoShowTimerRef.current !== null) {
        window.clearTimeout(autoShowTimerRef.current);
        autoShowTimerRef.current = null;
      }
      if (!manualOpenRef.current) setVisibility("hidden");
    };

    if (surface === "portal") {
      dismissedRef.current = readDismissed(dismissalKey);
      if (!sessionRef || !adsConsentClient) {
        clearPortalAdsServerConsent();
        clearAdsClickData();
        setPhase("unsupported");
        setVisibility("hidden");
        refreshRef.current = () => {
          manualOpenRef.current = true;
          setEditing(false);
          setDetailsOpen(false);
          setMessage("");
          setPhase("unsupported");
          setVisibility("visible");
        };
        return undefined;
      }

      let cancelled = false;
      const refreshPortalConsent = (mode: "initial" | "resume" | "manual" | "retry") => {
        if (pendingConsentWriteRef.current) return;
        const requestVersion = ++requestVersionRef.current;
        // Synchronously suspend purchase attribution before an async
        // GET: a different tab may have withdrawn the server grant,
        // and a failed read must keep measurement off.
        setPortalAdsServerConsent(sessionRef, "unknown");
        if (mode === "manual" || mode === "retry") {
          setPhase("loading");
          setMessage("");
        }

        void adsConsentClient.getConsent({ sessionRef }).then((state) => {
          if (cancelled || requestVersionRef.current !== requestVersion) return;
          // One explicit choice covers the whole site: registration /
          // site surface stores it in the consent cookie, the portal
          // stores it on the account. When the account has no decision
          // yet but this browser already chose (e.g. just consented on
          // the registration page), adopt that choice instead of
          // prompting a second time, mirror it to gtag, and sync it to
          // the account in the background. A confirmed account decision
          // always wins over the cookie and is written back to it.
          const cookieDecision = readAdsUserDataConsent();
          const adoptable = cookieDecision === "denied"
            || (cookieDecision === "granted"
              && readAdsConsentHandoff() === "granted");
          if (state.decision === "unknown" && adoptable && cookieDecision !== "unknown") {
            updateAdsConsent(cookieDecision === "granted");
            if (cookieDecision !== "granted") clearAdsClickData();
            setPhase(phaseFromDecision(cookieDecision));
            if (mode === "initial") hideNow();
            else if (mode === "resume" && !manualOpenRef.current
              && visibilityRef.current === "visible") setVisibility("hidden");
            if (!pendingConsentWriteRef.current) {
              pendingConsentWriteRef.current = true;
              void adsConsentClient.setConsent({
                sessionRef,
                adUserData: cookieDecision === "granted"
              }).then((saved) => {
                if (!cancelled && requestVersionRef.current === requestVersion
                  && saved.decision === cookieDecision) {
                  setPortalAdsServerConsent(sessionRef, saved.decision);
                  try { window.sessionStorage.removeItem(ADS_CONSENT_HANDOFF_KEY); } catch { /* ignore */ }
                }
              }).catch(() => {
                // Sync failed (write surface unavailable): the cookie
                // choice still stands for this browser; the next mount
                // retries the sync. Never re-prompt for it.
              }).finally(() => { pendingConsentWriteRef.current = false; });
            }
            return;
          }
          setPortalAdsServerConsent(sessionRef, state.decision);
          if (state.decision !== "unknown") setAdsUserDataConsent(state.decision);
          // Advanced Consent Mode: gtag mirrors the confirmed
          // account decision (granted = ad cookies, else cookieless
          // pings). Click-ID binding stays consent-only.
          updateAdsConsent(state.decision === "granted");
          if (state.decision !== "granted") clearAdsClickData();
          const nextPhase = phaseFromDecision(state.decision);
          setPhase(nextPhase);
          if (mode === "initial") {
            if (nextPhase === "not_selected") scheduleAutoShow();
            else hideNow();
          } else if (mode === "resume" && !manualOpenRef.current
            && visibilityRef.current === "visible"
            && (nextPhase === "allowed" || nextPhase === "denied")) {
            // Another tab recorded a decision: the automatic prompt
            // has done its job.
            setVisibility("hidden");
          }
        }).catch(() => {
          if (cancelled || requestVersionRef.current !== requestVersion) return;
          setPortalAdsServerConsent(sessionRef, "unknown");
          const cookieDecision = readAdsUserDataConsent();
          if (cookieDecision === "denied" && mode !== "manual") {
            // Read failed but this browser already chose: honour it
            // silently instead of an unavailable prompt.
            updateAdsConsent(cookieDecision === "granted");
            if (cookieDecision !== "granted") clearAdsClickData();
            setPhase(phaseFromDecision(cookieDecision));
            if (mode === "initial") hideNow();
            return;
          }
          updateAdsConsent(false);
          clearAdsClickData();
          // A failed read is NOT "not selected": keep ad cookies off
          // and say so plainly, with a retry.
          setPhase("unavailable");
          if (mode === "initial") scheduleAutoShow();
        });
      };
      refreshRef.current = (mode) => refreshPortalConsent(mode);

      manualOpenRef.current = false;
      setPhase("loading");
      setVisibility("hidden");
      setEditing(false);
      setDetailsOpen(false);
      setMessage("");
      refreshPortalConsent("initial");

      const refreshOnResume = () => {
        if (pendingConsentWriteRef.current || document.visibilityState === "hidden") return;
        refreshPortalConsent("resume");
      };
      window.addEventListener("focus", refreshOnResume);
      window.addEventListener("pageshow", refreshOnResume);
      document.addEventListener("visibilitychange", refreshOnResume);
      return () => {
        cancelled = true;
        requestVersionRef.current += 1;
        window.removeEventListener("focus", refreshOnResume);
        window.removeEventListener("pageshow", refreshOnResume);
        document.removeEventListener("visibilitychange", refreshOnResume);
        pendingConsentWriteRef.current = false;
        refreshRef.current = null;
        clearPortalAdsServerConsent(sessionRef);
      };
    }

    const syncConsent = () => {
      const next = readAdsUserDataConsent();
      updateAdsConsent(next === "granted");
      setPhase(phaseFromDecision(next));
      if (next !== "granted") clearAdsClickData();
      if (next !== "unknown" && !manualOpenRef.current) setVisibility("hidden");
    };
    syncConsent();
    refreshRef.current = () => {
      manualOpenRef.current = true;
      setEditing(false);
      setDetailsOpen(false);
      setMessage("");
      setPhase(phaseFromDecision(readAdsUserDataConsent()));
      setVisibility("visible");
    };
    window.addEventListener("focus", syncConsent);
    window.addEventListener("pageshow", syncConsent);
    document.addEventListener("visibilitychange", syncConsent);
    return () => {
      window.removeEventListener("focus", syncConsent);
      window.removeEventListener("pageshow", syncConsent);
      document.removeEventListener("visibilitychange", syncConsent);
      refreshRef.current = null;
    };
    // dismissalKey changes with the account: re-read from the server.
  }, [enabled, surface, sessionRef, adsConsentClient, dismissalKey]);

  // Footer entry: reopen the same prompt and re-read the real state.
  useEffect(() => {
    if (openSignal === lastOpenSignalRef.current) return;
    lastOpenSignalRef.current = openSignal;
    if (!enabled) return;
    manualOpenRef.current = true;
    setEditing(false);
    setDetailsOpen(false);
    setMessage("");
    setVisibility("visible");
    refreshRef.current?.("manual");
  }, [openSignal, enabled]);

  if (!enabled || visibility === "hidden") return null;

  const zh = resolvedLocale === "zh";

  const closePrompt = () => {
    // X only closes: it is neither consent nor refusal, never writes
    // to the server, and suppresses automatic prompts this session.
    dismissedRef.current = true;
    manualOpenRef.current = false;
    if (surface === "portal") writeDismissed(dismissalKey);
    if (autoShowTimerRef.current !== null) {
      window.clearTimeout(autoShowTimerRef.current);
      autoShowTimerRef.current = null;
    }
    setVisibility("closing");
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setVisibility("hidden");
      setEditing(false);
      setDetailsOpen(false);
    }, CLOSE_ANIMATION_MS);
  };

  const choose = (next: "granted" | "denied") => {
    if (surface === "portal") {
      if (!sessionRef || !adsConsentClient || pending || pendingConsentWriteRef.current) return;
      const requestVersion = ++requestVersionRef.current;
      pendingConsentWriteRef.current = true;
      setPending(true);
      setMessage("");
      // Suspend attribution while saving; the displayed phase only
      // changes after the server confirms (no optimistic update).
      setPortalAdsServerConsent(sessionRef, "unknown");
      if (next === "denied") clearAdsClickData();
      void adsConsentClient.setConsent({
        sessionRef,
        adUserData: next === "granted"
      }).then((state) => {
        if (requestVersionRef.current !== requestVersion) return;
        if (state.decision !== next) throw new Error("Consent decision was not confirmed.");
        setPortalAdsServerConsent(sessionRef, state.decision);
        setAdsUserDataConsent(state.decision);
        updateAdsConsent(state.decision === "granted");
        if (state.decision === "denied") clearAdsClickData();
        setPhase(phaseFromDecision(state.decision));
        setEditing(false);
        manualOpenRef.current = false;
        setVisibility("closing");
        if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          setVisibility("hidden");
          setDetailsOpen(false);
        }, CLOSE_ANIMATION_MS);
      }).catch(() => {
        if (requestVersionRef.current !== requestVersion) return;
        // Account save failed (write surface unavailable): the
        // explicit choice just made still stands for this browser.
        // Persist it in the consent cookie, mirror it to gtag and
        // close; the next portal mount retries the account sync
        // from the cookie instead of prompting again.
        setPortalAdsServerConsent(sessionRef, "unknown");
        const cookieSaved = setAdsUserDataConsent(next);
        if (!cookieSaved || (next === "granted" && phase !== "not_selected")) {
          // Cannot persist locally, or this would silently override a
          // confirmed opposite account decision: keep the panel open
          // with a retry instead of pretending it saved.
          updateAdsConsent(phase === "allowed");
          setMessage(zh
            ? "保存失败，请重试。广告 Cookie 保持关闭，仅发送匿名衡量信号。"
            : "Saving failed. Please retry. Ad cookies stay off; only anonymous measurement pings are sent.");
          return;
        }
        updateAdsConsent(next === "granted");
        if (next === "denied") clearAdsClickData();
        setPhase(phaseFromDecision(next));
        setEditing(false);
        manualOpenRef.current = false;
        setVisibility("closing");
        if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = window.setTimeout(() => {
          closeTimerRef.current = null;
          setVisibility("hidden");
          setDetailsOpen(false);
        }, CLOSE_ANIMATION_MS);
      }).finally(() => {
        if (requestVersionRef.current === requestVersion) {
          pendingConsentWriteRef.current = false;
          setPending(false);
        }
      });
      return;
    }

    const saved = setAdsUserDataConsent(next);
    const actual = readAdsUserDataConsent();
    updateAdsConsent(actual === "granted");
    setPhase(phaseFromDecision(actual));
    if (!saved) {
      setMessage(zh
        ? "无法保存隐私偏好；当前页面不存广告 Cookie、仅发送匿名衡量信号，请检查浏览器 Cookie 设置后重试。"
        : "The preference could not be saved. No ad cookies are stored on this page and only anonymous measurement pings are sent; check browser cookie settings and try again.");
      return;
    }
    setMessage("");
    setEditing(false);
    manualOpenRef.current = false;
    setVisibility("closing");
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setVisibility("hidden");
      setDetailsOpen(false);
    }, CLOSE_ANIMATION_MS);
  };

  const description = phase === "loading"
    ? (zh ? "正在读取授权状态…" : "Loading your consent status…")
    : phase === "allowed"
      ? (zh ? "已同意：广告 Cookie 已开启，用于衡量广告效果。" : "Allowed: ad cookies are on to measure ad performance.")
      : phase === "denied"
        ? (zh ? "已拒绝：不存广告 Cookie，仅发送匿名衡量信号。" : "Declined: no ad cookies are stored; only anonymous measurement pings are sent.")
        : phase === "unavailable"
          ? (zh ? "读取失败，请稍后重试。" : "Could not load your status. Please retry shortly.")
          : phase === "unsupported"
            ? (zh ? "当前环境暂不支持此设置。" : "This setting is not supported here yet.")
            : (zh
              ? "用于衡量广告效果。未同意时只发送不存 Cookie 的匿名信号；同意后才存广告 Cookie。"
              : "Used to measure ad performance. Without consent we only send anonymous cookieless pings; ad cookies are stored only if you allow.");

  const showChoiceButtons = phase === "not_selected" || editing;
  const showModifyButton = (phase === "allowed" || phase === "denied") && !editing;

  return (
    <aside
      aria-label={zh ? "隐私与 Cookie 设置" : "Privacy and cookie settings"}
      className={`ads-consent-panel ads-consent-panel--${surface} ads-consent-panel--${visibility}`}
      data-consent-state={phase}
    >
      <div className="ads-consent-panel__row">
        <ShieldIcon phase={phase} />
        <div className="ads-consent-panel__main">
          <strong className="ads-consent-panel__title">
            {zh ? "隐私与 Cookie" : "Privacy & Cookies"}
          </strong>
          <p className="ads-consent-panel__description" role="status">{description}</p>
          <button
            className="ads-consent-panel__more"
            type="button"
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((open) => !open)}
          >
            {zh ? "了解更多" : "Learn more"}
          </button>
        </div>
        <div className="ads-consent-panel__actions">
          {showChoiceButtons ? (
            <>
              <button
                className="ads-consent-panel__reject"
                type="button"
                disabled={pending}
                onClick={() => choose("denied")}
              >
                {zh ? "拒绝" : "Decline"}
              </button>
              <button
                className="ads-consent-panel__allow"
                type="button"
                disabled={pending}
                onClick={() => choose("granted")}
              >
                {pending ? (zh ? "保存中…" : "Saving…") : (zh ? "同意" : "Allow")}
              </button>
            </>
          ) : null}
          {showModifyButton ? (
            <button
              className="ads-consent-panel__modify"
              type="button"
              disabled={pending}
              onClick={() => { setEditing(true); setMessage(""); }}
            >
              {zh ? "修改" : "Change"}
            </button>
          ) : null}
          {phase === "unavailable" ? (
            <button
              className="ads-consent-panel__modify"
              type="button"
              onClick={() => refreshRef.current?.("retry")}
            >
              {zh ? "重试" : "Retry"}
            </button>
          ) : null}
        </div>
        <button
          className="ads-consent-panel__close"
          type="button"
          aria-label={zh ? "关闭弹窗" : "Close panel"}
          onClick={closePrompt}
        >
          ×
        </button>
      </div>
      <div
        className={`ads-consent-panel__details${detailsOpen ? " ads-consent-panel__details--open" : ""}`}
        aria-hidden={!detailsOpen}
      >
        <div className="ads-consent-panel__details-inner">
          <p>
            {zh
              ? "我们使用 Google Ads 衡量广告效果。未同意或拒绝时，Google 只会收到不存 Cookie、已脱敏的匿名衡量信号，不会写入广告 Cookie，也不会把广告点击标识绑定到你的账户；只有同意后才会存广告 Cookie，并把授权范围内的广告点击标识（如 GCLID、GBRAID、WBRAID）用于判断广告是否带来注册或购买。不启用个性化广告。拒绝不影响账户、购买及 VPN 服务。"
              : "We use Google Ads to measure ad performance. Without consent, or if you decline, Google only receives anonymous, redacted measurement pings that store no cookies, and ad click identifiers are never bound to your account. Ad cookies are stored only with your consent, when ad click identifiers within the authorized scope (such as GCLID, GBRAID, WBRAID) help us tell whether an ad led to a registration or purchase. Ad personalization stays off. Declining does not affect your account, purchases, or VPN service."}
          </p>
        </div>
      </div>
      {message ? <p className="ads-consent-panel__message" role="alert">{message}</p> : null}
    </aside>
  );
}
