(() => {
  const els = {
    connection: document.getElementById("connection"),
    liveBadge: document.getElementById("liveBadge"),
    title: document.getElementById("title"),
    audioBadge: document.getElementById("audioBadge"),
    meterFill: document.getElementById("meterFill"),
    audioDb: document.getElementById("audioDb"),
    silentTimer: document.getElementById("silentTimer"),
    chat: document.getElementById("chat"),
    updated: document.getElementById("updated"),
    colorBars: document.getElementById("colorBars"),
    livePlayer: document.getElementById("livePlayer"),
    stage: document.querySelector(".stage"),
  };

  let lastChatKey = "";
  let lastVideoId = null;
  let silentSinceMs = null;
  let tickTimer = null;

  function showColorBars() {
    lastVideoId = null;
    els.colorBars.hidden = false;
    els.livePlayer.hidden = true;
    els.livePlayer.removeAttribute("src");
  }

  function showLiveEmbed(videoId) {
    els.colorBars.hidden = true;
    els.livePlayer.hidden = false;
    if (lastVideoId === videoId && els.livePlayer.getAttribute("src")) {
      return;
    }
    lastVideoId = videoId;
    const params = new URLSearchParams({
      autoplay: "1",
      mute: "1",
      controls: "1",
      modestbranding: "1",
      rel: "0",
      playsinline: "1",
    });
    els.livePlayer.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${params}`;
  }

  function updatePreview(state) {
    if (state.live && state.videoId) {
      showLiveEmbed(state.videoId);
    } else {
      showColorBars();
    }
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

  function paintSilentTimer() {
    if (silentSinceMs == null) {
      els.silentTimer.hidden = true;
      els.silentTimer.textContent = "";
      els.stage.classList.remove("audio-alert");
      return;
    }
    const elapsed = Date.now() - silentSinceMs;
    els.silentTimer.hidden = false;
    els.silentTimer.textContent = `NO AUDIO ${formatElapsed(elapsed)}`;
    els.stage.classList.add("audio-alert");
  }

  function syncSilentClock(state) {
    const active =
      state.live && state.audio === "silent" && state.silentSince;
    if (active) {
      const next = Date.parse(state.silentSince);
      if (!Number.isNaN(next)) {
        silentSinceMs = next;
      } else if (silentSinceMs == null) {
        silentSinceMs = Date.now();
      }
      if (!tickTimer) {
        tickTimer = setInterval(paintSilentTimer, 250);
      }
      paintSilentTimer();
    } else {
      silentSinceMs = null;
      if (tickTimer) {
        clearInterval(tickTimer);
        tickTimer = null;
      }
      paintSilentTimer();
    }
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

  /** Chat phrases that usually mean viewers can't hear the stream. */
  const NO_SOUND_RE =
    /\b(no\s*sound|no\s*audio|can'?t\s*hear|cannot\s*hear|dont\s*hear|don'?t\s*hear|ain'?t\s*hear|without\s*(sound|audio)|sound\s*(is\s*)?(out|gone|dead|missing|broken)|audio\s*(is\s*)?(out|gone|dead|missing|broken)|mute[d]?|silence|silent|zero\s*volume|no\s*volume|turn\s*(the\s*)?(sound|audio|volume)\s*up|where'?s\s*(the\s*)?(sound|audio)|lost\s*(the\s*)?(sound|audio))\b/i;

  /** Flash no-sound alerts for 10s, then keep solid red. */
  const ALERT_FLASH_MS = 10_000;
  const alertFlashUntil = new Map();

  function isNoSoundAlert(text) {
    return NO_SOUND_RE.test(String(text || ""));
  }

  function renderChatMessage(msg) {
    const row = document.createElement("div");
    row.className = "chat-row";
    const alert = isNoSoundAlert(msg.text);

    if (alert) {
      row.classList.add("chat-alert");
      const now = Date.now();
      if (!alertFlashUntil.has(msg.id)) {
        alertFlashUntil.set(msg.id, now + ALERT_FLASH_MS);
      }
      const until = alertFlashUntil.get(msg.id);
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

  function render(state) {
    if (!state) return;

    const connLabel =
      state.connection === "ok"
        ? state.connectionDetail || "Connected"
        : state.connection === "error"
          ? state.connectionDetail || "Error"
          : state.connectionDetail || "Checking…";
    els.connection.textContent = connLabel;

    els.liveBadge.className = "live-badge";
    if (state.connection === "error" && !state.live) {
      els.liveBadge.textContent = "ERROR";
      els.liveBadge.classList.add("error");
      els.title.textContent = state.connectionDetail || "Check API key / network";
    } else if (state.live) {
      els.liveBadge.textContent = "LIVE";
      els.liveBadge.classList.add("live");
      els.title.textContent = state.title || "Live stream";
    } else if (state.connection === "checking") {
      els.liveBadge.textContent = "CHECKING";
      els.liveBadge.classList.add("checking");
      els.title.textContent = "Looking for a live broadcast…";
    } else {
      els.liveBadge.textContent = "OFFLINE";
      els.liveBadge.classList.add("offline");
      els.title.textContent = "Channel is not live right now";
    }

    updatePreview(state);

    els.audioBadge.className = "audio-badge";
    els.meterFill.classList.remove("silent");
    if (!state.live) {
      els.audioBadge.textContent = "AUDIO —";
      els.audioBadge.classList.add("unknown");
      els.meterFill.style.width = "0%";
      els.audioDb.textContent = "";
    } else if (state.audio === "ok") {
      els.audioBadge.textContent = "AUDIO OK";
      els.audioBadge.classList.add("ok");
    } else if (state.audio === "silent") {
      els.audioBadge.textContent = "NO AUDIO";
      els.audioBadge.classList.add("silent");
      els.meterFill.classList.add("silent");
    } else if (state.audio === "unavailable") {
      els.audioBadge.textContent = "AUDIO ?";
      els.audioBadge.classList.add("unavailable");
      els.meterFill.style.width = "0%";
      els.audioDb.textContent = "meter offline";
    } else {
      els.audioBadge.textContent = "AUDIO …";
      els.audioBadge.classList.add("unknown");
    }

    if (state.live && typeof state.audioDb === "number") {
      const pct = Math.max(0, Math.min(100, ((state.audioDb + 60) / 60) * 100));
      els.meterFill.style.width = `${pct}%`;
      els.audioDb.textContent = `${state.audioDb.toFixed(1)} dB`;
    }

    syncSilentClock(state);

    const chat = Array.isArray(state.chat) ? state.chat : [];
    const chatKey = chat.map((m) => m.id).join("|");
    if (chatKey !== lastChatKey) {
      lastChatKey = chatKey;
      els.chat.replaceChildren();
      if (!state.live) {
        const empty = document.createElement("p");
        empty.className = "chat-empty";
        empty.textContent = "Chat appears when the stream is live.";
        els.chat.appendChild(empty);
      } else if (chat.length === 0) {
        const empty = document.createElement("p");
        empty.className = "chat-empty";
        empty.textContent = "Waiting for chat messages…";
        els.chat.appendChild(empty);
      } else {
        const keep = new Set(chat.map((m) => m.id));
        for (const id of [...alertFlashUntil.keys()]) {
          if (!keep.has(id)) alertFlashUntil.delete(id);
        }
        for (const msg of chat) {
          els.chat.appendChild(renderChatMessage(msg));
        }
        els.chat.scrollTop = els.chat.scrollHeight;
      }
    }

    try {
      const t = new Date(state.updatedAt);
      els.updated.textContent = `Updated ${t.toLocaleTimeString()}`;
    } catch {
      els.updated.textContent = "Updated —";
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
      els.connection.textContent = "Reconnecting…";
      es.close();
      setTimeout(connect, 2000);
    };
  }

  showColorBars();

  fetch("/api/state")
    .then((r) => r.json())
    .then(render)
    .catch(() => {
      els.connection.textContent = "Waiting for server…";
      showColorBars();
    })
    .finally(connect);
})();
