import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type FormEvent, type ReactNode, type SVGProps } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  AppWindow,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  Gift,
  History,
  LayoutGrid,
  LineChart,
  LifeBuoy,
  Lock,
  Mail,
  Plus,
  QrCode,
  ReceiptText,
  RefreshCw,
  Search,
  Settings,
  ShoppingBag,
  TicketPercent,
  WalletCards,
  Wifi,
  X,
  type LucideIcon
} from "lucide-react";
import { ModalFrame } from "../../shared/public/modal-frame";
import { createSecurePortalSetupIdempotencyKey } from "./secure-idempotency-key";
import { copyText } from "../../shared/public/clipboard";
import { errorMessage } from "../../shared/public/errors";
import { portalAuthErrorMessage, type PortalAuthErrorContext } from "./portal-auth-errors";
import { cn } from "../../shared/public/utils";
import {
  PublicLocaleSwitch,
  PublicThemeSwitch,
  usePublicLocalePreference,
  usePublicThemePreference
} from "./public-locale-switch";
import {
  DashboardMarketplaceCard
} from "./portal-commerce-panels";
import {
  PORTAL_COIN_ORDER_STORAGE_KEY,
  type PortalCoinCommerceClient,
  type PortalCommerceModel,
  type PortalCommerceModelClient,
  type PortalWalletFirstCommerceClient
} from "./commerce";
import { DataPackRotationProvider } from "./commerce/data-pack-rotation-context";
import type { PortalServiceOrder } from "./orders/portal-order-center-model";
import {
  usePortalWalletReadModel
} from "./wallet";
import {
  clearPortalRechargeReturn,
  readPortalRechargeReturn,
  usePortalRecharge,
  type PortalRechargeClient
} from "./recharge";
import { useDesktopScrollRegion } from "./use-desktop-scroll-region";
import { PortalAppShell } from "./layout/portal-app-shell";
import { PortalSidebar } from "./layout/portal-sidebar";
import {
  notificationTarget,
  type PortalNotification
} from "./notifications/portal-notifications";
import type {
  PortalSupportPrefill,
  SupportRelatedOrderSelection,
} from "./support/portal-support-panel";
import type { GuideSetupPlatform } from "./guide/portal-guide-center";
import { PortalSupportRobotButton } from "./support/portal-support-robot-button";
import {
  AndroidPlatformIcon,
  ApplePlatformIcon,
  HarmonyPlatformIcon,
  LinuxPlatformIcon,
  WindowsPlatformIcon,
} from "./platform-icons";
import { readStoredPortalCognitoEmail } from "./portal-cognito-auth";
import { AuthV21Shell } from "./auth-v21-shell";
import {
  buildDesktopLoopbackUrl,
  captureDesktopLoginRequest,
  clearCapturedDesktopLoginRequest,
  type DesktopLoginCapture,
} from "./desktop-login";
import { DashboardHomeError, DashboardHomeSkeleton, DashboardOverviewCard } from "./dashboard/dashboard-overview-card";
import { clearHomeSnapshots, deriveHomePhase, readHomeSnapshot, writeHomeSnapshot, type HomeSnapshot } from "./dashboard/home-unified";
import { DashboardRecentOrders } from "./dashboard/dashboard-recent-orders";
import { presentDashboardRecentOrders } from "./dashboard/dashboard-recent-orders-model";
import { usePortalDashboardRecentActivity } from "./dashboard/use-portal-dashboard-recent-activity";
import { DashboardWalletCard } from "./dashboard/dashboard-wallet-card";
import { DashboardStartCard } from "./dashboard/dashboard-start-card";
import { DashboardSubscriptionCard } from "./dashboard/dashboard-subscription-card";
import { createSubscriptionResetRecovery, type SubscriptionResetScope } from "./subscription-reset-recovery";
import { broadcastPortalSessionChange, clearPendingPortalLogout, hasExplicitPortalView, readPendingPortalLogout, readPortalLocation, stagePendingPortalLogout, subscribePortalSessionChange } from "./portal-browser-session";
import { usePortalNavigation, type PortalView } from "./use-portal-navigation";
import { isPortalWebPath, portalAssetPath, portalRoutePath } from "./portal-entry";
import {
  PORTAL_PAYMENT_RETURN_SESSION_STORAGE_KEY,
  PORTAL_REGISTRATION_SESSION_STORAGE_KEY
} from "./user-portal-client";
import type {
  PortalAccountEntitlement,
  PortalAuthenticatorEnrollment,
  PortalClientId,
  PortalCurrentResource,
  PortalCurrentResourceSetupDelivery,
  PortalHistoryRecord,
  PortalHumanVerificationChallenge,
  PortalPaymentOrder,
  PortalPaymentChannel,
  PortalPasskeyExport,
  PortalPlanId,
  PortalSupportCategory,
  PortalSupportRequest,
  PortalSecondFactorChallenge,
  PortalSession,
  PortalSubscriptionRequest,
  PortalUserSecurityState,
  PortalUserState,
  UserPortalClient
} from "./user-portal-client";

// LOAD-P1-01: code-split the portal by hash view. The first screen is the
// login shell plus the start/dashboard views, which all live in this file;
// the marketplace, orders, wallet, referrals, profile views and the
// forgot-password form are only rendered after navigation, so they load on
// demand as separate chunks. The fallback renders nothing: these panels
// already own their loading/error states once mounted, and no new copy or
// visual is introduced while a chunk loads.
const DesktopLoginConfirmPage = lazy(() => import("./desktop-login-confirm").then((module) => ({ default: module.DesktopLoginConfirmPage })));
const MarketplacePanel = lazy(() => import("./portal-marketplace-panel").then((module) => ({ default: module.MarketplacePanel })));
const ReferralRewardsPanel = lazy(() => import("./referrals/portal-referral-panel").then((module) => ({ default: module.ReferralRewardsPanel })));
const PortalOrdersPanel = lazy(() => import("./orders/portal-orders-panel").then((module) => ({ default: module.PortalOrdersPanel })));
const PortalWalletFirstOrdersPanel = lazy(() => import("./orders/portal-wallet-first-orders-panel").then((module) => ({ default: module.PortalWalletFirstOrdersPanel })));
const PortalWalletPanel = lazy(() => import("./wallet/portal-wallet-panel").then((module) => ({ default: module.PortalWalletPanel })));
const PortalGiftcardMall = lazy(() => import("./giftcard/portal-giftcard-mall").then((module) => ({ default: module.PortalGiftcardMall })));
const PortalGiftcardClaimLanding = lazy(() => import("./giftcard/portal-giftcard-claim-landing").then((module) => ({ default: module.PortalGiftcardClaimLanding })));
const PortalGuideCenter = lazy(() => import("./guide/portal-guide-center").then((module) => ({ default: module.PortalGuideCenter })));
const PortalSetupWizard = lazy(() => import("./guide/portal-setup-wizard").then((module) => ({ default: module.PortalSetupWizard })));
const PortalSupportDrawer = lazy(() => import("./support/portal-support-drawer").then((module) => ({ default: module.PortalSupportDrawer })));
const PortalPersonalCenterPanel = lazy(() => import("./profile/portal-personal-center-panel").then((module) => ({ default: module.PortalPersonalCenterPanel })));
const PortalForgotPasswordForm = lazy(() => import("./portal-password-flows").then((module) => ({ default: module.PortalForgotPasswordForm })));
// The authenticated topbar (incl. notification bell) never renders on the
// logged-out first screen, so it loads on demand too instead of riding
// along with the login bundle. The sidebar stays static: it is the
// navigation chrome shown the moment a session restores.
const PortalTopbar = lazy(() => import("./layout/portal-topbar").then((module) => ({ default: module.PortalTopbar })));

type DisplayAuthMode = PortalSession["authMode"];

type PortalPlan = {
  id: PortalPlanId;
  label: string;
  billingCycle: string;
  priceLabel: string;
  description: string;
  highlights: string[];
  monthlyTrafficGb?: number;
  badge?: string;
};

type CreatedSubscription = {
  request: PortalSubscriptionRequest;
  action: "opening_requested" | "refreshed" | "disabled";
  previousInvalidatedAt?: string;
};

type SubscriptionLifecycle = "none" | "pending" | "active" | "expired" | "disabled";
type OrderStatusFilter = "all" | "active" | "pending" | "disabled" | "expired";
type OrderSort = "newest" | "oldest" | "expires";
type PaymentFlowStep = "checkout" | "processing" | "success" | "failed";
type PortalOrderRow = PortalServiceOrder;

const plans: PortalPlan[] = [
  {
    id: "trial",
    label: "7 天试用",
    billingCycle: "7 天",
    priceLabel: "免费",
    description: "注册后领取，用于体验账号和客户端连接流程。",
    highlights: ["注册赠送", "有效期 7 天", "体验基础流量"]
  },
  {
    id: "monthly_basic",
    label: "基础月付",
    billingCycle: "30 天",
    priceLabel: "20 元 / 月",
    description: "适合个人低频使用。付款后增加 30 天可用时间。",
    highlights: ["50 GB / 月", "账户共享流量", "多种支付方式"],
    monthlyTrafficGb: 50
  },
  {
    id: "monthly_plus",
    label: "标准月付",
    billingCycle: "30 天",
    priceLabel: "30 元 / 月",
    description: "适合更高流量使用。付款后增加 30 天可用时间。",
    highlights: ["100 GB / 月", "账户共享流量", "优先配置支持"],
    monthlyTrafficGb: 100,
    badge: "推荐"
  },
  {
    id: "yearly",
    label: "年度套餐",
    billingCycle: "365 天",
    priceLabel: "200 元 / 年",
    description: "适合长期使用。付款后增加 365 天可用时间。",
    highlights: ["200 GB / 月", "账户共享流量", "账户内续费"],
    monthlyTrafficGb: 200
  }
];

const purchasePlans = plans.filter((plan) => plan.id !== "trial");

const clientTargets: Array<{ id: PortalClientId; label: string }> = [
  { id: "clash", label: "Clash / Mihomo" }
];

const webDefaultPaymentChannel: PortalPaymentChannel = "alipay";

const cashierPaymentChannels: Array<{
  id: Extract<PortalPaymentChannel, "alipay" | "wxpay">;
  labelEn: string;
  labelZh: string;
  iconAsset: string;
}> = [
  { id: "alipay", labelZh: "支付宝", labelEn: "Alipay", iconAsset: "payment-alipay-icon.png" },
  { id: "wxpay", labelZh: "微信支付", labelEn: "WeChat Pay", iconAsset: "payment-wechat-pay-icon.svg" }
];

const orderStatusTabs: Array<{ id: OrderStatusFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "active", label: "生效中" },
  { id: "pending", label: "待开通" },
  { id: "disabled", label: "已停用" },
  { id: "expired", label: "已过期" }
];

const navItems: Array<{ id: PortalView; label: string; description: string; icon: LucideIcon }> = [
  { id: "dashboard", label: "概览", description: "查看账户状态、当前套餐、流量和快捷操作。", icon: LayoutGrid },
  { id: "marketplace", label: "套餐商城", description: "浏览套餐、流量包和增值服务。", icon: ShoppingBag },
  // Wallet/orders merge (2026-12-12): no "我的订单" nav entry. Orders and
  // Wallet activity share one merged page reached from the wallet's
  // "查看全部"; the orders view itself stays for deep links, the topbar
  // search, the dashboard shortcut and the payment flow.
  { id: "wallet", label: "钱包余额", description: "查看 Coins 可用余额和钱包流水。", icon: WalletCards },
  { id: "redeem", label: "礼品卡", description: "输入礼品卡码领取 Coins 或订阅。", icon: TicketPercent },
  { id: "referrals", label: "推荐", description: "邀请好友并查看推荐奖励。", icon: Gift },
  { id: "start", label: "指导中心", description: "搜索教程、下载客户端并完成连接。", icon: Wifi }
  // Support center (2026-12-12): no sidebar nav entry. The floating
  // robot button (bottom-right, every signed-in view) summons the
  // global support popup; the #portal=support deep link still works.
];

type PortalNavigationGroup = {
  id: "workspace" | "subscription-assets" | "referrals-help";
  zh: string;
  en: string;
  itemIds: PortalView[];
};

const portalNavigationGroups: PortalNavigationGroup[] = [
  {
    id: "workspace",
    zh: "工作台",
    en: "Workspace",
    itemIds: ["dashboard"]
  },
  {
    id: "subscription-assets",
    zh: "订阅与资产",
    en: "Plans & assets",
    itemIds: ["marketplace", "wallet", "redeem"]
  },
  {
    id: "referrals-help",
    zh: "推广与帮助",
    en: "Referrals & help",
    itemIds: ["referrals", "start"]
  }
];

const supportCategories: Array<{ id: PortalSupportCategory; label: string }> = [
  {
    id: "subscription",
    label: "订阅与套餐"
  },
  {
    id: "client_import",
    label: "客户端导入与连接"
  },
  {
    id: "account_security",
    label: "账户与安全"
  },
  {
    id: "other",
    label: "其他问题"
  }
];

const portalAuthEntryCopy = {
  en: {
    documentTitle: "FLINK User Center - Account sign in",
    shellDocumentTitle: "FLINK User Center",
    language: "Language",
    theme: "Theme",
    preferences: "Display preferences",
    secondFactorAria: "Second-factor verification",
    secondFactorTitle: "Second-factor verification",
    secondFactorDescription: "This account has enhanced verification enabled. Complete one bound factor to enter the user center.",
    authenticatorCode: "Authenticator code",
    verifying: "Verifying",
    verifyAuthenticator: "Verify authenticator",
    passkeyBackup: "Passkey backup content",
    passkeyPlaceholder: "Paste the exported passkey backup content",
    usePasskey: "Use passkey",
    returnToLogin: "Back to account sign in",
    loginAria: "User sign in",
    loginTitle: "Welcome back",
    loginDescription: "Sign in to FlinkVPN with your email and password",
    welcomeTitle: "Welcome back",
    welcomeDescription: "GCC WebOS keeps your connection private and reliable.",
    trustItems: ["No activity logs", "Encrypted account access", "Plan managed in your account"],
    accountId: "Email",
    accountPlaceholder: "Enter your email address",
    password: "Password",
    passwordPlaceholder: "Enter your password",
    robot: "Security check",
    robotLoading: "Loading check...",
    robotAnswer: "Enter the result",
    honeypot: "Company name",
    loadingCheck: "Loading check",
    signingIn: "Signing in...",
    signIn: "Sign in",
    rememberMe: "Remember me",
    forgotPassword: "Forgot password?",
    noAccount: "Don't have an account?",
    registerAccount: "Sign up now"
  },
  zh: {
    documentTitle: "飞连用户中心 - 账号登录",
    shellDocumentTitle: "飞连用户中心",
    language: "语言",
    theme: "主题",
    preferences: "显示偏好",
    secondFactorAria: "二次验证",
    secondFactorTitle: "二次验证",
    secondFactorDescription: "此账号已开启增强验证。完成一个已绑定因子后才会进入用户中心。",
    authenticatorCode: "身份验证器验证码",
    verifying: "验证中",
    verifyAuthenticator: "验证身份验证器",
    passkeyBackup: "通行密钥备份内容",
    passkeyPlaceholder: "粘贴导出的通行密钥备份内容",
    usePasskey: "使用通行密钥",
    returnToLogin: "返回账号登录",
    loginAria: "用户登录",
    loginTitle: "欢迎回来",
    loginDescription: "使用邮箱和密码登录 FlinkVPN",
    welcomeTitle: "欢迎回来",
    welcomeDescription: "GCC WebOS 会保护你的连接，并保持订阅访问稳定。",
    trustItems: ["不记录活动日志", "账户访问已加密", "订阅只在账户内管理"],
    accountId: "电子邮箱",
    accountPlaceholder: "请输入邮箱地址",
    password: "密码",
    passwordPlaceholder: "请输入密码",
    robot: "安全验证",
    robotLoading: "正在加载校验...",
    robotAnswer: "请输入计算结果",
    honeypot: "公司名称",
    loadingCheck: "加载校验中",
    signingIn: "登录中...",
    signIn: "登录",
    rememberMe: "记住我",
    forgotPassword: "忘记密码？",
    noAccount: "还没有账户？",
    registerAccount: "立即注册"
  }
} as const;

type PortalAuthLocale = keyof typeof portalAuthEntryCopy;

function uiText(locale: PortalAuthLocale, zh: string, en: string) {
  return locale === "en" ? en : zh;
}

function nextPortalSetupIdempotencyKey() {
  return createSecurePortalSetupIdempotencyKey();
}

const defaultPaymentRedirect = (url: string) => {
  window.location.assign(url);
};

function shouldRedirectToPaymentProvider() {
  if (typeof window === "undefined") return false;
  const matchMedia = typeof window.matchMedia === "function"
    ? window.matchMedia.bind(window)
    : null;
  const coarsePointer = Boolean(matchMedia?.("(pointer: coarse)")?.matches);
  const smallViewport = Boolean(matchMedia?.("(max-width: 767px)")?.matches);
  const mobileUserAgent = typeof window.navigator?.userAgent === "string"
    && /Android|iPhone|iPad|iPod|Mobile/i.test(window.navigator.userAgent);
  return mobileUserAgent || (coarsePointer && smallViewport);
}

function paymentDeviceForCurrentBrowser(): "pc" | "mobile" {
  return shouldRedirectToPaymentProvider() ? "mobile" : "pc";
}

function defaultPaymentChannelForCurrentBrowser(): PortalPaymentChannel {
  return shouldRedirectToPaymentProvider() ? "wxpay" : webDefaultPaymentChannel;
}

function paymentRedirectUrl(order: PortalPaymentOrder) {
  return order.urlScheme || order.checkoutUrl || "";
}

function paymentQrPayload(order: PortalPaymentOrder) {
  if (order.qrCode) return order.qrCode;
  if (order.channel === "wxpay") return "";
  return order.checkoutUrl || "";
}

function hasPaymentEntry(order: PortalPaymentOrder) {
  return Boolean(order.checkoutUrl || order.urlScheme || order.qrCode);
}

function paymentScanUnavailableMessage(order: PortalPaymentOrder, locale: PortalAuthLocale) {
  if (order.channel === "wxpay" && !order.qrCode && order.checkoutUrl) {
    return uiText(
      locale,
      "微信支付暂未返回可扫码付款码，请改用支付宝，或在手机端重新提交后跳转微信支付。",
      "WeChat Pay has not returned a scannable payment code. Use Alipay, or retry on mobile to open WeChat Pay."
    );
  }
  return "";
}

function localizedPlan(plan: PortalPlan, locale: PortalAuthLocale): PortalPlan {
  if (locale !== "en") return plan;
  switch (plan.id) {
    case "trial":
      return {
        ...plan,
        label: "7-day trial",
        billingCycle: "7 days",
        priceLabel: "Free",
        description: "Automatically enabled after registration so you can verify the account and client flow.",
        highlights: ["Included with registration", "Valid for 7 days", "One trial per account"]
      };
    case "monthly_basic":
      return {
        ...plan,
        label: "Basic monthly",
        billingCycle: "30 days",
        priceLabel: "20 CNY / month",
        description: "For light personal use. Continue on the payment platform and track status inside your account.",
        highlights: ["Personal use", "Standard regions", "Multiple payment methods"]
      };
    case "monthly_plus":
      return {
        ...plan,
        label: "Monthly member",
        billingCycle: "30 days",
        priceLabel: "30 CNY / month",
        description: "For higher traffic usage. Activation starts after the payment platform confirms payment.",
        highlights: ["100 GB monthly traffic", "Shared account traffic", "Priority setup support"],
        badge: "Popular"
      };
    case "yearly":
      return {
        ...plan,
        label: "Yearly plan",
        billingCycle: "365 days",
        priceLabel: "200 CNY / year",
        description: "For long-term use. Continue on the payment platform and renew inside your account.",
        highlights: ["Yearly billing", "Best value", "Renew inside account"]
      };
    default:
      return plan;
  }
}

function selectedPlan(planId: PortalPlanId, locale: PortalAuthLocale = "zh") {
  return localizedPlan(plans.find((plan) => plan.id === planId) ?? plans[0], locale);
}

function localizedPortalViewCopy(view: PortalView, locale: PortalAuthLocale) {
  return {
    dashboard: {
      label: uiText(locale, "概览", "Overview"),
      description: uiText(locale, "查看账户状态、可用时间、流量和指导中心。", "View account status, available time, usage, and the guide center.")
    },
    usage: {
      label: uiText(locale, "用量", "Usage"),
      description: uiText(locale, "查看账户共享流量额度和使用情况。", "Review shared account traffic quota and usage.")
    },
    marketplace: {
      label: uiText(locale, "商城", "Marketplace"),
      description: uiText(locale, "浏览套餐和流量包，使用 Coins 完成购买。", "Browse plans and data packs, then purchase with Coins.")
    },
    orders: {
      label: uiText(locale, "订单流水", "Orders & activity"),
      description: uiText(locale, "订单与钱包流水在同一张表里查看。", "Review orders and Wallet activity in one table.")
    },
    wallet: {
      label: uiText(locale, "Coins 钱包", "Coins wallet"),
      description: uiText(locale, "查看可用余额、分类余额和钱包流水。", "Review spendable balance, balance categories, and Wallet activity.")
    },
    redeem: {
      label: uiText(locale, "礼品卡领取", "Gift card redemption"),
      description: uiText(locale, "输入礼品卡码，领取 Coins 或订阅到当前账户。", "Enter a gift card code to credit Coins or a subscription to this account.")
    },
    referrals: {
      label: uiText(locale, "推荐奖励", "Referral rewards"),
      description: uiText(locale, "查看推荐链接、邀请进度和奖励。", "Review your referral link, invitation progress, and rewards.")
    },
    start: {
      label: uiText(locale, "指导中心", "Guide center"),
      description: uiText(locale, "搜索教程、下载客户端并完成连接。", "Search tutorials, download a client, and connect step by step.")
    },
    setup: {
      label: uiText(locale, "配置向导", "Setup wizard"),
      description: uiText(locale, "按照 5 个步骤完成客户端配置，快速连接飞连 VPN。", "Follow 5 steps to configure your client and connect.")
    },
    profile: {
      label: uiText(locale, "个人中心", "Personal center"),
      description: uiText(locale, "管理账户信息、身份验证器和通行密钥。", "Manage account information, authenticators, and passkeys.")
    },
    settings: {
      label: uiText(locale, "设置", "Settings"),
      description: uiText(locale, "管理界面语言和显示主题。", "Manage interface language and display theme.")
    },
    notifications: {
      label: uiText(locale, "消息通知", "Notifications"),
      description: uiText(locale, "查看客服回复、订单动态与版本更新。", "View support replies, order updates and new versions.")
    },
    support: {
      label: uiText(locale, "支持中心", "Support center"),
      description: uiText(locale, "提交工单，查看客服回复与处理状态。", "Submit a ticket and track agent replies and status.")
    }
  }[view];
}

const primaryNavigationLabels: Record<string, { zh: string; en: string }> = {
  dashboard: { zh: "概览", en: "Overview" },
  marketplace: { zh: "套餐商城", en: "Marketplace" },
  wallet: { zh: "钱包余额", en: "Coins wallet" },
  redeem: { zh: "礼品卡", en: "Gift card" },
  referrals: { zh: "推荐", en: "Referral" },
  start: { zh: "指导中心", en: "Guide center" }
};

function localizedNavItems(locale: PortalAuthLocale) {
  return navItems.map((item) => ({
    ...item,
    ...localizedPortalViewCopy(item.id, locale),
    label: uiText(locale, primaryNavigationLabels[item.id].zh, primaryNavigationLabels[item.id].en)
  }));
}

function localizedNavGroups(locale: PortalAuthLocale) {
  return portalNavigationGroups.map((group) => ({
    ...group,
    label: uiText(locale, group.zh, group.en)
  }));
}

function localizedOrderStatusTabs(locale: PortalAuthLocale) {
  return orderStatusTabs.map((tab) => ({
    ...tab,
    label: {
      all: uiText(locale, "全部", "All"),
      active: uiText(locale, "生效中", "Active"),
      pending: uiText(locale, "待开通", "Pending"),
      disabled: uiText(locale, "已停用", "Disabled"),
      expired: uiText(locale, "已过期", "Expired")
    }[tab.id]
  }));
}

function localizedSupportCategories(locale: PortalAuthLocale) {
  return supportCategories.map((item) => ({
    ...item,
    label: {
      subscription: uiText(locale, "订阅与套餐", "Subscription & plans"),
      client_import: uiText(locale, "客户端导入与连接", "Client import & connection"),
      account_security: uiText(locale, "账户与安全", "Account & security"),
      other: uiText(locale, "其他问题", "Other")
    }[item.id]
  }));
}

function orderStatusLabel(status: PortalOrderRow["status"], locale: PortalAuthLocale = "zh") {
  switch (status) {
    case "active":
      return uiText(locale, "生效中", "Active");
    case "pending":
      return uiText(locale, "待开通", "Pending");
    case "disabled":
      return uiText(locale, "已停用", "Disabled");
    case "expired":
      return uiText(locale, "已过期", "Expired");
    default:
      return uiText(locale, "待开通", "Pending");
  }
}

function paymentStatusLabel(status: PortalPaymentOrder["status"], locale: PortalAuthLocale = "zh") {
  switch (status) {
    case "pending_payment":
      return uiText(locale, "待付款", "Pending payment");
    case "payment_amount_mismatch":
      return uiText(locale, "金额异常", "Amount mismatch");
    case "payment_failed":
      return uiText(locale, "支付失败", "Payment failed");
    case "paid_pending_admin_review":
      return uiText(locale, "待开通", "Pending activation");
    case "paid_access_delivered":
      return uiText(locale, "已开通", "Delivered");
    case "paid_delivery_blocked":
      return uiText(locale, "开通异常", "Delivery issue");
    default:
      return status;
  }
}

function expiryDisplay(created: CreatedSubscription | null, lifecycle: SubscriptionLifecycle, locale: PortalAuthLocale = "zh") {
  if (!created) return uiText(locale, "无", "None");
  if (lifecycle === "pending") return uiText(locale, "开通中", "Activation pending");
  if (lifecycle === "expired") return locale === "en"
    ? `${formatDateTime(created.request.expiresAt, locale)} (expired)`
    : `${formatDateTime(created.request.expiresAt, locale)}（已过期）`;
  if (lifecycle === "disabled") return uiText(locale, "已停用", "Disabled");
  return locale === "en"
    ? `Expires ${formatDateTime(created.request.expiresAt, locale)}`
    : `${formatDateTime(created.request.expiresAt, locale)} 到期`;
}

function portalUiErrorMessage(
  error: unknown,
  fallback: string,
  locale: PortalAuthLocale,
  context: PortalAuthErrorContext = "generic",
) {
  return portalAuthErrorMessage(error, locale, fallback, context);
}

function subscriptionResetErrorMessage(error: unknown, locale: PortalAuthLocale) {
  const code = errorMessage(error, "");
  if (code === "subscription_link_reset_rate_limited") {
    return uiText(locale, "订阅链接重置过于频繁，请稍后再试。", "Subscription link resets are too frequent. Try again later.");
  }
  if (code === "subscription_link_reset_conflict" || code === "subscription_link_reset_state_changed") {
    return uiText(locale, "订阅状态已变化，请重新加载用户面板确认当前链接后再操作。", "The subscription state changed. Reload the user panel to check the current link before continuing.");
  }
  if (code === "subscription_link_reset_unavailable" || code === "subscription_link_reset_reconciliation_required") {
    return uiText(locale, "订阅链接重置结果待确认，请稍后重试同一次操作；不要假定旧链接仍然有效。", "The reset result is not confirmed. Retry this operation later; do not assume the old link is still valid.");
  }
  return uiText(locale, "未能确认重置结果，请检查网络后重试同一次操作；页面暂保留原链接，不代表该链接仍然有效。", "The reset result could not be confirmed. Check your connection and retry this operation. The displayed previous link may no longer be valid.");
}

function subscriptionOwnerMatches(ownerRef: string, orderOwnerRef: string, sessionUserRef: string) {
  return Boolean(ownerRef) && (ownerRef === orderOwnerRef || ownerRef === sessionUserRef);
}

function subscriptionResetResultAccepted(
  reset: PortalSubscriptionRequest,
  order: PortalOrderRow,
  sessionUserRef: string
) {
  return Boolean(reset.subscriptionUrl)
    && reset.requestRef === order.requestRef
    && reset.event?.type === "subscription_link_reset"
    && subscriptionOwnerMatches(reset.userRef, order.request.userRef, sessionUserRef);
}

function subscriptionRereadErrorMessage(locale: PortalAuthLocale) {
  return uiText(
    locale,
    "订阅链接暂时无法重新获取。页面仍显示最近一次已确认的链接；这不是重置失败，也不会再次重置。",
    "The subscription link could not be read again. This page still shows the last confirmed link. This is not a reset failure, and it will not reset again."
  );
}

function NoTranslateText({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("notranslate", className)} translate="no">
      {children}
    </span>
  );
}

function durationDaysForPlan(planId: PortalPlanId) {
  if (planId === "trial") return 7;
  if (planId === "yearly") return 365;
  return 30;
}

function normalizeOrderQuantity(value: number) {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(12, Math.trunc(value)));
}

function clientTargetLabel(clientTarget: PortalClientId) {
  if (clientTarget === "karing") return "Clash / Mihomo";
  return clientTargets.find((target) => target.id === clientTarget)?.label ?? clientTarget;
}

function orderStatusFromLifecycle(lifecycle: PortalSubscriptionRequest["lifecycle"]): PortalOrderRow["status"] {
  if (lifecycle === "active" || lifecycle === "pending" || lifecycle === "disabled" || lifecycle === "expired") {
    return lifecycle;
  }
  return "pending";
}

function orderNumber(requestRef: string) {
  return requestRef.replace(/^subreq[_-]?/i, "O-").slice(0, 18);
}

function paymentOrderNumber(orderRef: string) {
  return orderRef.replace(/^pay[_-]?/i, "P-").slice(0, 18);
}

function paymentAmountLabel(order: PortalPaymentOrder) {
  const amount = Number.isFinite(order.amountMinor) ? order.amountMinor / 100 : 0;
  return `¥${amount.toFixed(2)}`;
}

function paymentOrderStatusClass(status: PortalPaymentOrder["status"]): PortalOrderRow["status"] {
  if (status === "paid_access_delivered") return "active";
  if (status === "pending_payment" || status === "paid_pending_admin_review") return "pending";
  return "disabled";
}

function paymentRenewalLabel(order: PortalPaymentOrder, locale: PortalAuthLocale = "zh") {
  if (order.status === "pending_payment") return uiText(locale, "付款后生效", "Active after payment");
  if (order.status === "paid_access_delivered") return order.paidAt
    ? uiText(locale, `已于 ${formatDateTime(order.paidAt, locale)} 开通`, `Delivered ${formatDateTime(order.paidAt, locale)}`)
    : uiText(locale, "已开通", "Delivered");
  if (order.status === "paid_pending_admin_review") return uiText(locale, "付款确认中", "Payment confirming");
  if (order.status === "paid_delivery_blocked") return uiText(locale, "需要人工处理", "Manual handling required");
  return uiText(locale, "未生效", "Not active");
}

function paymentOrderMatchesStatus(order: PortalPaymentOrder, statusFilter: OrderStatusFilter) {
  if (statusFilter === "all") return true;
  return paymentOrderStatusClass(order.status) === statusFilter;
}

function paymentOrderSearchText(order: PortalPaymentOrder, locale: PortalAuthLocale = "zh") {
  return [
    paymentOrderNumber(order.orderRef),
    order.orderRef,
    selectedPlan(order.planId, locale).label,
    paymentStatusLabel(order.status, locale),
    paymentAmountLabel(order)
  ].join(" ").toLowerCase();
}

function paymentFlowStep(order: PortalPaymentOrder): PaymentFlowStep {
  if (order.status === "paid_access_delivered") return "success";
  if (order.status === "payment_failed" || order.status === "payment_amount_mismatch") return "failed";
  if (order.status === "paid_pending_admin_review" || order.status === "paid_delivery_blocked") return "processing";
  return "checkout";
}

function paymentChannelLabel(order: PortalPaymentOrder, locale: PortalAuthLocale = "zh") {
  switch (order.channel) {
    case "alipay":
      return uiText(locale, "支付宝", "Alipay");
    case "qqpay":
      return uiText(locale, "QQ 钱包", "QQ Pay");
    case "bank":
      return uiText(locale, "银行转账", "Bank transfer");
    case "jdpay":
      return uiText(locale, "京东支付", "JD Pay");
    case "wxpay":
    default:
      return uiText(locale, "微信支付", "WeChat Pay");
  }
}

function paymentDisplayMethodLabel(order: PortalPaymentOrder, locale: PortalAuthLocale, _isMobilePayment: boolean) {
  return paymentChannelLabel(order, locale);
}

function paymentScanInstruction(order: PortalPaymentOrder, locale: PortalAuthLocale, isMobilePayment: boolean) {
  if (isMobilePayment) {
    return uiText(locale, "提交后会进入所选支付平台；如未自动打开，可点击继续支付。", "Continue in the selected wallet. If it does not open automatically, tap Continue payment.");
  }
  if (order.channel === "alipay") {
    return uiText(locale, "请使用支付宝扫码付款。", "Scan with Alipay to pay.");
  }
  if (order.channel === "wxpay") {
    return uiText(locale, "请使用微信扫码付款。", "Scan with WeChat Pay to pay.");
  }
  return uiText(locale, "请使用所选支付方式扫码付款。", "Scan with the selected payment method to pay.");
}

function paymentFlowTitle(step: PaymentFlowStep, locale: PortalAuthLocale) {
  if (step === "success") return uiText(locale, "支付成功", "Payment successful");
  if (step === "processing") return uiText(locale, "正在核验支付", "Verifying payment");
  if (step === "failed") return uiText(locale, "支付失败", "Payment failed");
  return uiText(locale, "扫码支付", "Scan to pay");
}

function paymentFlowDescription(step: PaymentFlowStep, locale: PortalAuthLocale) {
  if (step === "success") {
    return uiText(locale, "付款已完成，稍后会在账户中显示可用时间。", "Payment is complete. Available time will appear in your account shortly.");
  }
  if (step === "processing") {
    return uiText(locale, "付款结果确认中，请不要重复提交订单。", "Payment is being confirmed. Do not submit another order.");
  }
  if (step === "failed") {
    return uiText(locale, "付款未完成，可重新选择支付方式或返回订单。", "Payment was not completed. Choose a payment method again or return to Orders.");
  }
  return uiText(locale, "请在有效期内完成付款。", "Pay before the code expires.");
}

