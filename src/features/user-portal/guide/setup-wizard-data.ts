// Setup wizard catalog: platforms + clients. Client names, download
// URLs, icons and import/connect wording are the project's existing
// client-distribution data (previously inline in UseGuide); nothing
// here invents a download address or version.
import { portalAssetPath } from "../portal-entry";

export type SetupPlatformId = "windows" | "macos" | "android" | "ios";
export type SetupClientId = "clash" | "clashmi" | "hiddify";

export const SETUP_PLATFORMS: Array<{
  id: SetupPlatformId;
  title: string;
  detailZh: string;
  detailEn: string;
}> = [
  { id: "windows", title: "Windows", detailZh: "PC / 笔记本", detailEn: "PC / Laptop" },
  { id: "macos", title: "macOS", detailZh: "MacBook / iMac", detailEn: "MacBook / iMac" },
  { id: "android", title: "Android", detailZh: "手机 / 平板", detailEn: "Phone / Tablet" },
  { id: "ios", title: "iOS", detailZh: "iPhone / iPad", detailEn: "iPhone / iPad" },
];

export type SetupClient = {
  id: SetupClientId;
  name: string;
  platformIds: SetupPlatformId[];
  iconSrc: string;
  href: string;
  downloadTextZh: string;
  downloadTextEn: string;
  descriptionZh: string;
  descriptionEn: string;
  supportZh: string;
  supportEn: string;
  installHintZh: string;
  installHintEn: string;
  /** Official import tutorial (existing guide source links). */
  tutorialUrl: string;
  tutorialLabelZh: string;
  tutorialLabelEn: string;
};

export const SETUP_CLIENTS: SetupClient[] = [
  {
    id: "clash",
    name: "Clash Verge Rev",
    platformIds: ["windows", "macos"],
    iconSrc: portalAssetPath("clients/clash-verge-rev.png"),
    href: "https://github.com/clash-verge-rev/clash-verge-rev/releases",
    downloadTextZh: "查看 Clash Verge Rev 发布版",
    downloadTextEn: "View Clash Verge Rev releases",
    descriptionZh: "桌面端首选客户端，支持订阅导入与系统代理。",
    descriptionEn: "Preferred desktop client with subscription import and system proxy.",
    supportZh: "Windows / macOS",
    supportEn: "Windows / macOS",
    installHintZh: "在发布页下载正式版安装包：Windows 选 .exe 安装包，macOS 选 .dmg。安装后打开客户端，再回到本页。",
    installHintEn: "Download the stable release: Windows .exe installer, macOS .dmg. Install, open the client, then return here.",
    tutorialUrl: "https://www.clashverge.dev/guide/profile.html",
    tutorialLabelZh: "Clash Verge Rev 官方订阅导入文档",
    tutorialLabelEn: "Clash Verge Rev subscription import docs",
  },
  {
    id: "clashmi",
    name: "Clash Mi",
    platformIds: ["android", "ios"],
    iconSrc: portalAssetPath("clients/clash-mi.png"),
    href: "https://clashmi.app/download",
    downloadTextZh: "打开 Clash Mi 下载页",
    downloadTextEn: "Open Clash Mi download",
    descriptionZh: "移动端首选客户端，支持从 URL 导入订阅。",
    descriptionEn: "Preferred mobile client with import-from-URL subscriptions.",
    supportZh: "Android / iOS",
    supportEn: "Android / iOS",
    installHintZh: "在下载页按设备获取安装包并安装；国区 Apple ID 可能无法下载 Clash Mi，请换港区/美区等非中国大陆地区账号再试。",
    installHintEn: "Get the package for your device from the download page. A mainland China Apple ID may fail to download Clash Mi; try a Hong Kong or US account.",
    tutorialUrl: "https://clashmi.app/download",
    tutorialLabelZh: "Clash Mi 官方下载页",
    tutorialLabelEn: "Clash Mi official download",
  },
  {
    id: "hiddify",
    name: "Hiddify",
    platformIds: ["windows", "macos", "android", "ios"],
    iconSrc: portalAssetPath("clients/hiddify.svg"),
    href: "https://github.com/hiddify/hiddify-app/releases",
    downloadTextZh: "查看 Hiddify 发布版",
    downloadTextEn: "View Hiddify releases",
    descriptionZh: "备用客户端，首选客户端装不了时使用。",
    descriptionEn: "Backup client if the preferred client cannot be installed.",
    supportZh: "Windows / macOS / Android / iOS",
    supportEn: "Windows / macOS / Android / iOS",
    installHintZh: "只下载正式版（带 Latest 标记、非 Pre-release），按设备选安装包：Windows 选 .exe 或 .msi，macOS 选 .dmg，Android 选 .apk。",
    installHintEn: "Download only the stable release (marked Latest, not Pre-release): Windows .exe/.msi, macOS .dmg, Android .apk.",
    tutorialUrl: "https://hiddify.com/app/How-to-use-Hiddify-app/",
    tutorialLabelZh: "Hiddify 官方 App 使用教程",
    tutorialLabelEn: "Hiddify official app guide",
  },
];

