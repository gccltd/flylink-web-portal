import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  CircleHelp,
  CreditCard,
  Download,
  Headphones,
  Layers,
  Rocket,
  Search,
  Wifi,
  X,
} from "lucide-react";
import type { PortalSupportCategory } from "../user-portal-types";
import {
  AndroidPlatformIcon,
  ApplePlatformIcon,
  WindowsPlatformIcon,
} from "../platform-icons";
import {
  filterSupportFaq,
  SUPPORT_FAQ_ENTRIES,
  type PortalSupportNavigateView,
  type SupportFaqEntry,
} from "../support/support-faq";

// 指导中心 (guide center): the subscription guide upgraded into a
// searchable help home. Content is the existing wizard + the shared
// FAQ data source only — no invented tutorials. Quick entries and
// platform cards open a tutorial detail that reuses the wizard below
// (children) with the platform preselected; the bottom human-support
// entry summons the global support popup with a prefilled category.

export type GuideWizardIntent = {
  seq: number;
  platform?: "windows" | "macos" | "android" | "ios";
  autoStart: boolean;
};

type TopicId = "quick-start" | "download-install" | "import-connect" | "plans-payment";

type Topic = {
  id: TopicId;
  titleZh: string;
  titleEn: string;
  detailZh: string;
  detailEn: string;
  stepsZh: string[];
  stepsEn: string[];
  category: PortalSupportCategory;
  faqId: string;
};

const TOPICS: Topic[] = [
  {
    id: "quick-start",
    titleZh: "快速上手",
    titleEn: "Quick start",
    detailZh: "选择设备、下载客户端、导入订阅链接，一步步完成配置。",
    detailEn: "Choose a device, download a client, import your subscription, and connect step by step.",
    stepsZh: ["选择你要使用的设备", "下载并安装适合该设备的客户端", "复制订阅链接并导入客户端", "选择线路并打开连接", "打开常用网站检查是否可用"],
    stepsEn: ["Choose the device you will use", "Download and install a client for that device", "Copy the subscription link and import it", "Choose a route and connect", "Open a familiar site to check it works"],
    category: "client_import",
    faqId: "download-install",
  },
  {
    id: "download-install",
    titleZh: "下载与安装",
    titleEn: "Download & install",
    detailZh: "获取各平台客户端并完成安装。",
    detailEn: "See the real download links and package notes for your device, then return to import.",
    stepsZh: ["在向导中选择设备与客户端", "打开对应客户端的真实下载地址", "按选包说明下载正式版安装包", "安装并打开客户端后回到本页"],
    stepsEn: ["Pick your device and client in the wizard", "Open that client's real download link", "Download the stable package for your device", "Install, open the client, and return here"],
    category: "client_import",
    faqId: "download-install",
  },
  {
    id: "import-connect",
    titleZh: "导入与连接",
    titleEn: "Import & connect",
    detailZh: "导入订阅配置信息并建立连接。",
    detailEn: "Copy the subscription link, follow the illustrated import steps, choose a route, and enable the system proxy or VPN.",
    stepsZh: ["在向导中复制你的订阅链接（不要发给别人）", "在客户端选择从 URL 导入并粘贴链接", "更新完成后选择一条可用线路", "打开系统代理或连接开关，允许系统 VPN 权限", "不可用时先更新订阅或换一条线路"],
    stepsEn: ["Copy your subscription link in the wizard (never share it)", "Choose Import from URL in the client and paste the link", "After updating, choose an available route", "Enable the system proxy or connection and allow VPN permission", "If it fails, update the subscription or switch routes"],
    category: "client_import",
    faqId: "import-subscription",
  },
  {
    id: "plans-payment",
    titleZh: "套餐与支付",
    titleEn: "Plans & payment",
    detailZh: "购买套餐、续费与订单管理。",
    detailEn: "Buy or renew in the marketplace, check balance and top-ups in the wallet, and review orders in order history.",
    stepsZh: ["在套餐商城选择套餐并完成购买或续费", "在钱包余额页查看余额与充值", "在订单流水查看已购买订单的状态"],
    stepsEn: ["Choose a plan in the marketplace to buy or renew", "Check balance and top-ups in the wallet", "Review purchased order status in order history"],
    category: "subscription",
    faqId: "buy-renew",
  },
];

const PLATFORMS = [
  { id: "windows" as const, title: "Windows", detailZh: "PC / 笔记本 · Clash Verge Rev / Hiddify", detailEn: "PC / Laptop · Clash Verge Rev / Hiddify", icon: WindowsPlatformIcon },
  { id: "macos" as const, title: "macOS", detailZh: "MacBook / iMac · Clash Verge Rev / Hiddify", detailEn: "MacBook / iMac · Clash Verge Rev / Hiddify", icon: ApplePlatformIcon },
  { id: "android" as const, title: "Android", detailZh: "手机 / 平板 · Clash Mi / Hiddify", detailEn: "Phone / Tablet · Clash Mi / Hiddify", icon: AndroidPlatformIcon },
  { id: "ios" as const, title: "iOS", detailZh: "iPhone / iPad · Clash Mi / Hiddify", detailEn: "iPhone / iPad · Clash Mi / Hiddify", icon: ApplePlatformIcon },
];

