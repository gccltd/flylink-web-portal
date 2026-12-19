/**
 * Resolve a public/ asset path against the Vite base.
 *
 * The desktop portal is served under /web/ (base "/web/") behind
 * portal.flinkvpn.com, whose root belongs to the mobile app — a
 * root-absolute "/assets/..." URL 404s there. Prefixing with
 * BASE_URL keeps the asset inside this app's mount in every build
 * (desktop /web/, legacy portal /).
 */
export function publicAssetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || "/";
  return `${base.replace(/\/?$/, "/")}${path.replace(/^\//, "")}`;
}
