/**
 * Normalize a Facebook page URL or vanity name.
 */
export interface FacebookPageRef {
  input: string;
  vanity: string;
  pageUrl: string;
}

export function normalizeFacebookPage(input: string): FacebookPageRef {
  const raw = input.trim();
  if (!raw) {
    throw new Error("FACEBOOK_PAGE_URL is empty");
  }

  const urlMatch = raw.match(
    /^https?:\/\/(?:www\.|m\.|mbasic\.)?facebook\.com\/([^/?#]+)/i,
  );
  if (urlMatch) {
    let vanity = decodeURIComponent(urlMatch[1]!);
    if (vanity === "profile.php") {
      throw new Error("Use a page vanity URL, not profile.php");
    }
    // Strip trailing path segments if full video URL was pasted
    if (["watch", "reel", "share", "story.php"].includes(vanity)) {
      throw new Error("Paste the Facebook Page URL (not a single video link)");
    }
    return {
      input: raw,
      vanity,
      pageUrl: `https://www.facebook.com/${vanity}`,
    };
  }

  const vanity = raw.replace(/^@/, "").replace(/\/$/, "");
  return {
    input: raw,
    vanity,
    pageUrl: `https://www.facebook.com/${vanity}`,
  };
}
