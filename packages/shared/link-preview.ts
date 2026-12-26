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

export const LINK_PREVIEW_IMAGE_PATH = "/api/link-preview/image/";
