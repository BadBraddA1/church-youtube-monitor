(() => {
  const ALERT_FLASH_MS = 10_000;
  const NO_SOUND_RE =
    /\b(no\s*sound|no\s*audio|can'?t\s*hear|cannot\s*hear|dont\s*hear|don'?t\s*hear|ain'?t\s*hear|without\s*(sound|audio)|sound\s*(is\s*)?(out|gone|dead|missing|broken)|audio\s*(is\s*)?(out|gone|dead|missing|broken)|mute[d]?|silence|silent|zero\s*volume|no\s*volume|turn\s*(the\s*)?(sound|audio|volume)\s*up|where'?s\s*(the\s*)?(sound|audio)|lost\s*(the\s*)?(sound|audio))\b/i;

  const panels = {
    youtube: bindPanel(document.getElementById("panel-youtube")),
    facebook: bindPanel(document.getElementById("panel-facebook")),
  };
  const platformsEl = document.querySelector(".platforms");
  const updatedEl = document.getElementById("updated");
  const clockEl = document.getElementById("clock");
  const clockDateEl = document.getElementById("clock-date");
  const channelLineEl = document.getElementById("channel-line");

  const alertFlashUntil = new Map();
  const lastChatKey = { youtube: "", facebook: "" };
  const lastVideoKey = { youtube: null, facebook: null };
  const silentSinceMs = { youtube: null, facebook: null };
  const tickTimers = { youtube: null, facebook: null };

  function bindPanel(root) {
    const q = (name) => root.querySelector(`[data-el="${name}"]`);
    return {
      root,
      connection: q("connection"),
      liveBadge: q("liveBadge"),
      title: q("title"),
      colorBars: q("colorBars"),
      livePlayer: q("livePlayer"),
      pagePlugin: q("pagePlugin"),
      audioBadge: q("audioBadge"),
      meterFill: q("meterFill"),
      audioDb: q("audioDb"),
      silentTimer: q("silentTimer"),
      chat: q("chat"),
    };
  }

  function formatElapsed(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function formatChatTime(iso) {
    try {
      return new Date(iso).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      return "";
    }
  }

  function isNoSoundAlert(text) {
    return NO_SOUND_RE.test(String(text || ""));
  }

  function renderChatMessage(platformId, msg) {
    const row = document.createElement("div");
    row.className = "chat-row";
    const alert = isNoSoundAlert(msg.text);
    const key = `${platformId}:${msg.id}`;

    if (alert) {
      row.classList.add("chat-alert");
      const now = Date.now();
      if (!alertFlashUntil.has(key)) {
        alertFlashUntil.set(key, now + ALERT_FLASH_MS);
      }
      const until = alertFlashUntil.get(key);
      if (now < until) {
        row.classList.add("chat-alert-flash");
        window.setTimeout(() => {
          row.classList.remove("chat-alert-flash");
        }, until - now);
      }
    }

    const time = document.createElement("span");
    time.className = "chat-time";
    time.textContent = formatChatTime(msg.publishedAt);
    time.title = msg.publishedAt || "";

    const author = document.createElement("span");
    author.className = "chat-author";
    author.textContent = msg.author;

    const text = document.createElement("span");
    text.className = "chat-text";
    text.textContent = msg.text;

    row.append(time, author, text);
    return row;
  }

  function showColorBars(panel) {
    if (panel.colorBars) panel.colorBars.hidden = false;
    if (panel.livePlayer) {
      panel.livePlayer.hidden = true;
      panel.livePlayer.removeAttribute("src");
    }
    if (panel.pagePlugin) panel.pagePlugin.hidden = true;
  }

  function showYoutubeEmbed(panel, videoId) {
    if (panel.colorBars) panel.colorBars.hidden = true;
    if (panel.pagePlugin) panel.pagePlugin.hidden = true;
    panel.livePlayer.hidden = false;
    if (lastVideoKey.youtube === videoId && panel.livePlayer.getAttribute("src")) {
      return;
    }
    lastVideoKey.youtube = videoId;
    const params = new URLSearchParams({
      autoplay: "1",
      mute: "1",
      controls: "1",
      modestbranding: "1",
      rel: "0",
      playsinline: "1",
    });
    panel.livePlayer.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${params}`;
  }

  function showFacebookEmbed(panel, state) {
    if (panel.colorBars) panel.colorBars.hidden = true;
    if (state.live && state.videoUrl) {
      if (panel.pagePlugin) panel.pagePlugin.hidden = true;
      panel.livePlayer.hidden = false;
      const key = state.videoUrl;
      if (lastVideoKey.facebook === key && panel.livePlayer.getAttribute("src")) {
        return;
      }
      lastVideoKey.facebook = key;
      const src = new URL("https://www.facebook.com/plugins/video.php");
      src.searchParams.set("href", state.videoUrl);
      src.searchParams.set("show_text", "false");
      src.searchParams.set("autoplay", "true");
      src.searchParams.set("mute", "0");
      src.searchParams.set("width", "1280");
      src.searchParams.set("height", "720");
      panel.livePlayer.src = src.toString();
      return;
    }

    // Offline: Facebook Page Plugin
    panel.livePlayer.hidden = true;
    panel.livePlayer.removeAttribute("src");
    lastVideoKey.facebook = null;
    if (panel.pagePlugin && state.pageUrl) {
      panel.pagePlugin.hidden = false;
      const src = new URL("https://www.facebook.com/plugins/page.php");
      src.searchParams.set("href", state.pageUrl);
      src.searchParams.set("tabs", "timeline");
      src.searchParams.set("width", "500");
      src.searchParams.set("height", "400");
      src.searchParams.set("small_header", "true");
      src.searchParams.set("adapt_container_width", "true");
      src.searchParams.set("hide_cover", "false");
      src.searchParams.set("show_facepile", "false");
      if (panel.pagePlugin.getAttribute("src") !== src.toString()) {
        panel.pagePlugin.src = src.toString();
      }
      if (panel.colorBars) panel.colorBars.hidden = true;
    } else {
      showColorBars(panel);
    }
  }

  function paintSilentTimer(id) {
    const panel = panels[id];
    const since = silentSinceMs[id];
    if (since == null) {
      panel.silentTimer.hidden = true;
      panel.silentTimer.textContent = "";
      panel.root.classList.remove("audio-alert");
      return;
    }
    panel.silentTimer.hidden = false;
    panel.silentTimer.textContent = `NO AUDIO ${formatElapsed(Date.now() - since)}`;
    panel.root.classList.add("audio-alert");
  }

  function syncSilentClock(id, state) {
    const active = state.live && state.audio === "silent" && state.silentSince;
    if (active) {
      const next = Date.parse(state.silentSince);
      if (!Number.isNaN(next)) silentSinceMs[id] = next;
      else if (silentSinceMs[id] == null) silentSinceMs[id] = Date.now();
      if (!tickTimers[id]) {
        tickTimers[id] = setInterval(() => paintSilentTimer(id), 250);
      }
      paintSilentTimer(id);
    } else {
      silentSinceMs[id] = null;
      if (tickTimers[id]) {
        clearInterval(tickTimers[id]);
        tickTimers[id] = null;
      }
      paintSilentTimer(id);
    }
  }

  function renderPlatform(id, state) {
    const panel = panels[id];
    if (!panel) return;

    if (!state || state.enabled === false) {
      panel.root.hidden = true;
      return;
    }
    panel.root.hidden = false;

    panel.connection.textContent =
      state.connection === "ok"
        ? state.connectionDetail || "Connected"
        : state.connection === "error"
          ? state.connectionDetail || "Error"
          : state.connectionDetail || "Checking…";

    panel.liveBadge.className = "live-badge";
    if (state.connection === "error" && !state.live) {
      panel.liveBadge.textContent = "ERROR";
      panel.liveBadge.classList.add("error");
      panel.title.textContent = state.connectionDetail || "Check config";
    } else if (state.live) {
      panel.liveBadge.textContent = "LIVE";
      panel.liveBadge.classList.add("live");
      panel.title.textContent = state.title || "Live stream";
    } else if (state.connection === "checking") {
      panel.liveBadge.textContent = "CHECKING";
      panel.liveBadge.classList.add("checking");
      panel.title.textContent = "Looking for a live broadcast…";
    } else {
      panel.liveBadge.textContent = "OFFLINE";
      panel.liveBadge.classList.add("offline");
      panel.title.textContent =
        id === "facebook" && state.pageUrl
          ? "Page timeline (not live)"
          : "Channel is not live right now";
    }

    if (id === "youtube") {
      if (state.live && state.videoId) showYoutubeEmbed(panel, state.videoId);
      else {
        lastVideoKey.youtube = null;
        showColorBars(panel);
      }
    } else {
      showFacebookEmbed(panel, state);
    }

    panel.audioBadge.className = "audio-badge";
    panel.meterFill.classList.remove("silent");
    panel.root.classList.remove("audio-alert");
    if (!state.live) {
      panel.audioBadge.textContent = "AUDIO —";
      panel.audioBadge.classList.add("unknown");
      panel.meterFill.style.transform = "scaleX(0)";
      panel.audioDb.textContent = "";
    } else if (state.audio === "ok") {
      panel.audioBadge.textContent = "AUDIO OK";
      panel.audioBadge.classList.add("ok");
    } else if (state.audio === "silent") {
      panel.audioBadge.textContent = "NO AUDIO";
      panel.audioBadge.classList.add("silent");
      panel.meterFill.classList.add("silent");
      panel.root.classList.add("audio-alert");
    } else if (state.audio === "unavailable") {
      panel.audioBadge.textContent = "AUDIO ?";
      panel.audioBadge.classList.add("unavailable");
      panel.meterFill.style.transform = "scaleX(0)";
      panel.audioDb.textContent = "meter offline";
    } else {
      panel.audioBadge.textContent = "AUDIO …";
      panel.audioBadge.classList.add("unknown");
    }

    if (state.live && typeof state.audioDb === "number") {
      const pct = Math.max(0, Math.min(100, ((state.audioDb + 60) / 60) * 100));
      panel.meterFill.style.transform = `scaleX(${pct / 100})`;
      panel.audioDb.textContent = `${state.audioDb.toFixed(1)} dB`;
    } else if (state.live && state.audio !== "unavailable") {
      panel.meterFill.style.transform = "scaleX(0)";
    }

    syncSilentClock(id, state);

    const chat = Array.isArray(state.chat) ? state.chat : [];
    const chatKey = chat.map((m) => m.id).join("|");
    if (chatKey !== lastChatKey[id]) {
      lastChatKey[id] = chatKey;
      panel.chat.replaceChildren();
      if (!state.live) {
        const empty = document.createElement("p");
        empty.className = "chat-empty";
        empty.textContent =
          id === "facebook"
            ? "Comments appear when Facebook is live (Graph token recommended)."
            : "Chat appears when the stream is live.";
        panel.chat.appendChild(empty);
      } else if (chat.length === 0) {
        const empty = document.createElement("p");
        empty.className = "chat-empty";
        empty.textContent =
          id === "facebook" && !chat.length
            ? "Waiting for comments… (needs FACEBOOK_ACCESS_TOKEN)"
            : "Waiting for chat messages…";
        panel.chat.appendChild(empty);
      } else {
        const keep = new Set(chat.map((m) => `${id}:${m.id}`));
        for (const key of [...alertFlashUntil.keys()]) {
          if (key.startsWith(`${id}:`) && !keep.has(key)) {
            alertFlashUntil.delete(key);
          }
        }
        for (const msg of chat) {
          panel.chat.appendChild(renderChatMessage(id, msg));
        }
        panel.chat.scrollTop = panel.chat.scrollHeight;
      }
    }
  }

  function paintClock() {
    const now = new Date();
    clockEl.textContent = now.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    });
    if (clockDateEl) {
      clockDateEl.textContent = now.toLocaleDateString([], {
        weekday: "long",
        month: "long",
        day: "numeric",
      });
    }
  }

  function render(state) {
    if (!state) return;

    const yt = state.youtube;
    const fb = state.facebook;
    const ytOn = yt && yt.enabled !== false;
    const fbOn = fb && fb.enabled !== false;

    platformsEl.classList.toggle("single", !(ytOn && fbOn));
    renderPlatform("youtube", yt);
    renderPlatform("facebook", fb);

    if (channelLineEl) {
      if (ytOn && !fbOn) {
        channelLineEl.textContent = yt.label
          ? `example church · ${yt.label}`
          : "example church · YouTube";
      } else if (ytOn && fbOn) {
        channelLineEl.textContent = "example church · YouTube + Facebook";
      } else if (fbOn) {
        channelLineEl.textContent = fb.label
          ? `example church · ${fb.label}`
          : "example church · Facebook";
      } else {
        channelLineEl.textContent = "example church";
      }
    }

    try {
      updatedEl.textContent = `Updated ${new Date(state.updatedAt).toLocaleTimeString()}`;
    } catch {
      updatedEl.textContent = "Updated —";
    }
  }

  function connect() {
    const es = new EventSource("/api/events");
    es.addEventListener("state", (ev) => {
      try {
        render(JSON.parse(ev.data));
      } catch (err) {
        console.error(err);
      }
    });
    es.onerror = () => {
      clockEl.textContent = "Reconnecting…";
      es.close();
      setTimeout(connect, 2000);
    };
  }

  paintClock();
  setInterval(paintClock, 1000);

  fetch("/api/state")
    .then((r) => r.json())
    .then(render)
    .catch(() => {
      clockEl.textContent = "Waiting for server…";
      if (clockDateEl) clockDateEl.textContent = "";
    })
    .finally(connect);
})();