export function clientsForPlatform(platform: SetupPlatformId): SetupClient[] {
  return SETUP_CLIENTS.filter((client) => client.platformIds.includes(platform));
}

/** First client per platform is the existing guide's default/recommended one. */
export function recommendedClientId(platform: SetupPlatformId): SetupClientId | null {
  return clientsForPlatform(platform)[0]?.id ?? null;
}

/** Import steps per platform + client (existing guide callouts, expanded). */
export function importSteps(
  platform: SetupPlatformId,
  client: SetupClientId,
  zh: boolean,
): string[] {
  if (client === "clash") {
    return zh
      ? ["打开 Clash Verge Rev", "点击左侧导航「订阅」", "点击「新建」并选择从 URL 导入", "粘贴订阅链接（或扫描二维码后填入）", "点击导入并等待订阅更新完成", "确认订阅配置卡片已出现、节点已同步"]
      : ["Open Clash Verge Rev", "Open Subscriptions in the left navigation", "Click New and choose Import from URL", "Paste the subscription link", "Click Import and wait for the update to finish", "Confirm the profile card appears and routes have synced"];
  }
  if (client === "clashmi") {
    if (platform === "ios") {
      return zh
        ? ["打开 Clash Mi，进入「我的配置」", "点击右上角 +，选择添加配置链接", "粘贴订阅链接（或扫描二维码）", "确认添加并等待节点同步", "返回首页，下一步允许 iOS VPN 配置"]
        : ["Open Clash Mi and go to My Profiles", "Tap + and choose Add configuration link", "Paste the subscription link (or scan the QR code)", "Confirm and wait for routes to sync", "Return Home; allow the iOS VPN configuration next"];
    }
    return zh
      ? ["打开 Clash Mi，进入配置或订阅页面", "选择从 URL 导入", "粘贴订阅链接（或扫描二维码）", "确认导入并等待节点同步", "返回首页，下一步允许 VPN 连接请求"]
      : ["Open Clash Mi and enter Profiles or Subscriptions", "Choose Import from URL", "Paste the subscription link (or scan the QR code)", "Confirm the import and wait for routes to sync", "Return Home; allow the VPN connection request next"];
  }
  // hiddify
  const mobile = platform === "android" || platform === "ios";
  return zh
    ? ["打开 Hiddify，回到 Home 页面", "点击 + 添加 Profile", "优先选择 Add from clipboard（先复制订阅链接），或手动把链接填入 URL", "保存并等待配置刷新、节点同步", mobile ? "返回 Home，下一步允许 VPN 权限并连接" : "返回 Home，下一步开启连接"]
    : ["Open Hiddify and go to Home", "Tap + to add a profile", "Prefer Add from clipboard (copy the link first), or paste the URL manually", "Save and wait for the profile to refresh", "Return Home and connect next"];
}

/** Connect steps per platform + client (existing connect guides). */
export function connectSteps(
  platform: SetupPlatformId,
  client: SetupClientId,
  zh: boolean,
): string[] {
  if (client === "clash") {
    return zh
      ? ["进入「代理」选择一条可用线路", platform === "macos" ? "开启系统代理并允许 macOS 网络权限" : "打开设置里的系统代理开关", "回到首页确认流量变化"]
      : ["Choose an available route in Proxies", "Enable System Proxy in Settings", "Return Home and check traffic"];
  }
  if (client === "clashmi") {
    return zh
      ? ["返回 Clash Mi 首页", platform === "ios" ? "点击连接并允许 VPN 配置" : "点击连接并允许 VPN 请求", "等待状态变为已连接"]
      : ["Return to Clash Mi Home", "Tap connect and allow the VPN prompt", "Wait until the status shows connected"];
  }
  return zh
    ? ["返回 Home 选择刚导入的 Profile", platform === "ios" ? "点击连接并允许 VPN 配置" : platform === "android" ? "点击连接并允许 VPN 请求" : "点击连接，必要时开启系统代理或 TUN", "等待状态变为 Connected"]
    : ["Return Home and choose the imported profile", "Tap connect and allow system prompts", "Wait until the status shows Connected"];
}
