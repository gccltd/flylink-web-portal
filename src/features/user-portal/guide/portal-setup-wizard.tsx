import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Maximize2,
  RefreshCw,
  RotateCcw,
  X,
  XCircle,
} from "lucide-react";
import { copyText } from "../../../shared/public/clipboard";
import {
  AndroidPlatformIcon,
  ApplePlatformIcon,
  WindowsPlatformIcon,
} from "../platform-icons";
import type { PortalClientId } from "../user-portal-types";
import {
  clientsForPlatform,
  connectSteps,
  importSteps,
  recommendedClientId,
  SETUP_PLATFORMS,
  type SetupClientId,
  type SetupPlatformId,
} from "./setup-wizard-data";

// Independent five-step setup wizard page (not embedded in the guide
// center, not a modal). State rules: a step only counts as completed
// when its real condition holds (platform chosen / user-confirmed
// install / user-confirmed import / connection test run + user
// confirmation). The browser cannot see inside the client, so client
// state is always labelled 用户已确认, never system-verified. The full
// subscription link lives only in memory; persisted progress never
// contains it.

export type SetupWizardProps = {
  locale: "zh" | "en";
  initialPlatform?: SetupPlatformId | null;
  /** Bumps when the guide center asks to (re)enter with a platform. */
  intentSeq: number;
  hasSetupAccess: boolean;
  subscriptionActive: boolean;
  pending: boolean;
  actionError: string;
  revealOrCreateSubscriptionLink: (clientTarget: PortalClientId) => Promise<string | null>;
  rereadSubscriptionLink: () => Promise<string | null>;
  onBackToGuide: () => void;
  onOpenMarketplace: () => void;
  onStartUsing: () => void;
  onViewPlatformGuide: (platform: SetupPlatformId | null) => void;
  onOpenSupport: () => void;
};

type StepId = 1 | 2 | 3 | 4 | 5;
type DownloadState = "idle" | "opened";
type SubscriptionState = "idle" | "loading" | "ready" | "error" | "no-access";
type TestItemState = "waiting" | "running" | "success" | "failed" | "unavailable";

type PersistedProgress = {
  step: StepId;
  platform: SetupPlatformId | null;
  client: SetupClientId | null;
  installConfirmed: boolean;
  importConfirmed: boolean;
  connectionConfirmed: boolean;
  completedAt: string | null;
};

const STORAGE_KEY = "portal-setup-wizard-progress-v1";

function readPersisted(): PersistedProgress | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedProgress>;
    const platform = SETUP_PLATFORMS.some((item) => item.id === parsed.platform)
      ? (parsed.platform as SetupPlatformId)
      : null;
    const client = platform
      && clientsForPlatform(platform).some((item) => item.id === parsed.client)
      ? (parsed.client as SetupClientId)
      : null;
    return {
      step: ([1, 2, 3, 4, 5] as StepId[]).includes(parsed.step as StepId)
        ? (parsed.step as StepId)
        : 1,
      platform,
      client,
      installConfirmed: Boolean(parsed.installConfirmed && client),
      importConfirmed: Boolean(parsed.importConfirmed && client),
      connectionConfirmed: Boolean(parsed.connectionConfirmed && client),
      completedAt: typeof parsed.completedAt === "string" ? parsed.completedAt : null,
    };
  } catch {
    return null;
  }
}

const PLATFORM_ICONS = {
  windows: WindowsPlatformIcon,
  macos: ApplePlatformIcon,
  android: AndroidPlatformIcon,
  ios: ApplePlatformIcon,
} as const;

