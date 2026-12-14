/* ==========================================================================
   Direction 1: Bottom Corridor & Live Ticker — Interactive Logic
   ========================================================================== */
(function () {
  "use strict";

  const SELF_USER = {
    name: "yardtester",
    level: 38,
    alliance: "FANG",
    title: "Wave Breaker",
    avatarColor: "#3d7a5a",
    initials: "YT",
    country: "sg"
  };

  const ROOMS = [
    {
      id: "global",
      label: "Global",
      short: "GLB",
      notice: "Global is English — switch to Country for your own language.",
      placeholder: "Say something to Global..."
    },
    {
      id: "country",
      label: "Country",
      short: "SG",
      notice: "Singapore & SEA yard builders — country flags shown.",
      placeholder: "Message Country chat..."
    },
    {
      id: "alliance",
      label: "Alliance",
      short: "FANG",
      notice: "[FANG] Fang Pack — war rallying active (no Report in Alliance).",
      placeholder: "Message [FANG] Alliance..."
    },
    {
      id: "inferno",
      label: "Inferno",
      short: "INF",
      notice: "Inferno Realm — magma raids & Outpost scouting.",
      placeholder: "Message Inferno..."
    }
  ];

  // 20 realistic Global messages (levels 3–84, titles, GM, Mod, ~198-char message, @yardtester, short gg/lol)
  const INITIAL_MESSAGES = {
    global: [
      { id: "g1", name: "Grimbolt", level: 67, alliance: "OOZE", title: "Goo Baron", avatarColor: "#6f4a8e", initials: "GB", text: "Anyone else stacking Laser Towers around their Silo cluster this week?" },
      { id: "g2", name: "Zilch88", level: 3, alliance: "", title: "", avatarColor: "#4f7c3c", initials: "Z8", text: "hi! just started today, how do i get more twigs fast?" },
      { id: "g3", name: "BrambleSnap", level: 28, alliance: "CLAW", title: "", avatarColor: "#b5692b", initials: "BS", text: "Upgrade your Twig Snappers first @Zilch88 and clear the mushrooms around your lawn." },
      { id: "g4", name: "Vexilla", level: 79, alliance: "FANG", title: "Krallen Keeper", avatarColor: "#a83d4c", initials: "VX", text: "Shoutout to whoever left 400k Twigs outside their walls, much love." },
      { id: "g5", name: "TuskBite", level: 44, alliance: "", title: "Pumpkin King", avatarColor: "#c96e18", initials: "TB", text: "lol" },
      { id: "g6", name: "Korrak", level: 72, alliance: "ZAP", title: "Wall Crusher", avatarColor: "#2d6b8e", initials: "KR", text: "Test-ran a funnel trap with dual Railguns and it shredded 40 Ickies before they touched the Town Hall." },
      { id: "g7", name: "Nookling", level: 19, alliance: "", title: "", avatarColor: "#788535", initials: "NK", text: "Stealing that funnel layout immediately @Korrak" },
      { id: "g8", name: "MireWarden", level: 61, alliance: "CLAW", title: "Deep Diver", avatarColor: "#2c7a72", initials: "MW", text: "Anybody recruiting active 55+ raiders for the weekend map push?" },
      { id: "g9", name: "PebbleJaw", level: 14, alliance: "", title: "", avatarColor: "#8c6142", initials: "PJ", text: "gg" },
      { id: "g10", name: "Sinderpaw", level: 55, alliance: "PYRO", title: "", avatarColor: "#b84523", initials: "SP", text: "Can confirm the new Putty storage cap feels way nicer for overnight upgrades." },
      { id: "g11", name: "Mossfang", level: 47, alliance: "CLAW", title: "Deep Diver", avatarColor: "#35785c", initials: "MF", text: "Quick tip for anyone struggling with Map Outpost 7: bring 12 Eye-ras to snipe the outer Sniper Towers, hold 2 D.A.V.E.s for the south wall breach, then send your Champ straight through the gap once the mortar fires." },
      { id: "g12", name: "RumbleTusk", level: 84, alliance: "ZAP", title: "Wave Breaker", avatarColor: "#41578a", initials: "RT", text: "Bait the enemy Champ with two cheap Pokeys first!" },
      { id: "g13", name: "Fizzlewig", level: 34, alliance: "OOZE", title: "", avatarColor: "#8f4e6d", initials: "FW", text: "Does double hatch stack with shiny boosts?" },
      { id: "g14", name: "GM_Gorgon", level: 80, alliance: "", title: "Realm Architect", staff: "GM", avatarColor: "#1f7d3a", initials: "GM", text: "Monster Weekend double-hatch starts in 2 hours! Guard your silos." },
      { id: "g15", name: "Mod_Thistle", level: 63, alliance: "", title: "Peacekeeper", staff: "MOD", avatarColor: "#2267a8", initials: "MD", text: "Yep @Fizzlewig — half train time + shiny rushes stack!" },
      { id: "g16", name: "BrambleSnap", level: 28, alliance: "CLAW", title: "", avatarColor: "#b5692b", initials: "BS", text: "Okay crisis averted, my Twigs are safe lol" },
      { id: "g17", name: "Cinderhorn", level: 82, alliance: "PYRO", title: "Krallen Keeper", avatarColor: "#9c3e26", initials: "CH", text: "Hey @yardtester saw your yard on the map, trade defense replays?" },
      { id: "g18", name: "Skreech", level: 49, alliance: "FANG", title: "Pumpkin King", avatarColor: "#5c6e32", initials: "SK", text: "gg wp everyone, good luck on the hatch event!" },
      { id: "g19", name: "GloopDrop", level: 22, alliance: "", title: "", avatarColor: "#3a7d8a", initials: "GD", text: "nice!" },
      { id: "g20", name: "yardtester", level: 38, alliance: "FANG", title: "Wave Breaker", avatarColor: "#3d7a5a", initials: "YT", text: "Sure @Cinderhorn, sending my replay after Hatchery!" }
    ],
    country: [
      { id: "c1", name: "MerlionPaw", level: 64, alliance: "FANG", title: "Wave Breaker", country: "sg", avatarColor: "#b8333a", initials: "MP", text: "Morning SG squad! Anyone pushing the 10pm hatch window?" },
      { id: "c2", name: "KayaClaw", level: 41, alliance: "OOZE", title: "", country: "sg", avatarColor: "#3c7a52", initials: "KC", text: "Ready lah, silos maxed and shield expires at 9:45." },
      { id: "c3", name: "DurianRex", level: 73, alliance: "CLAW", title: "Pumpkin King", country: "my", avatarColor: "#9a6c1a", initials: "DR", text: "Checking in from across the causeway! Good luck tonight." },
      { id: "c4", name: "ManilaFang", level: 52, alliance: "PYRO", title: "Deep Diver", country: "ph", avatarColor: "#2e5c9e", initials: "MF", text: "Yo @yardtester our SEA alliance bracket is stacked this week!" },
      { id: "c5", name: "ChangiZap", level: 29, alliance: "", title: "", country: "sg", avatarColor: "#69528f", initials: "CZ", text: "gg" }
    ],
    alliance: [
      { id: "a1", name: "Vexilla", level: 79, alliance: "FANG", title: "Krallen Keeper", avatarColor: "#a83d4c", initials: "VX", text: "War starts in 90 mins. Claim your targets on the sheet before hitting." },
      { id: "a2", name: "Skreech", level: 49, alliance: "FANG", title: "Pumpkin King", avatarColor: "#5c6e32", initials: "SK", text: "I can clear #4 and #5 if someone donates 6 Eyera scouts." },
      { id: "a3", name: "MerlionPaw", level: 64, alliance: "FANG", title: "Wave Breaker", avatarColor: "#b8333a", initials: "MP", text: "Sent! Check your Monster Bunker." },
      { id: "a4", name: "IronSnout", level: 58, alliance: "FANG", title: "", avatarColor: "#4b627a", initials: "IS", text: "@yardtester can you hold cleanup on #7 if my Champ stalls?" },
      { id: "a5", name: "yardtester", level: 38, alliance: "FANG", title: "Wave Breaker", avatarColor: "#3d7a5a", initials: "YT", text: "On it, got a full Fomor wave queued." }
    ],
    inferno: [
      { id: "i1", name: "AshFang", level: 76, alliance: "PYRO", title: "Krallen Keeper", avatarColor: "#b83d14", initials: "AF", text: "Magma core #12 just flipped — watch the north volcano lane." },
      { id: "i2", name: "Cinderhorn", level: 82, alliance: "PYRO", title: "Krallen Keeper", avatarColor: "#9c3e26", initials: "CH", text: "Bringing Lava Gorgo + 15 Malgogs to crack the obsidian gate." },
      { id: "i3", name: "SlagMite", level: 48, alliance: "ZAP", title: "", avatarColor: "#7d4a26", initials: "SM", text: "Anyone trading brimstone coordinates for outpost 4?" },
      { id: "i4", name: "RumbleTusk", level: 84, alliance: "ZAP", title: "Wave Breaker", avatarColor: "#41578a", initials: "RT", text: "gg clean wipe!" }
    ]
  };

  const state = {
    look: "modern",
    viewState: "open",
    room: "global",
    unread: { global: 0, country: 4, alliance: 3, inferno: 2 },
    dismissedNotice: { global: false, country: false, alliance: false, inferno: false },
    mutedPlayers: new Set(),
    friends: new Set(["Skreech", "Vexilla"]),
    messages: JSON.parse(JSON.stringify(INITIAL_MESSAGES)),
    activeCardMsg: null
  };

  // DOM refs
  const htmlEl = document.documentElement;
  const hudStage = document.getElementById("hud-stage");
  const yardRipples = document.getElementById("yard-ripples");
  const toastEl = document.getElementById("toast");
  const tickerBar = document.getElementById("ticker-bar");
  const tickerLines = document.getElementById("ticker-lines");
  const tickerUnread = document.getElementById("ticker-unread");
  const tickerMentionDot = document.getElementById("ticker-mention-dot");
  const roomTabsEl = document.getElementById("room-tabs");
  const roomNoticeEl = document.getElementById("room-notice");
  const roomNoticeText = document.getElementById("room-notice-text");
  const roomNoticeClose = document.getElementById("room-notice-close");
  const messageListEl = document.getElementById("message-list");
  const composerForm = document.getElementById("composer");
  const composerInput = document.getElementById("composer-input");
  const charCountEl = document.getElementById("char-count");
  const btnCollapse = document.getElementById("btn-collapse");
  const btnFullscreen = document.getElementById("btn-fullscreen");
  const btnExitFull = document.getElementById("btn-exit-full");
  const cardBackdrop = document.getElementById("card-backdrop");
  const playerCard = document.getElementById("player-card");
  const pcAvatar = document.getElementById("pc-avatar");
  const pcStaff = document.getElementById("pc-staff");
  const pcFlag = document.getElementById("pc-flag");
  const pcName = document.getElementById("pc-name");
  const pcSub = document.getElementById("pc-sub");
  const pcActions = document.getElementById("pc-actions");
  const pcClose = document.getElementById("pc-close");

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("is-shown");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-shown"), 2000);
  }

  function applyUrlParams() {
    const params = new URLSearchParams(window.location.search);
    const look = params.get("look");
    const st = params.get("state");
    const room = params.get("room");
    if (look === "modern" || look === "classic") state.look = look;
    if (st === "open" || st === "collapsed" || st === "full") state.viewState = st;
    if (room && ROOMS.some(r => r.id === room)) state.room = room;
    state.unread[state.room] = 0;
  }

  function syncAttributes() {
    htmlEl.setAttribute("data-look", state.look);
    htmlEl.setAttribute("data-state", state.viewState);
    tickerBar.setAttribute("aria-expanded", state.viewState !== "collapsed" ? "true" : "false");
    document.querySelectorAll(".look-btn").forEach(btn => {
      btn.classList.toggle("is-active", btn.dataset.setLook === state.look);
    });
  }

  function formatMessageText(text) {
    const frag = document.createDocumentFragment();
    const regex = /(@[A-Za-z0-9_]+)/g;
    let last = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      if (match.index > last) {
        frag.appendChild(document.createTextNode(text.slice(last, match.index)));
      }
      const token = match[1];
      const span = document.createElement("span");
      span.textContent = token;
      if (token.toLowerCase() === "@" + SELF_USER.name.toLowerCase()) {
        span.className = "mention-self";
      } else {
        span.className = "mention-other";
      }
      frag.appendChild(span);
      last = regex.lastIndex;
    }
    if (last < text.length) {
      frag.appendChild(document.createTextNode(text.slice(last)));
    }
    return frag;
  }

  function mentionsSelf(text) {
    return text.toLowerCase().includes("@" + SELF_USER.name.toLowerCase());
  }

  function renderTabs() {
    roomTabsEl.innerHTML = "";
    ROOMS.forEach(room => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "room-tab" + (room.id === state.room ? " is-active" : "");
      btn.dataset.room = room.id;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", room.id === state.room ? "true" : "false");

      if (room.id === "country") {
        const sw = document.createElement("span");
        sw.className = "flag-swatch flag-sg";
        sw.setAttribute("aria-hidden", "true");
        btn.appendChild(sw);
      }

      const lbl = document.createElement("span");
      lbl.textContent = room.label;
      btn.appendChild(lbl);

      const count = state.unread[room.id] || 0;
      if (count > 0) {
        const badge = document.createElement("span");
        badge.className = "tab-badge";
        badge.textContent = count > 99 ? "99+" : String(count);
        btn.appendChild(badge);
      }

      btn.addEventListener("click", () => switchRoom(room.id));
      roomTabsEl.appendChild(btn);
    });
  }

  function renderNotice() {
    const roomObj = ROOMS.find(r => r.id === state.room);
    if (!roomObj || !roomObj.notice || state.dismissedNotice[state.room]) {
      roomNoticeEl.hidden = true;
    } else {
      roomNoticeEl.hidden = false;
      roomNoticeText.textContent = roomObj.notice;
    }
    composerInput.placeholder = roomObj ? roomObj.placeholder : "Type a message...";
  }

  function renderMessages(scrollBottom) {
    const list = state.messages[state.room] || [];
    const showFlags = state.room === "country";
    messageListEl.innerHTML = "";

    list.forEach(msg => {
      const isMuted = state.mutedPlayers.has(msg.name);
      const isSelf = msg.name === SELF_USER.name;
      const hasMention = !isMuted && mentionsSelf(msg.text);

      const row = document.createElement("div");
      row.className = "msg-row";
      row.dataset.msgId = msg.id;
      if (msg.staff === "GM") row.classList.add("is-gm");
      else if (msg.staff === "MOD") row.classList.add("is-mod");
      else if (hasMention) row.classList.add("is-mention");
      if (isMuted) row.classList.add("is-muted");

      // Avatar button with Level stamped cleanly on bottom-right corner
      const avBtn = document.createElement("button");
      avBtn.type = "button";
      avBtn.className = "avatar-btn";
      avBtn.style.background = msg.avatarColor || "#55687a";
      avBtn.title = `${msg.name} (Lv.${msg.level})`;
      avBtn.textContent = msg.initials || msg.name.slice(0, 2).toUpperCase();

      const lv = document.createElement("span");
      lv.className = "lv-stamp";
      lv.textContent = String(msg.level);
      avBtn.appendChild(lv);
      avBtn.addEventListener("click", e => openPlayerCard(msg, e.currentTarget));
      row.appendChild(avBtn);

      // Single-flow inline stream: [Staff] [Flag] [TAG] Name [Title] : Message
      const flow = document.createElement("div");
      flow.className = "msg-flow";

      if (msg.staff) {
        const sb = document.createElement("span");
        sb.className = "staff-badge " + (msg.staff === "GM" ? "is-gm" : "is-mod");
        sb.textContent = msg.staff;
        flow.appendChild(sb);
      }

      if (showFlags && msg.country) {
        const fc = document.createElement("span");
        fc.className = "flag-chip";
        const sw = document.createElement("span");
        sw.className = "flag-swatch flag-" + msg.country;
        fc.appendChild(sw);
        fc.appendChild(document.createTextNode(msg.country.toUpperCase()));
        flow.appendChild(fc);
      }

      if (msg.alliance) {
        const al = document.createElement("span");
        al.className = "alliance-tag";
        al.textContent = "[" + msg.alliance + "]";
        flow.appendChild(al);
      }

      const nameBtn = document.createElement("button");
      nameBtn.type = "button";
      nameBtn.className = "player-name-btn" +
        (isSelf ? " is-self" : "") +
        (msg.staff === "GM" ? " is-gm" : "") +
        (msg.staff === "MOD" ? " is-mod" : "");
      nameBtn.textContent = msg.name;
      nameBtn.addEventListener("click", e => openPlayerCard(msg, e.currentTarget));
      flow.appendChild(nameBtn);

      if (msg.title) {
        const titleEl = document.createElement("span");
        titleEl.className = "player-title";
        titleEl.textContent = msg.title;
        flow.appendChild(titleEl);
      }

      const colon = document.createElement("span");
      colon.className = "msg-colon";
      colon.textContent = ":";
      flow.appendChild(colon);

      const textSpan = document.createElement("span");
      textSpan.className = "msg-text";
      if (isMuted) {
        textSpan.textContent = "Message hidden (player muted)";
      } else {
        textSpan.appendChild(formatMessageText(msg.text));
      }
      flow.appendChild(textSpan);

      row.appendChild(flow);
      messageListEl.appendChild(row);
    });

    if (scrollBottom) {
      messageListEl.scrollTop = messageListEl.scrollHeight;
    }
  }

  function renderTicker() {
    const totalUnread = Object.values(state.unread).reduce((a, b) => a + b, 0);
    if (totalUnread > 0) {
      tickerUnread.hidden = false;
      tickerUnread.textContent = totalUnread > 99 ? "99+" : String(totalUnread);
    } else {
      tickerUnread.hidden = true;
    }

    // Show golden @ dot if any room has a recent @yardtester mention
    const hasMention = Object.values(state.messages).some(arr =>
      arr.slice(-5).some(m => mentionsSelf(m.text) && !state.mutedPlayers.has(m.name))
    );
    tickerMentionDot.hidden = !hasMention;

    // Show latest 2 lines from current room (or mention + latest)
    const list = (state.messages[state.room] || []).filter(m => !state.mutedPlayers.has(m.name));
    const latestTwo = list.slice(-2);
    const roomObj = ROOMS.find(r => r.id === state.room);

    tickerLines.innerHTML = "";
    latestTwo.forEach(m => {
      const div = document.createElement("div");
      div.className = "ticker-line" + (mentionsSelf(m.text) ? " is-mention" : "");

      const rm = document.createElement("span");
      rm.className = "ticker-line-room";
      rm.textContent = roomObj ? roomObj.short : "GLB";
      div.appendChild(rm);

      const nm = document.createElement("span");
      nm.className = "ticker-line-name";
      nm.textContent = m.name + ":";
      div.appendChild(nm);

      div.appendChild(document.createTextNode(m.text));
      tickerLines.appendChild(div);
    });
  }

  function switchRoom(roomId) {
    state.room = roomId;
    state.unread[roomId] = 0;
    closePlayerCard();
    renderTabs();
    renderNotice();
    renderMessages(true);
    renderTicker();
  }

  function openPlayerCard(msg, anchorEl) {
    state.activeCardMsg = msg;
    pcAvatar.style.background = msg.avatarColor || "#55687a";
    pcAvatar.textContent = msg.initials || msg.name.slice(0, 2).toUpperCase();
    pcName.textContent = msg.name;

    if (msg.staff) {
      pcStaff.hidden = false;
      pcStaff.className = "staff-badge " + (msg.staff === "GM" ? "is-gm" : "is-mod");
      pcStaff.textContent = msg.staff;
    } else {
      pcStaff.hidden = true;
    }

    if (msg.country) {
      pcFlag.hidden = false;
      pcFlag.innerHTML = `<span class="flag-swatch flag-${msg.country}"></span>`;
    } else {
      pcFlag.hidden = true;
    }

    const parts = [`Lv.${msg.level}`];
    if (msg.alliance) parts.push(`[${msg.alliance}]`);
    if (msg.title) parts.push(`"${msg.title}"`);
    pcSub.textContent = parts.join(" · ");

    const isSelf = msg.name === SELF_USER.name;
    const isMuted = state.mutedPlayers.has(msg.name);
    const isFriend = state.friends.has(msg.name);
    const allowReport = state.room !== "alliance" && !isSelf;

    pcActions.innerHTML = "";
    const actions = [
      { label: "View Profile", fn: () => showToast(`Opened ${msg.name}'s profile`) },
      { label: "View Yard", fn: () => showToast(`Visiting ${msg.name}'s yard`) }
    ];
    if (!isSelf) {
      actions.push({
        label: isFriend ? "Friends ✓" : "Add Friend",
        fn: () => {
          if (state.friends.has(msg.name)) {
            showToast(`${msg.name} is already on your friends list`);
          } else {
            state.friends.add(msg.name);
            showToast(`Friend request sent to ${msg.name}`);
          }
        }
      });
      actions.push({
        label: isMuted ? "Unmute Player" : "Mute Player",
        fn: () => {
          if (state.mutedPlayers.has(msg.name)) {
            state.mutedPlayers.delete(msg.name);
            showToast(`Unmuted ${msg.name}`);
          } else {
            state.mutedPlayers.add(msg.name);
            showToast(`Muted ${msg.name}`);
          }
          renderMessages(false);
          renderTicker();
        }
      });
    }
    if (allowReport) {
      actions.push({
        label: "Report Player",
        danger: true,
        fn: () => showToast(`Reported ${msg.name} to moderators`)
      });
    }

    actions.forEach(act => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pc-action-btn" + (act.danger ? " is-danger" : "");
      b.textContent = act.label;
      b.addEventListener("click", () => {
        act.fn();
        closePlayerCard();
      });
      pcActions.appendChild(b);
    });

    cardBackdrop.hidden = false;
    playerCard.hidden = false;

    // Position anchored near clicked name/avatar and clamped inside viewport
    const rect = anchorEl.getBoundingClientRect();
    const cardW = playerCard.offsetWidth || 224;
    const cardH = playerCard.offsetHeight || 200;
    let left = rect.left + 8;
    let top = rect.bottom + 6;
    if (left + cardW > window.innerWidth - 10) left = window.innerWidth - cardW - 10;
    if (left < 10) left = 10;
    if (top + cardH > window.innerHeight - 10) top = rect.top - cardH - 6;
    if (top < 10) top = 10;
    playerCard.style.left = left + "px";
    playerCard.style.top = top + "px";
  }

  function closePlayerCard() {
    cardBackdrop.hidden = true;
    playerCard.hidden = true;
    state.activeCardMsg = null;
  }

  // Event bindings
  document.querySelectorAll(".look-btn").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      state.look = btn.dataset.setLook;
      syncAttributes();
    });
  });

  tickerBar.addEventListener("click", () => {
    state.viewState = "open";
    syncAttributes();
    renderMessages(true);
  });

  btnCollapse.addEventListener("click", () => {
    closePlayerCard();
    state.viewState = "collapsed";
    syncAttributes();
    renderTicker();
  });

  btnFullscreen.addEventListener("click", () => {
    closePlayerCard();
    state.viewState = state.viewState === "full" ? "open" : "full";
    syncAttributes();
    renderMessages(true);
  });

  btnExitFull.addEventListener("click", () => {
    closePlayerCard();
    state.viewState = "open";
    syncAttributes();
    renderMessages(true);
  });

  roomNoticeClose.addEventListener("click", () => {
    state.dismissedNotice[state.room] = true;
    renderNotice();
  });

  composerInput.addEventListener("input", () => {
    const len = composerInput.value.length;
    if (len >= 140) {
      charCountEl.textContent = `${200 - len}`;
      charCountEl.classList.toggle("is-warn", len >= 180);
    } else {
      charCountEl.textContent = "";
    }
  });

  composerForm.addEventListener("submit", e => {
    e.preventDefault();
    const raw = composerInput.value.trim();
    if (!raw) return;
    const text = raw.slice(0, 200);
    const newMsg = {
      id: "m" + Date.now(),
      name: SELF_USER.name,
      level: SELF_USER.level,
      alliance: SELF_USER.alliance,
      title: SELF_USER.title,
      country: SELF_USER.country,
      avatarColor: SELF_USER.avatarColor,
      initials: SELF_USER.initials,
      text
    };
    state.messages[state.room].push(newMsg);
    composerInput.value = "";
    charCountEl.textContent = "";
    renderMessages(true);
    renderTicker();
  });

  cardBackdrop.addEventListener("click", closePlayerCard);
  pcClose.addEventListener("click", closePlayerCard);

  hudStage.addEventListener("click", e => {
    const ripple = document.createElement("span");
    ripple.className = "yard-ripple";
    ripple.style.left = e.clientX + "px";
    ripple.style.top = e.clientY + "px";
    yardRipples.appendChild(ripple);
    setTimeout(() => ripple.remove(), 550);
  });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") closePlayerCard();
  });

  // Init
  applyUrlParams();
  syncAttributes();
  renderTabs();
  renderNotice();
  renderMessages(true);
  renderTicker();
})();
