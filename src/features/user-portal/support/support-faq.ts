import type { PortalSupportCategory } from "../user-portal-types";

// Single FAQ data source shared by the guide center (指导中心) and the
// global support popup (支持中心弹窗). Only entries backed by real
// guide / portal content live here; purchase, payment-failure handling
// and multi-device policy have no real content yet, so they stay entry
// links only, never invented answers. There is no support mailbox, so
// no entry may publish an email address.
export type PortalSupportNavigateView = "start" | "marketplace" | "orders" | "wallet";

export type SupportFaqEntry = {
  id: string;
  questionZh: string;
  questionEn: string;
  answerZh: string;
  answerEn: string;
  /** Ticket category prefilled when the reader escalates to a ticket. */
  category: PortalSupportCategory;
  /** Extra local-search keywords (zh + en), not rendered. */
  keywords: string;
  linkView?: PortalSupportNavigateView;
  linkZh?: string;
  linkEn?: string;
};

export const SUPPORT_FAQ_ENTRIES: SupportFaqEntry[] = [
  {
    id: "download-install",
    questionZh: "如何下载安装客户端？",
    questionEn: "How do I download and install a client?",
    answerZh: "在指导中心里选择你的设备和客户端，即可看到对应客户端的真实下载地址与选包说明，下载安装后按指南继续导入订阅。",
    answerEn: "Pick your device and client in the guide center to see the real download links and package notes, then continue with importing your subscription.",
    category: "client_import",
    keywords: "下载 安装 客户端 download install client clash hiddify",
    linkView: "start",
    linkZh: "打开指导中心",
    linkEn: "Open the guide center",
  },
  {
    id: "import-subscription",
    questionZh: "如何导入订阅链接？",
    questionEn: "How do I import my subscription link?",
    answerZh: "先在指南中复制订阅链接，再按所选客户端的导入步骤粘贴导入。指南里有每个客户端的图文导入说明，请勿把订阅原始链接发到工单里。",
    answerEn: "Copy the subscription link in the guide, then follow the import steps for your client. The guide has illustrated steps per client; never paste the raw link into a ticket.",
    category: "client_import",
    keywords: "导入 订阅 链接 import subscription link url 配置",
    linkView: "start",
    linkZh: "查看导入步骤",
    linkEn: "View import steps",
  },
  {
    id: "connection-fails",
    questionZh: "连接失败怎么办？",
    questionEn: "What if the connection fails?",
    answerZh: "先更新订阅，或换一条线路再试；同时确认客户端的系统代理或 VPN 权限已经开启。仍无法连接时，提交工单并写明客户端名称、版本和报错信息。",
    answerEn: "Update the subscription or switch to another line first, and make sure the system proxy or VPN permission is on. If it still fails, open a ticket with the client name, version, and error message.",
    category: "client_import",
    keywords: "连接 失败 报错 线路 代理 vpn connect fail error",
    linkView: "start",
    linkZh: "打开指导中心",
    linkEn: "Open the guide center",
  },
  {
    id: "link-leaked",
    questionZh: "订阅链接泄露了怎么办？",
    questionEn: "What if my subscription link leaked?",
    answerZh: "可以在指导中心中重置订阅链接。重置后旧链接失效；已经下载到客户端的配置不会仅因链接重置被远程删除，需要在客户端重新导入新链接。",
    answerEn: "Reset the subscription link in the guide center. The old link stops working; configs already downloaded are not remotely deleted, so re-import the new link in your client.",
    category: "account_security",
    keywords: "泄露 重置 链接 安全 leaked reset link security",
    linkView: "start",
    linkZh: "去重置订阅链接",
    linkEn: "Reset the subscription link",
  },
  {
    id: "buy-renew",
    questionZh: "如何购买或续费套餐？",
    questionEn: "How do I buy or renew a plan?",
    answerZh: "购买与续费在套餐商城完成，余额与充值在钱包余额页查看；已购买的订单状态可在订单流水中查看。",
    answerEn: "Buy or renew in the plan marketplace, check balance and top-ups in the wallet, and review order status in your order history.",
    category: "subscription",
    keywords: "购买 续费 套餐 支付 充值 订单 buy renew plan payment order",
    linkView: "marketplace",
    linkZh: "打开套餐商城",
    linkEn: "Open the marketplace",
  },
  {
    id: "ticket-replies",
    questionZh: "工单回复在哪里看？",
    questionEn: "Where do I see ticket replies?",
    answerZh: "客服回复会显示在工单详情里，工单状态变为「已回复」时需要你补充信息；进度也可在支持中心与通知中心查看。",
    answerEn: "Replies appear in the ticket detail. When the status becomes Replied, we need more information from you; progress is also visible in the support center and the notification center.",
    category: "other",
    keywords: "工单 回复 客服 进度 ticket reply support progress",
  },
];

/** Local FAQ search: substring over question/answer/keywords, both locales. */
export function filterSupportFaq(query: string): SupportFaqEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return SUPPORT_FAQ_ENTRIES;
  return SUPPORT_FAQ_ENTRIES.filter((entry) =>
    [entry.questionZh, entry.questionEn, entry.answerZh, entry.answerEn, entry.keywords]
      .join(" ")
      .toLowerCase()
      .includes(needle));
}