export function PortalSetupWizard(props: SetupWizardProps) {
  const { locale, hasSetupAccess, subscriptionActive } = props;
  const zh = locale === "zh";
  const t = (zhText: string, enText: string) => (zh ? zhText : enText);

  const [restored] = useState<PersistedProgress | null>(() =>
    typeof window === "undefined" ? null : readPersisted());
  const [currentStep, setCurrentStep] = useState<StepId>(restored?.step ?? 1);
  const [selectedPlatform, setSelectedPlatform] = useState<SetupPlatformId | null>(
    props.initialPlatform ?? restored?.platform ?? null);
  const [selectedClient, setSelectedClient] = useState<SetupClientId | null>(
    props.initialPlatform && props.initialPlatform !== restored?.platform
      ? null
      : restored?.client ?? null);
  const [downloadState, setDownloadState] = useState<DownloadState>("idle");
  const [installConfirmed, setInstallConfirmed] = useState(restored?.installConfirmed ?? false);
  const [subscriptionState, setSubscriptionState] = useState<SubscriptionState>("idle");
  const [subscriptionUrl, setSubscriptionUrl] = useState("");
  const [subscriptionError, setSubscriptionError] = useState("");
  const [importConfirmed, setImportConfirmed] = useState(restored?.importConfirmed ?? false);
  const [copied, setCopied] = useState(false);
  const [qrImage, setQrImage] = useState("");
  const [qrError, setQrError] = useState(false);
  const [qrEnlarged, setQrEnlarged] = useState(false);
  const [testRun, setTestRun] = useState<"idle" | "running" | "done">("idle");
  const [networkState, setNetworkState] = useState<TestItemState>("waiting");
  const [networkMs, setNetworkMs] = useState<number | null>(null);
  const [subscriptionCheckState, setSubscriptionCheckState] = useState<TestItemState>("waiting");
  const [connectionConfirmed, setConnectionConfirmed] = useState(
    restored?.connectionConfirmed ?? false);
  const [completedAt, setCompletedAt] = useState<string | null>(restored?.completedAt ?? null);
  const revealInFlight = useRef(false);
  const lastIntentSeq = useRef(props.intentSeq);

  // Guide-center intent: entering with a platform preselects it (and
  // resets incompatible downstream state); entering plain keeps progress.
  useEffect(() => {
    if (props.intentSeq === lastIntentSeq.current) return;
    lastIntentSeq.current = props.intentSeq;
    if (props.initialPlatform && props.initialPlatform !== selectedPlatform) {
      selectPlatform(props.initialPlatform);
      setCurrentStep(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.intentSeq, props.initialPlatform]);

  // Persist non-sensitive progress only (never the subscription link).
  useEffect(() => {
    try {
      // Nothing worth restoring yet: keep storage untouched (the wizard
      // also mounts hidden beside the guide center).
      if (!selectedPlatform && currentStep === 1 && !completedAt) {
        window.sessionStorage.removeItem(STORAGE_KEY);
        return;
      }
      const progress: PersistedProgress = {
        step: currentStep,
        platform: selectedPlatform,
        client: selectedClient,
        installConfirmed,
        importConfirmed,
        connectionConfirmed,
        completedAt,
      };
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // Storage unavailable: progress simply will not survive a reload.
    }
  }, [currentStep, selectedPlatform, selectedClient, installConfirmed,
    importConfirmed, connectionConfirmed, completedAt]);

  const platformClients = useMemo(
    () => (selectedPlatform ? clientsForPlatform(selectedPlatform) : []),
    [selectedPlatform]);
  const client = platformClients.find((item) => item.id === selectedClient) ?? null;
  const platformTitle = SETUP_PLATFORMS.find((item) => item.id === selectedPlatform)?.title;

  const completedSteps = useMemo(() => {
    const done = new Set<StepId>();
    if (selectedPlatform) done.add(1);
    if (selectedPlatform && client && installConfirmed) done.add(2);
    if (done.has(2) && importConfirmed) done.add(3);
    if (done.has(3) && connectionConfirmed && testRun === "done") done.add(4);
    if (done.has(4) && completedAt) done.add(5);
    return done;
  }, [selectedPlatform, client, installConfirmed, importConfirmed,
    connectionConfirmed, testRun, completedAt]);

  function selectPlatform(platform: SetupPlatformId) {
    if (platform === selectedPlatform) return;
    setSelectedPlatform(platform);
    // Changing platform invalidates client/install/import/test state.
    setSelectedClient(null);
    setDownloadState("idle");
    setInstallConfirmed(false);
    setImportConfirmed(false);
    setConnectionConfirmed(false);
    setTestRun("idle");
    setNetworkState("waiting");
    setNetworkMs(null);
    setSubscriptionCheckState("waiting");
    setCompletedAt(null);
  }

  function selectClient(clientId: SetupClientId) {
    if (clientId === selectedClient) return;
    setSelectedClient(clientId);
    setDownloadState("idle");
    setInstallConfirmed(false);
    setImportConfirmed(false);
    setConnectionConfirmed(false);
    setTestRun("idle");
    setCompletedAt(null);
  }

  const loadSubscription = useCallback(async (reread: boolean) => {
    if (revealInFlight.current) return;
    if (!hasSetupAccess) {
      setSubscriptionState("no-access");
      return;
    }
    revealInFlight.current = true;
    setSubscriptionState("loading");
    setSubscriptionError("");
    try {
      const link = reread && subscriptionUrl
        ? await props.rereadSubscriptionLink()
        : await props.revealOrCreateSubscriptionLink("clash");
      if (link) {
        setSubscriptionUrl(link);
        setSubscriptionState("ready");
        setCopied(false);
      } else {
        setSubscriptionState("error");
        setSubscriptionError(t("订阅链接暂时无法获取，请稍后重新获取。", "The subscription link is unavailable right now. Try again shortly."));
      }
    } catch {
      setSubscriptionState("error");
      setSubscriptionError(t("订阅链接获取失败，请检查网络后重新获取。", "Failed to load the subscription link. Check your network and retry."));
    } finally {
      revealInFlight.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSetupAccess, subscriptionUrl, props.revealOrCreateSubscriptionLink, props.rereadSubscriptionLink, zh]);

  // Step 3 entry: fetch the real subscription once (cached in memory
  // across step switches; never persisted).
  useEffect(() => {
    if (currentStep !== 3 || subscriptionUrl || subscriptionState === "loading") return;
    if (!hasSetupAccess) {
      setSubscriptionState("no-access");
      return;
    }
    void loadSubscription(false);
  }, [currentStep, subscriptionUrl, subscriptionState, hasSetupAccess, loadSubscription]);

  // QR code is generated from the real subscription link only.
  useEffect(() => {
    let cancelled = false;
    setQrImage("");
    setQrError(false);
    if (!subscriptionUrl) return;
    void import("qrcode")
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(subscriptionUrl, { width: 320, margin: 2, errorCorrectionLevel: "M" }))
      .then((image) => { if (!cancelled) setQrImage(image); })
      .catch(() => { if (!cancelled) setQrError(true); });
    return () => { cancelled = true; };
  }, [subscriptionUrl]);

  const displaySubscriptionUrl = useMemo(() => {
    const url = subscriptionUrl.trim();
    if (url.length <= 44) return url;
    return `${url.slice(0, 30)}…${url.slice(-8)}`;
  }, [subscriptionUrl]);

  async function runConnectionTest() {
    if (testRun === "running") return;
    setTestRun("running");
    setNetworkState("running");
    setSubscriptionCheckState("running");
    // Server-verifiable: subscription still readable/active.
    try {
      const link = subscriptionUrl ? await props.rereadSubscriptionLink() : null;
      if (link) setSubscriptionUrl(link);
      setSubscriptionCheckState(link || subscriptionActive ? "success" : "failed");
    } catch {
      setSubscriptionCheckState(subscriptionActive ? "success" : "failed");
    }
    // Browser-verifiable: this device can reach this site, with timing.
    const started = performance.now();
    try {
      const response = await fetch(window.location.pathname, {
        method: "HEAD",
        cache: "no-store",
      });
      setNetworkMs(Math.max(1, Math.round(performance.now() - started)));
      setNetworkState(response.ok ? "success" : "failed");
    } catch {
      setNetworkMs(null);
      setNetworkState("failed");
    }
    setTestRun("done");
  }

  const canNext: Record<StepId, boolean> = {
    1: Boolean(selectedPlatform),
    2: Boolean(client && installConfirmed),
    3: Boolean(importConfirmed && subscriptionState === "ready"),
    4: Boolean(connectionConfirmed && testRun === "done"),
    5: false,
  };
  const nextHint: Partial<Record<StepId, string>> = {
    1: t("请先选择设备", "Choose a device first"),
    2: !client
      ? t("请先选择客户端", "Choose a client first")
      : t("安装完成后点击「我已完成安装」", "Confirm installation to continue"),
    3: subscriptionState !== "ready"
      ? t("订阅链接就绪后才能继续", "Wait for the subscription link")
      : t("导入完成后勾选确认", "Confirm the import to continue"),
    4: testRun !== "done"
      ? t("请先运行连接测试", "Run the connection test first")
      : t("请确认已在客户端连接", "Confirm you connected in the client"),
  };

  function goNext() {
    if (!canNext[currentStep] || currentStep === 5) return;
    const next = (currentStep + 1) as StepId;
    if (next === 5 && !completedAt) setCompletedAt(new Date().toISOString());
    setCurrentStep(next);
  }

  function goToStep(step: StepId) {
    // Completed steps (and the current one) can be revisited; future
    // steps only unlock through their real conditions.
    if (step <= currentStep || completedSteps.has((step - 1) as StepId)) {
      setCurrentStep(step);
    }
  }

  function restart() {
    setCurrentStep(1);
    setSelectedPlatform(null);
    setSelectedClient(null);
    setDownloadState("idle");
    setInstallConfirmed(false);
    setImportConfirmed(false);
    setConnectionConfirmed(false);
    setTestRun("idle");
    setNetworkState("waiting");
    setNetworkMs(null);
    setSubscriptionCheckState("waiting");
    setCompletedAt(null);
  }

  const stepsMeta: Array<{ id: StepId; name: string; sub: string }> = [
    { id: 1, name: t("选择平台", "Choose platform"), sub: t("选择使用设备", "Pick your device") },
    { id: 2, name: t("下载与安装", "Download & install"), sub: t("获取并安装客户端", "Get the client") },
    { id: 3, name: t("导入订阅", "Import subscription"), sub: t("将订阅配置导入客户端", "Import into the client") },
    { id: 4, name: t("连接测试", "Connection test"), sub: t("验证客户端连接状态", "Verify the connection") },
    { id: 5, name: t("完成配置", "Done"), sub: t("展示最终配置结果", "Final result") },
  ];

  const testItems: Array<{
    name: string; state: TestItemState; result: string; hint: string;
  }> = [
    {
      name: t("订阅配置状态", "Subscription status"),
      state: subscriptionCheckState,
      result: subscriptionCheckState === "success"
        ? t("订阅可用（服务端验证）", "Subscription active (server-verified)")
        : subscriptionCheckState === "failed"
          ? t("订阅不可用或已过期", "Subscription unavailable or expired")
          : t("等待检测", "Waiting"),
      hint: t("失败时返回上一步检查订阅，或前往套餐商城续费。", "If it fails, re-check the subscription in the previous step or renew in the marketplace."),
    },
    {
      name: t("客户端连接状态", "Client connection"),
      state: connectionConfirmed ? "success" : "unavailable",
      result: connectionConfirmed
        ? t("用户已确认已连接（浏览器无法读取客户端内部状态）", "User-confirmed connected (the browser cannot read client state)")
        : t("暂无法由系统检测，请在客户端确认后勾选下方确认项", "Cannot be detected by the system; confirm below after connecting"),
      hint: selectedPlatform && selectedClient
        ? connectSteps(selectedPlatform, selectedClient, zh).join(" → ")
        : "",
    },
    {
      name: t("网络连通性", "Network reachability"),
      state: networkState,
      result: networkState === "success"
        ? t("本机浏览器可访问本站", "This browser can reach this site")
        : networkState === "failed"
          ? t("本机浏览器访问本站失败", "This browser could not reach this site")
          : t("等待检测", "Waiting"),
      hint: t("失败时检查本机网络与客户端连接开关后重新检测。", "If it fails, check your network and the client connection switch, then retest."),
    },
    {
      name: t("节点可用性", "Route availability"),
      state: "unavailable",
      result: t("暂无法检测（浏览器无法读取客户端节点状态，请在客户端内查看延迟）", "Cannot be detected from the browser; check route latency inside the client"),
      hint: t("节点不可用时在客户端更新订阅或更换线路。", "If a route is unavailable, update the subscription or switch routes in the client."),
    },
    {
      name: t("响应时间", "Response time"),
      state: networkMs !== null ? "success" : networkState,
      result: networkMs !== null
        ? t(`浏览器到本站 ${networkMs} ms`, `Browser to this site: ${networkMs} ms`)
        : t("等待检测", "Waiting"),
      hint: t("仅为浏览器到本站的往返时间，不代表节点延迟。", "Browser-to-site round trip only; not route latency."),
    },
  ];

  const stateLabel = (state: TestItemState) => ({
    waiting: t("等待", "Waiting"),
    running: t("检测中", "Testing"),
    success: t("成功", "Passed"),
    failed: t("失败", "Failed"),
    unavailable: t("暂无法检测", "Unavailable"),
  }[state]);

  const summaryRows: Array<[string, string]> = (() => {
    switch (currentStep) {
      case 1:
        return [
          [t("当前步骤", "Current step"), t("选择设备", "Choose device")],
          [t("已选设备", "Selected device"), platformTitle ?? t("未选择", "Not selected")],
        ];
      case 2:
        return [
          [t("当前步骤", "Current step"), t("下载与安装", "Download & install")],
          [t("当前设备", "Device"), platformTitle ?? "—"],
          [t("支持系统", "Supported systems"), client ? (zh ? client.supportZh : client.supportEn) : "—"],
          [t("推荐客户端", "Recommended client"),
            platformClients.find((item) => item.id === (selectedPlatform ? recommendedClientId(selectedPlatform) : null))?.name ?? "—"],
          [t("安装状态", "Install status"), installConfirmed ? t("用户已确认安装", "User-confirmed installed") : t("尚未确认", "Not confirmed")],
          [t("安装提示", "Install tip"), client ? (zh ? client.installHintZh : client.installHintEn) : t("先选择客户端", "Choose a client first")],
        ];
      case 3:
        return [
          [t("当前设备", "Device"), platformTitle ?? "—"],
          [t("使用客户端", "Client"), client?.name ?? "—"],
          [t("订阅状态", "Subscription"),
            subscriptionState === "ready"
              ? t("已验证订阅可用", "Subscription verified available")
              : subscriptionState === "no-access"
                ? t("无可用订阅", "No active subscription")
                : subscriptionState === "error"
                  ? t("获取失败", "Load failed")
                  : t("尚未导入", "Not imported yet")],
          [t("导入状态", "Import status"), importConfirmed ? t("已完成用户确认", "User-confirmed imported") : t("等待用户确认", "Waiting for user confirmation")],
          [t("导入提示", "Import tip"), t("链接只放进客户端，不要发给别人；导入后等待节点同步完成。", "Put the link only into your client; wait for routes to sync after import.")],
          [t("常见错误", "Common errors"), t("链接粘贴不完整、订阅未更新、客户端版本过旧。", "Incomplete paste, subscription not updated, or an outdated client.")],
        ];
      case 4:
        return [
          [t("当前设备", "Device"), platformTitle ?? "—"],
          [t("使用客户端", "Client"), client?.name ?? "—"],
          [t("验证范围", "Verification scope"), t("订阅与网络为系统检测；客户端连接为用户确认。", "Subscription and network are system-checked; client connection is user-confirmed.")],
          [t("测试状态", "Test status"), testRun === "done" ? t("已完成一轮检测", "One test run completed") : testRun === "running" ? t("检测中", "Testing") : t("尚未检测", "Not tested yet")],
        ];
      case 5:
        return [
          [t("设备平台", "Device platform"), platformTitle ?? "—"],
          [t("使用客户端", "Client"), client?.name ?? "—"],
          [t("订阅配置状态", "Subscription"), subscriptionState === "ready" || subscriptionActive ? t("已验证订阅可用", "Subscription verified available") : t("未验证", "Not verified")],
          [t("连接测试结果", "Connection test"),
            networkState === "success"
              ? t("网络检测成功，客户端连接为用户已确认", "Network check passed; client connection user-confirmed")
              : t("客户端连接为用户已确认", "Client connection user-confirmed")],
          [t("完成时间", "Completed at"), completedAt ? new Date(completedAt).toLocaleString(zh ? "zh-CN" : "en-US") : "—"],
        ];
    }
  })();

  return (
    <section className="portal-setup-wizard" aria-label={t("配置向导", "Setup wizard")}>
      <button type="button" className="portal-setup-back" onClick={props.onBackToGuide}>
        <ArrowLeft aria-hidden="true" />
        {t("返回指导中心", "Back to guide center")}
      </button>
      <header className="portal-setup-head">
        <h2>{t("配置向导", "Setup wizard")}</h2>
        <p>{t("按照以下 5 个步骤完成客户端配置，快速连接飞连 VPN。", "Follow these 5 steps to configure your client and connect to FlyLink VPN.")}</p>
      </header>

      <ol className="portal-setup-progress" aria-label={t("配置进度", "Setup progress")}>
        {stepsMeta.map((step, index) => {
          const done = completedSteps.has(step.id) && step.id !== currentStep;
          const current = step.id === currentStep;
          return (
            <li key={step.id} className="portal-setup-progress__item" data-state={done ? "done" : current ? "current" : "todo"}>
              <button
                type="button"
                className="portal-setup-progress__btn"
                aria-current={current ? "step" : undefined}
                disabled={!(step.id <= currentStep || completedSteps.has((step.id - 1) as StepId))}
                onClick={() => goToStep(step.id)}
              >
                <span className="portal-setup-progress__dot">
                  {done ? <Check aria-hidden="true" /> : step.id}
                </span>
                <span className="portal-setup-progress__copy">
                  <strong>{step.name}</strong>
                  <small>{step.sub}</small>
                </span>
              </button>
              {index < stepsMeta.length - 1 ? <span className="portal-setup-progress__line" aria-hidden="true" /> : null}
            </li>
          );
        })}
      </ol>

      <div className="portal-setup-split">
        <div className="portal-setup-main">
          {currentStep === 1 ? (
            <div className="portal-setup-step">
              <h3>{t("第 1 步 · 选择设备", "Step 1 · Choose your device")}</h3>
              <p>{t("选择你将要使用的设备，下一步只显示适合它的客户端。", "Choose the device you will use; the next step only shows clients that fit it.")}</p>
              <div className="portal-setup-platforms" role="radiogroup" aria-label={t("选择设备", "Choose device")}>
                {SETUP_PLATFORMS.map((platform) => {
                  const Icon = PLATFORM_ICONS[platform.id];
                  const selected = selectedPlatform === platform.id;
                  return (
                    <button
                      key={platform.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className="portal-setup-platform"
                      data-selected={selected || undefined}
                      onClick={() => selectPlatform(platform.id)}
                    >
                      {selected ? <span className="portal-setup-platform__check"><Check aria-hidden="true" /></span> : null}
                      <Icon aria-hidden="true" />
                      <strong>{platform.title}</strong>
                      <small>{zh ? platform.detailZh : platform.detailEn}</small>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {currentStep === 2 ? (
            <div className="portal-setup-step">
              <h3>{t(`第 2 步 · 下载 ${platformTitle ?? ""} 客户端`, `Step 2 · Download the ${platformTitle ?? ""} client`)}</h3>
              <p>{t("选择一个客户端并打开真实下载地址；安装完成后回到本页确认。点下载不代表已安装成功。", "Pick a client and open its real download page; return here after installing. Opening the download does not mean installation succeeded.")}</p>
              <div className="portal-setup-clients">
                {platformClients.map((item) => {
                  const recommended = selectedPlatform
                    && recommendedClientId(selectedPlatform) === item.id;
                  const selected = selectedClient === item.id;
                  return (
                    <div
                      key={item.id}
                      className="portal-setup-client"
                      data-recommended={recommended || undefined}
                      data-selected={selected || undefined}
                    >
                      <button
                        type="button"
                        className="portal-setup-client__pick"
                        aria-pressed={selected}
                        onClick={() => selectClient(item.id)}
                      >
                        <img src={item.iconSrc} alt="" aria-hidden="true" />
                        <span>
                          <strong>
                            {item.name}
                            {recommended ? <em className="portal-setup-badge">{t("推荐", "Recommended")}</em> : null}
                          </strong>
                          <small>{zh ? item.descriptionZh : item.descriptionEn}</small>
                        </span>
                      </button>
                      <span className="portal-setup-client__meta">
                        <small>{t("支持系统", "Systems")}：{zh ? item.supportZh : item.supportEn}</small>
                        <small>{t("版本", "Version")}：{t("发布页正式版", "Stable release on the download page")}</small>
                      </span>
                      <a
                        className="portal-setup-download"
                        href={item.href}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={zh ? item.downloadTextZh : item.downloadTextEn}
                        onClick={() => { selectClient(item.id); setDownloadState("opened"); }}
                      >
                        <Download aria-hidden="true" />
                        {t("下载", "Download")}
                        <ExternalLink aria-hidden="true" />
                      </a>
                    </div>
                  );
                })}
              </div>
              {client ? (
                <div className="portal-setup-note">
                  <p>{zh ? client.installHintZh : client.installHintEn}</p>
                  {downloadState === "opened" ? (
                    <p role="status">{t("已打开下载页。下载或安装失败时，请重新打开下载页获取正式版安装包。", "Download page opened. If the download or install fails, reopen it to get the stable package.")}</p>
                  ) : null}
                  <label className="portal-setup-confirm">
                    <input
                      type="checkbox"
                      checked={installConfirmed}
                      onChange={(event) => setInstallConfirmed(event.target.checked)}
                    />
                    {t("我已完成安装", "I have finished installing")}
                  </label>
                </div>
              ) : null}
            </div>
          ) : null}

          {currentStep === 3 ? (
            <div className="portal-setup-step">
              <h3>{t("第 3 步 · 导入订阅", "Step 3 · Import your subscription")}</h3>
              <p>
                {platformTitle ?? ""} · {client?.name ?? ""}
                {" "}
                <button type="button" className="portal-setup-link" onClick={() => setCurrentStep(1)}>
                  {t("重新选择", "Choose again")}
                </button>
              </p>
              {subscriptionState === "no-access" ? (
                <div className="portal-setup-note" role="status">
                  <p>{t("当前账户没有可用订阅。购买或续费套餐后，回到本页即可导入。", "This account has no active subscription. Buy or renew a plan, then return here to import.")}</p>
                  <button type="button" className="portal-setup-primary" onClick={props.onOpenMarketplace}>
                    {t("前往套餐商城", "Go to the marketplace")}
                  </button>
                </div>
              ) : (
                <>
                  <div className="portal-setup-subscription">
                    <div className="portal-setup-subscription__link">
                      <span>{t("订阅链接（仅显示一部分）", "Subscription link (partially shown)")}</span>
                      <code>{displaySubscriptionUrl || (subscriptionState === "loading" ? t("正在获取订阅链接…", "Loading subscription link…") : "—")}</code>
                      <span className="portal-setup-subscription__actions">
                        <button
                          type="button"
                          className="portal-setup-secondary"
                          disabled={!subscriptionUrl || props.pending}
                          onClick={async () => {
                            await copyText(subscriptionUrl);
                            setCopied(true);
                            window.setTimeout(() => setCopied(false), 1800);
                          }}
                        >
                          <Copy aria-hidden="true" />
                          {copied ? t("已复制", "Copied") : t("复制链接", "Copy link")}
                        </button>
                        <button
                          type="button"
                          className="portal-setup-secondary"
                          disabled={subscriptionState === "loading" || props.pending}
                          onClick={() => void loadSubscription(true)}
                        >
                          <RefreshCw aria-hidden="true" />
                          {t("重新获取订阅", "Reload subscription")}
                        </button>
                      </span>
                      {subscriptionError ? <p className="portal-setup-error" role="alert">{subscriptionError}</p> : null}
                      {props.actionError ? <p className="portal-setup-error" role="alert">{props.actionError}</p> : null}
                    </div>
                    <div className="portal-setup-qr">
                      {qrImage ? (
                        <button type="button" onClick={() => setQrEnlarged(true)} aria-label={t("查看二维码大图", "View larger QR code")}>
                          <img src={qrImage} alt={t("订阅二维码", "Subscription QR code")} />
                          <span><Maximize2 aria-hidden="true" />{t("查看大图", "Enlarge")}</span>
                        </button>
                      ) : (
                        <p>{qrError
                          ? t("二维码生成失败，请使用复制链接导入。", "QR generation failed; import by copying the link.")
                          : t("订阅链接就绪后这里显示二维码。", "The QR code appears once the link is ready.")}</p>
                      )}
                    </div>
                  </div>
                  {selectedPlatform && selectedClient ? (
                    <ol className="portal-setup-import-steps">
                      {importSteps(selectedPlatform, selectedClient, zh).map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  ) : null}
                  <span className="portal-setup-aux-actions">
                    {client ? (
                      <a href={client.tutorialUrl} target="_blank" rel="noreferrer">
                        {t("查看导入教程", "Import tutorial")}：{zh ? client.tutorialLabelZh : client.tutorialLabelEn}
                        <ExternalLink aria-hidden="true" />
                      </a>
                    ) : null}
                    <button type="button" className="portal-setup-link" onClick={props.onBackToGuide}>
                      {t("常见导入问题", "Common import problems")}
                    </button>
                    <button type="button" className="portal-setup-link" onClick={props.onOpenSupport}>
                      {t("联系客服", "Contact support")}
                    </button>
                  </span>
                  <label className="portal-setup-confirm">
                    <input
                      type="checkbox"
                      checked={importConfirmed}
                      disabled={subscriptionState !== "ready"}
                      onChange={(event) => setImportConfirmed(event.target.checked)}
                    />
                    {t("我已在客户端完成导入并看到节点同步（用户确认，系统无法检测客户端内部状态）", "I imported it in the client and routes synced (user-confirmed; the system cannot read client state)")}
                  </label>
                </>
              )}
            </div>
          ) : null}

          {currentStep === 4 ? (
            <div className="portal-setup-step">
              <h3>{t("第 4 步 · 连接测试", "Step 4 · Connection test")}</h3>
              <p>{t("先在客户端选择节点并打开连接，再运行测试。系统只能验证订阅与本机网络；客户端内部状态为用户确认，不会伪装成系统检测成功。", "Choose a route and connect in the client first, then run the test. The system verifies the subscription and this device's network; client state is user-confirmed, never presented as system-detected.")}</p>
              {selectedPlatform && selectedClient ? (
                <ol className="portal-setup-import-steps">
                  {connectSteps(selectedPlatform, selectedClient, zh).map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              ) : null}
              <ul className="portal-setup-tests">
                {testItems.map((item) => (
                  <li key={item.name} data-state={item.state}>
                    <span className="portal-setup-tests__icon">
                      {item.state === "success" ? <CheckCircle2 aria-hidden="true" />
                        : item.state === "failed" ? <XCircle aria-hidden="true" />
                          : <RefreshCw aria-hidden="true" />}
                    </span>
                    <span>
                      <strong>{item.name} · {stateLabel(item.state)}</strong>
                      <small>{item.result}</small>
                      {item.state === "failed" && item.hint ? <small>{item.hint}</small> : null}
                    </span>
                  </li>
                ))}
              </ul>
              <span className="portal-setup-aux-actions">
                <button
                  type="button"
                  className="portal-setup-primary"
                  disabled={testRun === "running"}
                  onClick={() => void runConnectionTest()}
                >
                  {testRun === "running"
                    ? t("检测中…", "Testing…")
                    : testRun === "done"
                      ? t("重新检测", "Retest")
                      : t("开始连接测试", "Start connection test")}
                </button>
                <button type="button" className="portal-setup-link" onClick={() => setCurrentStep(3)}>
                  {t("返回上一步检查订阅", "Back to check the subscription")}
                </button>
              </span>
              <label className="portal-setup-confirm">
                <input
                  type="checkbox"
                  checked={connectionConfirmed}
                  onChange={(event) => setConnectionConfirmed(event.target.checked)}
                />
                {t("我已在客户端连接（用户确认，不代表系统检测成功）", "I am connected in the client (user-confirmed, not a system detection)")}
              </label>
            </div>
          ) : null}

          {currentStep === 5 ? (
            <div className="portal-setup-step portal-setup-done">
              <CheckCircle2 aria-hidden="true" className="portal-setup-done__icon" />
              <h3>{t("恭喜，已完成配置", "Congratulations, setup is complete")}</h3>
              <p>{t("飞连 VPN 已完成当前配置流程，您现在可以开始使用。", "FlyLink VPN setup is complete for this flow. You can start using it now.")}</p>
              <ul className="portal-setup-tests">
                <li data-state={installConfirmed ? "success" : "waiting"}>
                  <span className="portal-setup-tests__icon"><CheckCircle2 aria-hidden="true" /></span>
                  <span><strong>{t("客户端安装", "Client installation")}</strong>
                    <small>{installConfirmed ? t("用户已确认", "User-confirmed") : t("未确认", "Not confirmed")}</small></span>
                </li>
                <li data-state={importConfirmed ? "success" : "waiting"}>
                  <span className="portal-setup-tests__icon"><CheckCircle2 aria-hidden="true" /></span>
                  <span><strong>{t("订阅导入", "Subscription import")}</strong>
                    <small>{importConfirmed ? t("用户已确认；订阅可用性已由服务端验证", "User-confirmed; subscription availability server-verified") : t("未确认", "Not confirmed")}</small></span>
                </li>
                <li data-state={connectionConfirmed ? "success" : "waiting"}>
                  <span className="portal-setup-tests__icon"><CheckCircle2 aria-hidden="true" /></span>
                  <span><strong>{t("连接测试", "Connection test")}</strong>
                    <small>{networkState === "success"
                      ? t("网络检测成功（系统检测）；客户端连接为用户已确认", "Network check passed (system); client connection user-confirmed")
                      : t("客户端连接为用户已确认", "Client connection user-confirmed")}</small></span>
                </li>
              </ul>
              <span className="portal-setup-done__actions">
                <button type="button" className="portal-setup-primary" onClick={props.onStartUsing}>
                  {t("开始使用", "Start using")}
                </button>
                <button type="button" className="portal-setup-secondary" onClick={props.onBackToGuide}>
                  {t("返回指导中心", "Back to guide center")}
                </button>
                <button
                  type="button"
                  className="portal-setup-secondary"
                  onClick={() => props.onViewPlatformGuide(selectedPlatform)}
                >
                  {t("查看平台指南", "View platform guide")}
                </button>
                <button type="button" className="portal-setup-link" onClick={restart}>
                  <RotateCcw aria-hidden="true" />
                  {t("重新配置", "Set up again")}
                </button>
              </span>
            </div>
          ) : null}
        </div>

        <aside className="portal-setup-side" aria-label={t("当前步骤摘要", "Step summary")}>
          <h3>{currentStep === 5 ? t("配置摘要", "Setup summary") : t("当前步骤说明", "About this step")}</h3>
          <dl>
            {summaryRows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>

      {currentStep < 5 ? (
        <footer className="portal-setup-footer">
          <button
            type="button"
            className="portal-setup-secondary"
            disabled={currentStep === 1}
            onClick={() => setCurrentStep((currentStep - 1) as StepId)}
          >
            <ArrowLeft aria-hidden="true" />
            {t("上一步", "Back")}
          </button>
          <span className="portal-setup-footer__hint" role="status">
            {canNext[currentStep] ? "" : nextHint[currentStep]}
          </span>
          <button
            type="button"
            className="portal-setup-primary"
            disabled={!canNext[currentStep]}
            onClick={goNext}
          >
            {currentStep === 2
              ? t("我已完成安装，下一步", "Installed, next")
              : t("下一步", "Next")}
            <ArrowRight aria-hidden="true" />
          </button>
        </footer>
      ) : null}

      {qrEnlarged && qrImage ? (
        <div className="portal-setup-qr-modal" role="dialog" aria-modal="true" aria-label={t("订阅二维码大图", "Subscription QR code, enlarged")}>
          <button
            type="button"
            className="portal-setup-qr-modal__close"
            aria-label={t("关闭", "Close")}
            onClick={() => setQrEnlarged(false)}
          >
            <X aria-hidden="true" />
          </button>
          <img src={qrImage} alt={t("订阅二维码", "Subscription QR code")} />
          <p>{t("用客户端扫描导入。不要把二维码发给别人。", "Scan with your client to import. Do not share this code.")}</p>
        </div>
      ) : null}
    </section>
  );
}
