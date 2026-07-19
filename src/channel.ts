/**
 * Normalize a YouTube channel handle, UC… id, or URL into useful forms.
 */
export interface ChannelRef {
  /** Original trimmed input */
  input: string;
  /** @handle if known, else empty */
  handle: string;
  /** UC… if known, else empty */
  channelId: string;
  /** Best URL to open /live on */
  liveUrl: string;
  /** Watch/channel home URL for display */
  channelUrl: string;
}

export function normalizeChannel(input: string): ChannelRef {
  const raw = input.trim();
  if (!raw) {
    throw new Error("YOUTUBE_CHANNEL is empty — set a handle, channel ID, or URL");
  }

  // Full URL
  const urlMatch = raw.match(
    /^https?:\/\/(?:www\.)?youtube\.com\/(channel\/(UC[\w-]{22})|@([\w.-]+)|c\/([\w.-]+)|user\/([\w.-]+))\/?/i,
  );
  if (urlMatch) {
    if (urlMatch[2]) {
      const channelId = urlMatch[2];
      return {
        input: raw,
        handle: "",
        channelId,
        liveUrl: `https://www.youtube.com/channel/${channelId}/live`,
        channelUrl: `https://www.youtube.com/channel/${channelId}`,
      };
    }
    const handle = urlMatch[3] || urlMatch[4] || urlMatch[5] || "";
    const at = handle.startsWith("@") ? handle : `@${handle}`;
    return {
      input: raw,
      handle: at,
      channelId: "",
      liveUrl: `https://www.youtube.com/${at}/live`,
      channelUrl: `https://www.youtube.com/${at}`,
    };
  }

  if (/^UC[\w-]{22}$/.test(raw)) {
    return {
      input: raw,
      handle: "",
      channelId: raw,
      liveUrl: `https://www.youtube.com/channel/${raw}/live`,
      channelUrl: `https://www.youtube.com/channel/${raw}`,
    };
  }

  const handle = raw.startsWith("@") ? raw : `@${raw}`;
  return {
    input: raw,
    handle,
    channelId: "",
    liveUrl: `https://www.youtube.com/${handle}/live`,
    channelUrl: `https://www.youtube.com/${handle}`,
  };
}