const PAYMENT_CODE_TTL_MS = 10 * 60 * 1000;

function paymentCodeExpiresAt(order: PortalPaymentOrder) {
  const explicit = order.paymentExpiresAt ? Date.parse(order.paymentExpiresAt) : NaN;
  if (Number.isFinite(explicit)) return new Date(explicit).toISOString();
  const createdAtMs = Date.parse(order.createdAt);
  const baseMs = Number.isFinite(createdAtMs) ? createdAtMs : Date.now();
  return new Date(baseMs + PAYMENT_CODE_TTL_MS).toISOString();
}

function paymentCodeRemainingLabel(remainingMs: number, locale: PortalAuthLocale) {
  if (remainingMs <= 0) return uiText(locale, "已过期", "expired");
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes > 0) {
    return locale === "en" ? `${minutes}m ${seconds}s` : `${minutes} 分 ${seconds} 秒`;
  }
  return locale === "en" ? `${seconds}s` : `${seconds} 秒`;
}

async function createPaymentQrDataUri(payload: string) {
  const { default: QRCode } = await import("qrcode");
  return QRCode.toDataURL(payload, {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 224
  });
}

function subscriptionRequestToOrder(
  request: PortalSubscriptionRequest,
  fallback?: { durationDays?: number; quantity?: number }
): PortalOrderRow {
  const durationDays = request.durationDays ?? fallback?.durationDays ?? durationDaysForPlan(request.planId);
  const quantity = normalizeOrderQuantity(request.quantity ?? fallback?.quantity ?? 1);
  return {
    requestRef: request.requestRef,
    request,
    createdAt: request.updatedAt ?? new Date(0).toISOString(),
    planId: request.planId,
    durationDays,
    quantity,
    clientTarget: request.clientTarget,
    status: orderStatusFromLifecycle(request.lifecycle),
    expiresAt: request.expiresAt,
    subscriptionUrl: request.subscriptionUrl
  };
}

function upsertOrderRow(rows: PortalOrderRow[], order: PortalOrderRow) {
  const existingIndex = rows.findIndex((row) => row.requestRef === order.requestRef);
  if (existingIndex === -1) return [order, ...rows];
  return rows.map((row, index) => (index === existingIndex ? order : row));
}

function upsertPaymentOrder(rows: PortalPaymentOrder[], order: PortalPaymentOrder) {
  const existingIndex = rows.findIndex((row) => row.orderRef === order.orderRef);
  if (existingIndex === -1) return [order, ...rows];
  return rows.map((row, index) => (index === existingIndex ? order : row));
}

function createdSubscriptionFromOrder(order: PortalOrderRow | null): CreatedSubscription | null {
  if (!order) return null;
  return {
    request: order.request,
    action: order.status === "disabled"
      ? "disabled"
      : order.request.event
        ? "refreshed"
        : "opening_requested",
    previousInvalidatedAt: order.request.event?.type === "old_link_invalidated" || order.request.event?.type === "subscription_link_reset"
      ? order.request.event.occurredAt
      : undefined
  };
}

function formatDateTime(value: string, locale: PortalAuthLocale = "zh") {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}

function formatUtcDate(value: string, locale: PortalAuthLocale = "zh") {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "UTC"
  }).format(date);
}

function formatTrafficBytes(bytes: number) {
  const safeBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = safeBytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const formatted = unitIndex === 0 || value >= 10
    ? Math.round(value).toString()
    : value.toFixed(1).replace(/\.0$/, "");
  return `${formatted} ${units[unitIndex]}`;
}

function trafficUsageLabel(order: PortalOrderRow, locale: PortalAuthLocale = "zh") {
  const usage = order.request.usage;
  if (!usage) return uiText(locale, "暂无用量", "No usage yet");
  if (usage.totalBytes > 0) {
    return `${formatTrafficBytes(usage.usedBytes)} / ${formatTrafficBytes(usage.totalBytes)}`;
  }
  return `${formatTrafficBytes(usage.usedBytes)} / ${uiText(locale, "不限量", "unlimited")}`;
}

function trafficUsageDetail(order: PortalOrderRow, locale: PortalAuthLocale = "zh") {
  const usage = order.request.usage;
  if (!usage) return uiText(locale, "使用后显示", "Shown after use");
  return locale === "en"
    ? `Upload ${formatTrafficBytes(usage.uploadBytes)} / Download ${formatTrafficBytes(usage.downloadBytes)}`
    : `上传 ${formatTrafficBytes(usage.uploadBytes)} / 下载 ${formatTrafficBytes(usage.downloadBytes)}`;
}

function trafficUsageCollectedAt(order: PortalOrderRow, locale: PortalAuthLocale = "zh") {
  const updatedAt = order.request.usage?.updatedAt;
  return updatedAt
    ? locale === "en"
      ? `Updated ${formatDateTime(updatedAt, locale)}`
      : `更新于 ${formatDateTime(updatedAt, locale)}`
    : "";
}

function trafficUsageStatusLabel(order: PortalOrderRow, locale: PortalAuthLocale = "zh") {
  const usage = order.request.usage;
  if (!usage) return "";
  if (usage.status === "over_limit") return uiText(locale, "超额", "Over limit");
  if (usage.collectionStatus === "stale") return uiText(locale, "延迟", "Delayed");
  if (usage.collectionStatus === "measured_zero") return uiText(locale, "零用量", "Zero usage");
  return "";
}

function trafficUsagePercent(order: PortalOrderRow) {
  const usage = order.request.usage;
  if (!usage || usage.totalBytes <= 0) return 0;
  return Math.max(0, Math.min(100, usage.usageRatio * 100));
}

function aggregateTrafficUsage(orderRows: PortalOrderRow[], accountEntitlements: PortalAccountEntitlement[] = []) {
  const summary = orderRows.reduce(
    (summary, order) => {
      const usage = order.request.usage;
      if (!usage) return summary;
      summary.uploadBytes += usage.uploadBytes;
      summary.downloadBytes += usage.downloadBytes;
      summary.usedBytes += usage.usedBytes;
      summary.totalBytes += Math.max(0, usage.totalBytes);
      summary.measuredOrders += 1;
      summary.measuredChannels += usage.measuredChannelCount;
      summary.totalChannels += usage.channelCount;
      if (usage.status === "over_limit") summary.overLimitOrders += 1;
      if (usage.collectionStatus === "stale") summary.staleOrders += 1;
      return summary;
    },
    {
      uploadBytes: 0,
      downloadBytes: 0,
      usedBytes: 0,
      totalBytes: 0,
      measuredOrders: 0,
      measuredChannels: 0,
      totalChannels: 0,
      overLimitOrders: 0,
      staleOrders: 0
    }
  );
  const entitlementQuotaBytes = accountEntitlementTrafficBytes(accountEntitlements);
  if (summary.totalBytes <= 0 && entitlementQuotaBytes > 0) {
    summary.totalBytes = entitlementQuotaBytes;
  }
  // Flag-on (Cognito) mode has no subscription requests; usage comes from
  // the Worker rollup aggregate merged onto entitlements. Only fall back
  // to it when no order carried usage, so the legacy path never doubles.
  if (summary.measuredOrders === 0) {
    for (const entitlement of accountEntitlements) {
      if (!entitlement.usage || !usableTrafficEntitlement(entitlement)) continue;
      summary.uploadBytes += entitlement.usage.uploadBytes;
      summary.downloadBytes += entitlement.usage.downloadBytes;
      summary.usedBytes += entitlement.usage.usedBytes;
      summary.measuredOrders += 1;
      if (summary.totalBytes > 0 && summary.usedBytes >= summary.totalBytes) {
        summary.overLimitOrders = Math.max(summary.overLimitOrders, 1);
      }
    }
  }
  return summary;
}

function aggregateTrafficPercent(summary: ReturnType<typeof aggregateTrafficUsage>) {
  if (summary.totalBytes <= 0) return 0;
  return Math.max(0, Math.min(100, (summary.usedBytes / summary.totalBytes) * 100));
}

function pendingOrderCount(orderRows: PortalOrderRow[]) {
  return orderRows.filter((order) => order.status === "pending").length;
}

function isPortalPlanId(value: string): value is PortalPlanId {
  return value === "trial"
    || value === "monthly"
    || value === "monthly_basic"
    || value === "monthly_plus"
    || value === "yearly";
}

function usableTrafficEntitlement(entitlement: PortalAccountEntitlement) {
  // Quota 0 is unlimited; it must not exclude the entitlement's usage.
  return entitlement.usable;
}

function entitlementTrafficBytes(entitlement: PortalAccountEntitlement) {
  const trafficGb = Number(entitlement.quota?.trafficGb ?? 0);
  return Number.isFinite(trafficGb) && trafficGb > 0 ? trafficGb * 1024 ** 3 : 0;
}

function accountEntitlementTrafficBytes(entitlements: PortalAccountEntitlement[]) {
  return entitlements
    .filter((entitlement) => usableTrafficEntitlement(entitlement))
    .reduce((total, entitlement) => total + entitlementTrafficBytes(entitlement), 0);
}

function currentTrafficEntitlement(entitlements: PortalAccountEntitlement[]) {
  return [...entitlements].reverse().find((entitlement) => usableTrafficEntitlement(entitlement)) ?? null;
}

function planIdFromEntitlement(entitlement: PortalAccountEntitlement): PortalPlanId | null {
  return isPortalPlanId(entitlement.plan) ? entitlement.plan : null;
}

function setupPlanIdFromEntitlement(entitlement: PortalAccountEntitlement | null): PortalPlanId | null {
  const planId = entitlement ? planIdFromEntitlement(entitlement) : null;
  return planId && planId !== "trial" ? planId : null;
}

function entitlementExpiryDisplay(entitlement: PortalAccountEntitlement | null, locale: PortalAuthLocale = "zh") {
  if (!entitlement?.validUntil) return uiText(locale, "无", "None");
  return locale === "en"
    ? `Expires ${formatUtcDate(entitlement.validUntil, locale)}`
    : `${formatUtcDate(entitlement.validUntil, locale)} 到期`;
}

function resolveLifecycle(created: CreatedSubscription | null): SubscriptionLifecycle {
  if (!created) return "none";
  return created.request.lifecycle;
}

function authModeLabel(mode: DisplayAuthMode, locale: PortalAuthLocale = "zh") {
  if (mode === "email") return uiText(locale, "邮箱验证码（未启用）", "Email code (disabled)");
  if (mode === "token") return uiText(locale, "一次性登录", "One-time sign-in");
  if (mode === "password") return uiText(locale, "密码登录", "Password sign-in");
  if (mode === "passkey") return uiText(locale, "通行密钥", "Passkey");
  return uiText(locale, "身份验证器", "Authenticator");
}

function isSecondFactorChallenge(result: PortalSession | PortalSecondFactorChallenge): result is PortalSecondFactorChallenge {
  return result.status === "second_factor_required";
}

function createPendingHumanVerificationChallenge(prompt = "正在加载校验..."): PortalHumanVerificationChallenge {
  return {
    challengeId: "",
    prompt
  };
}

/**
 * A wallet-first account deliberately does not project the legacy
 * access-request/payment state. The wallet and deferred-commerce panels load
 * their own server-owned projections after the authenticated shell commits.
 */
function walletFirstNeutralPortalState(
  session: PortalSession,
  security: PortalUserSecurityState
): PortalUserState {
  return {
    userRef: session.userRef,
    subscriptionRequest: null,
    subscriptionRequests: [],
    accountEntitlements: [],
    paymentOrders: [],
    historySummary: [],
    security,
    updatedAt: new Date().toISOString(),
    safety: {
      noAdminApi: true,
      noPaymentActivation: true,
      noPublicAdmin: true
    }
  };
}

function WalletFirstOrdersNotice({
  locale,
  onOpenMarketplace
}: {
  locale: PortalAuthLocale;
  onOpenMarketplace: () => void;
}) {
  return (
    <section
      aria-labelledby="portal-wallet-first-orders-heading"
      className="portal-use-card portal-v2-orders-panel"
      data-commerce-model="wallet_first_unique_v1"
    >
      <div className="portal-section-heading">
        <ReceiptText aria-hidden="true" />
        <div>
          <span className="portal-card-label">{uiText(locale, "订单", "Orders")}</span>
          <h2 id="portal-wallet-first-orders-heading">
            {uiText(locale, "Coins 服务状态", "Coins service status")}
          </h2>
          <p>
            {uiText(
              locale,
              "此账户使用 Coins 服务资源模型，不生成传统订单号。下方展示服务端返回的服务切换记录；套餐和报价可在商城查看。",
              "This account uses the Coins service-resource model and does not create traditional order numbers. Server-projected service transitions appear below; browse plans and quotes in Marketplace."
            )}
          </p>
        </div>
      </div>
      <button className="portal-primary-button compact" type="button" onClick={onOpenMarketplace}>
        <ShoppingBag aria-hidden="true" />
        {uiText(locale, "前往商城", "Go to Marketplace")}
      </button>
    </section>
  );
}

