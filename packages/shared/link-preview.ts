/** What `GET /api/link-preview?url=` answers for a link in chat. Every field is plain text, never markup. */
export interface LinkPreview {
  /** The page the preview describes, after redirects. */
  url: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  /** Served by this server (`/api/link-preview/image/<id>`), never the site's own address. */
  image: { src: string; width: number | null; height: number | null; /** A picture with a see-through ground, as a logo has. */ logo?: true } | null;
  /** The page is a video, so the image is its poster. */
  video: boolean;
  /** What a shop's page publishes about the product it sells. */
  product?: LinkProduct;
}

export interface LinkProduct {
  name: string | null;
  /** The shop's own https address of the photo, unlike `image`. */
  photo: string | null;
  price: { amount: number; /** ISO 4217. */ currency: string } | null;
  rating: { /** Out of 5. */ value: number; count: number | null } | null;
  /** The page says it cannot be bought now. */
  soldOut: boolean;
}

const ALWAYS_PERSONAL = /^(?:log-?(?:in|out)|sign-?(?:in|up|on|out)|authorize|unsubscribe|opt-?out|magic-?link|one-time|(?:verify|confirm|activate|reset|change)-?(?:e?mail|password|account|address)|(?:e?mail|password|account)-?(?:verification|confirmation|activation|reset))$/i;
const ACTS_WITH_A_KEY = /^(?:activate|activation|verify|verification|confirm|confirmation|invite|invitation|reset)$/i;
const PERSONAL_HOST = /^(?:log-?in|sign-?in|auth|sso|accounts?)\./i;
const KEY = /^(?:token|access_token|id_token|otp|password|sig|signature|secret|ticket|invite|x-amz-signature)$/i;
const looksLikeAKey = (step: string | undefined) => step !== undefined && (step.length >= 16 || /\d/.test(step));

export function isPersonalLink(url: URL): boolean {
  const steps = url.pathname.split("/").filter(Boolean).map((step) => step.replace(/\.\w{2,5}$/, "").replaceAll("_", "-"));
  const asked = [...url.searchParams];
  return PERSONAL_HOST.test(url.hostname)
    || steps.some((step, index) => ALWAYS_PERSONAL.test(step) || (ACTS_WITH_A_KEY.test(step) && (asked.length > 0 || looksLikeAKey(steps[index + 1]))))
    || asked.some(([key, value]) => KEY.test(key) || ALWAYS_PERSONAL.test(value) || ACTS_WITH_A_KEY.test(value));
}

export const LINK_PREVIEW_IMAGE_PATH = "/api/link-preview/image/";
