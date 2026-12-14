(function () {
  "use strict";

  const CURRENT_USER = {
    name: "YardMaster",
    level: 54,
    title: "Wave Breaker",
    alliance: "FANG",
    country: "US",
    avatarBg: "linear-gradient(135deg, #4eb857 0%, #247236 100%)",
    initial: "Y"
  };

  const ROOMS = [
    { id: "global",   label: "Global",   unread: 0,  note: "Message — Global Feed" },
    { id: "country",  label: "Country",  unread: 5,  note: "Message — Country Room (Flags)" },
    { id: "alliance", label: "Alliance", unread: 12, note: "Message — [FANG] Fang & Mortar" },
    { id: "inferno",  label: "Inferno",  unread: 3,  inferno: true, note: "Message — Inferno Realm (Unlocked Lv.30)" }
  ];

  const PLAYERS = {
    Korrak:       { name: "Korrak",       level: 74, title: "Krallen Keeper", alliance: "FANG", country: "US", bg: "linear-gradient(135deg,#e06a2b,#993014)", initial: "K", wins: 1420 },
    BrambleSnap:  { name: "BrambleSnap",  level: 28, title: "",               alliance: "OOZE", country: "GB", bg: "linear-gradient(135deg,#5ba846,#2b6120)", initial: "B", wins: 312 },
    Zilch88:      { name: "Zilch88",      level: 3,  title: "",               alliance: "",     country: "CA", bg: "linear-gradient(135deg,#5a8bc7,#2e4e7a)", initial: "Z", wins: 7 },
    MireWarden:   { name: "MireWarden",   level: 61, title: "Deep Diver",     alliance: "IRON", country: "DE", bg: "linear-gradient(135deg,#339c94,#185859)", initial: "M", wins: 980 },
    TuskBite:     { name: "TuskBite",     level: 84, title: "Pumpkin King",   alliance: "CLAW", country: "US", bg: "linear-gradient(135deg,#d98a1c,#8a4408)", initial: "T", wins: 2840 },
    GloopKing:    { name: "GloopKing",    level: 41, title: "Slime Baron",    alliance: "OOZE", country: "PH", bg: "linear-gradient(135deg,#7cb832,#3d6910)", initial: "G", wins: 540 },
    Sinderpaw:    { name: "Sinderpaw",    level: 52, title: "",               alliance: "FANG", country: "AU", bg: "linear-gradient(135deg,#d4493b,#7c1c16)", initial: "S", wins: 790 },
    Grimbolt:     { name: "Grimbolt",     level: 67, title: "Apex Raider",    alliance: "IRON", country: "BR", bg: "linear-gradient(135deg,#7e5cc7,#432a78)", initial: "G", wins: 1210 },
    FidgetBot:    { name: "FidgetBot",    level: 15, title: "",               alliance: "",     country: "JP", bg: "linear-gradient(135deg,#4f9cc9,#25557a)", initial: "F", wins: 64 },
    MossyOak:     { name: "MossyOak",     level: 36, title: "Yard Architect", alliance: "MUD",  country: "FR", bg: "linear-gradient(135deg,#6c8f43,#3d5421)", initial: "M", wins: 405 },
    Vexilla:      { name: "Vexilla",      level: 79, title: "Wave Breaker",   alliance: "CLAW", country: "MX", bg: "linear-gradient(135deg,#c9477c,#751a40)", initial: "V", wins: 2110 },
    Pebblejaw:    { name: "Pebblejaw",    level: 9,  title: "",               alliance: "",     country: "US", bg: "linear-gradient(135deg,#8a7965,#4d4134)", initial: "P", wins: 21 },
    Nookling:     { name: "Nookling",     level: 44, title: "",               alliance: "FANG", country: "GB", bg: "linear-gradient(135deg,#b5783a,#6b3f17)", initial: "N", wins: 602 },
    Cinderhorn:   { name: "Cinderhorn",   level: 82, title: "Ash Lord",       alliance: "CLAW", country: "DE", bg: "linear-gradient(135deg,#e04826,#7a1908)", initial: "C", wins: 2630 },
    Rattlecap:    { name: "Rattlecap",    level: 23, title: "Spore Scout",    alliance: "MUD",  country: "CA", bg: "linear-gradient(135deg,#9661b5,#512b69)", initial: "R", wins: 198 },
    Skreech:      { name: "Skreech",      level: 49, title: "",               alliance: "FANG", country: "PH", bg: "linear-gradient(135deg,#c9942a,#78520e)", initial: "S", wins: 688 },
    GM_Gorgon:    { name: "GM_Gorgon",    level: 80, title: "Yard Warden",    alliance: "",     country: "US", staff: "GM",  bg: "linear-gradient(135deg,#d92b2b,#750d0d)", initial: "G", wins: 9999 },
    Mod_Thistle:  { name: "Mod_Thistle",  level: 63, title: "Peacekeeper",    alliance: "",     country: "GB", staff: "MOD", bg: "linear-gradient(135deg,#1fa39a,#0e5752)", initial: "T", wins: 1120 },
    YardMaster:   { name: "YardMaster",   level: 54, title: "Wave Breaker",   alliance: "FANG", country: "US", bg: CURRENT_USER.avatarBg, initial: "Y", wins: 895 }
  };

  const MESSAGES = {
    global: [
      { id: 1,  who: "Pebblejaw",   text: "Hey everyone, just unlocked my second Hatchery!" },
      { id: 2,  who: "MossyOak",    text: "Congrats! Put your Silo behind two wall layers early." },
      { id: 3,  who: "Rattlecap",   text: "Anyone else getting tons of Putty from wild waves today?" },
      { id: 4,  who: "GloopKing",   text: "Yeah wave 18 dropped a solid pile, finally upgrading Booby Traps." },
      { id: 5,  who: "FidgetBot",   text: "What level do you unlock the Inferno portal?" },
      { id: 6,  who: "MireWarden",  text: "You need Town Hall Lv.6 and the Portal built, around player Lv.30." },
      { id: 7,  who: "Grimbolt",    text: "lol" },
      { id: 8,  who: "Vexilla",     text: "Shoutout to whoever left 400k Twigs outside their walls, much love." },
      { id: 9,  who: "BrambleSnap", text: "Was that me?? Checking my yard right now..." },
      { id: 10, who: "GM_Gorgon",   text: "Heads up builders: Monster Weekend double-hatch event starts in 2 hours! Keep your silos guarded." },
      { id: 11, who: "Zilch88",     text: "wait does double hatch work on Pokeys too?" },
      { id: 12, who: "Mod_Thistle", text: "Yep @Zilch88, every Hatchery monster gets half train time. Keep trade talk friendly folks!" },
      { id: 13, who: "TuskBite",    text: "gg" },
      { id: 14, who: "Korrak",      text: "Just tested the new mortar ring layout against a full Dave + Fomor push: bait the heavy tanks into the outer funnel with a lone Pebble collector, then let cross-firing Snipers and two Tesla towers melt the backline!" },
      { id: 15, who: "Sinderpaw",   text: "nice!" },
      { id: 16, who: "Nookling",    text: "Stealing that funnel layout immediately @Korrak" },
      { id: 17, who: "Cinderhorn",  text: "Hey @YardMaster saw your Lv.54 yard on the map — want to trade friendly defense replays?" },
      { id: 18, who: "BrambleSnap", text: "Okay crisis averted, my Twigs are safe lol" },
      { id: 19, who: "MireWarden",  text: "Anybody recruiting active Lv.55+ raiders for weekend map push?" },
      { id: 20, who: "Skreech",     text: "gg wp everyone, good luck on the hatch event!" }
    ],
    country: [
      { id: 101, who: "Korrak",      text: "Morning everyone! Ready for the weekend hatch bonus?" },
      { id: 102, who: "MireWarden",  text: "Checking in from Berlin — mortars are finally maxing out." },
      { id: 103, who: "GloopKing",   text: "Manila crew online! Any tips for clearing Wild Tribe 24?" },
      { id: 104, who: "MossyOak",    text: "Send 4 Banditos to pop the front mines before dropping your Fomors." },
      { id: 105, who: "FidgetBot",   text: "Thanks! Worked on my first try!" },
      { id: 106, who: "Vexilla",     text: "Hey @YardMaster are you running the Friday raid bracket?" },
      { id: 107, who: "Grimbolt",    text: "gg" },
      { id: 108, who: "Zilch88",     text: "First day back since 2010, feels so good to hear the yard again." },
      { id: 109, who: "Mod_Thistle", text: "Welcome back @Zilch88! Ping if you need a starter guide." },
      { id: 110, who: "TuskBite",    text: "lol my Krallen just ate an entire mortar volley and lived with 2 HP" }
    ],
    alliance: [
      { id: 201, who: "Korrak",     text: "[FANG] roll call! Rallying on sector 7 in 20 minutes." },
      { id: 202, who: "Sinderpaw",  text: "My Fomors are cooked and ready, just topping up Putty." },
      { id: 203, who: "Nookling",   text: "Can someone reinforce my bunker before I log off for dinner?" },
      { id: 204, who: "Skreech",    text: "Sent 12 Eyeras to your bunker @Nookling." },
      { id: 205, who: "Nookling",   text: "You're a lifesaver, thanks!" },
      { id: 206, who: "Korrak",     text: "@YardMaster can you scout the north wall on Outpost 14? Looks like two hidden aerial traps near the top corner." },
      { id: 207, who: "Sinderpaw",  text: "I can clear the south laser right after." },
      { id: 208, who: "Skreech",    text: "gg on last night's hold btw, 0 resources lost!" },
      { id: 209, who: "YardMaster", text: "On it — scouting north wall now and dropping a marker." },
      { id: 210, who: "Korrak",     text: "Sweet, let's roll!" }
    ],
    inferno: [
      { id: 301, who: "Cinderhorn", text: "Lava tide shifted east — Magma Collectors are overflowing!" },
      { id: 302, who: "TuskBite",   text: "Just finished my Lv.6 Molten Wall ring. Come test it!" },
      { id: 303, who: "Vexilla",    text: "Bringing Gorgo + 18 Malmortals, hold my shiny pebbles." },
      { id: 304, who: "Grimbolt",   text: "lol rip Tusk's left flank" },
      { id: 305, who: "MireWarden", text: "Reminder: Inferno towers deal splash to flying swarms, split your Zafreeti into two groups." },
      { id: 306, who: "GM_Gorgon",  text: "Inferno Leaderboard resets Sunday 00:00 UTC. Top 50 earn the 'Ash Walker' title!" },
      { id: 307, who: "Korrak",     text: "Going for top 20 this cycle, @YardMaster you pushing too?" },
      { id: 308, who: "Cinderhorn", text: "gg" },
      { id: 309, who: "TuskBite",   text: "Survived at 12% yard HP! My magma moat actually held!" }
    ]
  };

  const state = {
    look: "modern",
    panel: "open",
    room: "global",
    muted: new Set(),
    friended: new Set(),
    reported: new Set(),
    activeCardPlayer: null,
    nextId: 3000
  };

  const htmlEl = document.documentElement;
  const roomPillsEl = document.getElementById("room-pills");
  const subbarNoteEl = document.getElementById("subbar-room-note");
  const msgListEl = document.getElementById("message-list");
  const composerEl = document.getElementById("composer");
  const inputEl = document.getElementById("composer-input");
  const charCountEl = document.getElementById("char-count");
  const chatOrbEl = document.getElementById("chat-orb");
  const orbUnreadEl = document.getElementById("orb-unread");
  const orbMentionEl = document.getElementById("orb-mention");
  const btnCollapse = document.getElementById("btn-collapse");
  const btnFullscreen = document.getElementById("btn-fullscreen");
  const btnExitFull = document.getElementById("btn-exit-full");
  const spotlightBackdrop = document.getElementById("spotlight-backdrop");
  const spotlightCard = document.getElementById("spotlight-card");
  const scAvatar = document.getElementById("sc-avatar");
  const scStaff = document.getElementById("sc-staff");
  const scFlag = document.getElementById("sc-flag");
  const scName = document.getElementById("sc-name");
  const scTitle = document.getElementById("sc-title");
  const scStats = document.getElementById("sc-stats");
  const scActions = document.getElementById("sc-actions");
  const scClose = document.getElementById("sc-close");
  const toastEl = document.getElementById("toast");
  const yardStage = document.getElementById("yard-stage");
  const yardRipples = document.getElementById("yard-ripples");

  let toastTimer = null;

  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), 2200);
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatMessageText(text) {
    const escaped = escapeHtml(text);
    return escaped.replace(/@([A-Za-z0-9_]+)/g, (match, name) => {
      if (name.toLowerCase() === CURRENT_USER.name.toLowerCase()) {
        return `<span class="mention-me">${match}</span>`;
      }
      return `<span class="mention-other">${match}</span>`;
    });
  }

  function mentionsMe(text) {
    return new RegExp(`@${CURRENT_USER.name}\\b`, "i").test(text);
  }

  function shieldSvg() {
    return `<svg class="alliance-shield" viewBox="0 0 10 11" fill="currentColor" aria-hidden="true"><path d="M5 .5 9.2 2v3.6c0 2.5-1.8 4.2-4.2 4.9C2.6 9.8.8 8.1.8 5.6V2L5 .5Z"/></svg>`;
  }

  function flameSvg() {
    return `<svg class="tab-flame" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M6.4 1C7 3 9.5 4.2 9.5 7A3.5 3.5 0 0 1 2.5 7c0-1.5.8-2.6 1.6-3.4-.1 1 .4 1.7 1 1.9C5 4 5.5 2.4 6.4 1Z"/></svg>`;
  }

  function applyLook(look) {
    state.look = look === "classic" ? "classic" : "modern";
    htmlEl.setAttribute("data-look", state.look);
    document.querySelectorAll("[data-set-look]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-set-look") === state.look);
    });
  }

  function applyPanelState(panel) {
    if (panel !== "open" && panel !== "collapsed" && panel !== "full") {
      panel = "open";
    }
    state.panel = panel;
    htmlEl.setAttribute("data-state", panel);
    chatOrbEl.setAttribute("aria-expanded", panel !== "collapsed" ? "true" : "false");
    closeSpotlight();
    if (panel !== "collapsed") {
      requestAnimationFrame(scrollToBottom);
    }
  }

  function scrollToBottom() {
    msgListEl.scrollTop = msgListEl.scrollHeight;
  }

  function updateOrb() {
    const totalUnread = ROOMS.reduce((sum, r) => sum + r.unread, 0);
    if (totalUnread > 0) {
      orbUnreadEl.textContent = totalUnread > 99 ? "99+" : String(totalUnread);
      orbUnreadEl.style.display = "inline-flex";
    } else {
      orbUnreadEl.style.display = "none";
    }
    const hasMention = ROOMS.some((r) => (MESSAGES[r.id] || []).some((m) => mentionsMe(m.text)));
    orbMentionEl.hidden = !hasMention;
  }

  function renderPills() {
    roomPillsEl.innerHTML = ROOMS.map((r) => {
      const active = r.id === state.room;
      const cls = [
        "room-pill",
        active ? "is-active" : "",
        r.inferno ? "is-inferno" : ""
      ].filter(Boolean).join(" ");
      const badge = !active && r.unread > 0
        ? `<span class="unread-pill" aria-label="${r.unread} unread">${r.unread}</span>`
        : "";
      const icon = r.inferno ? flameSvg() : "";
      return `<button type="button" role="tab" aria-selected="${active}" class="${cls}" data-room="${r.id}">${icon}<span>${r.label}</span>${badge}</button>`;
    }).join("");

    const activeRoom = ROOMS.find((r) => r.id === state.room) || ROOMS[0];
    subbarNoteEl.textContent = activeRoom.note;
    inputEl.placeholder = `Message ${activeRoom.label}...`;
    updateOrb();
  }

  function renderMessages() {
    const list = MESSAGES[state.room] || [];
    const showFlags = state.room === "country";

    msgListEl.innerHTML = list.map((m) => {
      const p = PLAYERS[m.who] || CURRENT_USER;
      const isMuted = state.muted.has(p.name);
      const isMentionMe = !isMuted && mentionsMe(m.text);
      const isSelf = p.name === CURRENT_USER.name;

      const staffHtml = p.staff
        ? `<span class="staff-badge ${p.staff === "GM" ? "staff-gm" : "staff-mod"}">${p.staff}</span>`
        : "";
      const flagHtml = showFlags && p.country
        ? `<span class="flag-chip" title="${p.country}"><span class="flag-swatch flag-${p.country}"></span></span>`
        : "";

      const subParts = [];
      if (p.alliance) {
        subParts.push(`<span class="sub-alliance">${shieldSvg()}${escapeHtml(p.alliance)}</span>`);
      }
      if (p.title) {
        subParts.push(`<span class="sub-title" title="${escapeHtml(p.title)}">${escapeHtml(p.title)}</span>`);
      }
      if (subParts.length === 0) {
        subParts.push(`<span class="sub-solo">Lv.${p.level} Yard</span>`);
      }

      const bodyHtml = isMuted
        ? `<span class="muted-note">Message hidden (player muted)</span>`
        : `<span>${formatMessageText(m.text)}</span>`;

      return `
        <div class="ledger-row ${isMentionMe ? "is-mention-me" : ""} ${isMuted ? "is-muted" : ""}" data-msg-id="${m.id}">
          <button type="button" class="author-cell" data-player="${escapeHtml(p.name)}" aria-label="Open ${escapeHtml(p.name)} actions">
            <span class="avatar-wrap">
              <span class="avatar-art" style="background:${p.bg}">${escapeHtml(p.initial)}</span>
              <span class="lv-pill">${p.level}</span>
            </span>
            <span class="author-stack">
              <span class="author-top">
                ${staffHtml}${flagHtml}
                <span class="author-name ${isSelf ? "is-self" : ""}">${escapeHtml(p.name)}</span>
              </span>
              <span class="author-sub">${subParts.join("")}</span>
            </span>
          </button>
          <div class="msg-cell">${bodyHtml}</div>
        </div>
      `;
    }).join("");

    updateOrb();
  }

  function openSpotlight(playerName) {
    const p = PLAYERS[playerName];
    if (!p) return;
    state.activeCardPlayer = p.name;

    scAvatar.style.background = p.bg;
    scAvatar.textContent = p.initial;

    if (p.staff) {
      scStaff.hidden = false;
      scStaff.textContent = p.staff;
      scStaff.className = `staff-badge ${p.staff === "GM" ? "staff-gm" : "staff-mod"}`;
    } else {
      scStaff.hidden = true;
    }

    if (state.room === "country" && p.country) {
      scFlag.hidden = false;
      scFlag.innerHTML = `<span class="flag-swatch flag-${p.country}"></span><span class="flag-code">${p.country}</span>`;
    } else {
      scFlag.hidden = true;
    }

    scName.textContent = p.name;
    scTitle.textContent = p.title ? `« ${p.title} »` : "No event title equipped";

    scStats.innerHTML = `
      <div class="sc-stat-box"><span class="sc-stat-val">Lv.${p.level}</span><span class="sc-stat-lbl">Level</span></div>
      <div class="sc-stat-box"><span class="sc-stat-val">${p.alliance ? `[${escapeHtml(p.alliance)}]` : "Solo"}</span><span class="sc-stat-lbl">Alliance</span></div>
      <div class="sc-stat-box"><span class="sc-stat-val">${p.wins.toLocaleString()}</span><span class="sc-stat-lbl">Wins</span></div>
    `;

    const isSelf = p.name === CURRENT_USER.name;
    const isMuted = state.muted.has(p.name);
    const isFriended = state.friended.has(p.name);
    const isReported = state.reported.has(p.name);
    const allowReport = state.room !== "alliance" && !isSelf;

    const buttons = [
      `<button type="button" class="sc-action-btn is-primary" data-action="profile">View Profile</button>`,
      `<button type="button" class="sc-action-btn is-primary" data-action="yard">View Yard</button>`
    ];

    if (!isSelf) {
      buttons.push(
        `<button type="button" class="sc-action-btn ${isFriended ? "is-done" : ""}" data-action="friend">${isFriended ? "Friend Sent ✓" : "Add Friend"}</button>`,
        `<button type="button" class="sc-action-btn" data-action="mute">${isMuted ? "Unmute" : "Mute"}</button>`
      );
      if (allowReport) {
        buttons.push(
          `<button type="button" class="sc-action-btn is-danger ${isReported ? "is-done" : ""}" data-action="report">${isReported ? "Reported ✓" : "Report Player"}</button>`
        );
      }
    }

    scActions.innerHTML = buttons.join("");
    spotlightBackdrop.hidden = false;
    spotlightCard.hidden = false;
  }

  function closeSpotlight() {
    state.activeCardPlayer = null;
    spotlightBackdrop.hidden = true;
    spotlightCard.hidden = true;
  }

  // Event wiring
  roomPillsEl.addEventListener("click", (e) => {
    const pill = e.target.closest("[data-room]");
    if (!pill) return;
    const nextRoom = pill.getAttribute("data-room");
    if (nextRoom === state.room) return;
    state.room = nextRoom;
    const r = ROOMS.find((item) => item.id === nextRoom);
    if (r) r.unread = 0;
    closeSpotlight();
    renderPills();
    renderMessages();
    scrollToBottom();
  });

  msgListEl.addEventListener("click", (e) => {
    const cell = e.target.closest("[data-player]");
    if (!cell) return;
    openSpotlight(cell.getAttribute("data-player"));
  });

  scActions.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn || !state.activeCardPlayer) return;
    const name = state.activeCardPlayer;
    const p = PLAYERS[name];
    const action = btn.getAttribute("data-action");

    if (action === "profile") {
      showToast(`Profile: ${name} · Lv.${p.level} · ${p.wins.toLocaleString()} Wins`);
      closeSpotlight();
    } else if (action === "yard") {
      showToast(`Visiting ${name}'s Yard...`);
      closeSpotlight();
    } else if (action === "friend") {
      if (state.friended.has(name)) {
        state.friended.delete(name);
        showToast(`Cancelled friend request to ${name}`);
      } else {
        state.friended.add(name);
        showToast(`Friend request sent to ${name}`);
      }
      openSpotlight(name);
    } else if (action === "mute") {
      if (state.muted.has(name)) {
        state.muted.delete(name);
        showToast(`Unmuted ${name}`);
      } else {
        state.muted.add(name);
        showToast(`Muted ${name}`);
      }
      renderMessages();
      openSpotlight(name);
    } else if (action === "report") {
      state.reported.add(name);
      showToast(`Reported ${name} to Moderators`);
      closeSpotlight();
    }
  });

  spotlightBackdrop.addEventListener("click", closeSpotlight);
  scClose.addEventListener("click", closeSpotlight);

  btnCollapse.addEventListener("click", () => applyPanelState("collapsed"));
  chatOrbEl.addEventListener("click", () => applyPanelState("open"));
  btnFullscreen.addEventListener("click", () => {
    applyPanelState(state.panel === "full" ? "open" : "full");
  });
  btnExitFull.addEventListener("click", () => applyPanelState("open"));

  document.querySelectorAll("[data-set-look]").forEach((btn) => {
    btn.addEventListener("click", () => applyLook(btn.getAttribute("data-set-look")));
  });

  inputEl.addEventListener("input", () => {
    const len = inputEl.value.length;
    if (len >= 140) {
      charCountEl.textContent = `${len}/200`;
      charCountEl.classList.add("is-visible");
    } else {
      charCountEl.classList.remove("is-visible");
    }
  });

  composerEl.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = inputEl.value.trim().slice(0, 200);
    if (!text) return;
    MESSAGES[state.room].push({
      id: state.nextId++,
      who: CURRENT_USER.name,
      text
    });
    inputEl.value = "";
    charCountEl.classList.remove("is-visible");
    renderMessages();
    scrollToBottom();
  });

  yardStage.addEventListener("click", (e) => {
    const ripple = document.createElement("span");
    ripple.className = "yard-ripple";
    ripple.style.left = `${e.clientX}px`;
    ripple.style.top = `${e.clientY}px`;
    yardRipples.appendChild(ripple);
    setTimeout(() => ripple.remove(), 700);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeSpotlight();
  });

  function initFromParams() {
    const params = new URLSearchParams(window.location.search);
    const lookParam = (params.get("look") || "modern").toLowerCase();
    const stateParam = (params.get("state") || "open").toLowerCase();
    const roomParam = (params.get("room") || "global").toLowerCase();

    if (ROOMS.some((r) => r.id === roomParam)) {
      state.room = roomParam;
      const r = ROOMS.find((item) => item.id === roomParam);
      if (r) r.unread = 0;
    }

    applyLook(lookParam);
    renderPills();
    renderMessages();
    applyPanelState(stateParam);
  }

  initFromParams();
})();
