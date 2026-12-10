# Source authority registration (W-001, scheme A, 2026-12-10)

One brand, one account set, one subscription-entitlement set, one
order/wallet ledger. `flinkvpn.com` acquires; Portal transacts.

| Formal app | Sole source authority | Frozen / other source |
|---|---|---|
| Marketing site `flinkvpn.com` | `gccltd/gccwebos-site` | core repo `admin/dist-site` build line frozen for site features |
| Web Portal | `gccltd/flylink-web-portal` (this repo) | core repo `admin/portal-web` + `admin/portal` frozen; porting source only |
| Mobile Portal | `gccltd/gccwebos-mobile` | — |
| Android | `FlyLink-com/gccwebos-android` | `feilian-vpn-releases` role UNKNOWN, registered only |
| Core control plane / Admin / BFF / Worker / D1 | `FlyLink-com/proxy-gateway-minimal` | old BWH Server retirement follows the payment-callback line; not closed here |
| Relay | UNKNOWN host — must be registered before any production switch | do not create a new relay or change forwarding before registration |

Rules: frozen sources accept security fixes only; new features land in
the authority repo; a fix in a frozen source that is still needed must
be ported to the authority repo. Production switching additionally
requires the Vercel domain–project–Git triple to be verified live;
until then this registration authorizes code/preview only, not a
production entry switch, DNS change, ad change, or payment-callback
change.