const TOPIC_ICONS = {
  "quick-start": Rocket,
  "download-install": Download,
  "import-connect": Wifi,
  "plans-payment": CreditCard,
} as const;

function highlight(text: string, query: string): ReactNode {
  const needle = query.trim();
  if (!needle) return text;
  const index = text.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + needle.length)}</mark>
      {text.slice(index + needle.length)}
    </>
  );
}

type Props = {
  locale: "zh" | "en";
  /** Summon the global support popup, optionally prefilled. */
  onOpenSupport: (category?: PortalSupportCategory) => void;
  onNavigate: (view: PortalSupportNavigateView) => void;
  /** The existing setup wizard, re-rendered per intent. */
  children: (intent: GuideWizardIntent) => ReactNode;
};

export function PortalGuideCenter({ locale, onOpenSupport, onNavigate, children }: Props) {
  const zh = locale === "zh";
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<Topic | null>(null);
  const [intent, setIntent] = useState<GuideWizardIntent>({ seq: 0, autoStart: false });
  const wizardRef = useRef<HTMLDivElement | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);

  const searching = query.trim().length > 0;
  const faqResults = useMemo(() => filterSupportFaq(query), [query]);
  const topicResults = useMemo(() => {
    if (!searching) return TOPICS;
    const needle = query.trim().toLowerCase();
    return TOPICS.filter((item) =>
      [item.titleZh, item.titleEn, item.detailZh, item.detailEn,
        ...item.stepsZh, ...item.stepsEn].join(" ").toLowerCase().includes(needle));
  }, [query, searching]);
  const platformResults = useMemo(() => {
    if (!searching) return PLATFORMS;
    const needle = query.trim().toLowerCase();
    return PLATFORMS.filter((item) =>
      [item.title, item.detailZh, item.detailEn].join(" ").toLowerCase().includes(needle));
  }, [query, searching]);
  const empty = searching
    && faqResults.length === 0 && topicResults.length === 0 && platformResults.length === 0;

  function openWizard(next: Omit<GuideWizardIntent, "seq">) {
    setIntent((current) => ({ ...next, seq: current.seq + 1 }));
    window.requestAnimationFrame(() => {
      wizardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function openTopic(next: Topic) {
    setTopic(next);
    window.requestAnimationFrame(() => {
      detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  const faqItem = (entry: SupportFaqEntry) => (
    <li key={entry.id}>
      <details>
        <summary>
          <span>{highlight(zh ? entry.questionZh : entry.questionEn, query)}</span>
          <ChevronDown aria-hidden="true" />
        </summary>
        <p>{highlight(zh ? entry.answerZh : entry.answerEn, query)}</p>
        <span className="portal-guide-faq-actions">
          {entry.linkView ? (
            <button
              type="button"
              className="portal-support-link-btn"
              onClick={() => {
                if (entry.linkView === "start") openWizard({ autoStart: true });
                else onNavigate(entry.linkView!);
              }}
            >
              {zh ? entry.linkZh : entry.linkEn}
            </button>
          ) : null}
          <button
            type="button"
            className="portal-support-link-btn"
            onClick={() => onOpenSupport(entry.category)}
          >
            {zh ? "仍未解决？联系人工客服" : "Still stuck? Contact support"}
          </button>
        </span>
      </details>
    </li>
  );

  return (
    <div className="portal-guide-center">
      <div className="portal-guide-split">
        <div className="portal-guide-main">
          <section className="portal-guide-hero" aria-label={zh ? "指导中心" : "Guide center"}>
            <h2><BookOpen aria-hidden="true" />{zh ? "指导中心" : "Guide center"}</h2>
            <p>
              {zh
                ? "搜索教程与常见问题，或选择设备指引快速完成配置，轻松上手飞连 VPN。"
                : "Search tutorials and FAQs, or pick a device guide to finish setup quickly."}
            </p>
            <div className="portal-guide-search">
              <Search aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={zh ? "搜索问题，如：导入、连接失败、续费..." : "Search, e.g. import, connection, renew..."}
                aria-label={zh ? "搜索指导中心" : "Search the guide center"}
              />
              {searching ? (
                <button
                  type="button"
                  className="portal-guide-search__clear"
                  aria-label={zh ? "清空搜索" : "Clear search"}
                  onClick={() => setQuery("")}
                >
                  <X aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </section>

          {empty ? (
            <section className="portal-guide-empty" role="status">
              <CircleHelp aria-hidden="true" />
              <p>
                {zh
                  ? `没有找到与「${query.trim()}」相关的内容，换个关键词试试，或直接联系人工客服。`
                  : `Nothing matches “${query.trim()}”. Try another keyword, or contact support.`}
              </p>
              <span className="portal-guide-faq-actions">
                <button type="button" className="portal-support-link-btn" onClick={() => setQuery("")}>
                  {zh ? "清空搜索" : "Clear search"}
                </button>
                <button type="button" className="portal-support-link-btn" onClick={() => onOpenSupport("other")}>
                  {zh ? "联系人工客服" : "Contact support"}
                </button>
              </span>
            </section>
          ) : (
            <>
              {topicResults.length > 0 ? (
                <section className="portal-guide-section" aria-label={zh ? "快速上手" : "Quick start"}>
                  <h3><Rocket aria-hidden="true" />{zh ? "快速上手" : "Quick start"}</h3>
                  <div className="portal-guide-topics">
                    {topicResults.map((item) => {
                      const Icon = TOPIC_ICONS[item.id];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="portal-guide-topic"
                          data-selected={topic?.id === item.id || undefined}
                          onClick={() => openTopic(item)}
                        >
                          <Icon aria-hidden="true" />
                          <span>
                            <strong>{highlight(zh ? item.titleZh : item.titleEn, query)}</strong>
                            <small>{highlight(zh ? item.detailZh : item.detailEn, query)}</small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {topic ? (
                    <article
                      ref={detailRef}
                      className="portal-guide-detail"
                      aria-label={zh ? topic.titleZh : topic.titleEn}
                    >
                      <h4>{zh ? topic.titleZh : topic.titleEn}</h4>
                      <ol>
                        {(zh ? topic.stepsZh : topic.stepsEn).map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                      <span className="portal-guide-faq-actions">
                        {topic.id === "plans-payment" ? (
                          <>
                            <button type="button" className="portal-support-link-btn" onClick={() => onNavigate("marketplace")}>
                              {zh ? "打开套餐商城" : "Open the marketplace"}
                            </button>
                            <button type="button" className="portal-support-link-btn" onClick={() => onNavigate("wallet")}>
                              {zh ? "打开钱包余额" : "Open the wallet"}
                            </button>
                            <button type="button" className="portal-support-link-btn" onClick={() => onNavigate("orders")}>
                              {zh ? "查看订单流水" : "View order history"}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="portal-support-link-btn"
                            onClick={() => openWizard({ autoStart: true })}
                          >
                            {zh ? "打开配置向导" : "Open the setup wizard"}
                          </button>
                        )}
                        <button
                          type="button"
                          className="portal-support-link-btn"
                          onClick={() => onOpenSupport(topic.category)}
                        >
                          {zh ? "仍未解决？联系人工客服" : "Still stuck? Contact support"}
                        </button>
                      </span>
                    </article>
                  ) : null}
                </section>
              ) : null}

              {faqResults.length > 0 ? (
                <section className="portal-guide-section" aria-label={zh ? "热门问题" : "Popular questions"}>
                  <h3><CircleHelp aria-hidden="true" />{zh ? "热门问题" : "Popular questions"}</h3>
                  <ul className="portal-support-faq">
                    {(searching ? faqResults : SUPPORT_FAQ_ENTRIES).map(faqItem)}
                  </ul>
                </section>
              ) : null}
            </>
          )}
        </div>

        <aside className="portal-guide-side">
          {platformResults.length > 0 ? (
            <section className="portal-guide-section" aria-label={zh ? "平台指南" : "Platform guides"}>
              <h3><Layers aria-hidden="true" />{zh ? "平台指南" : "Platform guides"}</h3>
              <div className="portal-guide-platforms">
                {platformResults.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="portal-guide-platform"
                      onClick={() => openWizard({ autoStart: true, platform: item.id })}
                    >
                      <Icon aria-hidden="true" />
                      <span>
                        <strong>{highlight(item.title, query)}</strong>
                        <small>{highlight(zh ? item.detailZh : item.detailEn, query)}</small>
                      </span>
                      <ArrowRight aria-hidden="true" className="portal-guide-platform__arrow" />
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="portal-guide-welcome" aria-label={zh ? "欢迎使用" : "Welcome"}>
            <h3>{zh ? "欢迎使用" : "Welcome"}</h3>
            <p>
              {zh
                ? "只需几分钟，我们将一步步指引您完成配置。"
                : "In just a few minutes, we will walk you through the setup step by step."}
            </p>
            <button
              type="button"
              className="portal-guide-start-btn"
              onClick={() => openWizard({ autoStart: true })}
            >
              {zh ? "开始配置" : "Start setup"}
              <ArrowRight aria-hidden="true" />
            </button>
          </section>

          <section className="portal-guide-human" aria-label={zh ? "人工客服" : "Human support"}>
            <span>
              <strong><Headphones aria-hidden="true" />{zh ? "没有找到答案？" : "Didn't find an answer?"}</strong>
              <small>
                {zh
                  ? "提交工单联系客服，客服会在工作时间为您提供帮助。"
                  : "Submit a ticket and support will help during working hours."}
              </small>
            </span>
            <button
              type="button"
              className="portal-guide-contact-link"
              aria-label={zh ? "联系人工客服" : "Contact support"}
              onClick={() => onOpenSupport("client_import")}
            >
              {zh ? "联系客服" : "Contact support"}
              <ArrowRight aria-hidden="true" />
            </button>
          </section>
        </aside>
      </div>

      <div ref={wizardRef} className="portal-guide-wizard">
        {children(intent)}
      </div>
    </div>
  );
}
