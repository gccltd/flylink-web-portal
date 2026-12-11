import { useEffect } from "react";
import { Check, Copy, Download, QrCode, Share2 } from "lucide-react";
import { ModalFrame } from "../../../shared/public/modal-frame";

export type ReferralDialogMode = "qr" | "share";

type ReferralShareDialogProps = {
  locale: "zh" | "en";
  mode: ReferralDialogMode;
  link: string;
  qrImage: string;
  qrFailed: boolean;
  canShare: boolean;
  copyState: "idle" | "copied" | "copy_failed";
  shareFailed: boolean;
  shareText: string;
  onModeChange: (mode: ReferralDialogMode) => void;
  onClose: () => void;
  onCopyLink: () => void;
  onShare: () => void;
};

// One shared modal for both the QR code and the share sheet: the panel opens
// it in either mode and the user can switch inside without a second popup.
// Scroll is locked while it is open and restored on close.
export function ReferralShareDialog({
  locale,
  mode,
  link,
  qrImage,
  qrFailed,
  canShare,
  copyState,
  shareFailed,
  shareText,
  onModeChange,
  onClose,
  onCopyLink,
  onShare,
}: ReferralShareDialogProps) {
  const zh = locale === "zh";

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const isQr = mode === "qr";
  const title = isQr
    ? (zh ? "推荐链接二维码" : "Referral link QR code")
    : (zh ? "分享邀请链接" : "Share your invitation link");
  const subtitle = isQr
    ? (zh ? "好友扫码即可打开你的专属邀请链接。" : "Friends can scan the code to open your personal invitation link.")
    : (zh ? "把邀请链接分享给好友。" : "Share your invitation link with friends.");

  return (
    <div className="portal-referral-dialog">
      <ModalFrame
        title={title}
        titleId="portal-referral-dialog-title"
        subtitle={subtitle}
        onClose={onClose}
        closeLabel={zh ? "关闭" : "Close"}
        panelClassName="portal-referral-dialog-panel"
      >
        {isQr ? (
          <div className="portal-referral-dialog__qr">
            {qrImage ? (
              <img src={qrImage} alt={zh ? "推荐链接二维码" : "Referral link QR code"} width={224} height={224} />
            ) : qrFailed ? (
              <p role="status">{zh ? "二维码暂时无法显示，可复制链接分享。" : "The QR code is unavailable. You can still copy the link."}</p>
            ) : (
              <p role="status">{zh ? "正在生成二维码…" : "Generating QR code…"}</p>
            )}
            <p className="portal-referral-dialog__link" title={link}>{link}</p>
            <div className="portal-referral-dialog__actions">
              {qrImage ? (
                <a className="portal-referral-btn portal-referral-btn--secondary" href={qrImage} download="flinkvpn-referral-qr.png">
                  <Download size={16} aria-hidden="true" />{zh ? "保存二维码" : "Save QR code"}
                </a>
              ) : null}
              <button type="button" className="portal-referral-btn portal-referral-btn--primary" onClick={onCopyLink}>
                {copyState === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                {copyState === "copied" ? (zh ? "已复制" : "Copied") : (zh ? "复制链接" : "Copy link")}
              </button>
            </div>
            {copyState === "copy_failed" ? (
              <p role="status">{zh ? "复制失败，请选中链接手动复制。" : "Copy failed. Select the link and copy it manually."}</p>
            ) : null}
          </div>
        ) : (
          <div className="portal-referral-dialog__share">
            <p className="portal-referral-dialog__share-preview">{shareText}</p>
            <p className="portal-referral-dialog__link" title={link}>{link}</p>
            <div className="portal-referral-dialog__actions">
              <button type="button" className="portal-referral-btn portal-referral-btn--primary" onClick={onCopyLink}>
                {copyState === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                {copyState === "copied" ? (zh ? "已复制" : "Copied") : (zh ? "复制链接" : "Copy link")}
              </button>
              {canShare ? (
                <button type="button" className="portal-referral-btn portal-referral-btn--secondary" onClick={onShare}>
                  <Share2 size={16} aria-hidden="true" />{zh ? "系统分享" : "System share"}
                </button>
              ) : null}
              <button type="button" className="portal-referral-btn portal-referral-btn--secondary" onClick={() => onModeChange("qr")}>
                <QrCode size={16} aria-hidden="true" />{zh ? "查看二维码" : "View QR code"}
              </button>
            </div>
            {copyState === "copy_failed" ? (
              <p role="status">{zh ? "复制失败，请选中链接手动复制。" : "Copy failed. Select the link and copy it manually."}</p>
            ) : null}
            {shareFailed ? (
              <p role="status">{zh ? "分享失败，可复制链接分享。" : "Sharing failed. You can still copy the link."}</p>
            ) : null}
          </div>
        )}
      </ModalFrame>
    </div>
  );
}