function WalletFirstCurrentResourceStatus({
  resource,
  locale,
  onOpenMarketplace
}: {
  resource: PortalCurrentResource;
  locale: PortalAuthLocale;
  onOpenMarketplace: () => void;
}) {
  if (resource.state === "none") {
    return (
      <section
        aria-labelledby="portal-wallet-first-resource-heading"
        className="portal-use-card portal-v2-orders-panel"
        data-resource-state="none"
      >
        <div className="portal-section-heading">
          <Wifi aria-hidden="true" />
          <div>
            <span className="portal-card-label">{uiText(locale, "账户资源", "Account resource")}</span>
            <h2 id="portal-wallet-first-resource-heading">
              {uiText(locale, "尚未获得可用服务资源", "No service resource yet")}
            </h2>
            <p>
              {uiText(
                locale,
                "完成 Coins 服务购买并交付后，当前资源会显示在这里。",
                "After a Coins service purchase is delivered, the current resource appears here."
              )}
            </p>
          </div>
        </div>
        <button className="portal-primary-button compact" type="button" onClick={onOpenMarketplace}>
          <ShoppingBag aria-hidden="true" />
          {uiText(locale, "前往商城", "Go to Marketplace")}
        </button>
      </section>
    );
  }

  if (resource.state === "reconciliation_required") {
    return (
      <section
        aria-labelledby="portal-wallet-first-resource-heading"
        className="portal-use-card portal-v2-orders-panel"
        data-resource-state="reconciliation_required"
      >
        <div className="portal-section-heading">
          <AlertTriangle aria-hidden="true" />
          <div>
            <span className="portal-card-label">{uiText(locale, "账户资源", "Account resource")}</span>
            <h2 id="portal-wallet-first-resource-heading">
              {uiText(locale, "服务资源正在核对", "Service resource is being reconciled")}
            </h2>
            <p>
              {uiText(
                locale,
                "为避免展示不准确的配置，本页暂不显示订阅链接或连接材料。请稍后重新登录后再查看。",
                "To avoid showing an inaccurate configuration, this page does not show a subscription link or connection material yet. Please sign in again later to check the status."
              )}
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="portal-wallet-first-resource-heading"
      className="portal-use-card portal-v2-orders-panel"
      data-resource-state="available"
    >
      <div className="portal-section-heading">
        <CheckCircle2 aria-hidden="true" />
        <div>
          <span className="portal-card-label">{uiText(locale, "账户资源", "Account resource")}</span>
          <h2 id="portal-wallet-first-resource-heading">
            {uiText(locale, "服务资源已可用", "Service resource is available")}
          </h2>
          <p>
            {resource.setupAvailable
              ? uiText(
                locale,
                "资源已准备就绪。配置需要通过独立、受保护的操作显示；本页不会自动生成或展示订阅链接。",
                "The resource is ready. Configuration is shown through a separate protected action; this page never generates or reveals a subscription link automatically."
              )
              : uiText(
                locale,
                "资源已准备就绪，连接配置仍在准备中。本页不会自动生成或展示订阅链接。",
                "The resource is ready and connection configuration is still being prepared. This page never generates or reveals a subscription link automatically."
              )}
          </p>
        </div>
      </div>
      <dl className="portal-v2-definition-list">
        <div>
          <dt>{uiText(locale, "套餐", "Plan")}</dt>
          <dd>{resource.plan.id}</dd>
        </div>
        <div>
          <dt>{uiText(locale, "资源期限", "Resource term")}</dt>
          <dd>{uiText(locale, `${resource.plan.durationDays} 天`, `${resource.plan.durationDays} days`)}</dd>
        </div>
        <div>
          <dt>{uiText(locale, "月流量", "Monthly traffic")}</dt>
          <dd>{`${resource.plan.monthlyTrafficGb} GB`}</dd>
        </div>
        <div>
          <dt>{uiText(locale, "可用至", "Available until")}</dt>
          <dd>{formatUtcDate(resource.validUntil, locale)}</dd>
        </div>
      </dl>
    </section>
  );
}

function WalletFirstSetupDeliveryPanel({
  clearIdempotencyKey,
  locale,
  nextIdempotencyKey,
  portalClient,
  resource,
  sessionRef
}: {
  clearIdempotencyKey: () => void;
  locale: PortalAuthLocale;
  nextIdempotencyKey: () => string;
  portalClient: UserPortalClient;
  resource: PortalCurrentResource;
  sessionRef: string | undefined;
}) {
  const [delivery, setDelivery] = useState<PortalCurrentResourceSetupDelivery | null>(null);
  const [generating, setGenerating] = useState(false);
  const [acknowledging, setAcknowledging] = useState(false);
  const [copied, setCopied] = useState(false);
  const [acknowledgedResourceIdentity, setAcknowledgedResourceIdentity] = useState<string | null>(null);
  const [setupError, setSetupError] = useState("");
  const observedSessionRef = useRef(sessionRef);
  const resourceIdentity = resource.state === "available"
    ? [
      resource.plan.id,
      resource.plan.durationDays,
      resource.plan.monthlyTrafficGb,
      resource.validUntil
    ].join("|")
    : "";
  const acknowledged = acknowledgedResourceIdentity === resourceIdentity;
  const canRequestSetup = Boolean(
    sessionRef?.trim()
    && portalClient.createCurrentResourceSetup
    && portalClient.acknowledgeCurrentResourceSetup
  );

  useEffect(() => {
    if (observedSessionRef.current === sessionRef) return;
    // A session change must never carry a prior session's delivery or retry key.
    observedSessionRef.current = sessionRef;
    clearIdempotencyKey();
    setDelivery(null);
    setGenerating(false);
    setAcknowledging(false);
    setCopied(false);
    setAcknowledgedResourceIdentity(null);
    setSetupError("");
  }, [clearIdempotencyKey, sessionRef]);

  useEffect(() => () => {
    // Leaving Start must clear the retry key alongside the ephemeral delivery.
    clearIdempotencyKey();
  }, [clearIdempotencyKey]);

  if (resource.state !== "available" || !resource.setupAvailable) {
    return null;
  }

  const clearDelivery = () => {
    clearIdempotencyKey();
    setDelivery(null);
    setCopied(false);
    setAcknowledgedResourceIdentity(null);
    setSetupError("");
  };

  const requestSetup = async () => {
    const createCurrentResourceSetup = portalClient.createCurrentResourceSetup;
    if (!sessionRef?.trim() || !createCurrentResourceSetup || !portalClient.acknowledgeCurrentResourceSetup) {
      setDelivery(null);
      setCopied(false);
      setSetupError(uiText(locale, "配置交付当前不可用，请稍后重试。", "Setup delivery is unavailable. Try again later."));
      return;
    }
    setDelivery(null);
    setCopied(false);
    setAcknowledgedResourceIdentity(null);
    setSetupError("");
    setGenerating(true);
    try {
      const nextDelivery = await createCurrentResourceSetup({
        sessionRef,
        idempotencyKey: nextIdempotencyKey()
      });
      setDelivery(nextDelivery);
    } catch {
      setDelivery(null);
      setCopied(false);
      setSetupError(uiText(locale, "配置链接生成失败，请稍后重试。", "Could not generate the configuration link. Try again later."));
    } finally {
      setGenerating(false);
    }
  };

  const copyDelivery = async () => {
    if (!delivery) return;
    setSetupError("");
    try {
      const copiedToClipboard = await copyText(delivery.subscriptionUrl);
      if (!copiedToClipboard) {
        throw new Error("clipboard_unavailable");
      }
      setCopied(true);
    } catch {
      // Do not leave material on screen after a failed explicit copy. A later
      // explicit request reuses the in-memory idempotency key for recovery.
      setDelivery(null);
      setCopied(false);
      setSetupError(uiText(locale, "复制失败，请重试后再确认完成。", "Copying failed. Retry before confirming completion."));
    }
  };

  const acknowledgeDelivery = async () => {
    const acknowledgeCurrentResourceSetup = portalClient.acknowledgeCurrentResourceSetup;
    if (!delivery || !copied || !sessionRef?.trim() || !acknowledgeCurrentResourceSetup) return;
    setSetupError("");
    setAcknowledging(true);
    try {
      await acknowledgeCurrentResourceSetup({
        sessionRef,
        handoffRef: delivery.handoffRef
      });
      clearIdempotencyKey();
      setDelivery(null);
      setCopied(false);
      setAcknowledgedResourceIdentity(resourceIdentity);
    } catch {
      // Preserve the in-memory delivery so the user can explicitly retry the acknowledgement.
      setSetupError(uiText(locale, "确认未完成，请重试。", "Acknowledgement did not complete. Try again."));
    } finally {
      setAcknowledging(false);
    }
  };

  return (
    <section
      aria-labelledby="portal-wallet-first-setup-heading"
      className="portal-use-card portal-v2-orders-panel"
      data-wallet-first-setup="explicit"
    >
      <div className="portal-section-heading">
        <Wifi aria-hidden="true" />
        <div>
          <span className="portal-card-label">{uiText(locale, "配置交付", "Setup delivery")}</span>
          <h3 id="portal-wallet-first-setup-heading">
            {acknowledged
              ? uiText(locale, "配置已确认", "Setup confirmed")
              : uiText(locale, "生成配置链接", "Generate configuration link")}
          </h3>
          <p>
            {acknowledged
              ? uiText(
                locale,
                "本次配置交付已结束；资源更新后会重新提供新的显式操作。",
                "This setup delivery is complete. A new explicit action becomes available when the resource changes."
              )
              : uiText(
                locale,
                "仅在你点击生成后，本页才会临时显示链接；离开本页、关闭或退出登录会清除它。",
                "The link appears here only after you request it. Leaving this view, closing it, or signing out clears it."
              )}
          </p>
        </div>
      </div>
      {setupError ? <p className="portal-error" role="alert">{setupError}</p> : null}
      {acknowledged ? (
        <p className="portal-success" role="status">
          {uiText(
            locale,
            "配置交付已确认。如仍无法连接，请在支持页面提交问题。",
            "Setup delivery acknowledged. If you still cannot connect, submit a request on the Support page."
          )}
        </p>
      ) : null}
      {delivery ? (
        <div className="portal-form-stack">
          <label className="portal-field">
            <span>{uiText(locale, "订阅链接", "Subscription link")}</span>
            <input
              aria-label={uiText(locale, "订阅链接", "Subscription link")}
              autoComplete="off"
              readOnly
              type="text"
              value={delivery.subscriptionUrl}
            />
          </label>
          <p className="portal-field-hint">
            {uiText(
              locale,
              "请先明确复制链接，再在客户端中导入；复制成功前不能确认完成。",
              "Copy the link explicitly before importing it into your client; completion stays disabled until copying succeeds."
            )}
          </p>
          <div className="portal-action-row">
            <button className="portal-secondary-button compact" type="button" onClick={() => void copyDelivery()}>
              <Copy aria-hidden="true" />
              {copied ? uiText(locale, "已复制", "Copied") : uiText(locale, "复制链接", "Copy link")}
            </button>
            <button
              className="portal-primary-button compact"
              type="button"
              disabled={!copied || acknowledging}
              onClick={() => void acknowledgeDelivery()}
            >
              {acknowledging
                ? uiText(locale, "正在确认…", "Acknowledging…")
                : uiText(locale, "我已完成配置", "I completed setup")}
            </button>
            <button className="portal-link-button" type="button" onClick={clearDelivery}>
              {uiText(locale, "关闭配置链接", "Close configuration link")}
            </button>
          </div>
        </div>
      ) : !acknowledged ? (
        <button
          className="portal-primary-button compact"
          type="button"
          disabled={generating || !canRequestSetup}
          onClick={() => void requestSetup()}
        >
          {generating
            ? uiText(locale, "正在生成…", "Generating…")
            : uiText(locale, "生成配置链接", "Generate configuration link")}
        </button>
      ) : null}
    </section>
  );
}

function buildHumanVerification(
  challenge: PortalHumanVerificationChallenge,
  challengeAnswer: string,
  honeypot: string
) {
  if (honeypot.trim()) {
    throw new Error("human_verification_failed");
  }
  const normalizedAnswer = challengeAnswer.trim();
  if (!normalizedAnswer) {
    throw new Error("human_verification_required");
  }
  if (!challenge.challengeId.trim()) {
    throw new Error("human_verification_loading");
  }
  if (typeof challenge.answer === "string" && normalizedAnswer !== challenge.answer) {
    throw new Error("human_verification_wrong");
  }
  return {
    challengeId: challenge.challengeId,
    challengeAnswer: normalizedAnswer,
    honeypot: ""
  };
}

function downloadPasskeyExport(passkeyExport: PortalPasskeyExport) {
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return;
  }
  const blob = new Blob([passkeyExport.body], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = passkeyExport.fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function UserPortalPage({
  initialSession,
  paymentRedirect = defaultPaymentRedirect,
  portalClient,
  AdsConsentPanel
}: {
  initialSession?: PortalSession;
  paymentRedirect?: (url: string) => void;
  portalClient: UserPortalClient;
  AdsConsentPanel?: ComponentType<{
    locale?: "zh" | "en" | "auto";
    surface?: "site" | "portal";
    sessionRef?: string;
    accountKey?: string;
    adsConsentClient?: NonNullable<UserPortalClient["adsConsent"]>;
    openSignal?: number;
  }>;
  onBackToAdmin?: () => void;
}) {
  const { locale, setLocale } = usePublicLocalePreference();
  const { theme, setTheme } = usePublicThemePreference();
  const authCopy = portalAuthEntryCopy[locale];
  const [portalSession, setPortalSession] = useState<PortalSession | null>(null);
  // Desktop web-login handoff: captured (and stripped from the
  // address bar) on first render, then held in state so it survives
  // the in-page login and second factor. It only ever reaches the
  // backend from the explicit confirm click below.
  const [desktopLogin, setDesktopLogin] = useState<DesktopLoginCapture>(
    () => captureDesktopLoginRequest(),
  );
  const [desktopLoginPending, setDesktopLoginPending] = useState(false);
  const [desktopLoginError, setDesktopLoginError] = useState("");
  const desktopLoginIdempotencyKeyRef = useRef<string | null>(null);
  const [sessionPhase, setSessionPhase] = useState<"restoring" | "anonymous" | "authenticated" | "unavailable" | "logging_out" | "logout_failed">(
    portalClient.restoreSession && readPendingPortalLogout() ? "logout_failed" : portalClient.restoreSession && !initialSession ? "restoring" : "anonymous"
  );
  const [bootstrapRevision, setBootstrapRevision] = useState(0);
  const bootstrapFlightRef = useRef<{ client: UserPortalClient; revision: number; promise: Promise<PortalSession | null> } | null>(null);
  const bootstrapBlockedRef = useRef(Boolean(portalClient.restoreSession && readPendingPortalLogout()));
  const logoutContextRef = useRef<string | null>(portalClient.restoreSession ? readPendingPortalLogout() : null);
  const mountedRef = useRef(true);
  const [commerceModel, setCommerceModel] = useState<PortalCommerceModel | null>(null);
  const [walletSeed, setWalletSeed] = useState<{ sessionRef: string; promise: Promise<import("./wallet/api-contract").PortalWalletSummary> } | null>(null);
  const sessionGenerationRef = useRef(0);
  const walletFirstSetupIdempotencyKeyRef = useRef<string | null>(null);
  const [sessionGeneration, setSessionGeneration] = useState(0);
  const [accountId, setAccountId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [rememberAccount, setRememberAccount] = useState(false);
  const [robotAnswer, setRobotAnswer] = useState("");
  const [robotTrap, setRobotTrap] = useState("");
  const [humanChallenge, setHumanChallenge] = useState(createPendingHumanVerificationChallenge);
  const [humanChallengeReady, setHumanChallengeReady] = useState(false);
  const [humanChallengeLoading, setHumanChallengeLoading] = useState(true);
  const [selectedPlanId, setSelectedPlanId] = useState<PortalPlanId>("monthly_basic");
  const [clientTarget, setClientTarget] = useState<PortalClientId>("clash");
  const [paymentChannel, setPaymentChannel] = useState<PortalPaymentChannel>(() => defaultPaymentChannelForCurrentBrowser());
  const [orderRows, setOrderRows] = useState<PortalOrderRow[]>([]);
  const [accountEntitlements, setAccountEntitlements] = useState<PortalAccountEntitlement[]>([]);
  const [walletFirstResource, setWalletFirstResource] = useState<PortalCurrentResource | null>(null);
  const [paymentOrders, setPaymentOrders] = useState<PortalPaymentOrder[]>([]);
  const [lastPaymentOrderRef, setLastPaymentOrderRef] = useState<string | null>(null);
  const [orderStatusFilter, setOrderStatusFilter] = useState<OrderStatusFilter>("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [orderClientFilter, setOrderClientFilter] = useState<"all" | PortalClientId>("all");
  const [orderSort, setOrderSort] = useState<OrderSort>("newest");
  const [orderFormOpen, setOrderFormOpen] = useState(false);
  const [selectedOrderRef, setSelectedOrderRef] = useState<string | null>(null);
  const [activePaymentOrderRef, setActivePaymentOrderRef] = useState<string | null>(null);
  const [authError, setAuthError] = useState("");
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState("");
  const [copiedOrderRef, setCopiedOrderRef] = useState<string | null>(null);
  const [historySummary, setHistorySummary] = useState<PortalHistoryRecord[]>([]);
  const [authenticatorBound, setAuthenticatorBound] = useState(false);
  const [authenticatorEnrollment, setAuthenticatorEnrollment] = useState<PortalAuthenticatorEnrollment | null>(null);
  const [authenticatorCode, setAuthenticatorCode] = useState("");
  const [authenticatorError, setAuthenticatorError] = useState("");
  const [authenticatorPending, setAuthenticatorPending] = useState(false);
  const [passkeyExported, setPasskeyExported] = useState(false);
  const [passkeyPending, setPasskeyPending] = useState(false);
  const [passkeyError, setPasskeyError] = useState("");
  const [securitySetupRequired, setSecuritySetupRequired] = useState(false);
  // LOAD-P1-04: true when hydration degraded the security read (the
  // /api/portal/security/current call failed). The profile panel renders
  // that as temporarily unavailable instead of a false "not bound".
  const [securityDegraded, setSecurityDegraded] = useState(false);
  const [secondFactorChallenge, setSecondFactorChallenge] = useState<PortalSecondFactorChallenge | null>(null);
  const [secondFactorCode, setSecondFactorCode] = useState("");
  const [passkeyProof, setPasskeyProof] = useState("");
  const [secondFactorError, setSecondFactorError] = useState("");
  const [secondFactorPending, setSecondFactorPending] = useState(false);
  const [supportCategory, setSupportCategory] = useState<PortalSupportCategory>("client_import");
  const [supportMessage, setSupportMessage] = useState("");
  const [supportPending, setSupportPending] = useState(false);
  const [supportError, setSupportError] = useState("");
  const [supportResult, setSupportResult] = useState<PortalSupportRequest | null>(null);
  const nextWalletFirstSetupIdempotencyKey = useCallback(() => {
    const existing = walletFirstSetupIdempotencyKeyRef.current;
    if (existing) return existing;
    const next = nextPortalSetupIdempotencyKey();
    walletFirstSetupIdempotencyKeyRef.current = next;
    return next;
  }, []);
  const clearWalletFirstSetupIdempotencyKey = useCallback(() => {
    walletFirstSetupIdempotencyKeyRef.current = null;
  }, []);
  const subscriptionReadGenerationRef = useRef(0);
  const linkOpDepthRef = useRef(0);
  const beginLinkOp = useCallback(() => {
    const generation = sessionGenerationRef.current;
    linkOpDepthRef.current += 1;
    setPending(true);
    return generation;
  }, []);
  const endLinkOp = useCallback((generation: number) => {
    if (!mountedRef.current || generation !== sessionGenerationRef.current) return;
    linkOpDepthRef.current = Math.max(0, linkOpDepthRef.current - 1);
    if (linkOpDepthRef.current === 0) setPending(false);
  }, []);
  const currentSubscriptionReadGeneration = useCallback(
    () => subscriptionReadGenerationRef.current,
    []
  );

  const advanceSessionGeneration = useCallback(() => {
    const nextGeneration = sessionGenerationRef.current + 1;
    sessionGenerationRef.current = nextGeneration;
    // Every session transition also retires subscription reads and their callers.
    subscriptionReadGenerationRef.current += 1;
    if (linkOpDepthRef.current > 0) setPending(false);
    linkOpDepthRef.current = 0;
    setSessionGeneration(nextGeneration);
    return nextGeneration;
  }, []);

  const userDisplayName = portalSession?.displayName ?? (accountId.trim() || "Portal User");
  const registrationDate = portalSession?.registeredAt ?? new Date("2026-05-31T00:00:00.000Z").toISOString();

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; sessionGenerationRef.current += 1; };
  }, []);

  const {
    activeView,
    setActiveView,
    topbarUserMenuOpen,
    setTopbarUserMenuOpen,
    orderCenterFilter,
    setOrderCenterFilter,
    redeemCode,
    redeemPreview,
    setRedeemPreview,
    clearRedeemCode,
    captureRedeemCode,
    navigatePortalView: updatePortalView
  } = usePortalNavigation(portalSession);

  // Re-entering the guide from the sidebar restarts it from step 1 instead
  // of leaving the user stuck mid-wizard with no way back.
  const [guideResetKey, setGuideResetKey] = useState(0);
  // Gift card arrival notice shown on the overview after a credited
  // claim (set by the redeem panel, dismissed by the user).
  const [giftcardArrival, setGiftcardArrival] = useState<string | null>(null);
  // Setup wizard entry intent from the guide center (platform preselect).
  const [setupIntent, setSetupIntent] = useState<{ seq: number; platform: GuideSetupPlatform | null }>(
    { seq: 0, platform: null });

  // AI support drawer: mounted once on first summon, then kept
  // mounted so the conversation history and drafts survive
  // close/reopen. Summoning never navigates: the drawer pushes in
  // from the right and the main column shrinks beside it.
  // Footer "隐私与 Cookie 设置" entry reopens the consent prompt;
  // each click bumps the signal and the panel re-reads the server
  // decision before showing it.
  const [consentOpenSignal, setConsentOpenSignal] = useState(0);
  const [supportDrawerOpen, setSupportDrawerOpen] = useState(false);
  const [supportDrawerMounted, setSupportDrawerMounted] = useState(false);
  const [supportPrefill, setSupportPrefill] = useState<PortalSupportPrefill | null>(null);
  const supportPrefillSeq = useRef(0);
  const openSupportDrawer = useCallback((intent?: Omit<PortalSupportPrefill, "seq">) => {
    if (intent && Object.keys(intent).length > 0) {
      supportPrefillSeq.current += 1;
      setSupportPrefill({ ...intent, seq: supportPrefillSeq.current });
    }
    setSupportDrawerMounted(true);
    setSupportDrawerOpen(true);
  }, []);

  useEffect(() => {
    document.title = portalSession ? authCopy.shellDocumentTitle : authCopy.documentTitle;
  }, [authCopy.documentTitle, authCopy.shellDocumentTitle, portalSession]);

  const currentEntitlement = useMemo(() => currentTrafficEntitlement(accountEntitlements), [accountEntitlements]);
  const selectedOrder = useMemo(() => {
    const explicitOrder = selectedOrderRef
      ? orderRows.find((row) => row.requestRef === selectedOrderRef) ?? null
      : null;
    if (explicitOrder) return explicitOrder;
    return orderRows.find((row) => row.status === "active")
      ?? orderRows.find((row) => row.status === "pending")
      ?? (currentEntitlement ? null : orderRows[0] ?? null);
  }, [currentEntitlement, orderRows, selectedOrderRef]);
  const activePaymentOrder = useMemo(
    () => activePaymentOrderRef
      ? paymentOrders.find((order) => order.orderRef === activePaymentOrderRef) ?? null
      : null,
    [activePaymentOrderRef, paymentOrders]
  );
  const paymentFlowActive = activeView === "orders" && Boolean(activePaymentOrder);
  const created = useMemo(() => createdSubscriptionFromOrder(selectedOrder), [selectedOrder]);
  const lifecycle = resolveLifecycle(created);
  const walletFirstCurrentResource = commerceModel === "wallet_first_unique_v1"
    ? walletFirstResource
    : null;
  const shellNavItems = useMemo(() => localizedNavItems(locale), [locale]);
  const shellNavGroups = useMemo(() => localizedNavGroups(locale).map((group) => ({
    ...group,
    items: shellNavItems.filter((item) => group.itemIds.includes(item.id))
  })), [locale, shellNavItems]);
  const activeViewCopy = useMemo(() => localizedPortalViewCopy(activeView, locale), [activeView, locale]);
  const trafficSummary = useMemo(() => aggregateTrafficUsage(orderRows, accountEntitlements), [orderRows, accountEntitlements]);
  const trafficPercent = aggregateTrafficPercent(trafficSummary);
  const hasSetupAccess = orderRows.some((row) => row.status === "active")
    || accountEntitlements.some((entitlement) => usableTrafficEntitlement(entitlement));
  const filteredOrderRows = useMemo(() => {
    const search = orderSearch.trim().toLowerCase();
    const filtered = orderRows.filter((row) => {
      const matchesStatus = orderStatusFilter === "all" || row.status === orderStatusFilter;
      const matchesClient = orderClientFilter === "all" || row.clientTarget === orderClientFilter;
      const searchable = [
        orderNumber(row.requestRef),
        row.requestRef,
        selectedPlan(row.planId, locale).label,
        clientTargetLabel(row.clientTarget),
        orderStatusLabel(row.status, locale)
      ].join(" ").toLowerCase();
      return matchesStatus && matchesClient && (!search || searchable.includes(search));
    });
    return [...filtered].sort((left, right) => {
      if (orderSort === "oldest") return left.createdAt.localeCompare(right.createdAt);
      if (orderSort === "expires") return left.expiresAt.localeCompare(right.expiresAt);
      return right.createdAt.localeCompare(left.createdAt);
    });
  }, [locale, orderClientFilter, orderRows, orderSearch, orderSort, orderStatusFilter]);

  const walletModel = usePortalWalletReadModel({
    client: portalClient.wallet ?? null,
    sessionRef: portalSession?.sessionRef ?? null,
    sessionGeneration,
    // Wallet/orders merge (2026-12-12): the merged order-activity page
    // lives on the orders view, so the ledger must stay loaded there too.
    // Bell notifications (2026-12-12) also aggregate ledger credit
    // (到账) events from the topbar on every view.
    loadLedger: true,
    onSessionInvalid: invalidateSession,
    seedSummary: walletSeed
  });
  const rechargePaymentRedirect = useCallback((url: string) => {
    try {
      if (portalSession && portalSession.transport !== "cookie" && readPortalRechargeReturn()) {
        window.sessionStorage.setItem(
          PORTAL_PAYMENT_RETURN_SESSION_STORAGE_KEY,
          JSON.stringify(portalSession)
        );
      }
    } catch {
      // The durable order remains recoverable after a normal login.
    }
    paymentRedirect(url);
  }, [paymentRedirect, portalSession]);
  const rechargeModel = usePortalRecharge({
    client: portalClient.recharge ?? null,
    enabled: activeView === "wallet",
    sessionRef: portalSession?.sessionRef ?? null,
    sessionGeneration,
    onSessionInvalid: invalidateSession,
    onWalletMutation: walletModel.refreshWallet,
    paymentRedirect: rechargePaymentRedirect,
    readOnlyRestoration: portalSession?.transport === "cookie",
  });
  const authoritativeWalletBalance =
    walletModel.summary.phase === "ready"
    || walletModel.summary.phase === "empty"
      ? walletModel.summary.value.spendableUnits
      : null;

  const refreshHumanChallenge = useCallback(async () => {
    setHumanChallengeLoading(true);
    setHumanChallengeReady(false);
    try {
      const nextChallenge = await portalClient.issueHumanChallenge({ scope: "portal_login" });
      setHumanChallenge(nextChallenge);
      setHumanChallengeReady(Boolean(nextChallenge.challengeId.trim()));
      setRobotAnswer("");
    } catch (requestError) {
      setHumanChallenge(createPendingHumanVerificationChallenge("校验加载失败，请刷新页面"));
      setAuthError(portalUiErrorMessage(requestError, "防机器人校验加载失败。", locale));
    } finally {
      setHumanChallengeLoading(false);
    }
  }, [portalClient, locale]);

  useEffect(() => {
    if (["anonymous", "unavailable"].includes(sessionPhase) && !portalSession && !initialSession) void refreshHumanChallenge();
  }, [refreshHumanChallenge, sessionPhase, portalSession, initialSession]);

  const hydratePortalSession = useCallback((
    session: PortalSession,
    destination: PortalView = readPortalRechargeReturn() ? "wallet" : readPortalLocation().view
  ) => {
    const hydrateGeneration = advanceSessionGeneration();
    clearWalletFirstSetupIdempotencyKey();
    setWalletFirstResource(null);
    const isCurrent = () => mountedRef.current && hydrateGeneration === sessionGenerationRef.current;
    const promise = (async () => {
      // Home unified loading: the wallet summary is independent of the
      // commerce model and account state, so it starts now, in parallel,
      // and the wallet read model consumes this same flight (no duplicate).
      if (portalClient.wallet && session.sessionRef?.trim()) {
        const seedPromise = portalClient.wallet.getSummary({ sessionRef: session.sessionRef });
        seedPromise.catch(() => { /* surfaced through the wallet model */ });
        setWalletSeed({ sessionRef: session.sessionRef, promise: seedPromise });
      } else {
        setWalletSeed(null);
      }
      let resolvedCommerceModel: PortalCommerceModel = "legacy";
      if (portalClient.commerceModel) {
        if (!session.sessionRef?.trim()) {
          throw new Error("用户会话无效。");
        }
        resolvedCommerceModel = await portalClient.commerceModel.getCommerceModel({
          sessionRef: session.sessionRef
        });
        if (
          resolvedCommerceModel !== "legacy"
          && resolvedCommerceModel !== "wallet_first_unique_v1"
        ) {
          throw new Error("账户资源模型无效。");
        }
      }
      if (!isCurrent()) return;
      const walletFirst = resolvedCommerceModel === "wallet_first_unique_v1";
      let portalState: PortalUserState;
      let hydratedWalletFirstResource: PortalCurrentResource | null = null;
      if (walletFirst) {
        if (!portalClient.fetchSecurityState || !portalClient.fetchCurrentResource) {
          throw new Error("账户资源状态不可用。");
        }
        const [security, currentResource] = await Promise.all([
          portalClient.fetchSecurityState({ sessionRef: session.sessionRef! }),
          portalClient.fetchCurrentResource({ sessionRef: session.sessionRef! })
        ]);
        portalState = walletFirstNeutralPortalState(
          session,
          security
        );
        hydratedWalletFirstResource = currentResource;
      } else {
        portalState = await portalClient.fetchCurrentState({
          userRef: session.userRef,
          sessionRef: session.sessionRef
        });
      }
      if (!isCurrent()) return;
      const accountEntitlementRows = portalState.accountEntitlements ?? [];
      const entitlementPlan = [...accountEntitlementRows]
        .reverse()
        .filter((entitlement) => usableTrafficEntitlement(entitlement))
        .map((entitlement) => planIdFromEntitlement(entitlement))
        .find((planId): planId is PortalPlanId => Boolean(planId && planId !== "trial"));
      const subscriptionRequests = portalState.subscriptionRequests?.length
        ? portalState.subscriptionRequests
        : portalState.subscriptionRequest
          ? [portalState.subscriptionRequest]
          : [];
      let hydratedPaymentOrders = portalState.paymentOrders ?? [];
      if (!walletFirst && !hydratedPaymentOrders.length) {
        try {
          hydratedPaymentOrders = await portalClient.fetchPaymentOrders({
            userRef: session.userRef,
            sessionRef: session.sessionRef
          });
        } catch {
          if (!isCurrent()) return;
          hydratedPaymentOrders = [];
        }
      }
      if (!isCurrent()) return;
      setPortalSession(session);
      setSessionPhase("authenticated");
      setCommerceModel(resolvedCommerceModel);
      setWalletFirstResource(hydratedWalletFirstResource);
      setSecondFactorChallenge(null);
      setSecondFactorCode("");
      setPasskeyProof("");
      setSecondFactorError("");
      setSecondFactorPending(false);
      setAuthenticatorBound(portalState.security?.authenticatorBound ?? false);
      setPasskeyExported(portalState.security?.passkeyExported ?? false);
      setSecuritySetupRequired(portalState.security?.setupRequired ?? false);
      setSecurityDegraded(portalState.security?.securityDegraded ?? false);
      setAccountEntitlements(accountEntitlementRows);
      setPaymentOrders([...hydratedPaymentOrders].sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
      setLastPaymentOrderRef(hydratedPaymentOrders[0]?.orderRef ?? null);
      if (subscriptionRequests.length > 0) {
        const orders = subscriptionRequests
          .map((request) => subscriptionRequestToOrder(request))
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
        const selected = orders.find((order) => order.requestRef === portalState.subscriptionRequest?.requestRef)
          ?? orders[0];
        const selectedOrderCanDriveSetup = selected.status === "active" || selected.status === "pending";
        setSelectedPlanId(selectedOrderCanDriveSetup ? selected.planId : entitlementPlan ?? selected.planId);
        setClientTarget(selected.clientTarget);
        setOrderRows(orders);
        setSelectedOrderRef(selectedOrderCanDriveSetup || !entitlementPlan ? selected.requestRef : null);
      } else {
        setOrderRows([]);
        setSelectedOrderRef(null);
        if (entitlementPlan) {
          setSelectedPlanId(entitlementPlan);
        }
      }
      setHistorySummary(portalState.historySummary ?? subscriptionRequests.flatMap((request) => request.historySummary ?? []));
      setActivePaymentOrderRef(null);
      setOrderCenterFilter(readPortalLocation().orderFilter);
      // Landing: an entitled account that opened the portal without an
      // explicit view lands on the dashboard; a fresh account stays on the
      // start guide, and an explicit #portal=… in the URL always wins.
      const hasActiveEntitlement = accountEntitlementRows.some(
        (entitlement) => entitlement.status === "active" && entitlement.usable
      );
      const landingView = destination === "start" && !hasExplicitPortalView() && hasActiveEntitlement
        ? "dashboard"
        : destination;
      setActiveView(landingView);
    })();
    return { isCurrent, promise };
  }, [
    advanceSessionGeneration,
    clearWalletFirstSetupIdempotencyKey,
    portalClient,
    setActiveView,
    setOrderCenterFilter
  ]);

  useEffect(() => {
    if (!portalClient.restoreSession) return;
    // Retire exactly the two obsolete credential handoffs even while a pending
    // logout blocks bootstrap. Preserve unrelated preferences/recovery intent.
    try {
      window.sessionStorage.removeItem(PORTAL_REGISTRATION_SESSION_STORAGE_KEY);
      window.sessionStorage.removeItem(PORTAL_PAYMENT_RETURN_SESSION_STORAGE_KEY);
    } catch { /* obsolete credential stores are never read in cookie mode */ }
  }, [portalClient]);

  useEffect(() => {
    if (!portalClient.restoreSession || initialSession || bootstrapBlockedRef.current) return;
    let cancelled = false;
    const generation = sessionGenerationRef.current;
    const prior = bootstrapFlightRef.current;
    const promise = prior?.client === portalClient && prior.revision === bootstrapRevision
      ? prior.promise : Promise.resolve().then(() => portalClient.restoreSession!());
    bootstrapFlightRef.current = { client: portalClient, revision: bootstrapRevision, promise };
    setSessionPhase("restoring");
    void promise.then(async (session) => {
      if (cancelled || bootstrapBlockedRef.current || generation !== sessionGenerationRef.current) return;
      if (!session) { setSessionPhase("anonymous"); return; }
      const hydration = hydratePortalSession(session);
      await hydration.promise;
    }).catch(() => {
      if (!cancelled && !bootstrapBlockedRef.current && mountedRef.current) setSessionPhase("unavailable");
    });
    return () => { cancelled = true; };
  }, [portalClient, initialSession, bootstrapRevision, hydratePortalSession]);

  useEffect(
    () =>
      subscribePortalSessionChange(() => {
        // Another tab changed the shared cookie. Never issue logout against its
        // new principal and never reuse this tab's cached identity automatically.
        invalidateSession();
      }),
    // Deliberately subscribed on portalClient only: invalidateSession is a
    // plain per-render function that only touches refs and stable setters,
    // so listing it would unsubscribe/resubscribe on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [portalClient],
  );

  useEffect(() => {
    if (!initialSession || portalSession) return;
    const hydration = hydratePortalSession(initialSession);
    void hydration.promise.catch((caughtError) => {
      if (!hydration.isCurrent()) return;
      setAuthError(portalUiErrorMessage(caughtError, "本地预览会话载入失败，请重新登录。", locale));
    });
  }, [initialSession, portalSession, hydratePortalSession, locale]);

  useEffect(() => {
    if (portalClient.restoreSession || portalSession) return;
    const paymentReturnSession = window.sessionStorage.getItem(
      PORTAL_PAYMENT_RETURN_SESSION_STORAGE_KEY
    );
    const registrationSession = window.sessionStorage.getItem(
      PORTAL_REGISTRATION_SESSION_STORAGE_KEY
    );
    const rawSession = paymentReturnSession ?? registrationSession;
    if (!rawSession) return;
    const storageKey = paymentReturnSession
      ? PORTAL_PAYMENT_RETURN_SESSION_STORAGE_KEY
      : PORTAL_REGISTRATION_SESSION_STORAGE_KEY;
    window.sessionStorage.removeItem(storageKey);
    const failureMessage = paymentReturnSession
      ? "支付返回会话载入失败，请重新登录后查看充值订单。"
      : "注册会话载入失败，请重新登录。";
    try {
      const session = JSON.parse(rawSession) as PortalSession;
      if (
        !session
        || typeof session.userRef !== "string"
        || (paymentReturnSession && typeof session.sessionRef !== "string")
      ) {
        throw new Error("invalid stored session");
      }
      const hydration = hydratePortalSession(session);
      void hydration.promise.catch((caughtError) => {
        if (!hydration.isCurrent()) return;
        setAuthError(portalUiErrorMessage(caughtError, failureMessage, locale));
      });
    } catch {
      setAuthError(failureMessage);
    }
  }, [portalClient, portalSession, hydratePortalSession, locale]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const authGeneration = advanceSessionGeneration();
    setAuthError("");
    setSecondFactorError("");
    setPending(true);
    let hydrationIsCurrent: (() => boolean) | null = null;
    try {
      if (!humanChallengeReady || humanChallengeLoading) {
        throw new Error("human_verification_loading");
      }
      const humanVerification = buildHumanVerification(humanChallenge, robotAnswer, robotTrap);
      const result = await portalClient.authenticate({
        mode: "password",
        accountId,
        password,
        ...(portalClient.restoreSession ? { rememberMe: rememberAccount } : {}),
        humanVerification
      });
      if (!mountedRef.current || authGeneration !== sessionGenerationRef.current) return;
      setPassword("");
      if (isSecondFactorChallenge(result)) {
        setSecondFactorChallenge(result);
        setSecondFactorCode("");
        return;
      }
      const hydration = hydratePortalSession(result);
      bootstrapBlockedRef.current = false;
      logoutContextRef.current = null;
      clearPendingPortalLogout();
      if (result.transport === "cookie") broadcastPortalSessionChange();
      hydrationIsCurrent = hydration.isCurrent;
      await hydration.promise;
    } catch (requestError) {
      if (hydrationIsCurrent && !hydrationIsCurrent()) return;
      setAuthError(portalUiErrorMessage(requestError, uiText(locale, "登录失败，请稍后重试。", "Sign-in failed. Please try again later."), locale, "login"));
      setRobotAnswer("");
      void refreshHumanChallenge();
    } finally {
      if (!hydrationIsCurrent || hydrationIsCurrent()) {
        setPending(false);
      }
    }
  }

  async function submitAuthenticatorSecondFactor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!secondFactorChallenge) return;
    const authGeneration = advanceSessionGeneration();
    setSecondFactorError("");
    setSecondFactorPending(true);
    let hydrationIsCurrent: (() => boolean) | null = null;
    try {
      const session = await portalClient.completeSecondFactor({
        challengeRef: secondFactorChallenge.challengeRef,
        factor: "authenticator",
        totpCode: secondFactorCode
      });
      if (!mountedRef.current || authGeneration !== sessionGenerationRef.current) return;
      bootstrapBlockedRef.current = false;
      logoutContextRef.current = null;
      clearPendingPortalLogout();
      const hydration = hydratePortalSession(session);
      if (session.transport === "cookie") broadcastPortalSessionChange();
      hydrationIsCurrent = hydration.isCurrent;
      await hydration.promise;
    } catch (requestError) {
      if (hydrationIsCurrent && !hydrationIsCurrent()) return;
      setSecondFactorError(portalUiErrorMessage(requestError, uiText(locale, "二次验证失败。", "Second-factor verification failed."), locale, "secondFactor"));
      setSecondFactorCode("");
    } finally {
      if (!hydrationIsCurrent || hydrationIsCurrent()) {
        setSecondFactorPending(false);
      }
    }
  }

  async function submitPasskeySecondFactor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!secondFactorChallenge) return;
    const authGeneration = advanceSessionGeneration();
    setSecondFactorError("");
    setSecondFactorPending(true);
    let hydrationIsCurrent: (() => boolean) | null = null;
    try {
      const session = await portalClient.completeSecondFactor({
        challengeRef: secondFactorChallenge.challengeRef,
        factor: "passkey",
        passkeyProof
      });
      if (!mountedRef.current || authGeneration !== sessionGenerationRef.current) return;
      bootstrapBlockedRef.current = false;
      logoutContextRef.current = null;
      clearPendingPortalLogout();
      const hydration = hydratePortalSession(session);
      if (session.transport === "cookie") broadcastPortalSessionChange();
      hydrationIsCurrent = hydration.isCurrent;
      await hydration.promise;
    } catch (requestError) {
      if (hydrationIsCurrent && !hydrationIsCurrent()) return;
      setSecondFactorError(portalUiErrorMessage(requestError, "通行密钥验证失败。", locale));
      setPasskeyProof("");
    } finally {
      if (!hydrationIsCurrent || hydrationIsCurrent()) {
        setSecondFactorPending(false);
      }
    }
  }

  function returnToPasswordLogin() {
    setSecondFactorChallenge(null);
    setSecondFactorCode("");
    setPasskeyProof("");
    setSecondFactorError("");
    setSecondFactorPending(false);
    setRobotAnswer("");
    setRobotTrap("");
    void refreshHumanChallenge();
  }

  async function submitSubscription(
    planIdOverride?: Exclude<PortalPlanId, "trial">,
    paymentChannelOverride?: PortalPaymentChannel
  ): Promise<boolean> {
    setActionError("");
    setCopiedOrderRef(null);
    if (commerceModel === "wallet_first_unique_v1") {
      setActionError(uiText(
        locale,
        "此账户使用 Coins 服务资源模型；请先查看当前资源状态。",
        "This account uses the Coins service-resource model; check the current resource status first."
      ));
      setActiveView("start");
      return false;
    }
    const planId: Exclude<PortalPlanId, "trial"> = planIdOverride
      ?? (selectedPlanId === "trial" ? "monthly_basic" : selectedPlanId as Exclude<PortalPlanId, "trial">);

    setPending(true);
    try {
      const userRef = portalSession?.userRef ?? "";
      const paymentDevice = paymentDeviceForCurrentBrowser();
      const checkoutChannel = paymentChannelOverride ?? paymentChannel;
      const checkout = await portalClient.createPaymentCheckout({
        userRef,
        sessionRef: portalSession?.sessionRef,
        planId: planId as Exclude<PortalPlanId, "trial">,
        clientTarget,
        channel: checkoutChannel,
        device: paymentDevice
      });
      setPaymentOrders((rows) => upsertPaymentOrder(rows, checkout.order));
      setLastPaymentOrderRef(checkout.order.orderRef);
      setSelectedPlanId(planId);
      setOrderFormOpen(false);
      setActiveView("orders");
      setActivePaymentOrderRef(checkout.order.orderRef);
      const redirectUrl = paymentRedirectUrl(checkout.order);
      if (redirectUrl && shouldRedirectToPaymentProvider()) {
        paymentRedirect(redirectUrl);
      }
      return true;
    } catch (requestError) {
      setActionError(portalUiErrorMessage(requestError, "操作失败。", locale));
      return false;
    } finally {
      setPending(false);
    }
  }

  const revealOrCreateSubscriptionLink = useCallback(async (
    clientTargetOverride: PortalClientId,
  ): Promise<string | null> => {
    if (commerceModel === "wallet_first_unique_v1") {
      setActionError(uiText(
        locale,
        "此账户的服务资源状态仅可通过当前资源读取确认。",
        "This account's service-resource status can only be confirmed through the current-resource read."
      ));
      setActiveView("start");
      return null;
    }
    if (!portalSession) return null;
    const readGeneration = subscriptionReadGenerationRef.current;
    setActionError("");
    setCopiedOrderRef(null);
    const linkOpGeneration = beginLinkOp();
    try {
      if (selectedOrder?.status === "active") {
        let revealed: PortalSubscriptionRequest;
        if (selectedOrder.request.subscriptionUrl) {
          revealed = selectedOrder.request;
        } else {
          revealed = await portalClient.revealSubscription({
            userRef: portalSession.userRef,
            sessionRef: portalSession.sessionRef,
            requestRef: selectedOrder.requestRef
          });
        }
        if (readGeneration !== subscriptionReadGenerationRef.current) return null;
        if (!revealed.subscriptionUrl) {
          throw new Error(uiText(locale, "订阅链接正在生成，请稍后再试。", "Your connection link is being prepared. Try again shortly."));
        }
        const nextOrder = subscriptionRequestToOrder(revealed, {
          durationDays: selectedOrder.durationDays,
          quantity: selectedOrder.quantity
        });
        if (readGeneration !== subscriptionReadGenerationRef.current) return null;
        setOrderRows((rows) => upsertOrderRow(rows, nextOrder));
        setSelectedOrderRef(nextOrder.requestRef);
        setHistorySummary(revealed.historySummary ?? historySummary);
        return revealed.subscriptionUrl;
      }
      const entitlementPlanId = setupPlanIdFromEntitlement(currentEntitlement);
      const basePlanId = entitlementPlanId ?? selectedOrder?.planId ?? selectedPlanId;
      const planId = basePlanId === "trial" ? "monthly_basic" : basePlanId;
      const durationDays = durationDaysForPlan(planId);
      const quantity = 1;
      let result = await portalClient.applyForSubscription({
        userRef: portalSession.userRef,
        sessionRef: portalSession.sessionRef,
        planId,
        clientTarget: clientTargetOverride,
        durationDays,
        quantity
      });
      if (result.lifecycle === "active" && !result.subscriptionUrl) {
        result = await portalClient.revealSubscription({
          userRef: portalSession.userRef,
          sessionRef: portalSession.sessionRef,
          requestRef: result.requestRef
        });
      }
      if (readGeneration !== subscriptionReadGenerationRef.current) return null;
      const order = subscriptionRequestToOrder(result, { durationDays, quantity });
      setOrderRows((rows) => upsertOrderRow(rows, order));
      setSelectedOrderRef(order.requestRef);
      setSelectedPlanId(order.planId);
      setClientTarget(order.clientTarget);
      setHistorySummary(result.historySummary ?? historySummary);
      if (result.lifecycle !== "active" || !result.subscriptionUrl) {
        throw new Error(uiText(locale, "订阅链接正在生成，请稍后再试。", "Your connection link is being prepared. Try again shortly."));
      }
      return result.subscriptionUrl;
    } catch (requestError) {
      if (readGeneration !== subscriptionReadGenerationRef.current) return null;
      setActionError(portalUiErrorMessage(requestError, "生成订阅链接失败。", locale));
      return null;
    } finally {
      endLinkOp(linkOpGeneration);
    }
  }, [beginLinkOp, commerceModel, currentEntitlement, endLinkOp, historySummary, locale, portalClient, portalSession, selectedOrder, selectedPlanId, setActiveView]);

  async function resetSubscriptionLink(idempotencyKey: string, requestRef: string): Promise<string> {
    const order = selectedOrder;
    if (!portalSession || !order || order.status !== "active" || order.requestRef !== requestRef
      || commerceModel === "wallet_first_unique_v1") {
      throw new Error("subscription_link_reset_state_changed");
    }
    const resetSessionGeneration = sessionGenerationRef.current;
    const isCurrent = () => mountedRef.current && resetSessionGeneration === sessionGenerationRef.current;
    const linkOpGeneration = beginLinkOp();
    setActionError("");
    setCopiedOrderRef(null);
    try {
      const reset = await portalClient.resetSubscriptionLink({
        userRef: portalSession.userRef,
        sessionRef: portalSession.sessionRef,
        requestRef: order.requestRef,
        idempotencyKey
      });
      if (!isCurrent()) throw new Error("subscription_link_reset_state_changed");
      const subscriptionUrl = reset.subscriptionUrl;
      if (!subscriptionUrl || !subscriptionResetResultAccepted(reset, order, portalSession.userRef)) {
        throw new Error("subscription_link_reset_reconciliation_required");
      }
      subscriptionReadGenerationRef.current += 1;
      const nextOrder = subscriptionRequestToOrder(reset, {
        durationDays: order.durationDays,
        quantity: order.quantity
      });
      setOrderRows((rows) => upsertOrderRow(rows, nextOrder));
      setHistorySummary(reset.historySummary ?? historySummary);
      return subscriptionUrl;
    } finally {
      endLinkOp(linkOpGeneration);
    }
  }

  async function rereadSubscriptionLink(): Promise<string | null> {
    const order = selectedOrder;
    if (!portalSession || !order || order.status !== "active") {
      throw new Error("subscription_link_reread_unavailable");
    }
    const readGeneration = subscriptionReadGenerationRef.current;
    const readSessionGeneration = sessionGenerationRef.current;
    const isCurrent = () => mountedRef.current
      && readSessionGeneration === sessionGenerationRef.current
      && readGeneration === subscriptionReadGenerationRef.current;
    let revealed: PortalSubscriptionRequest;
    try {
      revealed = await portalClient.revealSubscription({
        userRef: portalSession.userRef,
        sessionRef: portalSession.sessionRef,
        requestRef: order.requestRef
      });
    } catch (requestError) {
      if (!isCurrent()) return null;
      throw requestError;
    }
    if (!isCurrent()) return null;
    const subscriptionUrl = revealed.subscriptionUrl;
    if (
      !subscriptionUrl
      || revealed.requestRef !== order.requestRef
      || !subscriptionOwnerMatches(revealed.userRef, order.request.userRef, portalSession.userRef)
    ) {
      throw new Error("subscription_link_reread_unavailable");
    }
    const nextOrder = subscriptionRequestToOrder(revealed, {
      durationDays: order.durationDays,
      quantity: order.quantity
    });
    if (!isCurrent()) return null;
    setOrderRows((rows) => upsertOrderRow(rows, nextOrder));
    setHistorySummary(revealed.historySummary ?? historySummary);
    return subscriptionUrl;
  }

  function viewOrder(order: PortalOrderRow) {
    setActivePaymentOrderRef(null);
    setLastPaymentOrderRef(null);
    setSelectedOrderRef(order.requestRef);
    setSelectedPlanId(order.planId);
    setClientTarget(order.clientTarget);
  }

  function openMarketplace() {
    setActionError("");
    setOrderFormOpen(false);
    setActivePaymentOrderRef(null);
    setActiveView("marketplace");
  }

  // One-click renewal from the dashboard hero: bump the revision so the
  // Marketplace panel opens the current plan's purchase dialog once it can
  // identify the current offer from the server plan-switch state.
  const [renewRevision, setRenewRevision] = useState(0);
  const requestRenewal = useCallback(() => {
    setRenewRevision((revision) => revision + 1);
    setActiveView("marketplace");
  }, [setActiveView]);

  function closeOrderForm() {
    if (pending) return;
    setOrderFormOpen(false);
    setActionError("");
  }

  function openPaymentOrder(order: PortalPaymentOrder) {
    setActionError("");
    setOrderFormOpen(false);
    setLastPaymentOrderRef(order.orderRef);
    setActiveView("orders");
    setActivePaymentOrderRef(order.orderRef);
    const redirectUrl = paymentRedirectUrl(order);
    if (redirectUrl && shouldRedirectToPaymentProvider()) {
      paymentRedirect(redirectUrl);
    }
  }

  function navigatePortalView(view: PortalView) {
    // Support is the AI drawer now (Cognito surface): the robot
    // button, the topbar 询问 AI entry and the in-page support
    // entries open it beside the current view instead of navigating.
    // The legacy (non-Cognito) support form keeps its standalone view.
    if (view === "support" && portalClient.cognitoMode) {
      openSupportDrawer();
      return;
    }
    setActivePaymentOrderRef(null);
    if (view === "start" && activeView === "start") {
      setGuideResetKey((key) => key + 1);
    }
    updatePortalView(view);
  }

  // Legacy #portal=support deep link compatibility: land on the
  // dashboard with the drawer open instead of a standalone page.
  useEffect(() => {
    if (activeView === "support" && portalClient.cognitoMode && portalSession) {
      openSupportDrawer();
      updatePortalView("dashboard");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, portalClient.cognitoMode, portalSession]);

  // Bell notification center (2026-12-28): server-backed feed. The
  // list, unread count and read state come from the backend
  // (platform=web, so windows/macos version entries ride along for
  // the download pill); nothing is aggregated or stored locally any
  // more. A failed read keeps the last known list/count (badge stays
  // hidden until the first successful read) instead of inventing an
  // empty or unread feed. Every async completion is guarded by the
  // session generation + a request sequence so a late response from
  // a previous session (or an older refresh) can never overwrite the
  // current account's feed.
  const [portalNotifications, setPortalNotifications] = useState<PortalNotification[]>([]);
  const [notificationsUnreadCount, setNotificationsUnreadCount] = useState<number | null>(null);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsLoadError, setNotificationsLoadError] = useState(false);
  const [notificationsMarkError, setNotificationsMarkError] = useState(false);
  const [notificationsNextCursor, setNotificationsNextCursor] = useState<string | null>(null);
  const [notificationsOpenSignal, setNotificationsOpenSignal] = useState(0);
  const notificationSessionRef = portalSession?.sessionRef ?? null;
  const notificationsClient = portalClient.cognitoMode
    ? portalClient.notifications ?? null
    : null;
  const notificationsGenerationRef = useRef(sessionGeneration);
  notificationsGenerationRef.current = sessionGeneration;
  const notificationsListSeqRef = useRef(0);
  const portalNotificationsRef = useRef<PortalNotification[]>([]);
  portalNotificationsRef.current = portalNotifications;
  const refreshNotifications = useCallback(async (cursor?: string | null) => {
    if (!notificationsClient || !notificationSessionRef) return;
    const generation = notificationsGenerationRef.current;
    const seq = ++notificationsListSeqRef.current;
    const isCurrent = () => generation === notificationsGenerationRef.current
      && seq === notificationsListSeqRef.current;
    setNotificationsLoading(true);
    try {
      const page = await notificationsClient.list({
        sessionRef: notificationSessionRef,
        cursor: cursor ?? null,
      });
      if (!isCurrent()) return;
      setPortalNotifications((current) => {
        if (!cursor) return page.notifications;
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.notifications.filter((item) => !seen.has(item.id))];
      });
      setNotificationsNextCursor(page.nextCursor);
      setNotificationsUnreadCount(page.unreadCount);
      setNotificationsLoadError(false);
    } catch {
      if (isCurrent()) setNotificationsLoadError(true);
    } finally {
      if (isCurrent()) setNotificationsLoading(false);
    }
  }, [notificationSessionRef, notificationsClient]);
  // Badge first: the unread-count read is cheap and runs on session
  // restore; the full list loads when the drawer opens (or via the
  // deep link below).
  useEffect(() => {
    if (!notificationsClient || !notificationSessionRef) {
      setPortalNotifications([]);
      setNotificationsUnreadCount(null);
      setNotificationsNextCursor(null);
      setNotificationsLoadError(false);
      setNotificationsMarkError(false);
      return;
    }
    const generation = sessionGeneration;
    let cancelled = false;
    void notificationsClient.unreadCount({ sessionRef: notificationSessionRef })
      .then((count) => {
        if (!cancelled && generation === notificationsGenerationRef.current) {
          setNotificationsUnreadCount(count);
        }
      })
      .catch(() => { /* keep last known count / hidden badge */ });
    return () => { cancelled = true; };
  }, [notificationsClient, notificationSessionRef, sessionGeneration]);
  // #portal=notifications deep link (e.g. the desktop F mark jumps to
  // https://web.flinkvpn.com/#portal=notifications): land on the
  // dashboard with the drawer open. Signed out, the login screen
  // shows first and the hash intent survives, so the drawer opens
  // right after sign-in. Without a notification client (non-Cognito)
  // the deep link just lands on the dashboard instead of opening an
  // empty drawer.
  useEffect(() => {
    if (activeView === "notifications" && portalSession) {
      if (portalClient.cognitoMode && notificationsClient) {
        setNotificationsOpenSignal((signal) => signal + 1);
      }
      updatePortalView("dashboard");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, portalSession, portalClient.cognitoMode, notificationsClient]);
  const markPortalNotificationRead = useCallback((notification: PortalNotification) => {
    if (notification.read || !notificationsClient || !notificationSessionRef) return;
    const generation = notificationsGenerationRef.current;
    const isCurrent = () => generation === notificationsGenerationRef.current;
    // Optimistic: flip locally, then take the server's count. On
    // failure restore the entry and count so read state is never
    // shown as something the server did not confirm.
    setPortalNotifications((current) => current.map((item) =>
      item.id === notification.id ? { ...item, read: true } : item));
    setNotificationsUnreadCount((count) =>
      count === null ? count : Math.max(0, count - 1));
    void notificationsClient.markRead({
      sessionRef: notificationSessionRef,
      notificationId: notification.id,
    }).then((count) => {
      if (!isCurrent()) return;
      setNotificationsUnreadCount(count);
      setNotificationsMarkError(false);
    }).catch(() => {
      if (!isCurrent()) return;
      setPortalNotifications((current) => current.map((item) =>
        item.id === notification.id ? { ...item, read: false } : item));
      setNotificationsUnreadCount((count) => count === null ? count : count + 1);
      setNotificationsMarkError(true);
    });
  }, [notificationSessionRef, notificationsClient]);
  const markAllPortalNotificationsRead = useCallback(() => {
    if (!notificationsClient || !notificationSessionRef) return;
    const generation = notificationsGenerationRef.current;
    const isCurrent = () => generation === notificationsGenerationRef.current;
    const previouslyUnread = new Set(
      portalNotificationsRef.current.filter((item) => !item.read).map((item) => item.id));
    setPortalNotifications((current) => current.map((item) => ({ ...item, read: true })));
    setNotificationsUnreadCount(0);
    void notificationsClient.markAllRead({ sessionRef: notificationSessionRef })
      .then((count) => {
        if (!isCurrent()) return;
        setNotificationsUnreadCount(count);
        setNotificationsMarkError(false);
      })
      .catch(() => {
        if (!isCurrent()) return;
        // Functional rollback: only the entries this call flipped
        // (and that are still shown read) go back to unread, so a
        // refresh that landed meanwhile is not clobbered.
        const restored = portalNotificationsRef.current
          .filter((item) => previouslyUnread.has(item.id) && item.read).length;
        setPortalNotifications((current) => current.map((item) =>
          previouslyUnread.has(item.id) && item.read
            ? { ...item, read: false }
            : item));
        setNotificationsUnreadCount((count) =>
          count === null ? count : count + restored);
        setNotificationsMarkError(true);
      });
  }, [notificationSessionRef, notificationsClient]);
  function selectPortalNotification(notification: PortalNotification) {
    markPortalNotificationRead(notification);
    const target = notificationTarget(notification);
    if (target.type === "support") {
      openSupportDrawer(target.ticketId ? { ticketId: target.ticketId } : undefined);
    } else if (target.type === "wallet") {
      navigatePortalView("wallet");
    } else if (target.type === "external") {
      window.open(target.url, "_blank", "noopener,noreferrer");
    } else if (target.type === "orders") {
      navigatePortalView("orders");
    }
  }

  async function refreshPaymentOrders(targetOrderRef?: string) {
    if (!portalSession) return;
    setActionError("");
    setPending(true);
    try {
      const refreshedOrders = await portalClient.fetchPaymentOrders({
        userRef: portalSession.userRef,
        sessionRef: portalSession.sessionRef
      });
      setPaymentOrders((rows) => {
        const byRef = new Map(rows.map((order) => [order.orderRef, order]));
        for (const order of refreshedOrders) byRef.set(order.orderRef, order);
        return [...byRef.values()].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
      });
      if (targetOrderRef) {
        setActivePaymentOrderRef(targetOrderRef);
        setLastPaymentOrderRef(targetOrderRef);
      }
    } catch (requestError) {
      setActionError(portalUiErrorMessage(requestError, "支付状态刷新失败。", locale));
    } finally {
      setPending(false);
    }
  }

  async function submitSupportRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!portalSession) return;
    setSupportError("");
    setSupportPending(true);
    try {
      const result = await portalClient.submitSupportRequest({
        userRef: portalSession.userRef,
        sessionRef: portalSession.sessionRef,
        category: supportCategory,
        message: supportMessage,
        clientTarget,
        subscriptionRequestRef: created?.request.requestRef
      });
      setSupportResult(result);
      setSupportMessage("");
    } catch (requestError) {
      setSupportError(portalUiErrorMessage(requestError, "问题提交失败。", locale));
    } finally {
      setSupportPending(false);
    }
  }

  async function startAuthenticatorEnrollment() {
    if (!portalSession) return;
    setAuthenticatorError("");
    setAuthenticatorCode("");
    setAuthenticatorPending(true);
    try {
      setAuthenticatorEnrollment(await portalClient.startAuthenticatorEnrollment({
        userRef: portalSession.userRef,
        sessionRef: portalSession.sessionRef
      }));
    } catch (requestError) {
      setAuthenticatorError(portalUiErrorMessage(requestError, "身份验证器绑定失败。", locale));
    } finally {
      setAuthenticatorPending(false);
    }
  }

  async function confirmAuthenticatorEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!portalSession || !authenticatorEnrollment) return;
    setAuthenticatorError("");
    setAuthenticatorPending(true);
    try {
      await portalClient.confirmAuthenticatorEnrollment({
        userRef: portalSession.userRef,
        sessionRef: portalSession.sessionRef,
        enrollmentRef: authenticatorEnrollment.enrollmentRef,
        totpCode: authenticatorCode
      });
      setAuthenticatorBound(true);
      setSecuritySetupRequired((current) => current && !passkeyExported);
      setAuthenticatorEnrollment(null);
      setAuthenticatorCode("");
    } catch (requestError) {
      setAuthenticatorError(portalUiErrorMessage(requestError, "身份验证器绑定失败。", locale));
    } finally {
      setAuthenticatorPending(false);
    }
  }

  async function exportPasskey() {
    if (!portalSession) return;
    setPasskeyError("");
    setPasskeyPending(true);
    try {
      const passkeyExport = await portalClient.exportPasskey({ userRef: portalSession.userRef });
      downloadPasskeyExport(passkeyExport);
      setPasskeyExported(true);
      setSecuritySetupRequired((current) => current && !authenticatorBound);
    } catch (requestError) {
      setPasskeyError(portalUiErrorMessage(requestError, "通行密钥导出失败。", locale));
    } finally {
      setPasskeyPending(false);
    }
  }

  function closeAuthenticatorEnrollment() {
    if (authenticatorPending) return;
    setAuthenticatorEnrollment(null);
    setAuthenticatorCode("");
    setAuthenticatorError("");
  }

  function clearSessionView() {
    clearHomeSnapshots();
    setWalletSeed(null);
    advanceSessionGeneration();
    clearWalletFirstSetupIdempotencyKey();
    try {
      window.sessionStorage.removeItem(PORTAL_COIN_ORDER_STORAGE_KEY);
      window.sessionStorage.removeItem(PORTAL_PAYMENT_RETURN_SESSION_STORAGE_KEY);
      clearPortalRechargeReturn();
    } catch {
      // Commerce recovery storage is optional; logout must still complete.
    }
    setPortalSession(null);
    setCommerceModel(null);
    setAccountId("");
    setPassword("");
    setRobotAnswer("");
    setRobotTrap("");
    setHumanChallenge(createPendingHumanVerificationChallenge());
    setHumanChallengeReady(false);
    setHumanChallengeLoading(true);
    setActiveView("dashboard");
    setSelectedPlanId("monthly_basic");
    setClientTarget("clash");
    setOrderRows([]);
    setAccountEntitlements([]);
    setWalletFirstResource(null);
    setPaymentOrders([]);
    setLastPaymentOrderRef(null);
    setOrderStatusFilter("all");
    setOrderSearch("");
    setOrderClientFilter("all");
    setOrderSort("newest");
    setOrderFormOpen(false);
    setSelectedOrderRef(null);
    setAuthError("");
    setActionError("");
    setPending(false);
    setCopiedOrderRef(null);
    setHistorySummary([]);
    setAuthenticatorBound(false);
    setAuthenticatorEnrollment(null);
    setAuthenticatorCode("");
    setAuthenticatorError("");
    setAuthenticatorPending(false);
    setPasskeyExported(false);
    setPasskeyPending(false);
    setPasskeyError("");
    setSecuritySetupRequired(false);
    setSecondFactorChallenge(null);
    setSecondFactorCode("");
    setPasskeyProof("");
    setSecondFactorError("");
    setSecondFactorPending(false);
    setSupportCategory("client_import");
    setSupportMessage("");
    setSupportPending(false);
    setSupportError("");
    setSupportResult(null);
  }

  const desktopLoginEmail = portalSession
    ? (portalSession.displayName.includes("@")
      ? portalSession.displayName
      : readStoredPortalCognitoEmail() ?? "")
    : "";

  function cancelDesktopLogin() {
    // Cancel/dismiss never calls the backend.
    clearCapturedDesktopLoginRequest();
    desktopLoginIdempotencyKeyRef.current = null;
    setDesktopLogin({ kind: "none" });
    setDesktopLoginError("");
  }

  async function confirmDesktopLogin() {
    if (desktopLogin.kind !== "valid" || desktopLoginPending) return;
    if (!portalClient.desktopLogin || !desktopLoginEmail) {
      setDesktopLoginError(uiText(locale,
        "桌面客户端网页登录暂不可用，请回到桌面客户端重新发起。",
        "Desktop web sign-in is unavailable right now. Start again from the desktop client."));
      return;
    }
    setDesktopLoginPending(true);
    setDesktopLoginError("");
    // One key per pending request, reused on retry, so a lost
    // response cannot mint a second code for the same consent.
    desktopLoginIdempotencyKeyRef.current ??=
      `desktop-login-${createSecurePortalSetupIdempotencyKey()}`;
    try {
      const { code } = await portalClient.desktopLogin.confirm({
        state: desktopLogin.request.state,
        codeChallenge: desktopLogin.request.codeChallenge,
        redirectPort: desktopLogin.request.redirectPort,
        email: desktopLoginEmail,
        idempotencyKey: desktopLoginIdempotencyKeyRef.current,
      });
      const loopbackUrl = buildDesktopLoopbackUrl(desktopLogin.request, code);
      clearCapturedDesktopLoginRequest();
      desktopLoginIdempotencyKeyRef.current = null;
      window.location.assign(loopbackUrl);
    } catch {
      if (mountedRef.current) {
        setDesktopLoginPending(false);
        setDesktopLoginError(uiText(locale,
          "确认失败，桌面客户端还没有登录。请重试，或回到桌面客户端重新发起。",
          "Confirmation failed and the desktop client is not signed in yet. Retry, or start again from the desktop client."));
      }
    }
  }

  function invalidateSession() {
    bootstrapBlockedRef.current = true;
    clearSessionView();
    setSessionPhase("anonymous");
  }

  async function completeLogout(context: string) {
    const generation = sessionGenerationRef.current;
    setSessionPhase("logging_out");
    try {
      await portalClient.logout!({ sessionRef: context });
      if (!mountedRef.current || generation !== sessionGenerationRef.current || logoutContextRef.current !== context) return;
      logoutContextRef.current = null;
      clearPendingPortalLogout();
      setSessionPhase("anonymous");
      broadcastPortalSessionChange();
    } catch {
      if (mountedRef.current && generation === sessionGenerationRef.current && logoutContextRef.current === context) setSessionPhase("logout_failed");
    }
  }

  function logout() {
    const context = portalSession?.transport === "cookie" ? portalSession.sessionRef : null;
    bootstrapBlockedRef.current = true;
    clearSessionView();
    if (context && portalClient.logout) {
      logoutContextRef.current = context;
      stagePendingPortalLogout(context);
      broadcastPortalSessionChange();
      void completeLogout(context);
    } else {
      setSessionPhase("anonymous");
    }
  }

  if (desktopLogin.kind === "invalid") {
    return (
      <Suspense fallback={null}>
      <DesktopLoginConfirmPage
        locale={locale}
        onLocaleChange={setLocale}
        theme={theme}
        onThemeChange={setTheme}
        email=""
        invalid
        pending={false}
        error=""
        onConfirm={() => {}}
        onCancel={cancelDesktopLogin}
        AdsConsentPanel={AdsConsentPanel}
      />
      </Suspense>
    );
  }

  if (!portalSession && ["logging_out", "logout_failed"].includes(sessionPhase)) {
    const failed = sessionPhase === "logout_failed";
    return <main className="portal-login-shell" data-portal-theme={theme}>
      <section className="portal-login-main" aria-label={uiText(locale, "登录状态", "Sign-in status")}>
        <div className="portal-login-form-card" role={failed ? "alert" : "status"}>
          <p>{sessionPhase === "unavailable" ? uiText(locale, "暂时无法恢复登录，请检查网络后重试。", "Sign-in could not be restored. Check your connection and retry.")
            : sessionPhase === "logout_failed" ? uiText(locale, "注销尚未完成。账户内容已隐藏，请重试以结束服务器会话。", "Sign-out is not complete. Account content is hidden; retry to end the server session.")
              : sessionPhase === "logging_out" ? uiText(locale, "正在注销…", "Signing out…") : uiText(locale, "正在恢复登录…", "Restoring sign-in…")}</p>
          {sessionPhase === "unavailable" ? <button type="button" onClick={() => setBootstrapRevision((value) => value + 1)}>{uiText(locale, "重试恢复登录", "Retry sign-in restoration")}</button> : null}
          {sessionPhase === "logout_failed" ? <button type="button" onClick={() => { if (logoutContextRef.current) void completeLogout(logoutContextRef.current); }}>{uiText(locale, "重试注销", "Retry sign-out")}</button> : null}
          {sessionPhase === "logout_failed" ? <button type="button" onClick={invalidateSession}>{uiText(locale, "返回账号登录", "Back to account sign in")}</button> : null}
        </div>
      </section>
    </main>;
  }

  if (!portalSession && secondFactorChallenge) {
    const hasAuthenticator = secondFactorChallenge.availableFactors.includes("authenticator");
    const hasPasskey = secondFactorChallenge.availableFactors.includes("passkey");
    return (
      <AuthV21Shell
        locale={locale}
        onLocaleChange={setLocale}
        theme={theme}
        onThemeChange={setTheme}
        variant="shield"
        heroTitle={locale === "zh"
          ? <>安全连接，<span className="auth-v21-accent">隐私优先。</span></>
          : <>Secure connection, <span className="auth-v21-accent">privacy first.</span></>}
        heroSubtitle={uiText(locale, "登录用户中心，查看流量、套餐和订单。", "Sign in to your user center to check data, plans and orders.")}
        ariaLabel={authCopy.secondFactorAria}
        AdsConsentPanel={AdsConsentPanel}
      >
          <div className="portal-login-form-card portal-login-factor-card">
            <h1 className="auth-v21-card-title">{authCopy.secondFactorTitle}</h1>
            <p className="auth-v21-card-subtitle">{authCopy.secondFactorDescription}</p>

            {hasAuthenticator ? (
              <form className="portal-login-form" onSubmit={submitAuthenticatorSecondFactor}>
                <label htmlFor="portal-second-factor-code">{authCopy.authenticatorCode}</label>
                <input
                  id="portal-second-factor-code"
                  value={secondFactorCode}
                  onChange={(event) => setSecondFactorCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="000000"
                  required
                />
                <button
                  className="portal-login-submit"
                  type="submit"
                  disabled={secondFactorPending || secondFactorCode.length !== 6}
                >
                  {secondFactorPending ? authCopy.verifying : authCopy.verifyAuthenticator}
                </button>
              </form>
            ) : null}

            <div className="portal-second-factor-actions portal-login-factor-actions">
              {hasPasskey ? (
                <form className="portal-passkey-form portal-login-passkey-form" onSubmit={submitPasskeySecondFactor}>
                  <label htmlFor="portal-passkey-proof">{authCopy.passkeyBackup}</label>
                  <textarea
                    id="portal-passkey-proof"
                    value={passkeyProof}
                    onChange={(event) => setPasskeyProof(event.target.value)}
                    autoComplete="off"
                    placeholder={authCopy.passkeyPlaceholder}
                    required
                  />
                  <button
                    className="portal-login-secondary"
                    type="submit"
                    disabled={secondFactorPending || !passkeyProof.trim()}
                  >
                    {secondFactorPending ? authCopy.verifying : authCopy.usePasskey}
                  </button>
                </form>
              ) : null}
              <button className="portal-login-link-button" type="button" disabled={secondFactorPending} onClick={returnToPasswordLogin}>
                {authCopy.returnToLogin}
              </button>
            </div>

            {secondFactorError ? <div className="alert alert-error portal-login-error">{secondFactorError}</div> : null}
          </div>
      </AuthV21Shell>
    );
  }

  if (!portalSession) {
    const canSubmitPasswordLogin = humanChallengeReady && !humanChallengeLoading;
    return (
      <AuthV21Shell
        locale={locale}
        onLocaleChange={setLocale}
        theme={theme}
        onThemeChange={setTheme}
        variant="shield"
        heroTitle={locale === "zh"
          ? <>安全连接，<span className="auth-v21-accent">隐私优先。</span></>
          : <>Secure connection, <span className="auth-v21-accent">privacy first.</span></>}
        heroSubtitle={uiText(locale, "登录用户中心，查看流量、套餐和订单。", "Sign in to your user center to check data, plans and orders.")}
        ariaLabel={authCopy.loginAria}
        AdsConsentPanel={AdsConsentPanel}
      >
          <div className="portal-login-form-card">
            {activeView === "redeem" ? (
              <Suspense fallback={null}>
                <PortalGiftcardClaimLanding
                  key={redeemCode ?? "none"}
                  locale={locale}
                  capturedCode={redeemCode}
                  onPreview={setRedeemPreview}
                  registerHref={portalRoutePath("register") + `#portal=redeem${redeemCode ? `&code=${redeemCode}` : ""}`}
                  onCodeCaptured={captureRedeemCode}
                  onSignIn={() => {
                    document.getElementById("portal-account-id")?.focus();
                    document.getElementById("portal-account-id")?.scrollIntoView({ block: "center" });
                  }}
                />
              </Suspense>
            ) : null}
            <h1 className="auth-v21-card-title">{authCopy.loginTitle}</h1>
            <p className="auth-v21-card-subtitle">{authCopy.loginDescription}</p>
            {desktopLogin.kind === "valid" ? (
              <p role="status" className="portal-login-error">
                {uiText(locale,
                  "你正在为桌面客户端登录。登录后会请你确认，确认前桌面客户端不会获得你的账号。",
                  "You are signing in for the desktop client. You will be asked to confirm after sign-in; the desktop client gets nothing before that.")}
              </p>
            ) : null}

            {forgotPasswordOpen && portalClient.requestPasswordReset && portalClient.confirmPasswordReset ? (
              <Suspense fallback={null}>
              <PortalForgotPasswordForm
                locale={locale}
                initialEmail={accountId}
                onRequestCode={(email) => portalClient.requestPasswordReset!({ email })}
                onConfirmReset={(input) => portalClient.confirmPasswordReset!(input)}
                onBackToLogin={() => setForgotPasswordOpen(false)}
              />
              </Suspense>
            ) : (
            <form className="portal-login-form" onSubmit={submitAuth}>
              {sessionPhase === "unavailable" ? (
                <p role="alert" className="portal-login-error">
                  {uiText(locale, "暂时无法恢复登录，请检查网络后重试，或直接登录。", "Your saved session could not be restored. Check your connection and retry, or sign in below.")}
                  {" "}
                  <button type="button" className="portal-link-button" onClick={() => setBootstrapRevision((value) => value + 1)}>
                    {uiText(locale, "重试", "Retry")}
                  </button>
                </p>
              ) : null}
              {logoutContextRef.current ? <p role="alert" className="portal-login-error">{uiText(locale,
                "上次注销结果尚未确认。不会自动恢复账户，请重新验证身份后登录。",
                "The previous sign-out is not confirmed. Your account will not be restored automatically; verify your identity to sign in again.")}</p> : null}
              <label htmlFor="portal-account-id">{authCopy.accountId}</label>
              <div className="auth-v21-field">
                <span className="auth-v21-field-icon" aria-hidden="true"><Mail size={18} /></span>
                <input
                  id="portal-account-id"
                  value={accountId}
                  onChange={(event) => setAccountId(event.target.value)}
                  autoComplete="username"
                  placeholder={authCopy.accountPlaceholder}
                  required
                />
              </div>

              <label htmlFor="portal-password">{authCopy.password}</label>
              <div className="auth-v21-field portal-login-password-field">
                <span className="auth-v21-field-icon" aria-hidden="true"><Lock size={17} /></span>
                <input
                  id="portal-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  placeholder={authCopy.passwordPlaceholder}
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword
                    ? uiText(locale, "隐藏密码", "Hide password")
                    : uiText(locale, "显示密码", "Show password")}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((visible) => !visible)}
                >
                  {showPassword ? <Eye size={19} aria-hidden="true" /> : <EyeOff size={19} aria-hidden="true" />}
                </button>
              </div>

              <div className="portal-login-challenge">
                <label htmlFor="portal-robot-check">{authCopy.robot}</label>
                <div className="portal-login-challenge-row">
                  <span className="portal-login-challenge-prompt">
                    {humanChallengeLoading ? authCopy.robotLoading : humanChallenge.prompt}
                  </span>
                  <input
                    id="portal-robot-check"
                    value={robotAnswer}
                    onChange={(event) => setRobotAnswer(event.target.value)}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={humanChallengeLoading ? authCopy.robotLoading : authCopy.robotAnswer}
                    disabled={!canSubmitPasswordLogin || pending}
                    required
                  />
                </div>
              </div>

              <label className="portal-honeypot" htmlFor="portal-company">{authCopy.honeypot}</label>
              <input
                id="portal-company"
                name="portal-company"
                className="portal-honeypot"
                value={robotTrap}
                onChange={(event) => setRobotTrap(event.target.value)}
                autoComplete="off"
                tabIndex={-1}
                aria-hidden="true"
              />

              <div className="portal-login-meta">
                <label className="portal-login-remember">
                  <input
                    type="checkbox"
                    checked={rememberAccount}
                    onChange={(event) => setRememberAccount(event.target.checked)}
                  />
                  <span>{authCopy.rememberMe}</span>
                </label>
                <button className="portal-login-link-button" type="button"
                  disabled={portalClient.cognitoMode !== true || !portalClient.requestPasswordReset || !portalClient.confirmPasswordReset}
                  onClick={() => setForgotPasswordOpen(true)}>
                  {authCopy.forgotPassword}
                </button>
              </div>

              {authError ? <div className="alert alert-error portal-login-error">{authError}</div> : null}

              <button className="portal-login-submit" type="submit" disabled={!canSubmitPasswordLogin || pending}>
                {pending ? authCopy.signingIn : humanChallengeLoading ? authCopy.loadingCheck : authCopy.signIn}
                <ArrowRight size={18} aria-hidden="true" />
              </button>
              <p className="portal-login-register">
                <span>{authCopy.noAccount}</span>
                <a href={portalRoutePath("register") + (redeemCode ? `#portal=redeem&code=${redeemCode}` : "")}>{authCopy.registerAccount}</a>
              </p>
            </form>
            )}
          </div>
      </AuthV21Shell>
    );
  }

  if (desktopLogin.kind === "valid") {
    return (
      <Suspense fallback={null}>
      <DesktopLoginConfirmPage
        locale={locale}
        onLocaleChange={setLocale}
        theme={theme}
        onThemeChange={setTheme}
        email={desktopLoginEmail}
        invalid={false}
        pending={desktopLoginPending}
        error={desktopLoginError}
        onConfirm={() => void confirmDesktopLogin()}
        onCancel={cancelDesktopLogin}
        AdsConsentPanel={AdsConsentPanel}
      />
      </Suspense>
    );
  }

  const shouldShowSecuritySetup = Boolean(
    securitySetupRequired
    && (!authenticatorBound || !passkeyExported)
    && !authenticatorEnrollment
  );
  const renderLegacyPaymentFlow = () => (
    <SubscriptionManager
      activePaymentOrder={activePaymentOrder}
      actionError={actionError}
      orderClientFilter={orderClientFilter}
      orderFormOpen={orderFormOpen}
      orderRows={filteredOrderRows}
      paymentOrders={paymentOrders}
      lastPaymentOrderRef={lastPaymentOrderRef}
      orderSearch={orderSearch}
      orderSort={orderSort}
      orderStatusFilter={orderStatusFilter}
      paymentChannel={paymentChannel}
      selectedOrderRef={selectedOrderRef}
      selectedPlanId={selectedPlanId}
      pending={pending}
      setOrderClientFilter={setOrderClientFilter}
      setOrderSearch={setOrderSearch}
      setOrderSort={setOrderSort}
      setOrderStatusFilter={setOrderStatusFilter}
      setPaymentChannel={setPaymentChannel}
      setSelectedPlanId={setSelectedPlanId}
      closePaymentOrder={() => setActivePaymentOrderRef(null)}
      openPaymentOrder={openPaymentOrder}
      refreshPaymentOrders={refreshPaymentOrders}
      submitSubscription={submitSubscription}
      openMarketplace={openMarketplace}
      closeOrderForm={closeOrderForm}
      viewOrder={viewOrder}
      locale={locale}
    />
  );

  return (
    <DataPackRotationProvider commerceClient={portalClient.commerce ?? null}
      sessionRef={portalSession.sessionRef ?? null} sessionGeneration={sessionGeneration}>
      <PortalAppShell
        theme={theme}
        mainClassName={paymentFlowActive ? "portal-v2-main-payment" : undefined}
        drawerOpen={supportDrawerOpen && portalClient.cognitoMode === true}
        drawer={supportDrawerMounted && portalClient.cognitoMode ? (
          <Suspense fallback={null}>
            <PortalSupportDrawer
              locale={locale}
              open={supportDrawerOpen}
              onClose={() => setSupportDrawerOpen(false)}
              supportClient={portalClient.support ?? null}
              sessionRef={portalSession.sessionRef ?? null}
              sessionGeneration={sessionGeneration}
              onSessionInvalid={invalidateSession}
              contactEmail={readStoredPortalCognitoEmail()}
              orderClients={{
                commerceClient: portalClient.commerce ?? null,
                rechargeClient: portalClient.recharge ?? null,
                sessionRef: portalSession.sessionRef ?? null,
              }}
              prefill={supportPrefill}
              onNavigate={(view) => {
                setSupportDrawerOpen(false);
                navigatePortalView(view);
              }}
            />
          </Suspense>
        ) : null}
        sidebar={
          <PortalSidebar
            locale={locale}
            groups={shellNavGroups}
            activeView={activeView === "usage" ? "dashboard" : activeView === "setup" ? "start" : activeView}
            walletBalance={authoritativeWalletBalance}
            onNavigate={navigatePortalView}
          />
        }
      >
          {portalClient.adsConsent && AdsConsentPanel ? (
            <AdsConsentPanel
              locale={locale}
              surface="portal"
              sessionRef={portalSession.sessionRef}
              accountKey={portalSession.userRef}
              adsConsentClient={portalClient.adsConsent}
              openSignal={consentOpenSignal}
            />
          ) : null}
          {!paymentFlowActive ? (
            <Suspense fallback={null}>
              <PortalTopbar
                locale={locale}
                pageTitle={activeView === "dashboard" ? uiText(locale, "账户概览", "Account overview") : activeViewCopy.label}
                mobileTitle={activeView === "dashboard" ? uiText(locale, "概览", "Dashboard") : activeViewCopy.label}
                supportActive={supportDrawerOpen}
                orderSearch={orderSearch}
                onOrderSearchChange={setOrderSearch}
                onSearchSubmit={() => navigatePortalView("orders")}
                notifications={portalNotifications}
                notificationsUnreadCount={notificationsUnreadCount}
                notificationsLoading={notificationsLoading}
                notificationsLoadError={notificationsLoadError}
                notificationsMarkError={notificationsMarkError}
                notificationsUnavailable={!notificationsClient}
                notificationsHasMore={notificationsNextCursor !== null}
                notificationsOpenSignal={notificationsOpenSignal}
                onNotificationsOpenSignalConsumed={() => setNotificationsOpenSignal(0)}
                onNotificationsOpen={() => { void refreshNotifications(); }}
                onNotificationsLoadMore={() => { void refreshNotifications(notificationsNextCursor); }}
                onNotificationSelect={selectPortalNotification}
                onNotificationMarkRead={markPortalNotificationRead}
                onNotificationsMarkAllRead={markAllPortalNotificationsRead}
                onOpenSupport={() => navigatePortalView("support")}
                onOpenProfile={() => navigatePortalView("profile")}
                onOpenReferrals={() => navigatePortalView("referrals")}
                onOpenSettings={() => navigatePortalView("settings")}
                userDisplayName={userDisplayName}
                userMenuOpen={topbarUserMenuOpen}
                onUserMenuOpenChange={setTopbarUserMenuOpen}
                onLogout={logout}
                theme={theme}
                onLocaleChange={setLocale}
                onThemeChange={setTheme}
                preferencesLabel={authCopy.preferences}
                languageLabel={authCopy.language}
                themeLabel={authCopy.theme}
              />
            </Suspense>
          ) : null}

          {activeView === "dashboard" && giftcardArrival ? (
            <div className="portal-giftcard-arrival" role="status">
              <Gift aria-hidden="true" />
              <div>
                <strong>{uiText(locale, "礼品卡已到账", "Gift card credited")}</strong>
                <p>{giftcardArrival}</p>
              </div>
              <button
                type="button"
                className="portal-giftcard-arrival__dismiss"
                aria-label={uiText(locale, "关闭到账提示", "Dismiss")}
                onClick={() => setGiftcardArrival(null)}
              >
                <X aria-hidden="true" />
              </button>
            </div>
          ) : null}
          {activeView === "dashboard" ? (
            <DashboardPanel
              key={portalSession.userRef}
              created={created}
              lifecycle={lifecycle}
              orderRows={orderRows}
              legacyPaymentOrders={paymentOrders}
              currentEntitlement={currentEntitlement}
              selectedOrder={selectedOrder}
              currentResource={walletFirstCurrentResource}
              setActiveView={setActiveView}
              trafficSummary={trafficSummary}
              locale={locale}
              walletBalance={authoritativeWalletBalance}
              walletPhase={walletModel.summary.phase}
              walletRetryable={walletModel.summary.phase === "error" || walletModel.summary.phase === "unavailable" ? walletModel.summary.retryable : false}
              onRetryWallet={walletModel.retrySummary}
              userRef={portalSession.userRef}
              onRenewCurrentPlan={requestRenewal}
              commerceClient={portalClient.commerce ?? null}
              commerceModelClient={portalClient.commerceModel ?? null}
              walletFirstCommerceClient={portalClient.walletFirstCommerce ?? null}
              rechargeClient={portalClient.recharge ?? null}
              enableCoinOrders={commerceModel === "legacy"}
              sessionRef={portalSession.sessionRef ?? null}
              sessionGeneration={sessionGeneration}
              onSessionInvalid={invalidateSession}
              onOpenMarketplace={openMarketplace}
              walletFirstAccount={commerceModel === "wallet_first_unique_v1"}
              onRevealSubscriptionLink={rereadSubscriptionLink}
              onResetSubscriptionLink={resetSubscriptionLink}
            />
          ) : null}
          {activeView === "usage" ? (
            walletFirstCurrentResource ? (
              <WalletFirstCurrentResourceStatus
                resource={walletFirstCurrentResource}
                locale={locale}
                onOpenMarketplace={openMarketplace}
              />
            ) : (
              <UsagePanel
                orderRows={orderRows}
                currentEntitlement={currentEntitlement}
                setActiveView={setActiveView}
                openMarketplace={openMarketplace}
                trafficPercent={trafficPercent}
                trafficSummary={trafficSummary}
                locale={locale}
              />
            )
          ) : null}
          {activeView === "marketplace" ? (
            <Suspense fallback={null}>
            <MarketplacePanel
              commerceClient={portalClient.commerce ?? null}
              commerceModelClient={portalClient.commerceModel ?? null}
              autoRenewRevision={renewRevision}
              locale={locale}
              onSessionInvalid={invalidateSession}
              onOpenWallet={() => setActiveView("wallet")}
              onWalletMutation={walletModel.refreshWallet}
              sessionGeneration={sessionGeneration}
              sessionRef={portalSession.sessionRef ?? null}
              theme={theme}
              walletFirstCommerceClient={portalClient.walletFirstCommerce ?? null}
            />
            </Suspense>
          ) : null}
          {activeView === "wallet" ? (
            <Suspense fallback={null}>
            <PortalWalletPanel
              locale={locale}
              model={walletModel}
              rechargeModel={rechargeModel}
              onOpenOrderActivity={() => navigatePortalView("orders")}
              onOpenSupport={() => {
                // Wallet entry carries its source context into the drawer.
                if (portalClient.cognitoMode) {
                  openSupportDrawer({ tab: "submit", category: "subscription" });
                } else {
                  navigatePortalView("support");
                }
              }}
            />
            </Suspense>
          ) : null}
          {activeView === "redeem" ? (
            <Suspense fallback={null}>
            <PortalGiftcardMall
              locale={locale}
              giftcardClient={portalClient.giftcard ?? null}
              commerceClient={portalClient.commerce ?? null}
              sessionRef={portalSession.sessionRef ?? null}
              sessionGeneration={sessionGeneration}
              initialCode={redeemCode}
              preview={redeemPreview}
              accountLabel={portalSession.displayName}
              onCodeConsumed={clearRedeemCode}
              onSessionInvalid={invalidateSession}
              onOpenWallet={() => setActiveView("wallet")}
              onOpenSupport={() => {
                // Gift-card entry carries its source context into the drawer.
                if (portalClient.cognitoMode) {
                  openSupportDrawer({ tab: "submit", category: "other" });
                } else {
                  navigatePortalView("support");
                }
              }}
              onWalletMutation={walletModel.refreshWallet}
              onCredited={setGiftcardArrival}
              onOpenOverview={() => setActiveView("dashboard")}
            />
            </Suspense>
          ) : null}
          {activeView === "referrals" ? <Suspense fallback={null}><ReferralRewardsPanel
            locale={locale}
            referralClient={portalClient.referral ?? null}
            sessionRef={portalSession.sessionRef ?? null}
            sessionGeneration={sessionGeneration}
            onSessionInvalid={invalidateSession}
            onOpenWallet={() => setActiveView("wallet")}
          /></Suspense> : null}
          {activeView === "start" || activeView === "setup" ? (
            <Suspense fallback={null}>
            {/* Guide center stays mounted (hidden) while the wizard is
                open so search state and scroll survive the round trip;
                the wizard likewise keeps its progress in memory. */}
            <div hidden={activeView !== "start"}>
            <PortalGuideCenter
              locale={locale}
              onOpenSupport={(category) => {
                if (portalClient.cognitoMode) {
                  openSupportDrawer({ tab: "submit", category });
                } else {
                  navigatePortalView("support");
                }
              }}
              onNavigate={(view) => navigatePortalView(view)}
              onStartSetup={(platform) => {
                setSetupIntent((current) => ({ seq: current.seq + 1, platform: platform ?? null }));
                navigatePortalView("setup");
              }}
            />
            </div>
            <div hidden={activeView !== "setup"}>
            {walletFirstResource ? (
              <UseGuide
                key={`${portalSession.sessionRef ?? "portal-session-none"}-${guideResetKey}`}
                actionError={actionError}
                copiedOrderRef={copiedOrderRef}
                created={created}
                locale={locale}
                pending={pending}
                selectedOrder={selectedOrder}
                hasSetupAccess={hasSetupAccess}
                walletFirstResource={walletFirstResource}
                nextWalletFirstSetupIdempotencyKey={nextWalletFirstSetupIdempotencyKey}
                clearWalletFirstSetupIdempotencyKey={clearWalletFirstSetupIdempotencyKey}
                portalClient={portalClient}
                sessionRef={portalSession.sessionRef}
                setActiveView={setActiveView}
                openMarketplace={openMarketplace}
                revealOrCreateSubscriptionLink={revealOrCreateSubscriptionLink}
                resetSubscriptionLink={resetSubscriptionLink}
                rereadSubscriptionLink={rereadSubscriptionLink}
                currentSubscriptionReadGeneration={currentSubscriptionReadGeneration}
              />
            ) : (
              <PortalSetupWizard
                key={portalSession.sessionRef ?? "portal-session-none"}
                locale={locale}
                initialPlatform={setupIntent.platform}
                intentSeq={setupIntent.seq}
                hasSetupAccess={hasSetupAccess}
                subscriptionActive={selectedOrder?.status === "active"}
                pending={pending}
                actionError={actionError}
                revealOrCreateSubscriptionLink={revealOrCreateSubscriptionLink}
                rereadSubscriptionLink={rereadSubscriptionLink}
                onBackToGuide={() => navigatePortalView("start")}
                onOpenMarketplace={openMarketplace}
                onStartUsing={() => navigatePortalView("dashboard")}
                onViewPlatformGuide={() => navigatePortalView("start")}
                onOpenSupport={() => {
                  if (portalClient.cognitoMode) {
                    openSupportDrawer({ tab: "submit", category: "client_import" });
                  } else {
                    navigatePortalView("support");
                  }
                }}
              />
            )}
            </div>
            </Suspense>
          ) : null}
          {activeView === "support" && !portalClient.cognitoMode ? (
            <SupportPanel
              category={supportCategory}
              message={supportMessage}
              pending={supportPending}
              error={supportError}
              result={supportResult}
              setCategory={setSupportCategory}
              setMessage={setSupportMessage}
              resetSupportRequest={() => {
                setSupportResult(null);
                setSupportError("");
                setSupportMessage("");
              }}
              submitSupportRequest={submitSupportRequest}
              locale={locale}
            />
          ) : null}
          {activeView === "orders" && commerceModel === "wallet_first_unique_v1" ? (
            <>
              {walletFirstCurrentResource ? (
                <WalletFirstCurrentResourceStatus
                  resource={walletFirstCurrentResource}
                  locale={locale}
                  onOpenMarketplace={openMarketplace}
                />
              ) : (
                <WalletFirstOrdersNotice
                  locale={locale}
                  onOpenMarketplace={openMarketplace}
                />
              )}
              <Suspense fallback={null}>
              <PortalWalletFirstOrdersPanel
                commerceClient={portalClient.walletFirstCommerce ?? null}
                locale={locale}
                sessionGeneration={sessionGeneration}
                sessionRef={portalSession.sessionRef ?? null}
                onSessionInvalid={invalidateSession}
              />
              </Suspense>
            </>
          ) : activeView === "orders" && paymentFlowActive ? renderLegacyPaymentFlow() : null}
          {activeView === "orders" && commerceModel !== "wallet_first_unique_v1" && !paymentFlowActive ? (
            <Suspense fallback={null}>
            <PortalOrdersPanel
              theme={theme}
              filter={orderCenterFilter}
              onFilterChange={setOrderCenterFilter}
              commerceClient={portalClient.commerce ?? null}
              rechargeClient={portalClient.recharge ?? null}
              ledger={{
                state: walletModel.ledger,
                nextCursor: walletModel.nextLedgerCursor,
                loadingMore: walletModel.loadingMoreLedger,
                loadMoreError: walletModel.loadMoreLedgerError,
                autoRefreshPaused: walletModel.ledgerAutoRefreshPaused ?? false,
                retry: walletModel.retryLedger,
                loadMore: walletModel.loadMoreLedger
              }}
              legacyPaymentOrders={paymentOrders}
              locale={locale}
              onOpenMarketplace={openMarketplace}
              onOpenSupportOrder={(order: SupportRelatedOrderSelection) => {
                if (portalClient.cognitoMode) {
                  openSupportDrawer({ tab: "submit", category: "subscription", relatedOrder: order });
                } else {
                  navigatePortalView("support");
                }
              }}
              onOpenServiceOrder={viewOrder}
              onOrderSearchChange={setOrderSearch}
              onSessionInvalid={invalidateSession}
              onContinueRechargeOrder={rechargeModel.continueOrderPayment}
              orderSearch={orderSearch}
              selectedServiceOrderRef={selectedOrderRef}
              serviceOrders={orderRows}
              sessionGeneration={sessionGeneration}
              sessionRef={portalSession.sessionRef ?? null}
            />
            </Suspense>
          ) : null}
          {activeView === "settings" ? (
            <section
              className="portal-use-card portal-v2-settings-panel"
              aria-labelledby="portal-settings-heading"
            >
              <div className="portal-section-heading">
                <Settings aria-hidden="true" />
                <div>
                  <span className="portal-card-label">{uiText(locale, "设置", "Settings")}</span>
                  <h2 id="portal-settings-heading">{uiText(locale, "显示偏好", "Display preferences")}</h2>
                  <p>{uiText(locale, "管理用户中心的界面语言和显示主题。", "Manage the User Center language and display theme.")}</p>
                </div>
              </div>
              <div
                className="portal-v2-settings-preference-grid"
                role="group"
                aria-label={authCopy.preferences}
                data-config-group="appearance"
              >
                <div className="portal-v2-settings-group-heading">
                  <h3>{uiText(locale, "外观", "Appearance")}</h3>
                  <p>{uiText(locale, "语言和主题仅影响当前用户中心的显示。", "Language and theme affect only this User Center display.")}</p>
                </div>
                <section className="portal-v2-settings-preference-card">
                  <div>
                    <strong>{uiText(locale, "界面语言", "Interface language")}</strong>
                    <small>{uiText(locale, "选择用户中心使用的语言。", "Choose the language used in the User Center.")}</small>
                  </div>
                  <PublicLocaleSwitch
                    ariaLabel={authCopy.language}
                    locale={locale}
                    onLocaleChange={setLocale}
                  />
                </section>
                <section className="portal-v2-settings-preference-card">
                  <div>
                    <strong>{uiText(locale, "显示主题", "Display theme")}</strong>
                    <small>{uiText(locale, "选择日间或夜间显示。", "Choose light or dark display.")}</small>
                  </div>
                  <PublicThemeSwitch
                    ariaLabel={authCopy.theme}
                    locale={locale}
                    theme={theme}
                    onThemeChange={setTheme}
                  />
                </section>
              </div>
            </section>
          ) : null}
          {activeView === "profile" ? (
            <Suspense fallback={null}>
            <PortalPersonalCenterPanel
              locale={locale}
              profile={{
                authModeLabel: authModeLabel(portalSession.authMode, locale),
                userRef: portalSession.userRef,
                displayName: userDisplayName,
                registeredAtLabel: formatDateTime(registrationDate, locale)
              }}
              security={{
                authenticatorBound,
                authenticatorPending,
                authenticatorError: authenticatorError || undefined,
                // LOAD-P1-04: degraded hydration — the security read failed,
                // so the panel must not present a false "not bound".
                securityUnavailable: securityDegraded,
                // Only a password sign-in proves a password is set. There
                // is no password-last-changed source, so none is shown.
                passwordSet: portalSession.authMode === "password",
                onStartAuthenticatorEnrollment: startAuthenticatorEnrollment,
                onChangePassword: portalClient.cognitoMode === true && portalClient.changePassword
                  ? (input) => portalClient.changePassword!(input)
                  : undefined
              }}
            />
            </Suspense>
          ) : null}
          <footer
            className="portal-consent-footer"
            aria-label={uiText(locale, "页脚链接", "Footer links")}
          >
            <a href="https://flinkvpn.com/" target="_blank" rel="noreferrer">
              {uiText(locale, "关于我们", "About us")}
            </a>
            <a href="https://flinkvpn.com/terms" target="_blank" rel="noreferrer">
              {uiText(locale, "服务条款", "Terms of service")}
            </a>
            <a href="https://flinkvpn.com/privacy" target="_blank" rel="noreferrer">
              {uiText(locale, "隐私政策", "Privacy policy")}
            </a>
            {portalClient.adsConsent && AdsConsentPanel ? (
              <button
                type="button"
                onClick={() => setConsentOpenSignal((signal) => signal + 1)}
              >
                {uiText(locale, "隐私与 Cookie 设置", "Privacy & cookie settings")}
              </button>
            ) : null}
          </footer>
          <PortalSupportRobotButton
            locale={locale}
            active={supportDrawerOpen}
            unreadCount={portalNotifications.filter(
              (item) => notificationTarget(item).type === "support" && !item.read).length}
            onOpen={() => navigatePortalView("support")}
          />
      </PortalAppShell>
      {shouldShowSecuritySetup ? (
        <SecuritySetupDialog
          authenticatorBound={authenticatorBound}
          authenticatorPending={authenticatorPending}
          passkeyError={passkeyError}
          passkeyExported={passkeyExported}
          passkeyPending={passkeyPending}
          onBindAuthenticator={startAuthenticatorEnrollment}
          onClose={() => setSecuritySetupRequired(false)}
          onExportPasskey={exportPasskey}
          locale={locale}
        />
      ) : null}
      {authenticatorEnrollment ? (
        <AuthenticatorEnrollmentDialog
          code={authenticatorCode}
          enrollment={authenticatorEnrollment}
          error={authenticatorError}
          pending={authenticatorPending}
          onClose={closeAuthenticatorEnrollment}
          onCodeChange={setAuthenticatorCode}
          onSubmit={confirmAuthenticatorEnrollment}
          locale={locale}
        />
      ) : null}
    </DataPackRotationProvider>
  );
}

