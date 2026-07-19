(() => {
  const els = {
    connection: document.getElementById("connection"),
    liveBadge: document.getElementById("liveBadge"),
    title: document.getElementById("title"),
    audioBadge: document.getElementById("audioBadge"),
    meterFill: document.getElementById("meterFill"),
    audioDb: document.getElementById("audioDb"),
    chat: document.getElementById("chat"),
    updated: document.getElementById("updated"),
    colorBars: document.getElementById("colorBars"),
    livePlayer: document.getElementById("livePlayer"),
  };

  let lastChatKey = "";
  let lastVideoId = null;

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
        for (const msg of chat) {
          const row = document.createElement("div");
          row.className = "chat-row";
          const author = document.createElement("span");
          author.className = "chat-author";
          author.textContent = msg.author;
          const text = document.createElement("span");
          text.className = "chat-text";
          text.textContent = msg.text;
          row.append(author, text);
          els.chat.appendChild(row);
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

  // Default offline look before first state arrives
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
