/**
 * Public image variants for API-served listing photos (P6-IMAGE-04).
 *
 * The backend serves an approved image at `/api/v1/listings/<slug>/media/<id>`
 * and can serve a generated WebP variant of it through the optional `v`
 * parameter. A missing variant falls back to the original bytes on the server,
 * so a URL that names a variant is always safe to use.
 *
 * Only those same-origin API paths are touched. Local legacy images (data URLs,
 * `/videos/...`, old localStorage entries) are returned unchanged, so they are
 * never routed through the variant system.
 */

export type PublicMediaVariant = "thumb" | "medium" | "large";

export const PUBLIC_MEDIA_VARIANTS = ["thumb", "medium", "large"] as const;

/** Maximum side of each generated variant, matching the backend generator. */
export const PUBLIC_MEDIA_VARIANT_WIDTHS: Readonly<Record<PublicMediaVariant, number>> = {
  thumb: 320,
  medium: 800,
  large: 1600,
};

/** The exact public delivery path the backend builds, with no query string. */
const API_MEDIA_PATH = /^\/api\/v1\/listings\/[^/?#]+\/media\/[^/?#]+$/;

/** True only for a same-origin public API media URL. */
export function isPublicApiMediaUrl(url: string): boolean {
  return API_MEDIA_PATH.test(url);
}

/**
 * URL of one variant of an API image.
 *
 * Any other URL (local legacy image, already-parameterized URL, absolute URL) is
 * returned unchanged so nothing unrelated is rewritten.
 */
export function mediaVariantUrl(url: string, variant: PublicMediaVariant): string {
  if (!isPublicApiMediaUrl(url)) return url;
  return `${url}?v=${variant}`;
}

/**
 * `srcSet` for an API image, or `undefined` for anything else.
 *
 * `undefined` keeps `<img srcSet={undefined}>` out of the markup, so local
 * images and images with no known widths behave exactly as before.
 */
export function mediaVariantSrcSet(
  url: string,
  variants: readonly PublicMediaVariant[] = ["thumb", "medium", "large"],
): string | undefined {
  if (!isPublicApiMediaUrl(url) || variants.length === 0) return undefined;

  return variants
    .map((variant) => `${url}?v=${variant} ${PUBLIC_MEDIA_VARIANT_WIDTHS[variant]}w`)
    .join(", ");
}