function portalGreeting(locale: PortalAuthLocale = "zh") {
  const hour = new Date().getHours();
  const period = hour >= 5 && hour < 11
    ? uiText(locale, "上午好", "Good morning")
    : hour >= 11 && hour < 13
      ? uiText(locale, "中午好", "Good midday")
      : hour >= 13 && hour < 18
        ? uiText(locale, "下午好", "Good afternoon")
        : uiText(locale, "晚上好", "Good evening");
  return `${period}，${uiText(locale, "欢迎回到飞连VPN", "welcome back to FlinkVPN")}`;
}

function DashboardPanel({
  created,
  lifecycle,
  orderRows,
  currentEntitlement,
  selectedOrder,
  currentResource,
  setActiveView,
  trafficSummary,
  locale,
  walletBalance,
  walletPhase,
  walletRetryable,
  onRetryWallet,
  userRef,
  onRenewCurrentPlan,
  commerceClient,
  commerceModelClient,
  walletFirstCommerceClient,
  rechargeClient,
  legacyPaymentOrders,
  enableCoinOrders,
  sessionRef,
  sessionGeneration,
  onSessionInvalid,
  onOpenMarketplace,
  walletFirstAccount,
  onRevealSubscriptionLink,
  onResetSubscriptionLink
}: {
  created: CreatedSubscription | null;
  lifecycle: SubscriptionLifecycle;
  orderRows: PortalOrderRow[];
  legacyPaymentOrders: PortalPaymentOrder[];
  currentEntitlement: PortalAccountEntitlement | null;
  selectedOrder: PortalOrderRow | null;
  currentResource?: PortalCurrentResource | null;
  setActiveView: (value: PortalView) => void;
  trafficSummary: ReturnType<typeof aggregateTrafficUsage>;
  locale: PortalAuthLocale;
  walletBalance: number | null;
  walletPhase: "loading" | "ready" | "empty" | "unavailable" | "error";
  walletRetryable: boolean;
  onRetryWallet: () => void;
  userRef: string;
  onRenewCurrentPlan?: () => void;
  commerceClient?: PortalCoinCommerceClient | null;
  commerceModelClient?: PortalCommerceModelClient | null;
  walletFirstCommerceClient?: PortalWalletFirstCommerceClient | null;
  rechargeClient?: PortalRechargeClient | null;
  enableCoinOrders: boolean;
  sessionRef?: string | null;
  sessionGeneration?: number;
  onSessionInvalid: () => void;
  onOpenMarketplace?: () => void;
  walletFirstAccount: boolean;
  onRevealSubscriptionLink: () => Promise<string | null>;
  onResetSubscriptionLink: (idempotencyKey: string, requestRef: string) => Promise<string>;
}) {
  const webHome = isPortalWebPath();
  const recentActivity = usePortalDashboardRecentActivity({
    // Web home (2026-12-12) has no recent-orders layer: do not fetch it.
    commerceClient: webHome ? null : commerceClient ?? null,
    rechargeClient: webHome ? null : rechargeClient ?? null,
    enableCoinOrders,
    legacyPaymentOrders,
    serviceOrders: orderRows,
    sessionRef: sessionRef ?? null,
    sessionGeneration: sessionGeneration ?? 0,
    onSessionInvalid
  });
  const recentOrders = presentDashboardRecentOrders(recentActivity.items, locale).slice(0, 3);
  const pendingOrders = pendingOrderCount(orderRows);
  const entitlementPlanId = currentEntitlement ? planIdFromEntitlement(currentEntitlement) : null;
  const currentPlan = selectedOrder
    ? selectedPlan(selectedOrder.planId, locale)
    : entitlementPlanId
      ? selectedPlan(entitlementPlanId, locale)
      : null;
  const entitlementActive = Boolean(currentEntitlement);
  const resourceAvailable = currentResource?.state === "available" ? currentResource : null;
  const resourceReconciliation = currentResource?.state === "reconciliation_required";
  const resourcePlanLabel = resourceAvailable
    ? resourceAvailable.plan.monthlyTrafficGb > 0
      ? uiText(
        locale,
        `${resourceAvailable.plan.monthlyTrafficGb} GB ${resourceAvailable.plan.durationDays === 365 ? "年度套餐" : `${resourceAvailable.plan.durationDays} 天套餐`}`,
        `${resourceAvailable.plan.monthlyTrafficGb} GB · ${resourceAvailable.plan.durationDays} days`
      )
      : uiText(locale, "套餐已开通", "Plan active")
    : null;
  const currentPlanLabel = resourceReconciliation
    ? uiText(locale, "资源状态核对中", "Resource state is being reconciled")
    : resourceAvailable
      ? resourcePlanLabel
      : currentPlan?.label ?? resourcePlanLabel;
  const orderPlanTrafficBytes = (currentPlan?.monthlyTrafficGb ?? 0) > 0
    ? (currentPlan?.monthlyTrafficGb ?? 0) * 1024 ** 3
    : 0;
  const entitlementQuotaBytes = currentEntitlement ? entitlementTrafficBytes(currentEntitlement) : 0;
  const resourceQuotaBytes = resourceAvailable && resourceAvailable.plan.monthlyTrafficGb > 0
    ? resourceAvailable.plan.monthlyTrafficGb * 1024 ** 3
    : 0;
  const planTrafficBytes = resourceAvailable
    ? resourceQuotaBytes
    : resourceReconciliation
      ? 0
      : entitlementQuotaBytes || orderPlanTrafficBytes || trafficSummary.totalBytes;
  const hasTrafficAccess = !resourceReconciliation && (
    Boolean(resourceAvailable) || entitlementActive || selectedOrder?.status === "active"
  );
  // Wallet-first current-resource read does not expose a usage counter.
  // Never derive a remaining balance from a quota without a measured usage sample.
  const remainingTrafficBytes = resourceAvailable
    ? null
    : planTrafficBytes > 0
      ? Math.max(0, planTrafficBytes - trafficSummary.usedBytes)
      : null;
  const remainingTrafficPercent = remainingTrafficBytes !== null && planTrafficBytes > 0
    ? (remainingTrafficBytes / planTrafficBytes) * 100
    : 0;
  const trafficHeroLabel = !hasTrafficAccess
    ? "—"
    : resourceAvailable
      ? uiText(locale, "用量待同步", "Usage pending")
      : planTrafficBytes > 0 && remainingTrafficBytes !== null
        ? `${formatTrafficBytes(trafficSummary.usedBytes)} / ${formatTrafficBytes(planTrafficBytes)}`
        : uiText(locale, "未设置额度", "No quota");
  const resourceState = resourceReconciliation
    ? "pending"
    : hasTrafficAccess
      ? "active"
      : pendingOrders > 0
        ? "pending"
        : "empty";
  const resourceExpiry = resourceReconciliation
    ? uiText(locale, "状态核对中", "Being reconciled")
    : resourceAvailable
      ? formatDateTime(resourceAvailable.validUntil, locale)
      : selectedOrder
        ? expiryDisplay(created, lifecycle, locale)
        : entitlementExpiryDisplay(currentEntitlement, locale);


  // ---- Unified home loading (web) ----
  const expiryIso = resourceAvailable?.validUntil
    ?? selectedOrder?.expiresAt ?? currentEntitlement?.validUntil ?? null;
  const remainingDays = expiryIso && resourceState === "active"
    ? Math.ceil((Date.parse(expiryIso) - Date.now()) / 86_400_000)
    : null;
  const trafficUsedPercent = hasTrafficAccess && planTrafficBytes > 0 && remainingTrafficBytes !== null
    ? (trafficSummary.usedBytes / planTrafficBytes) * 100
    : null;
  const subscriptionAvailable = walletFirstAccount
    ? Boolean(resourceAvailable)
    : selectedOrder?.status === "active";
  const freshSnapshot: HomeSnapshot = {
    version: 1,
    savedAt: Date.now(),
    planLabel: currentPlanLabel,
    hasPlan: Boolean(currentPlan || resourceAvailable),
    resourceState,
    reconciliation: resourceReconciliation,
    expiryText: resourceExpiry,
    remainingDays: remainingDays !== null && Number.isFinite(remainingDays) ? remainingDays : null,
    trafficLabel: trafficHeroLabel,
    trafficUsedBytes: remainingTrafficBytes !== null ? trafficSummary.usedBytes : null,
    trafficTotalBytes: planTrafficBytes,
    trafficUsedPercent,
    hasTrafficAccess,
    walletBalance,
    subscriptionAvailable
  };
  const [cachedSnapshot] = useState<HomeSnapshot | null>(() => webHome ? readHomeSnapshot(userRef) : null);
  const [homeTimedOut, setHomeTimedOut] = useState(false);
  const [homeRetryEpoch, setHomeRetryEpoch] = useState(0);
  const homePhase = deriveHomePhase({
    hasIdentity: Boolean(userRef),
    walletPhase,
    walletRetryable,
    hasCache: Boolean(cachedSnapshot),
    timedOut: homeTimedOut
  });
  const walletSettled = walletPhase === "ready" || walletPhase === "empty"
    || (walletPhase === "unavailable" && !walletRetryable);
  // Cached snapshot is shown whole; fresh values replace it in one swap
  // only after every core read has settled. Never a new/old mix.
  const displaySnapshot = walletSettled || !cachedSnapshot ? freshSnapshot : cachedSnapshot;
  const showingCache = Boolean(cachedSnapshot) && !walletSettled;
  useEffect(() => {
    if (!webHome || homePhase !== "LOADING") return;
    const timer = window.setTimeout(() => setHomeTimedOut(true), 15_000);
    return () => window.clearTimeout(timer);
  }, [webHome, homePhase, homeRetryEpoch]);
  useEffect(() => {
    if (webHome && walletSettled) writeHomeSnapshot(userRef, freshSnapshot);
    // Snapshot identity changes per render; persist on settle transitions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webHome, walletSettled, userRef, walletBalance, currentPlanLabel, trafficHeroLabel]);
  const retryHome = () => {
    setHomeTimedOut(false);
    setHomeRetryEpoch((value) => value + 1);
    onRetryWallet();
  };

  if (webHome) {
    if (homePhase === "INITIALIZING" || homePhase === "LOADING") {
      return <DashboardHomeSkeleton locale={locale} />;
    }
    if (homePhase === "ERROR") {
      return <DashboardHomeError locale={locale} greeting={portalGreeting(locale)} onRetry={retryHome} />;
    }
    return (
      <div className="portal-home" data-home-phase="READY" data-home-source={showingCache ? "cache" : "fresh"}>
        {showingCache && (walletPhase === "error" || walletPhase === "unavailable") ? (
          <div className="portal-home-cache-notice" role="status">
            <span>{uiText(locale, "数据刷新失败，正在显示上次的结果。", "Refresh failed; showing the last result.")}</span>
            <button className="portal-home-text-action" type="button" onClick={retryHome}>
              {uiText(locale, "重试", "Retry")}
            </button>
          </div>
        ) : null}
        <DashboardOverviewCard
          locale={locale}
          greeting={portalGreeting(locale)}
          description={uiText(locale, "管理你的套餐、流量与连接，随时续费畅享安全稳定的全球连接服务。", "Manage your plan, traffic, and connection, and renew anytime for a secure, stable global connection.")}
          currentPlanLabel={displaySnapshot.planLabel}
          hasCurrentPlan={displaySnapshot.hasPlan}
          renewActionLabel={resourceAvailable
            ? uiText(locale, "选择续费套餐", "Choose a renewal plan")
            : undefined}
          resourceState={displaySnapshot.resourceState}
          resourceReconciliation={displaySnapshot.reconciliation}
          resourceExpiry={displaySnapshot.expiryText}
          remainingDays={displaySnapshot.remainingDays}
          hasTrafficAccess={displaySnapshot.hasTrafficAccess}
          planTrafficBytes={displaySnapshot.trafficTotalBytes}
          trafficUsedBytes={displaySnapshot.trafficUsedBytes}
          trafficUsedPercent={displaySnapshot.trafficUsedPercent}
          remainingTrafficBytes={remainingTrafficBytes}
          remainingTrafficPercent={remainingTrafficPercent}
          trafficHeroLabel={displaySnapshot.trafficLabel}
          walletBalance={displaySnapshot.walletBalance}
          onRenewCurrentPlan={resourceAvailable
            ? onOpenMarketplace ?? (() => setActiveView("marketplace"))
            : onRenewCurrentPlan}
          onNavigate={setActiveView}
        />
        <DashboardSubscriptionCard
          key={String(sessionGeneration ?? 0) + ":" + (sessionRef ?? "") + ":" + (selectedOrder?.requestRef ?? "")}
          locale={locale}
          userRef={selectedOrder?.request.userRef ?? null}
          requestRef={selectedOrder?.requestRef ?? null}
          initialUrl={!walletFirstAccount && selectedOrder?.status === "active"
            ? selectedOrder.subscriptionUrl ?? "" : ""}
          canReveal={!walletFirstAccount && selectedOrder?.status === "active"}
          canReset={!walletFirstAccount && selectedOrder?.status === "active"}
          walletFirstAccount={walletFirstAccount}
          onReveal={onRevealSubscriptionLink}
          onReset={onResetSubscriptionLink}
          onOpenGuide={() => setActiveView("start")}
          onOpenMarketplace={onOpenMarketplace ?? (() => setActiveView("marketplace"))}
        />
      </div>
    );
  }

  return (
    <div className="portal-v2-stack">
      <DashboardOverviewCard
        locale={locale}
        greeting={portalGreeting(locale)}
        description={uiText(locale, "管理你的套餐、流量与订单，随时续费畅享安全稳定的全球连接服务。", "Manage your plan, traffic, and orders, and renew anytime for a secure, stable global connection.")}
        currentPlanLabel={currentPlanLabel}
        // Wallet-first current resources are authoritative even without legacy entitlement rows.
        hasCurrentPlan={Boolean(currentPlan || resourceAvailable)}
        renewActionLabel={resourceAvailable
          ? uiText(locale, "选择续费套餐", "Choose a renewal plan")
          : undefined}
        resourceState={resourceState}
        resourceReconciliation={resourceReconciliation}
        resourceExpiry={resourceExpiry}
        hasTrafficAccess={hasTrafficAccess}
        planTrafficBytes={planTrafficBytes}
        remainingTrafficBytes={remainingTrafficBytes}
        remainingTrafficPercent={remainingTrafficPercent}
        trafficHeroLabel={trafficHeroLabel}
        walletBalance={walletBalance}
        onRenewCurrentPlan={resourceAvailable
          ? onOpenMarketplace ?? (() => setActiveView("marketplace"))
          : onRenewCurrentPlan}
        onNavigate={setActiveView}
      />






      <section className="portal-v2-dashboard-grid" aria-label={uiText(locale, "首页快捷服务", "Dashboard shortcuts")}>
        <div className="portal-v2-dashboard-column portal-v2-dashboard-column--primary">
            <DashboardMarketplaceCard
              commerceClient={commerceClient ?? null}
              commerceModelClient={commerceModelClient ?? null}
              walletFirstCommerceClient={walletFirstCommerceClient ?? null}
              locale={locale}
              onOpenMarketplace={onOpenMarketplace ?? (() => setActiveView("marketplace"))}
              sessionGeneration={sessionGeneration ?? 0}
              sessionRef={sessionRef ?? null}
            />

          <DashboardWalletCard
            locale={locale}
            walletBalance={walletBalance}
            onOpenWallet={() => setActiveView("wallet")}
          />
        </div>
        <div className="portal-v2-dashboard-column portal-v2-dashboard-column--secondary">
          <DashboardRecentOrders
            locale={locale}
            orders={recentOrders}
            phase={recentActivity.phase}
            retryable={recentActivity.retryable}
            onRetry={recentActivity.retry}
            onOpenOrders={() => setActiveView("orders")}
          />
          <DashboardStartCard
            locale={locale}
            onStartUsing={() => setActiveView("start")}
            recommended={false}
          />
        </div>
      </section>
    </div>
  );
}

function UsagePanel({
  orderRows,
  currentEntitlement,
  setActiveView,
  openMarketplace,
  trafficPercent,
  trafficSummary,
  locale
}: {
  orderRows: PortalOrderRow[];
  currentEntitlement: PortalAccountEntitlement | null;
  setActiveView: (value: PortalView) => void;
  openMarketplace: () => void;
  trafficPercent: number;
  trafficSummary: ReturnType<typeof aggregateTrafficUsage>;
  locale: PortalAuthLocale;
}) {
  const measuredRows = orderRows.filter((order) => order.request.usage);
  const activeRows = orderRows.filter((order) => order.status === "active");
  const chartRows = measuredRows.length > 0 ? measuredRows : activeRows;
  const entitlementPlanId = currentEntitlement ? planIdFromEntitlement(currentEntitlement) : null;
  const entitlementPlan = entitlementPlanId ? selectedPlan(entitlementPlanId, locale) : null;
  const entitlementQuotaBytes = currentEntitlement ? entitlementTrafficBytes(currentEntitlement) : 0;

  return (
    <div className="portal-v2-stack">
      <section className="portal-v2-metric-grid" aria-label={uiText(locale, "用量指标", "Usage metrics")}>
        <article className="portal-v2-metric-card">
          <span><Download aria-hidden="true" /> {uiText(locale, "下载", "Download")}</span>
          <strong>{formatTrafficBytes(trafficSummary.downloadBytes)}</strong>
          <small>{uiText(locale, "账户共享流量", "Account shared traffic")}</small>
        </article>
        <article className="portal-v2-metric-card">
          <span><Activity aria-hidden="true" /> {uiText(locale, "上传", "Upload")}</span>
          <strong>{formatTrafficBytes(trafficSummary.uploadBytes)}</strong>
          <small>{uiText(locale, "账户共享流量", "Account shared traffic")}</small>
        </article>
        <article className="portal-v2-metric-card">
          <span><BarChart3 aria-hidden="true" /> {uiText(locale, "总用量", "Total usage")}</span>
          <strong>{formatTrafficBytes(trafficSummary.usedBytes)}</strong>
          <small>{trafficSummary.totalBytes > 0 ? uiText(locale, `${Math.round(trafficPercent)}% 额度使用率`, `${Math.round(trafficPercent)}% quota used`) : uiText(locale, "不限量或未设置额度", "Unlimited or no quota set")}</small>
        </article>
        <article className="portal-v2-metric-card">
          <span><AlertTriangle aria-hidden="true" /> {uiText(locale, "状态", "Status")}</span>
          <strong>{trafficSummary.overLimitOrders > 0 ? uiText(locale, "超额", "Over limit") : trafficSummary.staleOrders > 0 ? uiText(locale, "延迟", "Delayed") : uiText(locale, "正常", "Normal")}</strong>
          <small>{trafficSummary.measuredOrders > 0 ? uiText(locale, `${trafficSummary.measuredOrders} 条用量记录已更新`, `${trafficSummary.measuredOrders} usage records updated`) : uiText(locale, "使用后显示", "Shown after use")}</small>
        </article>
      </section>

      <section className="portal-v2-dashboard-grid usage">
        <article className="portal-v2-panel portal-v2-usage-chart">
          <div className="portal-v2-panel-header">
            <div>
              <span className="portal-card-label">{uiText(locale, "账户合计", "Account total")}</span>
              <h3>{uiText(locale, "流量消耗", "Traffic usage")}</h3>
            </div>
            <span>{trafficSummary.totalChannels > 0 ? uiText(locale, `${trafficSummary.measuredChannels}/${trafficSummary.totalChannels} 条线路已更新`, `${trafficSummary.measuredChannels}/${trafficSummary.totalChannels} routes updated`) : uiText(locale, "账户共享流量", "Account shared traffic")}</span>
          </div>
          {chartRows.length > 0 ? (
            <div className="portal-v2-chart-bars" aria-label={uiText(locale, "流量用量占比", "Traffic usage share")}>
              {chartRows.slice(0, 8).map((order) => {
                const percent = order.request.usage ? Math.max(6, trafficUsagePercent(order)) : 8;
                return (
                  <div key={order.requestRef}>
                    <span style={{ height: `${percent}%` }} />
                    <small>{orderNumber(order.requestRef).slice(-5)}</small>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="portal-v2-empty">
              <LineChart aria-hidden="true" />
              <strong>{uiText(locale, "暂无可视化数据", "No chart data yet")}</strong>
              <span>{uiText(locale, "开始连接后会显示用量走势。", "Usage trends appear after you connect.")}</span>
              <button className="portal-primary-button compact" type="button" onClick={currentEntitlement ? () => setActiveView("start") : openMarketplace}>{currentEntitlement ? uiText(locale, "开始使用", "Start using") : uiText(locale, "前往商城", "Go to Marketplace")}</button>
            </div>
          )}
        </article>

        <article className="portal-v2-panel">
          <div className="portal-v2-panel-header">
            <div>
              <span className="portal-card-label">{uiText(locale, "用量记录", "Usage records")}</span>
              <h3>{uiText(locale, "用量明细", "Usage details")}</h3>
            </div>
            <button className="portal-link-button" type="button" onClick={() => setActiveView("start")}>{uiText(locale, "开始使用", "Start using")}</button>
          </div>
          {orderRows.length > 0 ? (
            <div className="portal-v2-usage-list detailed">
              {orderRows.map((order) => (
                <div key={order.requestRef}>
                  <span>
                    <strong>{selectedPlan(order.planId, locale).label}</strong>
                    <small>{orderNumber(order.requestRef)} · <NoTranslateText>{clientTargetLabel(order.clientTarget)}</NoTranslateText></small>
                  </span>
                  <div className="portal-traffic-meter" aria-hidden="true">
                    <span style={{ width: `${trafficUsagePercent(order)}%` }} />
                  </div>
                  <em>{trafficUsageLabel(order, locale)}</em>
                </div>
              ))}
            </div>
          ) : currentEntitlement ? (
            <div className="portal-v2-usage-list detailed">
              <div>
                <span>
                  <strong>{entitlementPlan ? entitlementPlan.label : uiText(locale, "当前套餐", "Current plan")}</strong>
                  <small>{uiText(locale, "账户共享流量额度", "Account shared traffic quota")}</small>
                </span>
                <div className="portal-traffic-meter" aria-hidden="true">
                  <span style={{ width: "0%" }} />
                </div>
                <em>{`0 B / ${formatTrafficBytes(entitlementQuotaBytes)}`}</em>
              </div>
            </div>
          ) : (
            <div className="portal-v2-empty">
              <ReceiptText aria-hidden="true" />
              <strong>{uiText(locale, "暂无订单", "No orders yet")}</strong>
              <span>{uiText(locale, "开始连接后再查看用量。", "Usage appears after you connect.")}</span>
            </div>
          )}
        </article>
      </section>
    </div>
  );
}

function SubscriptionManager({
  activePaymentOrder,
  actionError,
  orderClientFilter,
  orderFormOpen,
  orderRows,
  paymentOrders,
  lastPaymentOrderRef,
  orderSearch,
  orderSort,
  orderStatusFilter,
  paymentChannel,
  selectedOrderRef,
  selectedPlanId,
  pending,
  setOrderClientFilter,
  setOrderSearch,
  setOrderSort,
  setOrderStatusFilter,
  setPaymentChannel,
  setSelectedPlanId,
  closePaymentOrder,
  openPaymentOrder,
  refreshPaymentOrders,
  submitSubscription,
  openMarketplace,
  closeOrderForm,
  viewOrder,
  locale
}: {
  activePaymentOrder: PortalPaymentOrder | null;
  actionError: string;
  orderClientFilter: "all" | PortalClientId;
  orderFormOpen: boolean;
  orderRows: PortalOrderRow[];
  paymentOrders: PortalPaymentOrder[];
  lastPaymentOrderRef: string | null;
  orderSearch: string;
  orderSort: OrderSort;
  orderStatusFilter: OrderStatusFilter;
  paymentChannel: PortalPaymentChannel;
  selectedOrderRef: string | null;
  selectedPlanId: PortalPlanId;
  pending: boolean;
  setOrderClientFilter: (value: "all" | PortalClientId) => void;
  setOrderSearch: (value: string) => void;
  setOrderSort: (value: OrderSort) => void;
  setOrderStatusFilter: (value: OrderStatusFilter) => void;
  setPaymentChannel: (value: PortalPaymentChannel) => void;
  setSelectedPlanId: (value: PortalPlanId) => void;
  closePaymentOrder: () => void;
  openPaymentOrder: (order: PortalPaymentOrder) => void;
  refreshPaymentOrders: (targetOrderRef?: string) => Promise<void>;
  submitSubscription: (planIdOverride?: Exclude<PortalPlanId, "trial">, paymentChannelOverride?: PortalPaymentChannel) => Promise<boolean>;
  openMarketplace: () => void;
  closeOrderForm: () => void;
  viewOrder: (order: PortalOrderRow) => void;
  locale: PortalAuthLocale;
}) {
  const [cashierPlanId, setCashierPlanId] = useState<Exclude<PortalPlanId, "trial"> | null>(null);

  if (activePaymentOrder) {
    return (
      <PortalPaymentFlow
        actionError={actionError}
        closePaymentOrder={closePaymentOrder}
        locale={locale}
        order={activePaymentOrder}
        pending={pending}
        refreshPaymentOrders={refreshPaymentOrders}
        openMarketplace={openMarketplace}
      />
    );
  }

  const selectedOrder = orderRows.find((row) => row.requestRef === selectedOrderRef) ?? orderRows[0] ?? null;
  const purchasePlanOptions = purchasePlans.map((plan) => localizedPlan(plan, locale));
  const cashierPlan = cashierPlanId ? localizedPlan(selectedPlan(cashierPlanId, locale), locale) : null;
  const normalizedSearch = orderSearch.trim().toLowerCase();
  const visiblePaymentOrders = paymentOrders.filter((order) => {
    if (orderClientFilter !== "all") return false;
    if (!paymentOrderMatchesStatus(order, orderStatusFilter)) return false;
    return !normalizedSearch || paymentOrderSearchText(order, locale).includes(normalizedSearch);
  });
  const unifiedOrders = [
    ...visiblePaymentOrders.map((order) => ({
      key: `payment:${order.orderRef}`,
      createdAt: order.createdAt,
      expiresAt: order.paidAt ?? order.createdAt,
      kind: "payment" as const,
      payment: order
    })),
    ...orderRows.map((order) => ({
      key: `subscription:${order.requestRef}`,
      createdAt: order.createdAt,
      expiresAt: order.expiresAt,
      kind: "subscription" as const,
      subscription: order
    }))
  ].sort((left, right) => {
    if (orderSort === "oldest") return left.createdAt.localeCompare(right.createdAt);
    if (orderSort === "expires") return left.expiresAt.localeCompare(right.expiresAt);
    return right.createdAt.localeCompare(left.createdAt);
  });
  const expandedOrderKey = lastPaymentOrderRef
    ? `payment:${lastPaymentOrderRef}`
    : selectedOrder
      ? `subscription:${selectedOrder.requestRef}`
      : unifiedOrders[0]?.key;
  const openCashier = (planId: Exclude<PortalPlanId, "trial">) => {
    setSelectedPlanId(planId);
    setCashierPlanId(planId);
  };
  const closeCashier = () => {
    if (pending) return;
    setCashierPlanId(null);
  };
  const submitCashierOrder = async () => {
    if (!cashierPlanId) return;
    const submitted = await submitSubscription(cashierPlanId, paymentChannel);
    if (submitted) setCashierPlanId(null);
  };

  return (
    <div className="portal-use-stack">
      <section id="portal-order-records" className="portal-order-card" aria-label={uiText(locale, "订单记录", "Order records")}>
        <div className="portal-order-header">
          <div className="portal-section-heading">
            <ReceiptText aria-hidden="true" />
            <div>
              <span className="portal-card-label">{uiText(locale, "订单", "Orders")}</span>
              <h2>{uiText(locale, "订单记录", "Order records")}</h2>
              <p>{uiText(
                locale,
                "订单、履约和权益状态在这里分别显示；流量仅在权益生效后可用。",
                "Order, fulfillment, and entitlement states are shown separately. Traffic is available only after entitlement activation."
              )}</p>
            </div>
          </div>
        </div>

        <div className="portal-order-tabs" role="tablist" aria-label={uiText(locale, "记录状态", "Record status")}>
          {localizedOrderStatusTabs(locale).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={orderStatusFilter === tab.id}
              className={cn("portal-order-tab", orderStatusFilter === tab.id && "active")}
              onClick={() => setOrderStatusFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="portal-order-toolbar">
          <label>
            <span>{uiText(locale, "搜索订单", "Search orders")}</span>
            <div className="portal-search-field">
              <Search aria-hidden="true" />
              <input
                value={orderSearch}
                onChange={(event) => setOrderSearch(event.target.value)}
                placeholder={uiText(locale, "订单号 / 套餐 / 状态", "Order / plan / status")}
              />
            </div>
          </label>
          <label>
            <span>{uiText(locale, "客户端", "Client")}</span>
            <select
              className="notranslate"
              translate="no"
              value={orderClientFilter}
              onChange={(event) => setOrderClientFilter(event.target.value as "all" | PortalClientId)}
            >
              <option value="all">{uiText(locale, "全部客户端", "All clients")}</option>
              {clientTargets.map((target) => (
                <option key={target.id} className="notranslate" translate="no" value={target.id}>{target.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{uiText(locale, "排序", "Sort")}</span>
            <select value={orderSort} onChange={(event) => setOrderSort(event.target.value as OrderSort)}>
              <option value="newest">{uiText(locale, "最新创建", "Newest")}</option>
              <option value="oldest">{uiText(locale, "最早创建", "Oldest")}</option>
              <option value="expires">{uiText(locale, "到期时间", "Expiry")}</option>
            </select>
          </label>
          <button className="portal-primary-button compact portal-toolbar-create" type="button" onClick={openMarketplace}>
            <Plus aria-hidden="true" />
            {uiText(locale, "前往商城", "Go to Marketplace")}
          </button>
        </div>

        {unifiedOrders.length === 0 ? (
          <div className="portal-order-empty-state" role="status">
            <ReceiptText aria-hidden="true" />
            <strong>{uiText(locale, "暂无订单", "No orders yet")}</strong>
            <p>{uiText(locale, "商城订单和续费记录会在这里显示。", "Marketplace orders and renewal records appear here.")}</p>
            <button className="portal-primary-button compact" type="button" onClick={openMarketplace}>
              <Plus aria-hidden="true" />
              {uiText(locale, "前往商城", "Go to Marketplace")}
            </button>
          </div>
        ) : (
          <div className="portal-order-table-wrap">
            <table className="portal-order-table" aria-label={uiText(locale, "订单列表", "Orders")}>
              <thead>
                <tr>
                  <th>{uiText(locale, "订单号", "Order")}</th>
                  <th>{uiText(locale, "套餐", "Plan")}</th>
                  <th>{uiText(locale, "状态", "Status")}</th>
                  <th>{uiText(locale, "额度", "Quota")}</th>
                  <th>{uiText(locale, "用量", "Usage")}</th>
                  <th>{uiText(locale, "生效", "Renewal")}</th>
                  <th>{uiText(locale, "操作", "Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {unifiedOrders.map((entry) => {
                  if (entry.kind === "payment") {
                    const order = entry.payment;
                    const plan = selectedPlan(order.planId, locale);
                    return (
                      <Fragment key={entry.key}>
                        <tr className={cn("portal-order-primary-row", expandedOrderKey === entry.key && "selected")}>
                          <td data-label={uiText(locale, "订单号", "Order")}>
                            <span className="portal-order-main-text">{paymentOrderNumber(order.orderRef)}</span>
                          </td>
                          <td data-label={uiText(locale, "套餐", "Plan")}>
                            <span className="portal-order-plan-cell">
                              <strong>{plan.label}</strong>
                              <small>{paymentAmountLabel(order)}</small>
                            </span>
                          </td>
                          <td data-label={uiText(locale, "状态", "Status")}>
                            <span className={cn("portal-order-status", paymentOrderStatusClass(order.status))}>{paymentStatusLabel(order.status, locale)}</span>
                          </td>
                          <td data-label={uiText(locale, "额度", "Quota")}>{plan.billingCycle}</td>
                          <td data-label={uiText(locale, "用量", "Usage")} className="portal-order-sub-text">
                            {uiText(locale, "付款后显示", "After payment")}
                          </td>
                          <td data-label={uiText(locale, "生效", "Renewal")}>{paymentRenewalLabel(order, locale)}</td>
                          <td data-label={uiText(locale, "操作", "Actions")}>
                            <div className="portal-order-actions">
                              <button type="button" onClick={() => openPaymentOrder(order)}>
                                <ExternalLink aria-hidden="true" /> {uiText(locale, "去付款", "Pay now")}
                              </button>
                            </div>
                          </td>
                        </tr>
                        {expandedOrderKey === entry.key ? (
                          <tr className="portal-order-detail-row">
                            <td colSpan={7}>
                              <div className="portal-order-detail">
                                <div className="portal-order-detail-grid">
                                  <div>
                                    <span>{uiText(locale, "类型", "Type")}</span>
                                    <strong>{uiText(locale, "支付订单", "Payment order")}</strong>
                                  </div>
                                  <div>
                                    <span>{uiText(locale, "金额", "Amount")}</span>
                                    <strong>{paymentAmountLabel(order)}</strong>
                                  </div>
                                  <div>
                                    <span>{uiText(locale, "创建时间", "Created")}</span>
                                    <strong>{formatDateTime(order.createdAt, locale)}</strong>
                                  </div>
                                  <div>
                                    <span>{uiText(locale, "支付状态", "Payment status")}</span>
                                    <strong>{paymentStatusLabel(order.status, locale)}</strong>
                                  </div>
                                </div>
                                <p className="portal-payment-next-step">
                                  {uiText(locale, "点击“去付款”查看付款二维码；付款完成后会为账户增加可用时间和套餐额度。", "Pay now shows the payment QR code. After payment, account time and plan quota are credited.")}
                                </p>
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  }

                  const order = entry.subscription;
                  const plan = selectedPlan(order.planId, locale);
                  return (
                    <Fragment key={entry.key}>
                      <tr className={cn("portal-order-primary-row", selectedOrderRef === order.requestRef && "selected")}>
                        <td data-label={uiText(locale, "订单号", "Order")}>
                          <button className="portal-order-link" type="button" onClick={() => viewOrder(order)}>
                            {orderNumber(order.requestRef)}
                          </button>
                        </td>
                        <td data-label={uiText(locale, "套餐", "Plan")}>
                          <span className="portal-order-plan-cell">
                            <strong>{plan.label}</strong>
                            <small><NoTranslateText>{clientTargetLabel(order.clientTarget)}</NoTranslateText></small>
                          </span>
                        </td>
                        <td data-label={uiText(locale, "状态", "Status")}>
                          <span className={cn("portal-order-status", order.status)}>{orderStatusLabel(order.status, locale)}</span>
                        </td>
                        <td data-label={uiText(locale, "额度", "Quota")}>
                          <span className="portal-order-plan-cell">
                            <strong>{uiText(locale, `${order.durationDays} 天`, `${order.durationDays} days`)}</strong>
                            <small>{order.quantity}</small>
                          </span>
                        </td>
                        <td data-label={uiText(locale, "用量", "Usage")}>
                          <div className={cn("portal-order-usage compact", order.request.usage?.status === "over_limit" && "over-limit")}>
                            <span>{trafficUsageLabel(order, locale)}</span>
                            <small>{trafficUsageDetail(order, locale)}</small>
                            {order.request.usage && order.request.usage.totalBytes > 0 ? (
                              <div className="portal-traffic-meter" aria-hidden="true">
                                <span style={{ width: `${trafficUsagePercent(order)}%` }} />
                              </div>
                            ) : null}
                          </div>
                        </td>
                        <td data-label={uiText(locale, "生效", "Renewal")}>{order.status === "pending" ? uiText(locale, "待开通", "Pending") : formatDateTime(order.expiresAt, locale)}</td>
                        <td data-label={uiText(locale, "操作", "Actions")}>
                          <div className="portal-order-actions">
                            <button type="button" onClick={() => viewOrder(order)}><Eye aria-hidden="true" /> {uiText(locale, "查看", "View")}</button>
                          </div>
                        </td>
                      </tr>
                      {expandedOrderKey === entry.key ? (
                        <tr className="portal-order-detail-row">
                          <td colSpan={7}>
                            <div className="portal-order-detail">
                              <div className="portal-order-detail-grid">
                                <div>
                                  <span>{uiText(locale, "创建时间", "Created")}</span>
                                  <strong>{formatDateTime(order.createdAt, locale)}</strong>
                                </div>
                                <div>
                                  <span>{uiText(locale, "流量详情", "Traffic detail")}</span>
                                  <strong>{trafficUsageDetail(order, locale)}</strong>
                                </div>
                                <div>
                                  <span>{uiText(locale, "链路状态", "Route status")}</span>
                                  <strong>{trafficUsageStatusLabel(order, locale) ?? orderStatusLabel(order.status, locale)}</strong>
                                </div>
                                <div>
                                  <span>{uiText(locale, "更新时间", "Updated")}</span>
                                  <strong>{trafficUsageCollectedAt(order, locale) ?? formatDateTime(order.expiresAt, locale)}</strong>
                                </div>
                              </div>
                              <p className="portal-payment-next-step">
                                {uiText(locale, "订单记录只用于查看套餐、时间和状态；订阅链接和刷新操作请到订阅页完成。", "Order records are for plan, time, and status review. Use the Subscriptions page to copy or refresh the link.")}
                              </p>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {selectedOrder?.request.event?.type === "old_link_invalidated" || selectedOrder?.request.event?.type === "subscription_link_reset" ? (
          <div className="portal-event-note">
            {locale === "en"
              ? `Order ${orderNumber(selectedOrder.requestRef)} has a new subscription link. The old link was invalidated on ${formatDateTime(selectedOrder.request.event.occurredAt, locale)}.`
              : `订单 ${orderNumber(selectedOrder.requestRef)} 订阅链接已重置，旧链接已于 ${formatDateTime(selectedOrder.request.event.occurredAt, locale)} 失效。`}
          </div>
        ) : null}
      </section>
      {orderFormOpen && !cashierPlan ? (
        <ModalFrame
          closeDisabled={pending}
          closeLabel={uiText(locale, "关闭", "Close")}
          onClose={closeOrderForm}
          panelClassName="portal-purchase-modal"
          title={uiText(locale, "选择套餐", "Choose a plan")}
          titleId="portal-order-form-title"
        >
          <div id="portal-order-form" className="portal-order-form">
            <div className="portal-purchase-grid" aria-label={uiText(locale, "套餐选择", "Plan selection")}>
              {purchasePlanOptions.map((plan) => (
                <button
                  key={plan.id}
                  type="button"
                  aria-pressed={selectedPlanId === plan.id}
                  className={cn("portal-purchase-card", selectedPlanId === plan.id && "active", plan.badge && "featured")}
                  disabled={pending}
                  onClick={() => {
                    setSelectedPlanId(plan.id);
                    openCashier(plan.id as Exclude<PortalPlanId, "trial">);
                  }}
                >
                  <span className="portal-purchase-card-top">
                    <strong>{plan.label}</strong>
                    {plan.badge ? <em>{plan.badge}</em> : null}
                  </span>
                  <span className="portal-purchase-price">{plan.priceLabel}</span>
                  <small>{plan.description}</small>
                  <span className="portal-purchase-cycle">{plan.billingCycle}</span>
                  <span className={cn("portal-purchase-card-cta", selectedPlanId === plan.id && "active")}>
                    {pending && selectedPlanId === plan.id
                      ? uiText(locale, "提交中", "Submitting")
                      : locale === "zh"
                        ? `选择${plan.label}`
                        : `Choose ${plan.label}`}
                  </span>
                  <ul>
                    {plan.highlights.map((highlight) => (
                      <li key={highlight}><CheckCircle2 aria-hidden="true" /> {highlight}</li>
                    ))}
                  </ul>
                </button>
              ))}
            </div>

            {actionError ? <div className="alert alert-error">{actionError}</div> : null}
          </div>
        </ModalFrame>
      ) : null}
      {cashierPlan ? (
        <CashierSelectionDialog
          actionError={actionError}
          closeCashier={closeCashier}
          locale={locale}
          paymentChannel={paymentChannel}
          pending={pending}
          plan={cashierPlan}
          setPaymentChannel={setPaymentChannel}
          submitCashierOrder={submitCashierOrder}
        />
      ) : null}
    </div>
  );
}

function CashierSelectionDialog({
  actionError,
  closeCashier,
  locale,
  paymentChannel,
  pending,
  plan,
  setPaymentChannel,
  submitCashierOrder
}: {
  actionError: string;
  closeCashier: () => void;
  locale: PortalAuthLocale;
  paymentChannel: PortalPaymentChannel;
  pending: boolean;
  plan: PortalPlan;
  setPaymentChannel: (value: PortalPaymentChannel) => void;
  submitCashierOrder: () => Promise<void>;
}) {
  const methods = cashierPaymentChannels.map((method) => ({
    id: method.id,
    label: uiText(locale, method.labelZh, method.labelEn),
    iconSrc: portalAssetPath(method.iconAsset)
  }));
  const amountLabel = plan.priceLabel.replace(/\s+/g, " ");

  return (
    <ModalFrame
      closeDisabled={pending}
      closeLabel={uiText(locale, "关闭", "Close")}
      onClose={closeCashier}
      panelClassName="portal-cashier-modal"
      title={uiText(locale, "选择支付方式", "Choose payment method")}
      titleId="portal-cashier-title"
    >
      <div className="portal-cashier-grid">
        <section className="portal-cashier-summary" aria-label={uiText(locale, "订单摘要", "Order summary")}>
          <div className="portal-payment-summary-heading">
            <ReceiptText aria-hidden="true" />
            <h3>{uiText(locale, "订单摘要", "Order summary")}</h3>
          </div>
          <dl>
            <div>
              <dt>{uiText(locale, "支付至", "Pay to")}</dt>
              <dd>GCC WebOS</dd>
            </div>
            <div>
              <dt>{uiText(locale, "订单信息", "Order information")}</dt>
              <dd>{plan.label}</dd>
            </div>
            <div>
              <dt>{uiText(locale, "计费周期", "Billing cycle")}</dt>
              <dd>{plan.billingCycle}</dd>
            </div>
            <div className="portal-payment-summary-total">
              <dt>{uiText(locale, "支付总额", "Total payment")}</dt>
              <dd>{amountLabel}</dd>
            </div>
          </dl>
        </section>
        <section className="portal-cashier-methods" aria-label={uiText(locale, "支付方式", "Payment methods")}>
          <span className="portal-card-label">{uiText(locale, "支付方式", "Payment method")}</span>
          <h4>{uiText(locale, "选择后生成对应二维码", "Choose a method to generate its code")}</h4>
          <div className="portal-cashier-method-list">
            {methods.map((method) => (
              <button
                key={method.id}
                type="button"
                aria-label={method.label}
                aria-pressed={paymentChannel === method.id}
                className={cn("portal-cashier-method", paymentChannel === method.id && "active")}
                disabled={pending}
                onClick={() => setPaymentChannel(method.id)}
              >
                <span className="portal-wallet-logo" aria-hidden="true">
                  <img src={method.iconSrc} alt="" decoding="async" loading="lazy" />
                </span>
                <span>{method.label}</span>
                {paymentChannel === method.id ? <CheckCircle2 aria-hidden="true" /> : null}
              </button>
            ))}
          </div>
        </section>
      </div>
      {actionError ? <div className="alert alert-error">{actionError}</div> : null}
      <div className="portal-cashier-actions">
        <button className="portal-secondary-button compact" type="button" disabled={pending} onClick={closeCashier}>
          {uiText(locale, "取消", "Cancel")}
        </button>
        <button className="portal-primary-button compact" type="button" disabled={pending} onClick={() => void submitCashierOrder()}>
          {pending ? uiText(locale, "提交中", "Submitting") : uiText(locale, "继续支付", "Continue to pay")}
        </button>
      </div>
    </ModalFrame>
  );
}

function PortalPaymentFlow({
  actionError,
  closePaymentOrder,
  locale,
  order,
  pending,
  refreshPaymentOrders,
  openMarketplace
}: {
  actionError: string;
  closePaymentOrder: () => void;
  locale: PortalAuthLocale;
  order: PortalPaymentOrder;
  pending: boolean;
  refreshPaymentOrders: (targetOrderRef?: string) => Promise<void>;
  openMarketplace: () => void;
}) {
  const step = paymentFlowStep(order);
  const plan = selectedPlan(order.planId, locale);
  const title = paymentFlowTitle(step, locale);
  const amount = paymentAmountLabel(order);
  const isMobilePayment = shouldRedirectToPaymentProvider();
  const paymentMethod = paymentDisplayMethodLabel(order, locale, isMobilePayment);
  const paymentScanCopy = paymentScanInstruction(order, locale, isMobilePayment);
  const isCheckout = step === "checkout";
  const isProcessing = step === "processing";
  const isSuccess = step === "success";
  const isFailed = step === "failed";
  const paymentPageTitle = isCheckout ? uiText(locale, "支付确认", "Payment confirmation") : title;
  const subtotalLabel = amount;
  const totalAmountLabel = amount;
  const supportedPaymentMethods = cashierPaymentChannels
    .filter((method) => method.id === order.channel)
    .map((method) => ({
      id: method.id,
      label: uiText(locale, method.labelZh, method.labelEn),
      iconSrc: portalAssetPath(method.iconAsset)
    }));
  const [paymentNowMs, setPaymentNowMs] = useState(() => Date.now());
  const [paymentQrDataUrl, setPaymentQrDataUrl] = useState("");
  const paymentExpiresAt = useMemo(() => paymentCodeExpiresAt(order), [order]);
  const paymentRemainingMs = new Date(paymentExpiresAt).getTime() - paymentNowMs;
  const paymentCodeExpired = isCheckout && paymentRemainingMs <= 0;
  const paymentRemainingLabel = paymentCodeRemainingLabel(paymentRemainingMs, locale);
  const paymentEntryAvailable = hasPaymentEntry(order);
  const qrPayload = paymentQrPayload(order);
  const scanUnavailableMessage = isCheckout && !paymentCodeExpired
    ? paymentScanUnavailableMessage(order, locale)
    : "";
  const paymentExpiryNotice = isCheckout && paymentEntryAvailable ? (
    <div className={cn("portal-payment-expiry portal-payment-expiry-qr", paymentCodeExpired && "expired")}>
      {paymentCodeExpired ? (
        <span>{uiText(locale, "此支付链接已失效", "This payment link has expired")}</span>
      ) : (
        <>
          <span>{uiText(locale, "此支付链接将在", "This payment link expires in")}</span>
          <strong>
            <History aria-hidden="true" />
            {paymentRemainingLabel}
          </strong>
          <span>{uiText(locale, "后失效", "remaining")}</span>
        </>
      )}
    </div>
  ) : null;

  useEffect(() => {
    if (!isCheckout) return undefined;
    setPaymentNowMs(Date.now());
    const timer = window.setInterval(() => setPaymentNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isCheckout, order.orderRef]);

  useEffect(() => {
    let cancelled = false;
    setPaymentQrDataUrl("");
    if (!isCheckout || !qrPayload || paymentCodeExpired) return () => {
      cancelled = true;
    };
    void createPaymentQrDataUri(qrPayload).then((dataUrl) => {
      if (!cancelled) setPaymentQrDataUrl(dataUrl);
    }).catch(() => {
      if (!cancelled) setPaymentQrDataUrl("");
    });
    return () => {
      cancelled = true;
    };
  }, [isCheckout, qrPayload, order.orderRef, paymentCodeExpired]);

  return (
    <div className="portal-use-stack portal-payment-page">
      <section className={cn("portal-order-card portal-payment-flow-card portal-payment-page-shell", isCheckout && "portal-payment-flow-card-checkout")} aria-label={paymentPageTitle}>
        <div className={cn("portal-payment-compact-header", isCheckout && "checkout")}>
          <button className="portal-payment-back-button" type="button" onClick={closePaymentOrder}>
            <ArrowLeft aria-hidden="true" />
            {uiText(locale, "返回订单", "Back to Orders")}
          </button>
          {isCheckout ? (
            <span className="portal-payment-compact-spacer" aria-hidden="true" />
          ) : (
            <div className="portal-payment-compact-title">
              <span>{uiText(locale, "支付", "Payment")}</span>
              <h2>{paymentPageTitle}</h2>
            </div>
          )}
          <span className={cn("portal-payment-compact-state", paymentCodeExpired && "expired")}>
            {paymentStatusLabel(order.status, locale)}
          </span>
        </div>

        <div className="portal-payment-page-grid">
          <div className="portal-payment-main-panel">
            {isCheckout ? (
              <article className="portal-payment-scan-card" aria-label={uiText(locale, "支付二维码区域", "Payment QR area")}>
                <div className="portal-payment-scan-layout">
                  <div className="portal-payment-qr-copy">
                    <h3>{uiText(locale, "扫码支付", "Scan to pay")}</h3>
                    <span>{paymentScanCopy}</span>
                  </div>
                  <div className="portal-payment-qr-column">
                    <div className={cn("portal-payment-qr-frame", !paymentQrDataUrl && "placeholder")}>
                      {paymentQrDataUrl && !paymentCodeExpired ? (
                        <img
                          alt={uiText(locale, `${paymentMethod}二维码`, `${paymentMethod} QR code`)}
                          className="portal-payment-qr-image"
                          src={paymentQrDataUrl}
                        />
                      ) : scanUnavailableMessage ? (
                        <AlertTriangle aria-hidden="true" />
                      ) : order.urlScheme && !qrPayload && !paymentCodeExpired ? (
                        <ExternalLink aria-hidden="true" />
                      ) : (
                        <QrCode aria-hidden="true" />
                      )}
                    </div>
                    {paymentExpiryNotice}
                  </div>
                </div>
                {!paymentCodeExpired && !paymentEntryAvailable ? (
                  <div className="alert alert-error">
                    {uiText(locale, "暂时无法打开付款页面，请查看现有订单状态或前往商城。", "The payment page is not available yet. Check the existing order status or go to Marketplace.")}
                  </div>
                ) : null}
                {scanUnavailableMessage ? (
                  <div className="alert alert-error">
                    {scanUnavailableMessage}
                  </div>
                ) : null}
              </article>
            ) : (
              <div className="portal-payment-status-stack">
                <div className={cn("portal-payment-result", step)}>
                  <div className="portal-payment-result-icon" aria-hidden="true">
                    {isSuccess ? <CheckCircle2 /> : isFailed ? <AlertTriangle /> : isProcessing ? <Activity /> : <QrCode />}
                  </div>
                  <div>
                    <strong>{title}</strong>
                    <span>{paymentFlowDescription(step, locale)}</span>
                  </div>
                </div>
                <div className="portal-payment-state-panel">
                  <strong>{isSuccess ? uiText(locale, "订单已完成", "Order completed") : isFailed ? uiText(locale, "订单未完成", "Order incomplete") : uiText(locale, "正在确认交易", "Confirming transaction")}</strong>
                  <span>
                    {isSuccess
                      ? uiText(locale, "服务时间以订单详情中的生效和到期时间为准。", "Service time follows the effective and expiry dates in order details.")
                      : isFailed
                        ? uiText(locale, "请查看现有订单状态或前往商城。", "Check the existing order status or go to Marketplace.")
                        : uiText(locale, "请稍后刷新状态；如果长时间未确认，可联系支持。", "Refresh later. Contact support if confirmation takes too long.")}
                  </span>
                </div>
                <div className="portal-payment-status-actions horizontal">
                  <button className="portal-secondary-button" type="button" disabled={pending} onClick={() => void refreshPaymentOrders(order.orderRef)}>
                    <RefreshCw aria-hidden="true" />
                    {pending ? uiText(locale, "检查中", "Checking") : uiText(locale, "检查状态", "Check status")}
                  </button>
                  {isFailed ? (
                    <button className="portal-primary-button compact" type="button" onClick={openMarketplace}>
                      {uiText(locale, "前往商城", "Go to Marketplace")}
                    </button>
                  ) : null}
                  <button className="portal-secondary-button" type="button" onClick={closePaymentOrder}>
                    {uiText(locale, "返回订单", "Back to Orders")}
                  </button>
                </div>
              </div>
            )}
          </div>

          <aside className="portal-payment-side-panel" aria-label={uiText(locale, "支付详情", "Payment details")}>
            <section className="portal-payment-summary-panel">
              <div className="portal-payment-summary-heading">
                <ReceiptText aria-hidden="true" />
                <h3>{uiText(locale, "订单摘要", "Order summary")}</h3>
              </div>
              <dl>
                <div>
                  <dt>{uiText(locale, "支付至", "Pay to")}</dt>
                  <dd>GCC WebOS</dd>
                </div>
                <div>
                  <dt>{uiText(locale, "订单信息", "Order information")}</dt>
                  <dd>{plan.label}</dd>
                </div>
                <div>
                  <dt>{uiText(locale, "计费周期", "Billing cycle")}</dt>
                  <dd>{plan.billingCycle}</dd>
                </div>
                <div>
                  <dt>{uiText(locale, "交易编号", "Transaction ID")}</dt>
                  <dd>{paymentOrderNumber(order.orderRef)}</dd>
                </div>
                <div>
                  <dt>{uiText(locale, "订单金额", "Order amount")}</dt>
                  <dd>{subtotalLabel}</dd>
                </div>
                <div className="portal-payment-summary-total">
                  <dt>{uiText(locale, "支付总额", "Total payment")}</dt>
                  <dd>{totalAmountLabel}</dd>
                </div>
              </dl>
              {isCheckout ? (
                <div className="portal-payment-summary-wallets">
                  <span className="portal-payment-summary-wallets-label">
                    {uiText(locale, "支付方式", "Payment methods")}
                  </span>
                  <div className="portal-payment-wallet-list" aria-label={uiText(locale, "支持的钱包", "Supported wallets")}>
                    {supportedPaymentMethods.map((method) => (
                      <span key={method.id}>
                        <span className="portal-wallet-logo" aria-hidden="true">
                          <img src={method.iconSrc} alt="" decoding="async" loading="lazy" />
                        </span>
                        {method.label}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>
          </aside>
        </div>

        {actionError ? <div className="alert alert-error">{actionError}</div> : null}
      </section>
    </div>
  );
}

function ClashAppIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" {...props}>
      <rect x="4" y="5" width="16" height="13" rx="2.5" stroke="currentColor" strokeWidth="2" />
      <path d="M8 9h8M8 13h5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M9 20h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function HiddifyAppIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" {...props}>
      <path d="M5 12a7 7 0 1 1 14 0v4.4A2.6 2.6 0 0 1 16.4 19H7.6A2.6 2.6 0 0 1 5 16.4V12Z" stroke="currentColor" strokeWidth="2" />
      <path d="M8.6 12.8h.01M12 12.8h.01M15.4 12.8h.01" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M8 8.6c1.02-.8 2.35-1.25 4-1.25s2.98.45 4 1.25" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function UseGuide({
  actionError,
  copiedOrderRef,
  created,
  locale,
  pending,
  selectedOrder,
  hasSetupAccess,
  walletFirstResource,
  nextWalletFirstSetupIdempotencyKey,
  clearWalletFirstSetupIdempotencyKey,
  portalClient,
  sessionRef,
  setActiveView,
  openMarketplace,
  revealOrCreateSubscriptionLink,
  resetSubscriptionLink,
  rereadSubscriptionLink,
  currentSubscriptionReadGeneration,
  initialPlatform = null,
  autoStart = false
}: {
  actionError: string;
  copiedOrderRef: string | null;
  created: CreatedSubscription | null;
  locale: PortalAuthLocale;
  pending: boolean;
  selectedOrder: PortalOrderRow | null;
  hasSetupAccess: boolean;
  walletFirstResource: PortalCurrentResource | null;
  nextWalletFirstSetupIdempotencyKey: () => string;
  clearWalletFirstSetupIdempotencyKey: () => void;
  portalClient: UserPortalClient;
  sessionRef: string | undefined;
  setActiveView: (value: PortalView) => void;
  openMarketplace: () => void;
  revealOrCreateSubscriptionLink: (
    clientTarget: PortalClientId,
  ) => Promise<string | null>;
  resetSubscriptionLink: (idempotencyKey: string, requestRef: string) => Promise<string>;
  rereadSubscriptionLink: () => Promise<string | null>;
  currentSubscriptionReadGeneration: () => number;
  /** Guide-center intent: preselect a platform / skip the welcome stage. */
  initialPlatform?: "windows" | "macos" | "android" | "ios" | null;
  autoStart?: boolean;
}) {
  const desktopViewport = useDesktopScrollRegion();
  type GuidePlatformId = "ios" | "android" | "harmony" | "macos" | "windows" | "linux";
  type GuideClientId = "clash" | "clashmi" | "hiddify";
  type GuideStepAction = "download" | "copy" | "import" | "connect" | "verify";

  const [guideStarted, setGuideStarted] = useState(autoStart);
  const [guidePlatform, setGuidePlatform] = useState<GuidePlatformId | null>(initialPlatform);
  const [guideClient, setGuideClient] = useState<GuideClientId | null>(null);
  const [tutorialStepIndex, setTutorialStepIndex] = useState(0);
  const [visibleSubscriptionUrl, setVisibleSubscriptionUrl] = useState("");
  const [localLinkCopied, setLocalLinkCopied] = useState(false);
  const autoRevealKeyRef = useRef("");
  const [resetDialogKey, setResetDialogKey] = useState<string | null>(null);
  const resetScopeRef = useRef<SubscriptionResetScope | null>(null);
  const [resetRecovery] = useState(createSubscriptionResetRecovery);
  const [resetRecoveryWarning, setResetRecoveryWarning] = useState(false);
  const [resetPending, setResetPending] = useState(false);
  const [resetError, setResetError] = useState("");
  const resetInFlightRef = useRef(false);
  const [rereadPending, setRereadPending] = useState(false);
  const [rereadError, setRereadError] = useState("");

  function openResetDialog() {
    if (pending || resetInFlightRef.current || !selectedOrder?.requestRef) return;
    const scope = { userRef: selectedOrder.request.userRef, requestRef: selectedOrder.requestRef };
    const retained = resetRecovery.read(scope);
    if (!retained && typeof globalThis.crypto?.randomUUID !== "function") {
      setResetError(uiText(locale, "当前浏览器无法安全创建重置请求，请使用支持 HTTPS 的新版本浏览器。", "This browser cannot safely create a reset request. Use a current browser over HTTPS."));
      return;
    }
    setResetError("");
    setResetRecoveryWarning(retained?.persisted === false);
    resetScopeRef.current = scope;
    setResetDialogKey(retained?.key ?? globalThis.crypto.randomUUID());
  }

  function closeResetDialog() {
    if (resetInFlightRef.current) return;
    setResetDialogKey(null);
    resetScopeRef.current = null;
    setResetError("");
  }

  async function confirmSubscriptionReset() {
    if (!resetDialogKey || !resetScopeRef.current || resetInFlightRef.current) return;
    const scope = resetScopeRef.current;
    resetInFlightRef.current = true;
    setResetPending(true);
    setResetError("");
    // Persist only when the user confirms, before a possibly ambiguous write.
    setResetRecoveryWarning(!resetRecovery.save(scope, resetDialogKey));
    try {
      const link = await resetSubscriptionLink(resetDialogKey, scope.requestRef);
      resetRecovery.clear(scope, resetDialogKey);
      setVisibleSubscriptionUrl(link);
      setLocalLinkCopied(false);
      setRereadError("");
      setResetDialogKey(null);
      resetScopeRef.current = null;
      setResetRecoveryWarning(false);
    } catch (requestError) {
      setResetError(subscriptionResetErrorMessage(requestError, locale));
    } finally {
      resetInFlightRef.current = false;
      setResetPending(false);
    }
  }

  async function rereadVisibleSubscription() {
    if (pending || rereadPending) return;
    const readGeneration = currentSubscriptionReadGeneration();
    setRereadPending(true);
    setRereadError("");
    try {
      const link = await rereadSubscriptionLink();
      if (!link || readGeneration !== currentSubscriptionReadGeneration()) return;
      setVisibleSubscriptionUrl(link);
      setLocalLinkCopied(false);
    } catch {
      if (readGeneration !== currentSubscriptionReadGeneration()) return;
      setRereadError(subscriptionRereadErrorMessage(locale));
    } finally {
      setRereadPending(false);
    }
  }

  const guidePlatformOptions: Array<{ id: GuidePlatformId; title: string; detail: string; icon: ComponentType<SVGProps<SVGSVGElement>> }> = [
    {
      id: "ios",
      title: "Apple iOS",
      detail: "iPhone / iPad",
      icon: ApplePlatformIcon
    },
    {
      id: "android",
      title: "Android",
      detail: "Samsung, Xiaomi, etc.",
      icon: AndroidPlatformIcon
    },
    {
      id: "harmony",
      title: "HarmonyOS",
      detail: "Huawei",
      icon: HarmonyPlatformIcon
    },
    {
      id: "macos",
      title: "macOS",
      detail: "MacBook / iMac",
      icon: ApplePlatformIcon
    },
    {
      id: "windows",
      title: "Windows",
      detail: "PC / Laptop",
      icon: WindowsPlatformIcon
    },
    {
      id: "linux",
      title: "Linux",
      detail: "Terminal / Server",
      icon: LinuxPlatformIcon
    }
  ];
  const guideClients: Record<GuideClientId, {
    name: string;
    subtitle: string;
    dynamicSubtitle?: boolean;
    platformIds: GuidePlatformId[];
    clientTarget: PortalClientId;
    icon: ComponentType<SVGProps<SVGSVGElement>>;
    iconSrc?: string;
    href: string;
    downloadText: string;
    downloadHint?: string;
    downloadHintPlatforms?: GuidePlatformId[];
    steps: Array<{ title: string; detail: ReactNode; action: GuideStepAction }>;
  }> = {
    clash: {
      name: "Clash Verge Rev",
      subtitle: "Windows / macOS / Linux",
      dynamicSubtitle: true,
      platformIds: ["windows", "macos", "linux"],
      clientTarget: "clash",
      icon: ClashAppIcon,
      iconSrc: portalAssetPath("clients/clash-verge-rev.png"),
      href: "https://github.com/clash-verge-rev/clash-verge-rev/releases",
      downloadText: uiText(locale, "查看 Clash Verge Rev 发布版", "View Clash Verge Rev releases"),
      downloadHint: uiText(
        locale,
        "在发布页下载正式版安装包：Windows 选 .exe 安装包，macOS 选 .dmg，Linux 选 .deb 或 .AppImage。",
        "Download the stable release for your device from the releases page: Windows .exe installer, macOS .dmg, Linux .deb or .AppImage."
      ),
      steps: [
        {
          title: uiText(locale, "下载 Clash Verge Rev", "Download Clash Verge Rev"),
          detail: uiText(locale, "先安装并打开客户端。装好后回到本页，下一步会显示你的订阅链接。", "Install and open the client first. Return here after installing it, then the subscription link will be shown."),
          action: "download"
        },
        {
          title: uiText(locale, "复制你的订阅链接", "Copy your subscription link"),
          detail: uiText(locale, "点击复制链接。这个链接只放进客户端，不要发给别人。", "Click Copy link. Put it only into your client and do not share it."),
          action: "copy"
        },
        {
          title: uiText(locale, "导入订阅链接", "Import the subscription link"),
          detail: locale === "zh"
            ? <>在客户端进入 <code>订阅</code>，选择 <code>从 URL 导入</code>，粘贴刚复制的链接并点击导入。</>
            : <>In the client, open <code>Subscriptions</code>, choose <code>Import from URL</code>, paste the link, and update.</>,
          action: "import"
        },
        {
          title: uiText(locale, "选择线路并连接", "Choose a route and connect"),
          detail: locale === "zh"
            ? <>更新完成后选择一条可用线路，再打开 <code>系统代理</code> 或连接开关。</>
            : <>After updating, choose an available route and enable <code>System proxy</code> or the connection switch.</>,
          action: "connect"
        },
        {
          title: uiText(locale, "检查是否可用", "Check that it works"),
          detail: uiText(locale, "打开你要使用的网站或应用。如果能正常加载，说明配置已经生效；如果不可用，先更新订阅或换一条线路。", "Open the site or app you need. If it loads normally, setup is active. If not, update the subscription or try another route."),
          action: "verify"
        }
      ]
    },
    clashmi: {
      name: "Clash Mi",
      subtitle: "iOS / Android / HarmonyOS",
      dynamicSubtitle: true,
      platformIds: ["ios", "android", "harmony"],
      clientTarget: "clash",
      icon: ClashAppIcon,
      iconSrc: portalAssetPath("clients/clash-mi.png"),
      href: "https://clashmi.app/download",
      downloadText: uiText(locale, "打开 Clash Mi 下载页", "Open Clash Mi download"),
      downloadHint: uiText(
        locale,
        "国区 Apple ID 可能无法下载 Clash Mi，请换港区/美区等非中国大陆地区账号再试。",
        "A mainland China Apple ID may fail to download Clash Mi. Try a Hong Kong, US, or other non-mainland account."
      ),
      downloadHintPlatforms: ["ios"],
      steps: [
        {
          title: uiText(locale, "安装 Clash Mi", "Install Clash Mi"),
          detail: uiText(locale, "安装完成后回到本页继续，订阅链接会自动显示。", "Return here after installation. The subscription link will be shown automatically."),
          action: "download"
        },
        {
          title: uiText(locale, "复制你的订阅链接", "Copy your subscription link"),
          detail: uiText(locale, "点击复制链接。这个链接只放进客户端，不要发给别人。", "Click Copy link. Put it only into your client and do not share it."),
          action: "copy"
        },
        {
          title: uiText(locale, "导入订阅链接", "Import the subscription link"),
          detail: locale === "zh"
            ? <>在 Clash Mi 的配置或订阅页面选择 <code>从 URL 导入</code>，粘贴链接并确认导入。</>
            : <>In Clash Mi, open the configuration or subscription page, choose <code>Import from URL</code>, then paste and import the link.</>,
          action: "import"
        },
        {
          title: uiText(locale, "允许 VPN 并连接", "Allow VPN and connect"),
          detail: uiText(locale, "选择刚导入的配置，允许系统 VPN 权限，然后打开连接开关。", "Select the imported profile, allow the system VPN permission, then turn on the connection."),
          action: "connect"
        },
        {
          title: uiText(locale, "检查是否可用", "Check that it works"),
          detail: uiText(locale, "打开你要使用的网站或应用。如果能正常加载，说明配置已经生效；如果不可用，先更新订阅或换一条线路。", "Open the site or app you need. If it loads normally, setup is active. If not, update the subscription or try another route."),
          action: "verify"
        }
      ]
    },
    hiddify: {
      name: "Hiddify",
      subtitle: uiText(locale, "备用客户端", "Backup client"),
      platformIds: ["ios", "android", "harmony", "macos", "windows", "linux"],
      clientTarget: "clash",
      icon: HiddifyAppIcon,
      iconSrc: portalAssetPath("clients/hiddify.svg"),
      href: "https://github.com/hiddify/hiddify-app/releases",
      downloadText: uiText(locale, "查看 Hiddify 发布版", "View Hiddify releases"),
      downloadHint: uiText(
        locale,
        "只下载正式版（带 Latest 标记、非 Pre-release），按设备选安装包：Windows 选 .exe 或 .msi，macOS 选 .dmg，Android 选 .apk。",
        "Download only the stable release (marked Latest, not Pre-release) and pick the package for your device: Windows .exe or .msi, macOS .dmg, Android .apk."
      ),
      steps: [
        {
          title: uiText(locale, "安装 Hiddify", "Install Hiddify"),
          detail: uiText(locale, "如果首选客户端装不了，再选 Hiddify。请下载与你设备匹配的版本，装好后回到本页。", "Use Hiddify if the preferred client cannot be installed. Download the release that matches your device, then return here."),
          action: "download"
        },
        {
          title: uiText(locale, "复制你的订阅链接", "Copy your subscription link"),
          detail: uiText(locale, "点击复制链接。这个链接只给当前账号使用，不要发给别人。", "Click Copy link. It is only for this account, so do not share it."),
          action: "copy"
        },
        {
          title: uiText(locale, "导入订阅链接", "Import the subscription link"),
          detail: locale === "zh"
            ? <>在 Hiddify 首页点击 <code>+</code>，优先选择 <code>Add from clipboard</code>，也可以手动把链接填入 URL。</>
            : <>In Hiddify, add a profile and import by <code>Subscription link</code> or <code>URL</code>.</>,
          action: "import"
        },
        {
          title: uiText(locale, "刷新配置并连接", "Refresh and connect"),
          detail: uiText(locale, "保存后刷新配置，选择一条可用线路，然后打开连接开关。", "Save, refresh the profile, choose an available route, then turn on the connection."),
          action: "connect"
        },
        {
          title: uiText(locale, "检查是否可用", "Check that it works"),
          detail: uiText(locale, "打开你要使用的网站或应用。如果能正常加载，说明配置已经生效；如果不可用，先更新订阅或换一条线路。", "Open the site or app you need. If it loads normally, setup is active. If not, update the subscription or try another route."),
          action: "verify"
        }
      ]
    }
  };
  const currentPlatform = guidePlatformOptions.find((item) => item.id === guidePlatform) ?? null;
  const currentClientOptions = guidePlatform
    ? (Object.entries(guideClients) as Array<[GuideClientId, typeof guideClients[GuideClientId]]>)
      .filter(([, guide]) => guide.platformIds.includes(guidePlatform))
    : [];
  const selectedGuide = guideClient ? guideClients[guideClient] : null;
  const activeGuideStep = selectedGuide?.steps[tutorialStepIndex] ?? null;
  const selectedGuideClientTarget = selectedGuide?.clientTarget ?? null;
  useEffect(() => {
    if (activeGuideStep?.action !== "copy" || visibleSubscriptionUrl || !selectedOrder?.subscriptionUrl) {
      return;
    }
    setVisibleSubscriptionUrl(selectedOrder.subscriptionUrl);
    setLocalLinkCopied(false);
  }, [activeGuideStep?.action, selectedOrder?.requestRef, selectedOrder?.subscriptionUrl, visibleSubscriptionUrl]);
  useEffect(() => {
    if (
      walletFirstResource
      ||
      activeGuideStep?.action !== "copy"
      || visibleSubscriptionUrl
      || pending
      || !selectedGuideClientTarget
      || selectedOrder?.status !== "active"
    ) {
      return;
    }
    const revealKey = `${selectedGuideClientTarget}:${selectedOrder.requestRef}`;
    if (autoRevealKeyRef.current === revealKey) {
      return;
    }
    autoRevealKeyRef.current = revealKey;
    const readGeneration = currentSubscriptionReadGeneration();
    void revealOrCreateSubscriptionLink(selectedGuideClientTarget).then((link) => {
      if (!link || readGeneration !== currentSubscriptionReadGeneration()) return;
      setVisibleSubscriptionUrl(link);
      setLocalLinkCopied(false);
    });
  }, [
    activeGuideStep?.action,
    currentSubscriptionReadGeneration,
    pending,
    revealOrCreateSubscriptionLink,
    selectedGuideClientTarget,
    selectedOrder?.status,
    selectedOrder?.requestRef,
    visibleSubscriptionUrl,
    walletFirstResource
  ]);

  type ImportTutorial = {
    sourceLabel: string;
    sourceUrl: string;
    sourceHint: string;
    surface: "desktop" | "mobile" | "modal";
    screenTitle: string;
    imageSrc?: string;
    imageAlt?: string;
    sideItems: string[];
    activeSideItem: string;
    entryLabel: string;
    inputLabel: string;
    inputPlaceholder: string;
    confirmLabel: string;
    resultLabel: string;
    callouts: string[];
  };
  type ConnectGuide = {
    caption: string;
    steps: string[];
    verifySteps: string[];
  };
  const importTutorials: Record<GuideClientId, ImportTutorial> = {
    clash: {
      sourceLabel: locale === "zh" ? "Clash Verge Rev 官方订阅导入文档" : "Clash Verge Rev subscription import docs",
      sourceUrl: "https://www.clashverge.dev/guide/profile.html",
      sourceHint: locale === "zh" ? "参考订阅导入文档：从 URL 导入订阅" : "Based on the subscription import docs: import from URL",
      surface: "desktop",
      screenTitle: locale === "zh" ? "订阅 URL 导入" : "Subscription URL Import",
      imageSrc: portalAssetPath("guide/clash-subscription-import.png"),
      imageAlt: locale === "zh"
        ? "Clash Verge Rev 订阅页面导入订阅文件链接说明截图"
        : "Clash Verge Rev subscription import screenshot",
      sideItems: locale === "zh" ? ["首页", "代理", "订阅", "连接", "规则", "日志", "设置"] : ["Home", "Proxies", "Subscriptions", "Connections", "Rules", "Logs", "Settings"],
      activeSideItem: locale === "zh" ? "订阅" : "Subscriptions",
      entryLabel: locale === "zh" ? "新建 / URL" : "New / URL",
      inputLabel: locale === "zh" ? "订阅文件链接" : "Subscription file URL",
      inputPlaceholder: locale === "zh" ? "粘贴订阅链接" : "Paste subscription link",
      confirmLabel: locale === "zh" ? "导入" : "Import",
      resultLabel: locale === "zh" ? "导入成功后会出现订阅配置卡片" : "A subscription profile card appears after import",
      callouts: locale === "zh"
        ? ["打开左侧订阅", "把链接粘贴到订阅文件链接", "点击导入并等待更新完成"]
        : ["Open Subscriptions", "Paste the link into Subscription file URL", "Click Import and wait for update"]
    },
    clashmi: {
      sourceLabel: locale === "zh" ? "Clash Mi 官方下载页" : "Clash Mi official download",
      sourceUrl: "https://clashmi.app/download",
      sourceHint: locale === "zh" ? "Android：参考从 URL 导入路径" : "Android: use the import-from-URL path",
      surface: "mobile",
      screenTitle: locale === "zh" ? "从 URL 导入订阅" : "Import subscription from URL",
      sideItems: locale === "zh" ? ["首页", "配置", "订阅"] : ["Home", "Profiles", "Subscriptions"],
      activeSideItem: locale === "zh" ? "订阅" : "Subscriptions",
      entryLabel: "+",
      inputLabel: locale === "zh" ? "订阅链接" : "Subscription link",
      inputPlaceholder: locale === "zh" ? "填入订阅链接" : "Paste subscription URL",
      confirmLabel: locale === "zh" ? "Import" : "Import",
      resultLabel: locale === "zh" ? "添加成功后返回主屏幕连接" : "Return to the main screen after adding it",
      callouts: locale === "zh"
        ? ["打开 Clash Mi，进入配置或订阅页面", "选择从 URL 导入", "粘贴订阅链接并确认导入"]
        : ["Open Clash Mi and enter Profiles or Subscriptions", "Choose Import from URL", "Paste the subscription link and import"]
    },
    hiddify: {
      sourceLabel: locale === "zh" ? "Hiddify 官方 App 使用教程" : "Hiddify official app guide",
      sourceUrl: "https://hiddify.com/app/How-to-use-Hiddify-app/",
      sourceHint: locale === "zh" ? "参考 Home + Add from clipboard / Add manually 路径" : "Based on Home + Add from clipboard / Add manually",
      surface: "modal",
      screenTitle: locale === "zh" ? "添加 Profile" : "Add profile",
      sideItems: locale === "zh" ? ["Home", "Proxies", "Settings"] : ["Home", "Proxies", "Settings"],
      activeSideItem: "Home",
      entryLabel: "+",
      inputLabel: locale === "zh" ? "Add from clipboard / URL" : "Add from clipboard / URL",
      inputPlaceholder: locale === "zh" ? "从剪贴板读取，或手动粘贴 URL" : "Read from clipboard or paste URL manually",
      confirmLabel: locale === "zh" ? "Save" : "Save",
      resultLabel: locale === "zh" ? "Profile 添加后回到 Home 点击连接" : "After adding the profile, return Home and connect",
      callouts: locale === "zh"
        ? ["Home 页面点击 +", "优先选 Add from clipboard", "失败时手动填入 URL 后保存"]
        : ["Tap + on Home", "Prefer Add from clipboard", "If needed, paste URL manually and save"]
    }
  };
  const platformImportTutorials: Partial<Record<GuideClientId, Partial<Record<GuidePlatformId, Partial<ImportTutorial>>>>> = {
    clash: {
      windows: {
        sourceHint: locale === "zh" ? "Windows：参考订阅导入文档：从 URL 导入订阅" : "Windows: based on the subscription import docs: import from URL",
        callouts: locale === "zh"
          ? ["打开左侧订阅", "把链接粘贴到订阅文件链接", "点击导入并等待更新完成"]
          : ["Open Subscriptions", "Paste the link into Subscription file URL", "Click Import and wait for update"]
      },
      macos: {
        sourceHint: locale === "zh" ? "macOS：参考订阅导入文档：从 URL 导入订阅" : "macOS: based on the subscription import docs: import from URL",
        callouts: locale === "zh"
          ? ["打开左侧订阅", "把链接粘贴到订阅文件链接", "点击导入并等待更新完成"]
          : ["Open Subscriptions", "Paste the link into Subscription file URL", "Click Import and wait for update"]
      },
      linux: {
        sourceHint: locale === "zh" ? "Linux：先完成订阅导入，后续连接时再按桌面环境处理系统代理" : "Linux: import the subscription first, then handle system proxy according to your desktop environment",
        callouts: locale === "zh"
          ? ["打开左侧订阅", "粘贴订阅文件链接", "点击导入；失败时先检查网络和客户端权限"]
          : ["Open Subscriptions", "Paste the subscription file URL", "Import; if it fails, check network and client permissions"]
      }
    },
    clashmi: {
      ios: {
        sourceHint: locale === "zh" ? "iOS：打开我的配置后，通过右上角 + 添加配置链接" : "iOS: open My Profiles, then use + to add a configuration link",
        resultLabel: locale === "zh" ? "添加完成后返回首页，下一步允许 iOS VPN 配置" : "After importing, return Home and allow the iOS VPN configuration next",
        callouts: locale === "zh"
          ? ["打开 Clash Mi 的我的配置", "点击右上角 + 并选择添加配置链接", "粘贴订阅链接后确认添加"]
          : ["Open My Profiles in Clash Mi", "Tap + and choose Add configuration link", "Paste the subscription link and confirm"]
      },
      android: {
        sourceHint: locale === "zh" ? "Android：参考 Clash Mi 从 URL 导入路径" : "Android: use Clash Mi import from URL",
        resultLabel: locale === "zh" ? "导入完成后返回首页，下一步允许 VPN 连接请求" : "After importing, return Home and allow the VPN connection request next",
        callouts: locale === "zh"
          ? ["打开 Clash Mi，进入配置或订阅页面", "选择从 URL 导入", "粘贴订阅链接并确认导入"]
          : ["Open Clash Mi and enter Profiles or Subscriptions", "Choose Import from URL", "Paste the subscription link and import"]
      },
      harmony: {
        sourceHint: locale === "zh" ? "HarmonyOS：按 Android 兼容流程从 URL 导入 Clash Mi 订阅" : "HarmonyOS: use the Android-compatible Clash Mi import-from-URL flow",
        resultLabel: locale === "zh" ? "导入完成后返回首页，下一步允许 VPN/网络权限" : "After importing, return Home and allow VPN/network permissions next",
        callouts: locale === "zh"
          ? ["打开 Clash Mi，进入配置或订阅页面", "选择从 URL 导入", "粘贴订阅链接并允许系统权限提示"]
          : ["Open Clash Mi and enter Profiles or Subscriptions", "Choose Import from URL", "Paste the link and allow system prompts"]
      }
    },
    hiddify: {
      ios: {
        sourceHint: locale === "zh" ? "iOS / iPadOS：参考 Home + Add from clipboard 路径" : "iOS / iPadOS: based on Home + Add from clipboard",
        resultLabel: locale === "zh" ? "添加 Profile 后，下一步允许 VPN 配置并连接" : "After adding the profile, allow VPN configuration and connect next",
        callouts: locale === "zh"
          ? ["Home 页面点击 +", "优先选 Add from clipboard", "失败时用 Add manually 填 URL"]
          : ["Tap + on Home", "Prefer Add from clipboard", "Use Add manually with URL if needed"]
      },
      android: {
        sourceHint: locale === "zh" ? "Android：参考 Home + Add from clipboard / Add manually 路径" : "Android: based on Home + Add from clipboard / Add manually",
        resultLabel: locale === "zh" ? "添加 Profile 后，下一步允许 VPN 连接请求" : "After adding the profile, allow the VPN connection request next",
        callouts: locale === "zh"
          ? ["Home 页面点击 +", "优先选 Add from clipboard", "失败时用 Add manually 填 URL"]
          : ["Tap + on Home", "Prefer Add from clipboard", "Use Add manually with URL if needed"]
      },
      harmony: {
        sourceHint: locale === "zh" ? "HarmonyOS：按 Android 兼容流程添加 Hiddify Profile" : "HarmonyOS: add the Hiddify profile through the Android-compatible flow",
        resultLabel: locale === "zh" ? "添加 Profile 后，下一步允许 VPN/网络权限" : "After adding the profile, allow VPN/network permissions next",
        callouts: locale === "zh"
          ? ["Home 页面点击 +", "优先选 Add from clipboard", "失败时用 Add manually 填 URL"]
          : ["Tap + on Home", "Prefer Add from clipboard", "Use Add manually with URL if needed"]
      },
      windows: {
        sourceHint: locale === "zh" ? "Windows：参考 Home + Add from clipboard / Add manually 路径" : "Windows: based on Home + Add from clipboard / Add manually",
        resultLabel: locale === "zh" ? "Profile 添加后回到 Home，下一步开启连接" : "After adding the profile, return Home and connect next",
        callouts: locale === "zh"
          ? ["Home 页面点击 +", "优先选 Add from clipboard", "失败时用 Add manually 填 URL 后保存"]
          : ["Click + on Home", "Prefer Add from clipboard", "Use Add manually with URL and save if needed"]
      },
      macos: {
        sourceHint: locale === "zh" ? "macOS：参考 Home + Add from clipboard / Add manually 路径" : "macOS: based on Home + Add from clipboard / Add manually",
        resultLabel: locale === "zh" ? "Profile 添加后回到 Home，下一步开启连接并允许系统权限" : "After adding the profile, return Home, connect, and allow system permissions next",
        callouts: locale === "zh"
          ? ["Home 页面点击 +", "优先选 Add from clipboard", "失败时用 Add manually 填 URL 后保存"]
          : ["Click + on Home", "Prefer Add from clipboard", "Use Add manually with URL and save if needed"]
      },
      linux: {
        sourceHint: locale === "zh" ? "Linux：参考 Home + Add from clipboard / Add manually 路径" : "Linux: based on Home + Add from clipboard / Add manually",
        resultLabel: locale === "zh" ? "Profile 添加后回到 Home，下一步按桌面环境开启连接" : "After adding the profile, return Home and connect according to your desktop environment next",
        callouts: locale === "zh"
          ? ["Home 页面点击 +", "优先选 Add from clipboard", "失败时用 Add manually 填 URL 后保存"]
          : ["Click + on Home", "Prefer Add from clipboard", "Use Add manually with URL and save if needed"]
      }
    }
  };
  const connectGuides: Partial<Record<GuideClientId, Partial<Record<GuidePlatformId, ConnectGuide>>>> = {
    clash: {
      windows: {
        caption: locale === "zh" ? "按图操作：进入设置，打开系统代理开关；如果仍不可用，再返回代理页更换线路。" : "Follow the screenshot: open Settings and enable System Proxy. If it still does not work, return to Proxies and switch routes.",
        steps: locale === "zh" ? ["进入代理选择线路", "打开设置里的系统代理", "回到首页确认流量变化"] : ["Choose a route in Proxies", "Enable System Proxy in Settings", "Return Home and check traffic"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "系统代理已开启", "不可用时更新订阅或换线路"] : ["Target site loads", "System Proxy is enabled", "If unavailable, update subscription or switch route"]
      },
      macos: {
        caption: locale === "zh" ? "按图操作：进入设置，打开系统代理；如 macOS 弹出网络权限，请允许。" : "Follow the screenshot: open Settings and enable System Proxy. Allow macOS network permissions if prompted.",
        steps: locale === "zh" ? ["进入代理选择线路", "开启系统代理并允许 macOS 权限", "回到首页确认连接"] : ["Choose a route in Proxies", "Enable System Proxy and allow macOS permissions", "Return Home and confirm connection"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "客户端显示系统代理已开启", "不可用时更新订阅或换线路"] : ["Target site loads", "Client shows System Proxy enabled", "If unavailable, update subscription or switch route"]
      },
      linux: {
        caption: locale === "zh" ? "按图操作：先开启系统代理；如果桌面环境未接管代理，再检查系统网络代理或 TUN 设置。" : "Follow the screenshot: enable System Proxy first. If the desktop environment does not pick it up, check system proxy or TUN settings.",
        steps: locale === "zh" ? ["进入代理选择线路", "开启系统代理或 TUN", "检查桌面网络代理是否生效"] : ["Choose a route in Proxies", "Enable System Proxy or TUN", "Check whether desktop network proxy is active"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "客户端显示已连接", "不可用时检查系统代理/TUN 或换线路"] : ["Target site loads", "Client shows connected", "If unavailable, check system proxy/TUN or switch route"]
      }
    },
    clashmi: {
      ios: {
        caption: locale === "zh" ? "iOS 首次连接会请求添加 VPN 配置，允许后再等待连接完成。" : "iOS requests permission to add a VPN configuration on first connection; allow it and wait for connection.",
        steps: locale === "zh" ? ["返回 Clash Mi 首页", "点击连接并允许 VPN 配置", "状态变为已连接"] : ["Return to Clash Mi Home", "Tap connect and allow the VPN configuration", "Status changes to connected"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "状态栏显示 VPN 图标", "不可用时更新订阅或换线路"] : ["Target site loads", "The VPN icon appears in the status bar", "If unavailable, update the subscription or switch routes"]
      },
      android: {
        caption: locale === "zh" ? "Android 首次连接会弹出 VPN 连接请求，允许后再等待连接完成。" : "Android prompts for a VPN connection request on first connect; allow it and wait for connection.",
        steps: locale === "zh" ? ["返回 Clash Mi 首页", "点击连接并允许 VPN 请求", "状态变为已连接"] : ["Return to Clash Mi Home", "Tap connect and allow VPN request", "Status changes to connected"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "系统显示 VPN 正在运行", "不可用时更新订阅或换线路"] : ["Target site loads", "System shows VPN is running", "If unavailable, update subscription or switch route"]
      },
      harmony: {
        caption: locale === "zh" ? "HarmonyOS 按 Android 兼容流程处理，首次连接时允许 VPN/网络权限。" : "HarmonyOS follows the Android-compatible flow; allow VPN/network permissions on first connect.",
        steps: locale === "zh" ? ["返回 Clash Mi 首页", "点击连接并允许系统权限", "状态变为已连接"] : ["Return to Clash Mi Home", "Tap connect and allow system permissions", "Status changes to connected"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "系统显示 VPN/网络代理运行", "不可用时更新订阅或换线路"] : ["Target site loads", "System shows VPN/network proxy running", "If unavailable, update subscription or switch route"]
      }
    },
    hiddify: {
      ios: {
        caption: locale === "zh" ? "iOS 首次连接 Hiddify 时允许 VPN 配置。" : "Allow VPN configuration the first time Hiddify connects on iOS.",
        steps: locale === "zh" ? ["返回 Home 选择 Profile", "点击连接并允许 VPN 配置", "状态变为 Connected"] : ["Return Home and choose the profile", "Tap connect and allow VPN configuration", "Status changes to Connected"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "状态栏出现 VPN 图标", "不可用时更新 Profile 或换线路"] : ["Target site loads", "VPN icon appears in the status bar", "If unavailable, update profile or switch route"]
      },
      android: {
        caption: locale === "zh" ? "Android 首次连接 Hiddify 时允许 VPN 连接请求。" : "Allow the VPN connection request the first time Hiddify connects on Android.",
        steps: locale === "zh" ? ["返回 Home 选择 Profile", "点击连接并允许 VPN 请求", "状态变为 Connected"] : ["Return Home and choose the profile", "Tap connect and allow VPN request", "Status changes to Connected"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "系统显示 VPN 正在运行", "不可用时更新 Profile 或换线路"] : ["Target site loads", "System shows VPN is running", "If unavailable, update profile or switch route"]
      },
      harmony: {
        caption: locale === "zh" ? "HarmonyOS 按 Android 兼容流程处理，首次连接时允许 VPN/网络权限。" : "HarmonyOS follows the Android-compatible flow; allow VPN/network permissions on first connect.",
        steps: locale === "zh" ? ["返回 Home 选择 Profile", "点击连接并允许系统权限", "状态变为 Connected"] : ["Return Home and choose the profile", "Tap connect and allow system permissions", "Status changes to Connected"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "系统显示 VPN/网络代理运行", "不可用时更新 Profile 或换线路"] : ["Target site loads", "System shows VPN/network proxy running", "If unavailable, update profile or switch route"]
      },
      windows: {
        caption: locale === "zh" ? "桌面端连接后如浏览器未生效，检查 Hiddify 的系统代理或 TUN 设置。" : "On desktop, if the browser does not use the connection, check Hiddify system proxy or TUN settings.",
        steps: locale === "zh" ? ["返回 Home 选择 Profile", "点击连接", "必要时开启系统代理或 TUN"] : ["Return Home and choose the profile", "Click connect", "Enable system proxy or TUN if needed"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "Hiddify 显示 Connected", "不可用时检查系统代理/TUN 或换线路"] : ["Target site loads", "Hiddify shows Connected", "If unavailable, check system proxy/TUN or switch route"]
      },
      macos: {
        caption: locale === "zh" ? "macOS 桌面端连接后如浏览器未生效，允许系统网络权限并检查系统代理或 TUN。" : "On macOS, if the browser does not use the connection, allow network permissions and check system proxy or TUN.",
        steps: locale === "zh" ? ["返回 Home 选择 Profile", "点击连接并允许系统权限", "必要时开启系统代理或 TUN"] : ["Return Home and choose the profile", "Click connect and allow system permissions", "Enable system proxy or TUN if needed"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "Hiddify 显示 Connected", "不可用时检查系统代理/TUN 或换线路"] : ["Target site loads", "Hiddify shows Connected", "If unavailable, check system proxy/TUN or switch route"]
      },
      linux: {
        caption: locale === "zh" ? "Linux 桌面环境差异较大，连接后重点检查系统代理或 TUN 是否真正接管。" : "Linux desktop environments vary; after connecting, check whether system proxy or TUN actually takes over.",
        steps: locale === "zh" ? ["返回 Home 选择 Profile", "点击连接", "检查系统代理或 TUN 是否生效"] : ["Return Home and choose the profile", "Click connect", "Check whether system proxy or TUN is active"],
        verifySteps: locale === "zh" ? ["浏览器能打开目标网站", "Hiddify 显示 Connected", "不可用时检查系统代理/TUN 或换线路"] : ["Target site loads", "Hiddify shows Connected", "If unavailable, check system proxy/TUN or switch route"]
      }
    }
  };
  const importOverride = guideClient && guidePlatform
    ? platformImportTutorials[guideClient]?.[guidePlatform]
    : undefined;
  const activeImportTutorial = guideClient
    ? { ...importTutorials[guideClient], ...importOverride }
    : null;
  const connectGuide = guideClient && guidePlatform
    ? connectGuides[guideClient]?.[guidePlatform]
    : undefined;
  const connectGuideSteps = connectGuide?.steps ?? (locale === "zh"
    ? ["选择线路", "开启连接", "返回首页查看用量"]
    : ["Choose a route", "Connect", "Check usage later"]);
  const verifyGuideSteps = connectGuide?.verifySteps ?? (locale === "zh"
    ? ["目标网站可打开", "客户端显示已连接", "不可用时更新订阅或换线路"]
    : ["Target site loads", "Client shows connected", "If unavailable, update subscription or switch route"]);
  const selectPlatform = (platformId: GuidePlatformId) => {
    setGuidePlatform(platformId);
    setGuideClient(null);
    setTutorialStepIndex(0);
    setVisibleSubscriptionUrl("");
    setLocalLinkCopied(false);
  };
  const selectClient = (clientId: GuideClientId) => {
    setGuideClient(clientId);
    setTutorialStepIndex(0);
    setVisibleSubscriptionUrl("");
    setLocalLinkCopied(false);
  };
  const startSetup = () => {
    if (walletFirstResource) return;
    if (!hasSetupAccess) {
      openMarketplace();
      return;
    }
    setGuideStarted(true);
  };
  const goNextInGuide = () => {
    if (!selectedGuide) return;
    if (tutorialStepIndex < selectedGuide.steps.length - 1) {
      setTutorialStepIndex(tutorialStepIndex + 1);
    }
  };
  const goPrevInGuide = () => {
    if (!selectedGuide) return;
    if (tutorialStepIndex > 0) {
      setTutorialStepIndex(tutorialStepIndex - 1);
      return;
    }
    setGuideClient(null);
    setTutorialStepIndex(0);
  };
  const guideStepIcon = (action: GuideStepAction): LucideIcon => {
    switch (action) {
      case "download":
        return Download;
      case "copy":
        return Copy;
      case "import":
        return AppWindow;
      case "connect":
        return Wifi;
      case "verify":
        return CheckCircle2;
      default:
        return CheckCircle2;
    }
  };
  const ActiveGuideStepIcon = activeGuideStep ? guideStepIcon(activeGuideStep.action) : CheckCircle2;
  const SelectedGuideClientIcon = selectedGuide?.icon ?? AppWindow;
  // Display-only truncation: the full link stays in state and is what the
  // copy button copies. Never render the full token in the page.
  const displaySubscriptionUrl = useMemo(() => {
    const url = visibleSubscriptionUrl.trim();
    if (!url) return "";
    if (url.length <= 44) return url;
    return `${url.slice(0, 36)}…${url.slice(-6)}`;
  }, [visibleSubscriptionUrl]);
  const needsPlanDesktop = desktopViewport && !hasSetupAccess;

  if (walletFirstResource) {
    return (
      <>
        <WalletFirstCurrentResourceStatus
          resource={walletFirstResource}
          locale={locale}
          onOpenMarketplace={openMarketplace}
        />
        <WalletFirstSetupDeliveryPanel
          clearIdempotencyKey={clearWalletFirstSetupIdempotencyKey}
          locale={locale}
          nextIdempotencyKey={nextWalletFirstSetupIdempotencyKey}
          portalClient={portalClient}
          resource={walletFirstResource}
          sessionRef={sessionRef}
        />
      </>
    );
  }

  return (
    <section
      aria-label={uiText(locale, "配置向导", "Setup wizard")}
      className="portal-use-card portal-start-guide"
      data-access={needsPlanDesktop ? "needs-plan" : undefined}
    >
      {!guideStarted ? (
        <div className="portal-start-flow-panel portal-start-stage portal-start-welcome-stage">
          <span className="portal-start-kicker">
            {needsPlanDesktop
              ? uiText(locale, "开始前", "Before you start")
               : uiText(locale, "配置向导", "Setup wizard")}
          </span>
          <h2>
            {needsPlanDesktop
              ? uiText(locale, "先选择适合你的套餐", "Choose a plan first")
              : uiText(locale, "欢迎使用", "Welcome")}
          </h2>
          <p>
            {needsPlanDesktop
              ? uiText(locale, "使用 Coins 购买并完成交付后，再选择设备和客户端开始连接。", "Purchase with Coins and wait for delivery, then choose a device and client to connect.")
              : uiText(locale, "只需几分钟，我们将一步步指引您完成配置。", "It only takes a few minutes. We will guide you through setup step by step.")}
          </p>
          <button className="portal-start-config-button" type="button" onClick={startSetup}>
            {needsPlanDesktop
              ? uiText(locale, "前往商城", "Go to Marketplace")
              : uiText(locale, "开始配置", "Start setup")}
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      ) : !guidePlatform ? (
        <div className="portal-start-flow-panel portal-start-stage portal-start-device-stage">
          <div className="portal-start-device-heading">
            <span className="portal-start-kicker">{uiText(locale, "第 1 步", "Step 1")}</span>
            <h2>{uiText(locale, "你要在哪台设备上使用？", "Which device will you use?")}</h2>
            <p>{uiText(locale, "选你手上的设备，下一步只显示适合它的客户端。", "Choose the device in front of you. Next we only show clients that fit it.")}</p>
          </div>
          <div className="portal-start-option-list portal-start-platform-options">
            {guidePlatformOptions.map((item) => {
              const Icon = item.icon;
              return (
                <button key={item.id} type="button" className="portal-start-option portal-start-platform-option" onClick={() => selectPlatform(item.id)}>
                  <Icon className="portal-start-platform-icon" aria-hidden="true" />
                  <span className="portal-start-option-copy">
                    <strong><NoTranslateText>{item.title}</NoTranslateText></strong>
                    <span><NoTranslateText>{item.detail}</NoTranslateText></span>
                  </span>
                  <ChevronRight aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      ) : !selectedGuide ? (
        <div className="portal-start-flow-panel portal-start-stage portal-start-client-stage">
          <button
            className="portal-link-button portal-start-back-button"
            type="button"
            onClick={() => {
              setGuidePlatform(null);
              setTutorialStepIndex(0);
              setVisibleSubscriptionUrl("");
              setLocalLinkCopied(false);
            }}
          >
            <ArrowLeft aria-hidden="true" />
            {uiText(locale, "返回选择设备", "Back to device choice")}
          </button>
          <div className="portal-start-device-heading">
            <span className="portal-start-kicker">{uiText(locale, "第 2 步", "Step 2")}</span>
            <h2>{uiText(locale, "选择一个客户端", "Choose one client")}</h2>
            <p>
              {currentPlatform
                ? uiText(locale, `${currentPlatform.title} 推荐如下。新手优先选默认客户端，装好后回到这里继续。`, `Recommended for ${currentPlatform.title}. New users should choose the default client, install it, then return here.`)
                : uiText(locale, "选择后进入对应导入说明。", "Choose a client to continue.")}
            </p>
          </div>
          <div className="portal-start-option-list portal-start-client-options">
            {currentClientOptions.map(([id, item]) => {
              const Icon = item.icon;
              return (
                <button key={id} type="button" className="portal-start-option portal-start-platform-option portal-start-client-option" onClick={() => selectClient(id)}>
                  {item.iconSrc ? (
                    <img src={item.iconSrc} alt="" aria-hidden="true" className="portal-start-client-brand-icon" />
                  ) : (
                    <Icon className="portal-start-platform-icon" aria-hidden="true" />
                  )}
                  <span className="portal-start-option-copy">
                    <strong><NoTranslateText>{item.name}</NoTranslateText></strong>
                    <span>{item.dynamicSubtitle && currentPlatform ? currentPlatform.title : item.subtitle}</span>
                  </span>
                  <ChevronRight aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="portal-start-flow-panel portal-start-tutorial portal-start-stage">
          {activeGuideStep ? (
            <article className={cn("portal-start-choice-card portal-start-device-option portal-start-step-focus portal-start-step-option", `portal-start-step-option-${activeGuideStep.action}`)}>
              <span className="portal-start-step-badge">
                {`STEP ${tutorialStepIndex + 1} / ${selectedGuide.steps.length}`}
              </span>
              <ActiveGuideStepIcon aria-hidden="true" />
              <strong>{activeGuideStep.title}</strong>
              <span className="portal-start-step-client">
                <NoTranslateText>{selectedGuide.name}</NoTranslateText>
                {" · "}
                {currentPlatform ? <NoTranslateText>{currentPlatform.title}</NoTranslateText> : selectedGuide.subtitle}
              </span>
              <span className="portal-start-step-detail">{activeGuideStep.detail}</span>
              {activeGuideStep.action === "download" ? (
                <>
                  <a
                    className="portal-primary-button compact portal-v2-download-link"
                    href={selectedGuide.href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={selectedGuide.downloadText}
                  >
                    <Download aria-hidden="true" />
                    {selectedGuide.downloadText}
                    <ExternalLink aria-hidden="true" />
                  </a>
                  {selectedGuide.downloadHint
                    && (!selectedGuide.downloadHintPlatforms
                      || (guidePlatform && selectedGuide.downloadHintPlatforms.includes(guidePlatform))) ? (
                    <p className="portal-start-download-hint">{selectedGuide.downloadHint}</p>
                  ) : null}
                </>
              ) : null}
              {activeGuideStep.action === "copy" ? (
                <div className="portal-start-link-panel">
                  <label className="portal-start-link-field">
                    <span>{uiText(locale, "订阅链接", "Subscription link")}</span>
                    <textarea
                      readOnly
                      rows={3}
                      value={displaySubscriptionUrl}
                      aria-label={uiText(locale, "订阅链接", "Subscription link")}
                      placeholder={uiText(locale, "链接会在这里显示。", "The link will appear here.")}
                    />
                  </label>
                  <div className="portal-start-copy-row">
                    {!visibleSubscriptionUrl ? (
                      <button
                        className="portal-secondary-button compact"
                        type="button"
                        disabled={pending}
                        onClick={async () => {
                          const readGeneration = currentSubscriptionReadGeneration();
                          const link = await revealOrCreateSubscriptionLink(selectedGuide.clientTarget);
                          if (link && readGeneration === currentSubscriptionReadGeneration()) {
                            setVisibleSubscriptionUrl(link);
                            setLocalLinkCopied(false);
                          }
                        }}
                      >
                        <RefreshCw aria-hidden="true" />
                        {uiText(locale, "生成订阅链接", "Generate link")}
                      </button>
                    ) : (
                      <button
                        className="portal-secondary-button compact"
                        type="button"
                        disabled={pending || rereadPending}
                        aria-busy={rereadPending}
                        onClick={() => void rereadVisibleSubscription()}
                      >
                        {uiText(locale, "重新获取", "Read again")}
                      </button>
                    )}
                    <button
                      className="portal-primary-button compact"
                      type="button"
                      disabled={pending || !visibleSubscriptionUrl}
                      onClick={async () => {
                        await copyText(visibleSubscriptionUrl);
                        setLocalLinkCopied(true);
                        window.setTimeout(() => setLocalLinkCopied(false), 1800);
                      }}
                    >
                      <Copy aria-hidden="true" />
                      {localLinkCopied || (selectedOrder && copiedOrderRef === selectedOrder.requestRef)
                        ? uiText(locale, "已复制", "Copied")
                        : uiText(locale, "复制链接", "Copy link")}
                    </button>
                  </div>
                  {visibleSubscriptionUrl ? (
                    <div className="portal-start-reset-row">
                      <button
                        className="portal-link-button danger"
                        type="button"
                        disabled={pending}
                        onClick={openResetDialog}
                      >
                        {uiText(locale, "重置订阅", "Reset subscription")}
                      </button>
                    </div>
                  ) : null}
                  {visibleSubscriptionUrl ? (
                    <p className="portal-start-link-help">
                      {uiText(locale, "上方只显示链接的一部分；请用复制按钮复制完整链接，不要把链接发给别人。", "Only part of the link is shown above. Use the copy button for the full link and do not share it.")}
                    </p>
                  ) : null}
                  {!hasSetupAccess && !visibleSubscriptionUrl ? (
                    <button className="portal-link-button" type="button" onClick={openMarketplace}>
                      {uiText(locale, "需要流量权益？前往商城", "Need traffic entitlement? Go to Marketplace")}
                    </button>
                  ) : null}
                  {actionError ? <div className="alert alert-error">{actionError}</div> : null}
                  {resetError && !resetDialogKey ? <div className="alert alert-error" role="alert">{resetError}</div> : null}
                  {rereadError ? <div className="alert alert-error" role="alert">{rereadError}</div> : null}
                </div>
              ) : null}
              {activeGuideStep.action === "import" ? (
                activeImportTutorial ? (
                  <div className="portal-start-visual-guide-card portal-start-import-tutorial-card" aria-label={uiText(locale, "导入订阅链接图形说明", "Subscription import visual guide")}>
                    <div className="portal-start-import-reference">
                      <span>{activeImportTutorial.sourceHint}</span>
                      <a href={activeImportTutorial.sourceUrl} target="_blank" rel="noreferrer">
                        {uiText(locale, "参考来源：", "Source: ")}
                        <NoTranslateText>{activeImportTutorial.sourceLabel}</NoTranslateText>
                        <ExternalLink aria-hidden="true" />
                      </a>
                    </div>
                    {activeImportTutorial.imageSrc ? (
                      <figure className="portal-start-guide-screenshot-frame">
                        <img
                          src={activeImportTutorial.imageSrc}
                          alt={activeImportTutorial.imageAlt}
                          loading="lazy"
                        />
                        <figcaption>
                          <strong><NoTranslateText>{activeImportTutorial.screenTitle}</NoTranslateText></strong>
                          <span>{uiText(locale, "按图操作：先进入左侧订阅，再把复制的订阅链接粘贴到订阅文件链接输入框。", "Follow the screenshot: open Subscriptions, then paste the copied link into the subscription URL field.")}</span>
                        </figcaption>
                      </figure>
                    ) : (
                    <div className={cn("portal-start-import-window", `portal-start-import-window-${activeImportTutorial.surface}`)}>
                      <div className="portal-start-import-titlebar">
                        <span className="portal-start-window-dots" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                        {selectedGuide.iconSrc ? (
                          <img src={selectedGuide.iconSrc} alt="" aria-hidden="true" />
                        ) : (
                          <SelectedGuideClientIcon aria-hidden="true" />
                        )}
                        <strong><NoTranslateText>{selectedGuide.name}</NoTranslateText></strong>
                        <em><NoTranslateText>{activeImportTutorial.screenTitle}</NoTranslateText></em>
                      </div>
                      {activeImportTutorial.surface === "mobile" ? (
                        <div className="portal-start-import-mobile-screen">
                          <div className="portal-start-import-mobile-top">
                            <ArrowLeft aria-hidden="true" />
                            <strong><NoTranslateText>{activeImportTutorial.screenTitle}</NoTranslateText></strong>
                            <button type="button" disabled>
                              <Plus aria-hidden="true" />
                            </button>
                          </div>
                          <div className="portal-start-import-mobile-row">
                            <span>UserAgent</span>
                            <strong>ClashMeta / Sing-box / V2ray</strong>
                            <ChevronRight aria-hidden="true" />
                          </div>
                          <div className="portal-start-import-mobile-row enabled">
                            <span>{uiText(locale, "启用分流规则", "Enable routing rules")}</span>
                            <i aria-hidden="true" />
                          </div>
                          <div className="portal-start-import-field portal-start-import-mobile-field">
                            <span className="portal-start-import-marker">1</span>
                            <label>{activeImportTutorial.inputLabel}</label>
                            <div className="portal-start-import-input">
                              <Copy aria-hidden="true" />
                              <span><NoTranslateText>{displaySubscriptionUrl || activeImportTutorial.inputPlaceholder}</NoTranslateText></span>
                            </div>
                          </div>
                          <div className="portal-start-import-confirm-row">
                            <button type="button" disabled>
                              <span className="portal-start-import-marker">2</span>
                              {activeImportTutorial.confirmLabel}
                            </button>
                            <span>
                              <CheckCircle2 aria-hidden="true" />
                              {activeImportTutorial.resultLabel}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="portal-start-import-layout">
                          <div className="portal-start-import-sidebar" aria-label={uiText(locale, "客户端菜单", "Client menu")}>
                            {activeImportTutorial.sideItems.map((item) => (
                              <span key={item} className={item === activeImportTutorial.activeSideItem ? "active" : undefined}>
                                {item === activeImportTutorial.activeSideItem ? <b>1</b> : null}
                                {item}
                              </span>
                            ))}
                          </div>
                          <div className="portal-start-import-workspace">
                            <div className="portal-start-import-toolbar">
                              <strong><NoTranslateText>{activeImportTutorial.activeSideItem}</NoTranslateText></strong>
                              <button type="button" disabled>
                                <Plus aria-hidden="true" />
                                {activeImportTutorial.entryLabel}
                              </button>
                            </div>
                            {activeImportTutorial.surface === "modal" ? (
                              <div className="portal-start-import-modal-options">
                                <button type="button" disabled>
                                  <span className="portal-start-import-marker">2</span>
                                  Add from clipboard
                                </button>
                                <button type="button" disabled>
                                  Add manually
                                </button>
                              </div>
                            ) : null}
                            <div className="portal-start-import-field">
                              <span className="portal-start-import-marker">{activeImportTutorial.surface === "modal" ? "3" : "2"}</span>
                              <label>{activeImportTutorial.inputLabel}</label>
                              <div className="portal-start-import-input">
                                <Copy aria-hidden="true" />
                                <span><NoTranslateText>{displaySubscriptionUrl || activeImportTutorial.inputPlaceholder}</NoTranslateText></span>
                              </div>
                            </div>
                            <div className="portal-start-import-confirm-row">
                              <button type="button" disabled>
                                <span className="portal-start-import-marker">{activeImportTutorial.surface === "modal" ? "4" : "3"}</span>
                                {activeImportTutorial.confirmLabel}
                              </button>
                              <span>
                                <CheckCircle2 aria-hidden="true" />
                                {activeImportTutorial.resultLabel}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    )}
                    <ol className="portal-start-import-callouts">
                      {activeImportTutorial.callouts.map((step, index) => (
                        <li key={step}>
                          <span>{index + 1}</span>
                          <strong>{step}</strong>
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null
              ) : null}
              {activeGuideStep.action === "connect" ? (
                <div className="portal-start-visual-guide-card" aria-label={uiText(locale, "连接步骤", "Connection steps")}>
                  {guideClient === "clash" ? (
                    <figure className="portal-start-guide-screenshot-frame">
                      <img
                        src={portalAssetPath("guide/clash-system-proxy.png")}
                        alt={uiText(locale, "Clash Verge Rev 设置页面开启系统代理说明截图", "Clash Verge Rev system proxy screenshot")}
                        loading="lazy"
                      />
                      <figcaption>
                        <strong>{uiText(locale, "开启系统代理", "Enable System Proxy")}</strong>
                        <span>{connectGuide?.caption ?? uiText(locale, "按图操作：进入设置，打开系统代理开关；如果仍不可用，再返回代理页更换线路。", "Follow the screenshot: open Settings and enable System Proxy. If it still does not work, return to Proxies and switch routes.")}</span>
                      </figcaption>
                    </figure>
                  ) : (
                  <div className="portal-start-client-mock connected">
                    <div className="portal-start-client-mock-top">
                      {selectedGuide.iconSrc ? (
                        <img src={selectedGuide.iconSrc} alt="" aria-hidden="true" />
                      ) : (
                        <SelectedGuideClientIcon aria-hidden="true" />
                      )}
                      <strong><NoTranslateText>{selectedGuide.name}</NoTranslateText></strong>
                      <span className="portal-start-client-mock-status">{uiText(locale, "连接", "Connect")}</span>
                    </div>
                    <div className="portal-start-client-mock-body">
                      {connectGuideSteps.map((step, index) => (
                        <div key={step} className={cn("portal-start-client-mock-row", index === 1 && "active")}>
                          <span>{index + 1}</span>
                          <strong>{step}</strong>
                          <em>{index === 1 ? uiText(locale, "开启", "On") : ""}</em>
                        </div>
                      ))}
                    </div>
                  </div>
                  )}
                  {guideClient !== "clash" && connectGuide?.caption ? (
                    <p className="portal-start-platform-note">{connectGuide.caption}</p>
                  ) : null}
                  {guideClient === "clash" ? (
                    <div className="portal-start-visual-guide">
                      {connectGuideSteps.map((step, index) => (
                        <Fragment key={step}>
                          <span className="portal-start-visual-step">
                            <span>{index + 1}</span>
                            <strong>{step}</strong>
                          </span>
                          {index < connectGuideSteps.length - 1 ? <ChevronRight aria-hidden="true" /> : null}
                        </Fragment>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {activeGuideStep.action === "verify" ? (
                <div className="portal-start-visual-guide-card" aria-label={uiText(locale, "确认步骤", "Verification steps")}>
                  <div className="portal-start-checklist-card">
                    <div className="portal-start-checklist-head">
                      <CheckCircle2 aria-hidden="true" />
                      <strong>{uiText(locale, "连接成功后应该看到", "After connecting, you should see")}</strong>
                    </div>
                    <div className="portal-start-checklist-body">
                      {verifyGuideSteps.map((step) => (
                        <span key={step}>
                          <CheckCircle2 aria-hidden="true" />
                          {step}
                        </span>
                      ))}
                    </div>
                    <button className="portal-secondary-button compact" type="button" onClick={() => setActiveView("support")}>
                      <LifeBuoy aria-hidden="true" />
                      {uiText(locale, "仍不可用，联系支持", "Still not working? Contact support")}
                    </button>
                  </div>
                </div>
              ) : null}
            </article>
          ) : null}
          <div className="portal-start-actions">
            <button className="portal-secondary-button compact" type="button" onClick={goPrevInGuide}>
              <ArrowLeft aria-hidden="true" />
              {uiText(locale, "上一步", "Previous step")}
            </button>
            {tutorialStepIndex < selectedGuide.steps.length - 1 ? (
              <button
                className="portal-primary-button compact"
                type="button"
                disabled={activeGuideStep?.action === "copy" && pending && Boolean(visibleSubscriptionUrl)}
                onClick={goNextInGuide}
              >
                {activeGuideStep?.action === "copy"
                  ? visibleSubscriptionUrl
                    ? uiText(locale, "我已复制，下一步", "Copied, next")
                    : uiText(locale, "先查看导入说明", "Preview import instructions")
                  : uiText(locale, "下一步", "Next")}
                <ChevronRight aria-hidden="true" />
              </button>
            ) : (
              <button className="portal-primary-button compact" type="button" onClick={() => setActiveView("dashboard")}>
                <CheckCircle2 aria-hidden="true" />
                {uiText(locale, "完成", "Finish")}
              </button>
            )}
          </div>
        </div>
      )}

      {created?.previousInvalidatedAt ? (
        <div className="portal-event-note">
          {locale === "en"
            ? `Subscription link reset. The previous link was invalidated on ${formatDateTime(created.previousInvalidatedAt, locale)}. Import the new link in your client.`
            : `订阅链接已重置，旧链接已于 ${formatDateTime(created.previousInvalidatedAt, locale)} 失效。请使用新链接重新导入客户端。`}
        </div>
      ) : null}

      {resetDialogKey ? (
        <ModalFrame
          title={uiText(locale, "重置订阅链接", "Reset subscription link")}
          titleId="portal-subscription-reset-title"
          closeLabel={uiText(locale, "关闭", "Close")}
          closeDisabled={resetPending}
          onClose={closeResetDialog}
          panelClassName="portal-purchase-modal"
          footer={(
            <>
              <button className="portal-secondary-button compact" type="button" disabled={resetPending} onClick={closeResetDialog}>
                {uiText(locale, "取消", "Cancel")}
              </button>
              <button className="portal-primary-button compact" type="button" disabled={resetPending} onClick={() => void confirmSubscriptionReset()}>
                {resetPending ? uiText(locale, "重置中…", "Resetting…") : uiText(locale, "确认重置", "Confirm reset")}
              </button>
            </>
          )}
        >
          <p>{uiText(locale, "重置后旧订阅链接将失效，请使用新链接重新导入。", "The old subscription link will stop working after reset. Import the new link in your client.")}</p>
          <p>{uiText(locale, "套餐、到期时间与已用流量不变。", "Your plan, expiry date and used traffic remain unchanged.")}</p>
          <p>{uiText(locale, "已下载配置不会仅因链接重置被远程删除。", "Resetting the link does not remotely remove configurations already downloaded.")}</p>
          {resetRecoveryWarning ? <p role="status">{uiText(locale, "浏览器无法保存本次重置操作，无法跨刷新恢复。请留在当前页面重试；不要刷新或关闭页面。", "This browser cannot save the reset operation for recovery after a reload. Retry on this page; do not reload or close it.")}</p> : null}
          {resetError ? <div className="alert alert-error" role="alert">{resetError}</div> : null}
        </ModalFrame>
      ) : null}

    </section>
  );
}

function SupportPanel({
  emailOnly = false,
  category,
  error,
  locale,
  message,
  pending,
  result,
  resetSupportRequest,
  setCategory,
  setMessage,
  submitSupportRequest
}: {
  emailOnly?: boolean;
  category: PortalSupportCategory;
  error: string;
  locale: PortalAuthLocale;
  message: string;
  pending: boolean;
  result: PortalSupportRequest | null;
  resetSupportRequest: () => void;
  setCategory: (category: PortalSupportCategory) => void;
  setMessage: (message: string) => void;
  submitSupportRequest: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const categoryOptions = localizedSupportCategories(locale);
  return (
    <section className="portal-v2-support-layout">
      <article className="portal-use-card portal-v2-support-form-card">
        <div className="portal-section-heading">
          <LifeBuoy aria-hidden="true" />
          <div>
            <span className="portal-card-label">{uiText(locale, "支持", "Support")}</span>
            <h2>{uiText(locale, "提交问题", "Submit a request")}</h2>
            <p>{emailOnly
              ? uiText(locale, "当前登录方式下请通过邮件联系支持，并附上订单编号与客户端名称（不要发送密码或订阅原始链接）。", "Under the current sign-in method, contact support by email with your order number and client name (never send passwords or raw subscription links).")
              : uiText(locale, "提交后会生成支持请求编号，我们会使用当前登录邮箱跟进。", "A support reference will be created, and we will follow up through your signed-in email.")}</p>
          </div>
        </div>

        {emailOnly ? (
          <p>
            <a className="portal-primary-button compact" href="mailto:support@gccwebos.com">
              support@gccwebos.com
            </a>
          </p>
        ) : result ? (
          <div className="portal-support-success" role="status">
            <CheckCircle2 aria-hidden="true" />
            <div>
              <strong>{uiText(locale, "问题已提交", "Request submitted")}</strong>
              <span>{uiText(locale, "请求编号：", "Reference: ")}{result.supportRef}</span>
              <p>{uiText(locale, "我们已记录问题类型和当前登录邮箱，后续处理会以该编号追踪。", "We recorded the request type and signed-in email. Future handling will use this reference.")}</p>
            </div>
            <button className="portal-primary-button compact" type="button" onClick={resetSupportRequest}>
              {uiText(locale, "再提一个问题", "Submit another request")}
            </button>
          </div>
        ) : (
        <form className="portal-support-form" onSubmit={submitSupportRequest}>
          <div className="portal-form-grid narrow">
            <label htmlFor="portal-support-category">
              <span>{uiText(locale, "问题类型", "Request type")}</span>
              <select
                id="portal-support-category"
                value={category}
                onChange={(event) => setCategory(event.target.value as PortalSupportCategory)}
              >
                {categoryOptions.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="portal-support-message" htmlFor="portal-support-message">
            <span>{uiText(locale, "问题描述", "Description")}</span>
            <textarea
              id="portal-support-message"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={1200}
              minLength={6}
              placeholder={uiText(locale, "描述遇到的问题、客户端名称和操作步骤", "Describe the issue, client name, and steps you tried")}
              required
            />
          </label>

          {error ? <div className="alert alert-error">{error}</div> : null}
          <button className="portal-primary-button" type="submit" disabled={pending || !message.trim()}>
            {pending ? uiText(locale, "提交中", "Submitting") : uiText(locale, "提交问题", "Submit request")}
          </button>
        </form>
        )}
      </article>

      <aside className="portal-v2-panel portal-v2-support-side">
        <div className="portal-v2-panel-header">
          <div>
            <span className="portal-card-label">{uiText(locale, "处理规则", "Support rules")}</span>
            <h3>{uiText(locale, "支持资料", "Support details")}</h3>
          </div>
          <Mail aria-hidden="true" />
        </div>
        <div className="portal-v2-list static">
          <span>
            <strong>{uiText(locale, "订阅和订单", "Subscriptions and orders")}</strong>
            <small>{uiText(locale, "提供订单编号、套餐和客户端名称，避免提交密码或支付凭证。", "Include order number, plan, and client name. Do not submit passwords or payment receipts.")}</small>
          </span>
          <span>
            <strong>{uiText(locale, "客户端导入", "Client import")}</strong>
            <small>{uiText(locale, "描述客户端版本、系统和导入报错，不需要提交订阅原始链接。", "Describe the client version, system, and import error. Do not submit the raw subscription link.")}</small>
          </span>
          <span>
            <strong>{uiText(locale, "账号安全", "Account security")}</strong>
            <small>{uiText(locale, "身份验证器和通行密钥问题会在个人中心继续处理。", "Authenticator and passkey issues continue from Personal center.")}</small>
          </span>
        </div>
      </aside>
    </section>
  );
}

function SecuritySetupDialog({
  authenticatorBound,
  authenticatorPending,
  locale,
  passkeyError,
  passkeyExported,
  passkeyPending,
  onBindAuthenticator,
  onClose,
  onExportPasskey
}: {
  authenticatorBound: boolean;
  authenticatorPending: boolean;
  locale: PortalAuthLocale;
  passkeyError: string;
  passkeyExported: boolean;
  passkeyPending: boolean;
  onBindAuthenticator: () => Promise<void>;
  onClose: () => void;
  onExportPasskey: () => Promise<void>;
}) {
  const complete = authenticatorBound && passkeyExported;
  return (
    <ModalFrame
      closeDisabled={!complete}
      closeLabel={uiText(locale, "完成", "Done")}
      onClose={onClose}
      subtitle={uiText(locale, "初始账号首次登录必须完成安全绑定。", "Initial accounts must finish security setup on first sign-in.")}
      title={uiText(locale, "账户安全初始化", "Account security setup")}
      titleId="portal-security-setup-title"
    >
      <div className="portal-security-setup-list">
        <div className="portal-security-setup-item">
          <div>
            <strong>{uiText(locale, "身份验证器", "Authenticator")}</strong>
            <p>{uiText(locale, "用 Google Authenticator 或其他身份验证器应用扫码绑定。", "Scan the QR code with Google Authenticator or another authenticator app.")}</p>
          </div>
          <span className={cn("portal-security-status", authenticatorBound && "enabled")}>
            {authenticatorBound ? uiText(locale, "已绑定", "Bound") : uiText(locale, "未绑定", "Not bound")}
          </span>
          <button
            className="portal-security-action"
            type="button"
            disabled={authenticatorPending || authenticatorBound}
            onClick={onBindAuthenticator}
          >
            {authenticatorBound ? uiText(locale, "身份验证器已绑定", "Authenticator bound") : uiText(locale, "绑定身份验证器", "Bind authenticator")}
          </button>
        </div>

        <div className="portal-security-setup-item">
          <div>
            <strong>{uiText(locale, "通行密钥导出", "Passkey export")}</strong>
            <p>{uiText(locale, "导出通行密钥备份包，后续密码登录会进入二次验证。", "Export the passkey backup package. Future password sign-ins will use second-factor verification.")}</p>
          </div>
          <span className={cn("portal-security-status", passkeyExported && "enabled")}>
            {passkeyExported ? uiText(locale, "已导出", "Exported") : uiText(locale, "未导出", "Not exported")}
          </span>
          <button
            className="portal-security-action"
            type="button"
            disabled={passkeyPending}
            onClick={onExportPasskey}
          >
            {passkeyPending
              ? uiText(locale, "导出中", "Exporting")
              : passkeyExported
                ? uiText(locale, "重新导出通行密钥", "Export passkey again")
                : uiText(locale, "导出通行密钥", "Export passkey")}
          </button>
        </div>
      </div>
      {passkeyError ? <div className="alert alert-error">{passkeyError}</div> : null}
    </ModalFrame>
  );
}

function AuthenticatorEnrollmentDialog({
  code,
  enrollment,
  error,
  locale,
  pending,
  onClose,
  onCodeChange,
  onSubmit
}: {
  code: string;
  enrollment: PortalAuthenticatorEnrollment;
  error: string;
  locale: PortalAuthLocale;
  pending: boolean;
  onClose: () => void;
  onCodeChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <ModalFrame
      closeDisabled={pending}
      closeLabel={uiText(locale, "取消", "Cancel")}
      onClose={onClose}
      subtitle={uiText(locale, "用 Google Authenticator 或其他身份验证器应用扫码，然后输入当前 6 位动态码。", "Scan the QR code with Google Authenticator or another authenticator app, then enter the current 6-digit code.")}
      title={uiText(locale, "绑定身份验证器", "Bind authenticator")}
      titleId="portal-authenticator-enrollment-title"
    >
      <form className="portal-authenticator-form" onSubmit={onSubmit}>
        <div className="portal-authenticator-setup">
          <img
            className="portal-authenticator-qr"
            src={enrollment.qrDataUri}
            alt={uiText(locale, "身份验证器扫码二维码", "Authenticator QR code")}
          />
          <div className="portal-authenticator-copy">
            <strong>{uiText(locale, "扫码绑定", "Scan to bind")}</strong>
            <p>{uiText(locale, "二维码仅用于本次绑定，", "This QR code is only for this binding and is valid for ")}{enrollment.expiresInSeconds / 60}{uiText(locale, " 分钟内有效。", " minutes.")}</p>
            <label htmlFor="portal-authenticator-manual-key">{uiText(locale, "手动密钥", "Manual key")}</label>
            <output
              className="portal-authenticator-manual-key"
              id="portal-authenticator-manual-key"
              aria-label={uiText(locale, "手动密钥", "Manual key")}
            >
              {enrollment.manualKey}
            </output>
          </div>
        </div>

        <label className="portal-authenticator-code" htmlFor="portal-authenticator-code">
          <span>{uiText(locale, "6 位动态码", "6-digit code")}</span>
          <input
            id="portal-authenticator-code"
            value={code}
            onChange={(event) => onCodeChange(event.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            required
          />
        </label>

        {error ? <div className="alert alert-error">{error}</div> : null}

        <button className="portal-primary-button" type="submit" disabled={pending || code.length !== 6}>
          {pending ? uiText(locale, "确认中", "Confirming") : uiText(locale, "确认绑定", "Confirm binding")}
        </button>
      </form>
    </ModalFrame>
  );
}
