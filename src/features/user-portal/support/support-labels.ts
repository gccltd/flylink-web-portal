import type { PortalSupportCategory } from "../user-portal-types";
import type {
  PortalSupportPlatform,
  PortalSupportStatus,
  PortalSupportUrgency,
} from "./support-client";

// Single source for Support Center labels (panel + sidebar-adjacent
// copy). Category/status enums are backend-owned; do not invent new
// values here.
export function supportCategoryLabel(category: PortalSupportCategory, zh: boolean): string {
  return {
    subscription: zh ? "订阅与套餐" : "Subscription & plans",
    client_import: zh ? "客户端导入与连接" : "Client import & connection",
    account_security: zh ? "账户与安全" : "Account & security",
    other: zh ? "其他问题" : "Other",
  }[category];
}

export function supportStatusLabel(status: PortalSupportStatus, zh: boolean): string {
  return {
    OPEN: zh ? "待处理" : "Open",
    IN_PROGRESS: zh ? "处理中" : "In progress",
    // WAITING_USER = agent replied and is waiting on the user.
    WAITING_USER: zh ? "已回复" : "Replied",
    RESOLVED: zh ? "已解决" : "Resolved",
    CLOSED: zh ? "已关闭" : "Closed",
  }[status];
}

export function supportPlatformLabel(platform: PortalSupportPlatform, zh: boolean): string {
  return {
    windows: "Windows",
    macos: "macOS",
    android: "Android",
    ios: "iOS",
    other: zh ? "其他" : "Other",
  }[platform];
}

export function supportUrgencyLabel(urgency: PortalSupportUrgency, zh: boolean): string {
  return {
    general: zh ? "一般" : "General",
    urgent: zh ? "较急" : "Urgent",
    critical: zh ? "紧急" : "Critical",
  }[urgency];
}
