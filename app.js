const {
  STORAGE_KEY,
  PLAYER_REGISTRATION_FEE,
  TEAM_REGISTRATION_FEE,
  DEFAULT_PLAYER_CATEGORY,
  duplicatePlayerExists,
} = window.MathKortaShared;

const teamPalettes = [
  ["#eaf6ef", "#2c875f"],
  ["#edf2ff", "#6378bd"],
  ["#fff4e5", "#bf8b3c"],
  ["#f3edff", "#8069c2"],
  ["#eaf5fa", "#4288a4"],
  ["#fff0ef", "#bd685d"],
];
const englishDigits = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const alphabetical = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const PLAYER_CATEGORIES = Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index));
const loadState = () => window.MathKortaShared.loadState();

function renderAlbum(team) {
  $("#album-modal-title").textContent = `${team.name} · অ্যালবাম`;
  $("#album-photo-input").value = "";
  setFormError("album-form-error", "");
  const photos = Array.isArray(team.photos) ? team.photos : [];
  $("#album-grid").innerHTML = photos.map((photo) => `
    <figure class="album-photo">
      <img src="${escapeHTML(photo.src)}" alt="${escapeHTML(photo.name || `${team.name} টিমের ছবি`)}" />
      <figcaption>${escapeHTML(photo.name || "টিমের ছবি")}<button class="photo-delete" data-delete-photo="${escapeHTML(photo.id)}" title="ছবি সরান" aria-label="ছবি সরান">×</button></figcaption>
    </figure>`).join("");
  $("#album-empty").classList.toggle("hidden", photos.length > 0);
  $("#album-photo-input").disabled = photos.length >= 6;
}

let state = loadState();
let selectedPlayerId = null;
let activeAlbumTeamId = null;
let activeProfileTeamId = null;
let activeMatchId = null;
let activeTournamentMatch = null;
let leagueLogoPreviewUrl = "";
let selectedLotteryCategory = "";
let selectedLotteryPlayerId = null;
let lotterySpinInProgress = false;
let lotterySpinInterval = null;
let lotterySpinToken = 0;
let toastTimer;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const digits = (value) => window.MathKortaI18n?.formatNumber(value) || englishDigits.format(value);
const taka = (value) => `৳${digits(Number.isFinite(Number(value)) ? Number(value) : 0)}`;
const currentRegistrationFee = (type) => state.settings[`${type}RegistrationFee`];
const playerCategory = (player) => String(player.category || DEFAULT_PLAYER_CATEGORY).trim() || DEFAULT_PLAYER_CATEGORY;
const initials = (name) => [...name.trim()].slice(0, 1).join("") || "প";
const escapeHTML = (value) =>
  String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
const escapeXML = (value) =>
  String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

function saveState(options = {}) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.MathKortaFirebase.persistAdminState(state, options, STORAGE_KEY);
    window.dispatchEvent(new Event("mathkorta:statechanged"));
    return true;
  } catch (error) {
    console.error("ডেটা সংরক্ষণ করা যায়নি:", error);
    showToast("ডেটা সংরক্ষণ হয়নি। ব্রাউজারের স্টোরেজ পরীক্ষা করুন।", true);
    return false;
  }
}

function teamForPlayer(player) {
  return state.teams.find((team) => team.id === player.teamId) || null;
}

function teamCapacity(team) {
  return Number.isInteger(team.playerCapacity) && team.playerCapacity > 0
    ? team.playerCapacity
    : 18;
}

function teamRosterSize(team) {
  return state.players.filter((player) => player.teamId === team.id).length;
}

function compressImage(file, maxDimension, quality) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error(`${file.name}: শুধু ছবি আপলোড করা যাবে।`));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      reject(new Error(`${file.name}: ছবির সাইজ ১২ MB-এর কম হতে হবে।`));
      return;
    }
    createImageBitmap(file).then((bitmap) => {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) {
        bitmap.close();
        reject(new Error("ছবি প্রস্তুত করা যায়নি। অন্য ছবি দিয়ে চেষ্টা করুন।"));
        return;
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      resolve(canvas.toDataURL("image/webp", quality));
    }).catch(() => reject(new Error(`${file.name}: ছবিটি খোলা যায়নি। অন্য ছবি দিয়ে চেষ্টা করুন।`)));
  });
}

function paletteForTeam(index) {
  return teamPalettes[index % teamPalettes.length];
}

function teamEmblem(team, index, extraClass = "") {
  const [background, color] = paletteForTeam(index);
  const content = team.logo
    ? `<img src="${escapeHTML(team.logo)}" alt="${escapeHTML(team.name)} লোগো" />`
    : escapeHTML(team.shortName);
  return `<span class="team-emblem ${extraClass}" style="--team-bg:${background};--team-color:${color}">${content}</span>`;
}

function playerAvatar(player, extraClass = "") {
  const content = player.photo
    ? `<img src="${escapeHTML(player.photo)}" alt="${escapeHTML(player.name)}-এর ছবি" />`
    : escapeHTML(initials(player.name));
  return `<span class="player-avatar ${extraClass}">${content}</span>`;
}

function playerCell(player) {
  const team = teamForPlayer(player);
  return `<div class="player-cell">${playerAvatar(player)}<span class="player-name"><span data-locale-skip>${escapeHTML(player.name)}</span><span class="player-subtitle" ${team ? "data-locale-skip" : ""}>${team ? escapeHTML(team.name) : "নতুন প্লেয়ার"}</span></span></div>`;
}

function playerStatus(player) {
  if (player.approvalStatus === "pending") {
    return '<span class="status-badge pending-approval"><span class="live-dot"></span>অনুমোদনের অপেক্ষায়</span>';
  }
  return player.teamId
    ? '<span class="status-badge drafted"><span class="live-dot"></span>দলে যুক্ত</span>'
    : '<span class="status-badge"><span class="live-dot" style="background:#e8a73c"></span>ড্রাফটে আছে</span>';
}

function renderStats() {
  const approvedPlayers = state.players.filter((player) => !player.approvalStatus || player.approvalStatus === "approved");
  const drafted = approvedPlayers.filter((player) => player.teamId).length;
  const total = state.players.length;
  const undrafted = approvedPlayers.length - drafted;
  $("#stat-players").textContent = digits(total);
  $("#stat-teams").textContent = digits(state.teams.length);
  $("#stat-undrafted").textContent = digits(undrafted);
  $("#stat-drafted").textContent = digits(drafted);
  $("#players-heading-count").textContent = digits(total);
  $("#draft-heading-count").textContent = `${digits(undrafted)} জন বাকি`;
  const percentage = approvedPlayers.length ? Math.round((drafted / approvedPlayers.length) * 100) : 0;
  $("#draft-progress-label").textContent = `${digits(percentage)}%`;
  $("#draft-progress-bar").style.width = `${percentage}%`;
  const pendingCount = state.players.filter((player) => player.approvalStatus === "pending").length;
  $("#approval-nav-count").textContent = digits(pendingCount);
  $("#approval-nav-count").classList.toggle("hidden", pendingCount === 0);
  $("#approval-heading-count").textContent = `${digits(pendingCount)} অপেক্ষমাণ`;
  const paidPlayers = state.players.filter((player) => player.paymentStatus === "paid");
  const paidTeams = state.teams.filter((team) => team.paymentStatus === "paid");
  const unpaidPlayers = state.players.filter((player) => player.paymentStatus !== "paid");
  const unpaidTeams = state.teams.filter((team) => team.paymentStatus !== "paid");
  const playerPaidTotal = paidPlayers.reduce((sum, player) => sum + (player.registrationFee ?? PLAYER_REGISTRATION_FEE), 0);
  const teamPaidTotal = paidTeams.reduce((sum, team) => sum + (team.registrationFee ?? TEAM_REGISTRATION_FEE), 0);
  const playerDueTotal = unpaidPlayers.reduce((sum, player) => sum + (player.registrationFee ?? PLAYER_REGISTRATION_FEE), 0);
  const teamDueTotal = unpaidTeams.reduce((sum, team) => sum + (team.registrationFee ?? TEAM_REGISTRATION_FEE), 0);
  $("#player-payment-paid-total").textContent = taka(playerPaidTotal);
  $("#team-payment-paid-total").textContent = taka(teamPaidTotal);
  $("#player-payment-paid-count").textContent = digits(paidPlayers.length);
  $("#team-payment-paid-count").textContent = digits(paidTeams.length);
  $("#player-payment-due-total").textContent = taka(playerDueTotal);
  $("#team-payment-due-total").textContent = taka(teamDueTotal);
  $("#player-payment-due-count").textContent = digits(unpaidPlayers.length);
  $("#team-payment-due-count").textContent = digits(unpaidTeams.length);
}

function renderRecentPlayers() {
  const players = [...state.players].sort((a, b) => b.createdAt - a.createdAt).slice(0, 4);
  $("#recent-players").innerHTML = players.map((player) =>
    `<tr><td>${playerCell(player)}</td><td>${escapeHTML(player.position)}</td><td>${digits(player.age)}</td><td>${playerStatus(player)}</td></tr>`
  ).join("");
  $("#recent-empty").classList.toggle("hidden", players.length > 0);
}

function renderSpotlight() {
  const next = state.players.find((player) => (!player.approvalStatus || player.approvalStatus === "approved") && !player.teamId);
  const container = $("#draft-spotlight");
  if (!next) {
    container.innerHTML = '<div class="pick-placeholder">নতুন প্লেয়ার রেজিস্টার হলে এখান থেকে ড্রাফট শুরু করুন।</div>';
    return;
  }
  container.innerHTML = `${playerAvatar(next, "spotlight-avatar")}<span class="spotlight-copy"><strong>${escapeHTML(next.name)}</strong><span>${escapeHTML(next.position)} · বয়স ${digits(next.age)}</span></span><span class="rating-badge">নতুন পিক</span>`;
}

function renderApprovalQueue() {
  const pending = [...state.players]
    .filter((player) => player.approvalStatus === "pending")
    .sort((a, b) => b.createdAt - a.createdAt);
  $("#approval-list-caption").textContent = `${digits(pending.length)} registrations awaiting review`;
  $("#approval-list").innerHTML = pending.map((player) => `
    <article class="approval-card">
      <div class="approval-player">${playerAvatar(player, "approval-avatar")}<div class="approval-player-copy"><strong>${escapeHTML(player.name)}</strong><span>${escapeHTML(player.position)} · বয়স ${digits(player.age)}</span></div></div>
      <div class="approval-details"><span><small>Category</small><strong>${escapeHTML(playerCategory(player))}</strong></span><span><small>জার্সি নম্বর</small><strong>#${player.jerseyNumber == null ? "—" : digits(player.jerseyNumber)}</strong></span><span><small>জার্সি সাইজ</small><strong>${escapeHTML(player.jerseySize || "—")}</strong></span><span class="approval-submitted"><small>স্ট্যাটাস</small><strong>যাচাই প্রয়োজন</strong></span></div>
      <button class="button button-primary approval-action" type="button" data-approve-player="${escapeHTML(player.id)}">✓ অনুমোদন দিন</button>
    </article>`).join("");
  $("#approval-empty").classList.toggle("hidden", pending.length > 0);
}

function renderNotifications() {
  const dateLocale = "en-US";
  const formatDateTime = (timestamp) => {
    const date = new Date(timestamp);
    return Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short" }).format(date)
      : window.MathKortaI18n?.language === "en" ? "Time not set" : "সময় দেওয়া নেই";
  };
  const actionNotifications = [
    {
      view: "approvals",
      kind: "approval",
      icon: "✓",
      title: "রেজিস্ট্রেশন অনুমোদন",
      count: state.players.filter((player) => player.approvalStatus === "pending").length,
      description: "জন প্লেয়ারের তথ্য যাচাই প্রয়োজন",
    },
    {
      view: "payments",
      kind: "player-payment",
      icon: "৳",
      title: "প্লেয়ার পেমেন্ট",
      count: state.players.filter((player) => player.paymentStatus !== "paid").length,
      description: "জন প্লেয়ারের পেমেন্ট বাকি",
    },
    {
      view: "payments",
      kind: "team-payment",
      icon: "৳",
      title: "টিম পেমেন্ট",
      count: state.teams.filter((team) => team.paymentStatus !== "paid").length,
      description: "টি টিমের পেমেন্ট বাকি",
    },
  ].filter((notification) => notification.count > 0);
  const upcomingMatch = state.matches
    .map((match) => ({ match, kickoff: new Date(match.dateTime).getTime() }))
    .filter(({ match, kickoff }) => match.status === "scheduled" && Number.isFinite(kickoff) && kickoff > Date.now())
    .sort((a, b) => a.kickoff - b.kickoff)[0];
  const completedMatches = [
    ...state.matches.map((match, order) => ({ match, order, tournament: null, roundName: "" })),
    ...state.tournaments.flatMap((tournament) => tournament.rounds.flatMap((round) =>
      round.matches.map((match, order) => ({ match, order, tournament, roundName: round.name }))
    )),
  ]
    .filter(({ match }) =>
      match.status === "completed"
      && Number.isInteger(match.homeGoals)
      && Number.isInteger(match.awayGoals)
    )
    .sort((a, b) => {
      const aTime = new Date(a.match.dateTime).getTime();
      const bTime = new Date(b.match.dateTime).getTime();
      return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0) || b.order - a.order;
    })
    .slice(0, 3);
  const adminNotices = [...state.adminNotices]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 5);
  const nextMatchNotification = upcomingMatch
    ? `<button class="notification-item notification-next" type="button" data-view="matches">
        <span class="notification-icon" aria-hidden="true">⚽</span>
        <span class="notification-copy">
          <strong>পরের ম্যাচ</strong>
          <small><span data-locale-skip>${escapeHTML(state.teams.find((team) => team.id === upcomingMatch.match.homeTeamId)?.name || upcomingMatch.match.homeTeamName || "হোম টিম")}</span> <span> বনাম </span> <span data-locale-skip>${escapeHTML(state.teams.find((team) => team.id === upcomingMatch.match.awayTeamId)?.name || upcomingMatch.match.awayTeamName || "অ্যাওয়ে টিম")}</span></small>
          <time datetime="${new Date(upcomingMatch.kickoff).toISOString()}">${formatDateTime(upcomingMatch.kickoff)}</time>
        </span>
        <span class="notification-countdown" data-start-time="${upcomingMatch.kickoff}" aria-live="off"></span>
      </button>`
    : '<div class="notification-next-empty"><span aria-hidden="true">◷</span><div><strong>পরের ম্যাচ নির্ধারিত নেই</strong><small>ম্যাচ ম্যানেজমেন্টে গিয়ে ফিক্সচার তৈরি করুন।</small></div><button class="text-button" type="button" data-view="matches">ম্যাচ ঠিক করুন <span>→</span></button></div>';
  const resultNotifications = completedMatches.map(({ match, tournament, roundName }) => {
    const homeTeam = state.teams.find((team) => team.id === match.homeTeamId);
    const awayTeam = state.teams.find((team) => team.id === match.awayTeamId);
    const homeName = homeTeam?.name || match.homeTeamName || "হোম টিম";
    const awayName = awayTeam?.name || match.awayTeamName || "অ্যাওয়ে টিম";
    const isDraw = match.homeGoals === match.awayGoals && !match.winnerTeamId;
    const winnerIsHome = match.winnerTeamId
      ? match.winnerTeamId === match.homeTeamId
      : match.homeGoals > match.awayGoals;
    const score = `${digits(match.homeGoals)}–${digits(match.awayGoals)}`;
    const result = isDraw
      ? `<span data-locale-skip>${escapeHTML(homeName)}</span> ও <span data-locale-skip>${escapeHTML(awayName)}</span> ড্র করেছে · ${score}`
      : `<span data-locale-skip>${escapeHTML(winnerIsHome ? homeName : awayName)}</span> জিতেছে · <span data-locale-skip>${escapeHTML(winnerIsHome ? awayName : homeName)}</span> হেরেছে · ${score}`;
    const timestamp = new Date(match.dateTime).getTime();
    const resultTime = Number.isFinite(timestamp) ? formatDateTime(timestamp) : escapeHTML(roundName);
    return `<button class="notification-item notification-result" type="button" data-view="matches">
      <span class="notification-icon" aria-hidden="true">${isDraw ? "↔" : "🏆"}</span>
      <span class="notification-copy"><strong>ম্যাচের ফলাফল</strong><small>${tournament ? `<span data-locale-skip>${escapeHTML(tournament.name)}</span> · ` : ""}${result}</small>${resultTime ? `<time>${resultTime}</time>` : ""}</span>
      <span class="notification-arrow" aria-hidden="true">→</span>
    </button>`;
  });
  const noticeNotifications = adminNotices.map((notice) => `
    <article class="notification-item notification-notice">
      <span class="notification-icon" aria-hidden="true">✦</span>
      <span class="notification-copy"><strong>অ্যাডমিন নোট</strong><small data-locale-skip>${escapeHTML(notice.message)}</small><time>${formatDateTime(notice.createdAt)}</time></span>
      <button class="notification-remove" type="button" data-delete-notice="${escapeHTML(notice.id)}" aria-label="নোট মুছুন">×</button>
    </article>`).join("");
  const actionItems = actionNotifications.map((notification) => `
    <button class="notification-item ${notification.kind}" type="button" data-view="${notification.view}">
      <span class="notification-icon" aria-hidden="true">${notification.icon}</span>
      <span class="notification-copy"><strong>${notification.title}</strong><small><b>${digits(notification.count)}</b> ${notification.description}</small></span>
      <span class="notification-arrow" aria-hidden="true">→</span>
    </button>`).join("");
  const section = (title, items) => `<section class="notification-section"><p>${title}</p>${items}</section>`;
  const notifications = [
    section("পরবর্তী ম্যাচ", nextMatchNotification),
    completedMatches.length ? section("সাম্প্রতিক ফলাফল", resultNotifications.join("")) : "",
    noticeNotifications ? section("অ্যাডমিন নোট", noticeNotifications) : "",
    actionItems ? section("মনোযোগ প্রয়োজন", actionItems) : "",
  ].join("");
  const total = actionNotifications.reduce((sum, notification) => sum + notification.count, 0)
    + completedMatches.length
    + adminNotices.length
    + Number(Boolean(upcomingMatch));
  const badge = $("#notification-count");
  badge.textContent = digits(total);
  badge.classList.toggle("hidden", total === 0);
  $("#notification-total").textContent = digits(total);
  $("#notification-toggle").setAttribute(
    "aria-label",
    total ? `Notifications, ${digits(total)} updates` : "Notifications",
  );
  $("#notification-list").innerHTML = notifications;
  updateMatchCountdowns();
}

function updateMatchCountdowns() {
  const isEnglish = window.MathKortaI18n?.language === "en";
  $$(".notification-countdown").forEach((element) => {
    const kickoff = Number(element.dataset.startTime);
    const remaining = kickoff - Date.now();
    if (!Number.isFinite(kickoff) || remaining <= 0) {
      element.textContent = isEnglish ? "Starting now" : "শুরু হওয়ার সময় হয়েছে";
      return;
    }
    let minutes = Math.ceil(remaining / 60_000);
    const days = Math.floor(minutes / 1_440);
    minutes %= 1_440;
    const hours = Math.floor(minutes / 60);
    minutes %= 60;
    const parts = [];
    if (days) parts.push(`${digits(days)} ${isEnglish ? "d" : "দিন"}`);
    if (hours) parts.push(`${digits(hours)} ${isEnglish ? "h" : "ঘণ্টা"}`);
    if (minutes || !parts.length) parts.push(`${digits(minutes)} ${isEnglish ? "m" : "মিনিট"}`);
    element.textContent = isEnglish ? `In ${parts.join(" ")}` : `শুরু হতে ${parts.join(" ")} বাকি`;
  });
}

function paymentBadge(record, type, id) {
  const isPaid = record.paymentStatus === "paid";
  return `<button class="payment-toggle ${isPaid ? "paid" : "unpaid"}" type="button" data-payment-type="${type}" data-payment-id="${escapeHTML(id)}" aria-label="${isPaid ? "Paid" : "Unpaid"}; পরিবর্তন করতে চাপুন"><span class="payment-indicator"></span>${isPaid ? "Paid" : "Unpaid"}</button>`;
}

function renderPayments() {
  const players = [...state.players].sort((a, b) => b.createdAt - a.createdAt);
  const teams = [...state.teams].sort((a, b) => a.name.localeCompare(b.name, "en"));
  const unpaidPlayers = players.filter((player) => player.paymentStatus !== "paid");
  const paidPlayers = players.filter((player) => player.paymentStatus === "paid");
  const unpaidTeams = teams.filter((team) => team.paymentStatus !== "paid");
  const paidTeams = teams.filter((team) => team.paymentStatus === "paid");
  const playerRows = (records) => records.map((player) => `
    <tr><td>${playerCell(player)}</td><td>${escapeHTML(player.position)}</td><td>${taka(player.registrationFee ?? PLAYER_REGISTRATION_FEE)}</td><td>${paymentBadge(player, "player", player.id)}</td></tr>`).join("");
  const teamRows = (records) => records.map((team) => {
    const rosterSize = teamRosterSize(team);
    return `<tr><td><div class="payment-team-cell">${teamEmblem(team, state.teams.indexOf(team))}<span><strong>${escapeHTML(team.name)}</strong><small>${escapeHTML(team.shortName)}</small></span></div></td><td>${digits(rosterSize)} ${rosterSize === 1 ? "player" : "players"}</td><td>${taka(team.registrationFee ?? TEAM_REGISTRATION_FEE)}</td><td>${paymentBadge(team, "team", team.id)}</td></tr>`;
  }).join("");
  $("#unpaid-player-payments-table").innerHTML = playerRows(unpaidPlayers);
  $("#paid-player-payments-table").innerHTML = playerRows(paidPlayers);
  $("#unpaid-team-payments-table").innerHTML = teamRows(unpaidTeams);
  $("#paid-team-payments-table").innerHTML = teamRows(paidTeams);
  $("#unpaid-players-empty").classList.toggle("hidden", unpaidPlayers.length > 0);
  $("#paid-players-empty").classList.toggle("hidden", paidPlayers.length > 0);
  $("#unpaid-teams-empty").classList.toggle("hidden", unpaidTeams.length > 0);
  $("#paid-teams-empty").classList.toggle("hidden", paidTeams.length > 0);
  $("#unpaid-players-count").textContent = digits(unpaidPlayers.length);
  $("#paid-players-count").textContent = digits(paidPlayers.length);
  $("#unpaid-teams-count").textContent = digits(unpaidTeams.length);
  $("#paid-teams-count").textContent = digits(paidTeams.length);
  $("#player-fee-setting").value = state.settings.playerRegistrationFee;
  $("#team-fee-setting").value = state.settings.teamRegistrationFee;
  $("#player-create-fee").textContent = taka(state.settings.playerRegistrationFee);
  $("#team-create-fee").textContent = taka(state.settings.teamRegistrationFee);
}

function renderSettings() {
  const form = $("#league-settings-form");
  form.elements.leagueName.value = state.settings.leagueName;
  form.elements.seasonName.value = state.settings.seasonName;
  $("#tournament-settings-form").elements.defaultTournamentFormat.value = state.settings.defaultTournamentFormat;
  $$("[data-league-name]").forEach((element) => { element.textContent = state.settings.leagueName; });
  $$("[data-season-name]").forEach((element) => { element.textContent = state.settings.seasonName; });
  renderLeagueLogo(leagueLogoPreviewUrl || state.settings.leagueLogo);
  const logo = leagueLogoPreviewUrl || state.settings.leagueLogo;
  $("#league-logo-preview").src = logo;
  $("#league-logo-preview").hidden = !logo;
  $("[data-settings-logo-fallback]").hidden = Boolean(logo);
  $("#remove-league-logo").disabled = !logo;
  document.title = `${state.settings.leagueName} — ফুটবল ম্যানেজমেন্ট`;
}

function renderLeagueLogo(logo) {
  $$("[data-league-logo]").forEach((image) => {
    image.src = logo;
    image.hidden = !logo;
    image.previousElementSibling.hidden = Boolean(logo);
    image.parentElement.classList.toggle("has-league-logo", Boolean(logo));
  });
}

function renderTeamMiniCards(containerSelector) {
  const container = $(containerSelector);
  if (!state.teams.length) {
    container.innerHTML = '<div class="roster-empty">টিম তৈরি করলে এখানে দেখা যাবে।</div>';
    return;
  }
  container.innerHTML = state.teams.map((team, index) => {
    const count = state.players.filter((player) => player.teamId === team.id).length;
    return `<article class="team-mini">${teamEmblem(team, index)}<span class="team-mini-copy"><strong>${escapeHTML(team.name)}</strong><small>${digits(count)} ${count === 1 ? "player" : "players"}</small></span></article>`;
  }).join("");
}

function renderPlayersDirectory() {
  const query = $("#player-search").value.trim().toLocaleLowerCase();
  const filter = $("#player-filter").value;
  const players = [...state.players]
    .filter((player) => {
      const matchesQuery = `${player.name} ${player.position} ${playerCategory(player)} ${player.jerseyNumber ?? ""}`.toLocaleLowerCase().includes(query);
      const matchesFilter = filter === "all"
        || (filter === "pending" && player.approvalStatus === "pending")
        || (filter === "available" && (!player.approvalStatus || player.approvalStatus === "approved") && !player.teamId)
        || (filter === "drafted" && Boolean(player.teamId));
      return matchesQuery && matchesFilter;
    })
    .sort((a, b) => b.createdAt - a.createdAt);
  $("#players-table").innerHTML = players.map((player) => {
    const team = teamForPlayer(player);
    const action = player.approvalStatus === "pending"
      ? '<span class="status-badge pending-approval">অনুমোদনের পর ড্রাফট</span>'
      : '<span class="status-badge">অপেক্ষমাণ</span>';
    const teamAction = team ? `<span data-locale-skip>${escapeHTML(team.name)}</span>` : action;
    return `<tr><td>${playerCell(player)}</td><td>${player.jerseyNumber == null ? "—" : digits(player.jerseyNumber)}</td><td>${escapeHTML(player.jerseySize || "—")}</td><td>${escapeHTML(player.position)}</td><td>${escapeHTML(playerCategory(player))}</td><td>${digits(player.age)}</td><td>${playerStatus(player)}</td><td>${teamAction}</td><td><button class="table-action" type="button" data-delete-player="${escapeHTML(player.id)}" aria-label="Delete ${escapeHTML(player.name)}">Delete</button></td></tr>`;
  }).join("");
  $("#players-empty").classList.toggle("hidden", players.length > 0);
}

function renderPlayerCategories() {
  const players = state.players
    .filter((player) => player.paymentStatus === "paid")
    .sort((first, second) => alphabetical.compare(first.name || "", second.name || ""));
  const unassignedCount = players.filter((player) => !PLAYER_CATEGORIES.includes(playerCategory(player))).length;
  $("#player-category-paid-count").textContent = `${digits(players.length)} paid`;
  $("#player-category-unassigned-count").textContent = `${digits(unassignedCount)} unassigned`;
  $("#player-category-list-caption").textContent = players.length
    ? `${digits(players.length)} paid players. Assign a category before the draw.`
    : "Players appear here once their payment is marked Paid.";
  $("#player-category-table").innerHTML = players.map((player) => {
    const category = PLAYER_CATEGORIES.includes(playerCategory(player)) ? playerCategory(player) : "";
    const team = teamForPlayer(player);
    return `<tr>
      <td>${playerCell(player)}</td>
      <td>${escapeHTML(player.position || "—")}</td>
      <td>${team ? `<span data-locale-skip>${escapeHTML(team.name)}</span>` : "—"}</td>
      <td><select class="select-control player-category-select" data-player-category-select aria-label="Category for ${escapeHTML(player.name)}">
        <option value="">Select category</option>
        ${PLAYER_CATEGORIES.map((option) => `<option value="${option}" ${option === category ? "selected" : ""}>${option}</option>`).join("")}
      </select></td>
      <td><button class="table-action" type="button" data-save-player-category="${escapeHTML(player.id)}">Save</button></td>
    </tr>`;
  }).join("");
  $("#player-category-empty").classList.toggle("hidden", players.length > 0);
}

function renderDraftRoom() {
  const available = state.players.filter((player) => (!player.approvalStatus || player.approvalStatus === "approved") && !player.teamId);
  const selected = available.find((player) => player.id === selectedPlayerId) || available[0] || null;
  selectedPlayerId = selected?.id || null;
  $("#draft-player-list").innerHTML = available.map((player) => `
    <article class="draft-player-row ${player.id === selectedPlayerId ? "selected" : ""}" data-player-id="${escapeHTML(player.id)}" tabindex="0" role="button" aria-pressed="${player.id === selectedPlayerId}">
      ${playerCell(player)}
      <span class="player-rating">#${player.jerseyNumber == null ? "—" : digits(player.jerseyNumber)} · ${escapeHTML(player.jerseySize || "—")}</span>
      <span class="player-rating">${digits(player.age)} years old</span>
      <span class="status-badge">Available for draft</span>
    </article>`).join("");
  $("#draft-empty").classList.toggle("hidden", available.length > 0);
  $("#draft-list-caption").textContent = `${digits(available.length)} players waiting to be assigned`;

  const teamSelect = $("#draft-team-select");
  const previousTeamId = teamSelect.value;
  teamSelect.innerHTML = state.teams.length
    ? state.teams.map((team) => {
      const remaining = teamCapacity(team) - teamRosterSize(team);
      return `<option data-locale-skip value="${escapeHTML(team.id)}" ${remaining <= 0 ? "disabled" : ""}>${escapeHTML(team.name)} · ${remaining > 0 ? `${digits(remaining)} slots remaining` : "Full"}</option>`;
    }).join("")
    : '<option value="">Create a team first</option>';
  const teamsWithSpace = state.teams.filter((team) => teamRosterSize(team) < teamCapacity(team));
  if (teamsWithSpace.some((team) => team.id === previousTeamId)) teamSelect.value = previousTeamId;
  else if (teamsWithSpace.length) teamSelect.value = teamsWithSpace[0].id;
  teamSelect.disabled = !teamsWithSpace.length;
  $("#draft-submit").disabled = !selected || !teamsWithSpace.length;
  $("#draft-submit").style.opacity = selected && teamsWithSpace.length ? "1" : ".55";
  $("#draft-helper").textContent = !state.teams.length
    ? "Create a team in Team Management before starting the draft."
    : !teamsWithSpace.length ? "All teams are at capacity. Create a team or increase a team's capacity."
      : selected ? "Select a player to assign to a team." : "Register a player to start the draft.";

  const card = $("#pick-card");
  card.innerHTML = selected
    ? `<div class="pick-player">${playerAvatar(selected, "spotlight-avatar")}<span><strong>${escapeHTML(selected.name)}</strong><small>${escapeHTML(selected.position)} · বয়স ${digits(selected.age)}</small></span></div>`
    : '<div class="pick-placeholder">Select a player from the draft list.</div>';
  renderTeamMiniCards("#draft-teams");
}

function lotteryPlayers() {
  return state.players
    .filter((player) =>
      (!player.approvalStatus || player.approvalStatus === "approved")
      && player.paymentStatus === "paid"
      && !player.teamId
      && PLAYER_CATEGORIES.includes(playerCategory(player))
    )
    .sort((first, second) =>
      alphabetical.compare(playerCategory(first), playerCategory(second))
      || alphabetical.compare(first.name || "", second.name || "")
    );
}

function lotteryRandomIndex(max) {
  if (!Number.isSafeInteger(max) || max < 1 || !window.crypto?.getRandomValues) {
    throw new Error("Secure random number generation is unavailable.");
  }
  const range = 0x100000000;
  const limit = range - (range % max);
  const value = new Uint32Array(1);
  do {
    window.crypto.getRandomValues(value);
  } while (value[0] >= limit);
  return value[0] % max;
}

function renderLotteryDraw() {
  const players = lotteryPlayers();
  const categories = [...new Set(players.map(playerCategory))]
    .sort(alphabetical.compare);
  if (!categories.includes(selectedLotteryCategory)) {
    selectedLotteryCategory = categories[0] || "";
    selectedLotteryPlayerId = null;
  }
  const categoryPlayers = players
    .filter((player) => playerCategory(player) === selectedLotteryCategory)
    .sort((first, second) => alphabetical.compare(first.name || "", second.name || ""));
  const teamsWithSpace = state.teams.filter((team) =>
    teamRosterSize(team) < teamCapacity(team)
  );
  const selectedPlayer = categoryPlayers.find((player) => player.id === selectedLotteryPlayerId) || null;
  if (!selectedPlayer && !lotterySpinInProgress) selectedLotteryPlayerId = null;

  $("#lottery-player-count").textContent = digits(players.length);
  $("#lottery-team-count").textContent = digits(teamsWithSpace.length);
  $("#lottery-slot-count").textContent = digits(teamsWithSpace.reduce((total, team) =>
    total + Math.max(0, teamCapacity(team) - teamRosterSize(team)), 0
  ));
  const categorySelect = $("#lottery-category-select");
  categorySelect.innerHTML = categories.length
    ? categories.map((category) => `<option value="${escapeHTML(category)}">${escapeHTML(category)}</option>`).join("")
    : '<option value="">No eligible categories</option>';
  categorySelect.value = selectedLotteryCategory;
  categorySelect.disabled = !categories.length || lotterySpinInProgress;

  const teamSelect = $("#lottery-team-select");
  const previousTeamId = teamSelect.value;
  teamSelect.innerHTML = state.teams.length
    ? `<option value="">Select a team</option>${state.teams.map((team) => {
      const remaining = teamCapacity(team) - teamRosterSize(team);
      return `<option value="${escapeHTML(team.id)}" ${remaining <= 0 ? "disabled" : ""}>${escapeHTML(team.name)}${remaining > 0 ? ` · ${digits(remaining)} spaces left` : " · Full"}</option>`;
    }).join("")}`
    : '<option value="">Create a team first</option>';
  if (teamsWithSpace.some((team) => team.id === previousTeamId)) teamSelect.value = previousTeamId;
  else if (teamsWithSpace.length) teamSelect.value = teamsWithSpace[0].id;
  else teamSelect.value = "";
  teamSelect.disabled = !teamsWithSpace.length || lotterySpinInProgress;

  const selectedTeam = teamsWithSpace.find((team) => team.id === teamSelect.value) || null;
  let status = lotterySpinInProgress
    ? "Spinning to select a player..."
    : selectedPlayer
      ? `${selectedPlayer.name} was selected from ${selectedLotteryCategory}. Choose a team and assign the player.`
      : "Choose a category and spin to randomly pick a player.";
  if (!players.length) {
    status = "There are no paid, approved, unassigned players with an A–Z category to include in a draw.";
  } else if (!teamsWithSpace.length) {
    status = "Create a team with open roster spaces before running a draw.";
  }
  $("#lottery-status").textContent = status;
  $("#lottery-category-player-count").textContent = digits(categoryPlayers.length);
  $("#lottery-category-list").innerHTML = categoryPlayers.map((player) =>
    `<li><span data-locale-skip>${escapeHTML(player.name)}</span><small>${escapeHTML(player.position || "—")}</small></li>`
  ).join("");

  if (!lotterySpinInProgress) {
    $("#lottery-picked-name").textContent = selectedPlayer?.name || "Spin to pick a player";
    $("#lottery-picked-category").textContent = selectedPlayer
      ? `${playerCategory(selectedPlayer)} · ${selectedPlayer.position || "Position not set"}`
      : categoryPlayers.length ? `${digits(categoryPlayers.length)} eligible players in ${selectedLotteryCategory}` : "No player selected";
  }
  $("#lottery-wheel").classList.toggle("is-spinning", lotterySpinInProgress);
  $("#lottery-spin").disabled = lotterySpinInProgress || !categoryPlayers.length || !teamsWithSpace.length;
  $("#lottery-assign").disabled = lotterySpinInProgress || !selectedPlayer || !selectedTeam;
  $("#lottery-team-helper").textContent = selectedPlayer
    ? `Assign ${selectedPlayer.name} to the selected team.`
    : teamsWithSpace.length ? "Spin to pick an eligible player first." : "Create a team or increase a team's roster capacity.";
  $("#lottery-empty").classList.toggle("hidden", Boolean(players.length && teamsWithSpace.length));
  $("#lottery-empty-title").textContent = players.length ? "No teams have open roster spaces" : "No paid players are ready for a draw";
  $("#lottery-empty-message").textContent = players.length
    ? "Create a team or increase a team's capacity, then return to the lottery."
    : "Players must be approved, marked Paid, and assigned an A–Z category. Players already assigned to teams are excluded.";
}

function spinLotteryPlayer() {
  if (lotterySpinInProgress) return;
  const spinCategory = selectedLotteryCategory;
  const candidates = lotteryPlayers().filter((player) => playerCategory(player) === spinCategory);
  const teamsWithSpace = state.teams.filter((team) =>
    teamRosterSize(team) < teamCapacity(team)
  );
  if (!candidates.length || !teamsWithSpace.length) {
    renderLotteryDraw();
    return;
  }

  let winner;
  try {
    winner = candidates[lotteryRandomIndex(candidates.length)];
  } catch (error) {
    console.error("Could not start the player lottery:", error);
    return showToast("A secure lottery spin could not be started. Please try again.", true);
  }

  lotterySpinInProgress = true;
  selectedLotteryPlayerId = null;
  const spinToken = ++lotterySpinToken;
  renderLotteryDraw();
  let tick = 0;
  lotterySpinInterval = window.setInterval(() => {
    if (spinToken !== lotterySpinToken) {
      window.clearInterval(lotterySpinInterval);
      lotterySpinInterval = null;
      return;
    }
    try {
      const currentCandidates = lotteryPlayers().filter((player) =>
        playerCategory(player) === spinCategory
      );
      if (!currentCandidates.length || tick >= 17) {
        window.clearInterval(lotterySpinInterval);
        lotterySpinInterval = null;
        lotterySpinInProgress = false;
        const currentWinner = currentCandidates.find((player) => player.id === winner.id);
        if (currentWinner) {
          selectedLotteryCategory = spinCategory;
          selectedLotteryPlayerId = currentWinner.id;
        } else {
          showToast("The player pool changed during the spin. Please spin again.", true);
        }
        renderLotteryDraw();
        return;
      }

      const displayedPlayer = currentCandidates[lotteryRandomIndex(currentCandidates.length)];
      $("#lottery-picked-name").textContent = displayedPlayer.name;
      $("#lottery-picked-category").textContent = `${playerCategory(displayedPlayer)} · ${displayedPlayer.position || "Position not set"}`;
      tick += 1;
    } catch (error) {
      window.clearInterval(lotterySpinInterval);
      lotterySpinInterval = null;
      lotterySpinInProgress = false;
      console.error("The player lottery spin failed:", error);
      renderLotteryDraw();
      showToast("The lottery spin failed. Please try again.", true);
    }
  }, 100);
}

function renderTeamManagement() {
  const container = $("#teams-management");
  $("#teams-empty").classList.toggle("hidden", state.teams.length > 0);
  container.innerHTML = state.teams.map((team, index) => {
    const roster = state.players.filter((player) => player.teamId === team.id);
    const topPlayers = roster.slice(0, 4);
    const capacity = teamCapacity(team);
    const rosterFill = Math.min(100, Math.round((roster.length / capacity) * 100));
    return `<article class="team-card">
      <div class="team-card-top">${teamEmblem(team, index)}<span class="team-card-top-copy"><small class="team-card-kicker"><span data-locale-skip>${escapeHTML(team.shortName)}</span> · Official team</small><strong>${escapeHTML(team.name)}</strong><small class="team-card-season" data-season-name>2026 · Season 1</small></span><div class="team-actions"><button class="icon-button team-settings" data-edit-team="${escapeHTML(team.id)}" title="Rename team" aria-label="Rename ${escapeHTML(team.name)}">✎</button><button class="icon-button team-delete" data-delete-team="${escapeHTML(team.id)}" title="Delete team" aria-label="Delete ${escapeHTML(team.name)}">×</button></div></div>
      <div class="team-profile-link-wrap"><button class="team-profile-link" type="button" data-open-profile="${escapeHTML(team.id)}">টিম প্রোফাইল দেখুন <span>→</span></button></div>
      <div class="team-card-stats"><span class="team-card-stat"><strong>${digits(roster.length)} / ${digits(capacity)}</strong><small>প্লেয়ার / সর্বোচ্চ</small></span><span class="team-card-stat"><strong>${digits(Math.max(0, capacity - roster.length))}</strong><small>রোস্টার স্লট বাকি</small></span></div>
      <div class="team-capacity-track" role="progressbar" aria-label="${escapeHTML(team.name)} roster capacity" aria-valuemin="0" aria-valuemax="${capacity}" aria-valuenow="${roster.length}"><span style="width:${rosterFill}%"></span></div>
      <div class="team-album-preview">${team.photos?.length
        ? `<button class="album-preview" data-open-album="${escapeHTML(team.id)}" aria-label="Open ${escapeHTML(team.name)} album">${team.photos.slice(0, 3).map((photo) => `<img src="${escapeHTML(photo.src)}" alt="" />`).join("")}<span>${digits(team.photos.length)} ছবি <b>↗</b></span></button>`
        : `<button class="album-empty-link" data-open-album="${escapeHTML(team.id)}">＋ Add photos to album</button>`}</div>
      <div class="team-roster"><div class="roster-label"><span>স্কোয়াড</span><span>${digits(roster.length)} প্লেয়ার</span></div>
        ${topPlayers.length ? `<div class="roster-players">${topPlayers.map((player) => `<div class="roster-player">${playerAvatar(player)}<span>${escapeHTML(player.name)}</span><span class="roster-position">${player.jerseyNumber == null ? "—" : `#${digits(player.jerseyNumber)}`} · ${escapeHTML(player.position)} · ${escapeHTML(player.jerseySize || "—")}</span></div>`).join("")}</div>` : '<div class="roster-empty">এই টিমে এখনো কোনো প্লেয়ার নেই।</div>'}
      </div>
    </article>`;
  }).join("");
}

function renderMatches() {
  const matches = [...state.matches].sort((a, b) => a.dateTime.localeCompare(b.dateTime));
  const tournamentFixtures = state.tournaments
    .flatMap((tournament) => tournament.rounds.flatMap((round) => round.matches))
    .filter((match) => match.status !== "pending" && match.status !== "bye");
  const managedMatches = [...matches, ...tournamentFixtures];
  const statusLabels = {
    scheduled: ["Scheduled", "নির্ধারিত", "scheduled"],
    live: ["Live", "চলমান", "live"],
    completed: ["Completed", "শেষ", "completed"],
  };
  const statusCounts = managedMatches.reduce((counts, match) => {
    if (Object.hasOwn(counts, match.status)) counts[match.status] += 1;
    return counts;
  }, { scheduled: 0, live: 0, completed: 0 });
  $("#match-summary-total").textContent = digits(managedMatches.length);
  $("#match-summary-scheduled").textContent = digits(statusCounts.scheduled);
  $("#match-summary-live").textContent = digits(statusCounts.live);
  $("#match-summary-completed").textContent = digits(statusCounts.completed);
  $("#matches-total").textContent = `${digits(managedMatches.length)} ম্যাচ`;
  $("#matches-caption").textContent = managedMatches.length
    ? `${digits(managedMatches.length)}টি ম্যাচ ও টুর্নামেন্ট ফিক্সচার`
    : "নির্ধারিত ও খেলা হয়ে যাওয়া ম্যাচ";
  $("#matches-empty").classList.toggle("hidden", matches.length > 0);
  $("#matches-list").innerHTML = matches.map((match) => {
    const homeTeam = state.teams.find((team) => team.id === match.homeTeamId);
    const awayTeam = state.teams.find((team) => team.id === match.awayTeamId);
    const kickoff = new Date(match.dateTime);
    const dateLocale = "en-US";
    const kickoffLabel = Number.isNaN(kickoff.getTime())
      ? escapeHTML(match.dateTime)
      : new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short" }).format(kickoff);
    const status = statusLabels[match.status] || statusLabels.scheduled;
    const hasScore = match.status === "completed" && Number.isInteger(match.homeGoals) && Number.isInteger(match.awayGoals);
    const durationMinutes = Number.isInteger(match.durationMinutes) ? match.durationMinutes : 90;
    const elapsedLabel = match.status === "live"
      ? `${digits(Number.isInteger(match.elapsedMinutes) ? match.elapsedMinutes : 0)} / ${digits(durationMinutes)} ${window.MathKortaI18n?.language === "en" ? "min" : "মিনিট"}`
      : `${digits(durationMinutes)} ${window.MathKortaI18n?.language === "en" ? "min match" : "মিনিটের ম্যাচ"}`;
    const resultLabel = hasScore
      ? match.homeGoals === match.awayGoals && !match.winnerTeamId
        ? "ম্যাচ ড্র"
        : `<span data-locale-skip>${escapeHTML(match.winnerTeamId === match.homeTeamId || match.homeGoals > match.awayGoals ? homeTeam?.name || match.homeTeamName || "হোম টিম" : awayTeam?.name || match.awayTeamName || "অ্যাওয়ে টিম")}</span> জয়ী${match.homeGoals === match.awayGoals ? " · টাইব্রেকার" : ""}`
      : "";
    return `<article class="match-card ${status[2]}">
      <div class="match-card-meta"><span class="match-kickoff">◷ ${kickoffLabel}</span><span class="match-status ${status[2]}"><span></span>${status[0]} · ${status[1]}</span><span class="match-kickoff match-duration">${elapsedLabel}</span></div>
      <div class="match-card-teams ${hasScore ? "has-score" : ""}"><div class="match-team"><span class="match-team-mark">${escapeHTML(homeTeam?.shortName || match.homeTeamName || "—")}</span><strong>${escapeHTML(homeTeam?.name || match.homeTeamName || "টিম পাওয়া যায়নি")}</strong></div><span class="match-vs">${hasScore ? `${digits(match.homeGoals)} - ${digits(match.awayGoals)}` : "VS"}</span><div class="match-team away"><span class="match-team-mark">${escapeHTML(awayTeam?.shortName || match.awayTeamName || "—")}</span><strong>${escapeHTML(awayTeam?.name || match.awayTeamName || "টিম পাওয়া যায়নি")}</strong></div></div>
      ${resultLabel ? `<div class="match-result ${match.homeGoals === match.awayGoals ? "draw" : ""}"><span>${match.homeGoals === match.awayGoals ? "↔" : "🏆"}</span><strong>${resultLabel}</strong></div>` : ""}
      <div class="match-card-actions"><button class="button button-secondary" type="button" data-edit-match="${escapeHTML(match.id)}">এডিট / স্ট্যাটাস</button><button class="icon-button match-delete" type="button" data-delete-match="${escapeHTML(match.id)}" aria-label="ম্যাচ মুছুন">×</button></div>
    </article>`;
  }).join("");
}

function getCompletedLeagueMatches(registeredTeamIds) {
  return [
    ...state.matches,
    ...state.tournaments
      .filter((tournament) => tournament.format === "round_robin")
      .flatMap((tournament) => tournament.rounds.flatMap((round) => round.matches)),
  ].filter((match) =>
    match.status === "completed"
    && Number.isInteger(match.homeGoals)
    && Number.isInteger(match.awayGoals)
    && registeredTeamIds.has(match.homeTeamId)
    && registeredTeamIds.has(match.awayTeamId)
  );
}

function getPointTableRows() {
  const registeredTeams = state.teams.filter((team) => team.paymentStatus === "paid");
  const standings = new Map(registeredTeams.map((team) => [team.id, {
    team,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    points: 0,
  }]));
  const completedMatches = getCompletedLeagueMatches(new Set(standings.keys()));

  completedMatches.forEach((match) => {
    const home = standings.get(match.homeTeamId);
    const away = standings.get(match.awayTeamId);
    home.played += 1;
    away.played += 1;
    home.goalsFor += match.homeGoals;
    home.goalsAgainst += match.awayGoals;
    away.goalsFor += match.awayGoals;
    away.goalsAgainst += match.homeGoals;
    if (match.homeGoals === match.awayGoals) {
      home.draws += 1;
      away.draws += 1;
      home.points += 1;
      away.points += 1;
    } else {
      const winner = match.homeGoals > match.awayGoals ? home : away;
      const loser = winner === home ? away : home;
      winner.wins += 1;
      winner.points += 1;
      loser.losses += 1;
    }
  });

  const rows = [...standings.values()].sort((a, b) =>
    b.points - a.points
    || b.wins - a.wins
    || a.team.name.localeCompare(b.team.name, "en")
  );
  return rows.map((row, index) => ({ ...row, position: index + 1 }));
}

function renderPointTable() {
  const rows = getPointTableRows();
  const totalPoints = rows.reduce((total, row) => total + row.points, 0);
  $("#point-table-team-count").textContent = digits(rows.length);
  const registeredTeamIds = new Set(state.teams
    .filter((team) => team.paymentStatus === "paid")
    .map((team) => team.id));
  $("#point-table-match-count").textContent = digits(getCompletedLeagueMatches(registeredTeamIds).length);
  $("#point-table-total-points").textContent = digits(totalPoints);
  $("#point-table-empty").classList.toggle("hidden", rows.length > 0);
  $("#point-table-body").innerHTML = rows.map((row) => {
    const position = row.position;
    return `<tr class="${position === 1 ? "leading-team" : ""}">
      <td><span class="standings-rank ${position === 1 ? "top-rank" : ""}">${position === 1 ? "🏆" : digits(position)}</span></td>
      <td><div class="standings-team">${teamEmblem(row.team, state.teams.indexOf(row.team))}<span><strong>${escapeHTML(row.team.name)}</strong><small>${escapeHTML(row.team.shortName || "—")}</small></span></div></td>
      <td>${digits(row.played)}</td><td>${digits(row.wins)}</td><td>${digits(row.draws)}</td><td>${digits(row.losses)}</td>
      <td><strong class="standings-points">${digits(row.points)}</strong></td>
    </tr>`;
  }).join("");
}

function updateMatchScoreFields() {
  const scoreFields = $("#match-score-fields");
  const form = $("#match-form");
  const status = form.elements.status.value;
  const isCompleted = status === "completed";
  const isLive = status === "live";
  scoreFields.classList.toggle("hidden", !isCompleted);
  scoreFields.querySelectorAll('input[type="number"]').forEach((input) => {
    input.required = isCompleted;
  });
  const elapsedFields = $("#match-elapsed-fields");
  elapsedFields.classList.toggle("hidden", !isLive);
  form.elements.elapsedMinutes.required = isLive;
}

function makeTournamentFixture(roundIndex, matchIndex, homeTeamId = null, awayTeamId = null) {
  const homeTeam = state.teams.find((team) => team.id === homeTeamId);
  const awayTeam = state.teams.find((team) => team.id === awayTeamId);
  const isBye = Boolean(homeTeamId) !== Boolean(awayTeamId);
  return {
    id: `tmatch-${crypto.randomUUID()}`,
    roundIndex,
    matchIndex,
    homeTeamId,
    homeTeamName: homeTeam?.name || "",
    awayTeamId,
    awayTeamName: awayTeam?.name || "",
    status: isBye ? "bye" : homeTeamId && awayTeamId ? "scheduled" : "pending",
    homeGoals: null,
    awayGoals: null,
    winnerTeamId: isBye ? homeTeamId || awayTeamId : null,
  };
}

function createTournamentRounds(format, teamIds) {
  if (format === "round_robin") {
    const participants = [...teamIds];
    if (participants.length % 2) participants.push(null);
    const rounds = [];
    for (let roundIndex = 0; roundIndex < participants.length - 1; roundIndex += 1) {
      const fixtures = [];
      for (let index = 0; index < participants.length / 2; index += 1) {
        const home = participants[index];
        const away = participants[participants.length - 1 - index];
        if (home && away) fixtures.push(makeTournamentFixture(roundIndex, fixtures.length, home, away));
      }
      rounds.push({ name: `রাউন্ড ${digits(roundIndex + 1)}`, matches: fixtures });
      participants.splice(1, 0, participants.pop());
    }
    return rounds;
  }

  const bracketSize = 2 ** Math.ceil(Math.log2(teamIds.length));
  const seededTeams = [...teamIds, ...Array(bracketSize - teamIds.length).fill(null)];
  const firstRound = [];
  for (let index = 0; index < bracketSize; index += 2) {
    firstRound.push(makeTournamentFixture(0, firstRound.length, seededTeams[index], seededTeams[index + 1]));
  }
  const rounds = [{ name: `রাউন্ড ${digits(1)}`, matches: firstRound }];
  let matchCount = firstRound.length;
  let roundIndex = 1;
  while (matchCount > 1) {
    matchCount /= 2;
    rounds.push({
      name: `রাউন্ড ${digits(roundIndex + 1)}`,
      matches: Array.from({ length: matchCount }, (_, matchIndex) => makeTournamentFixture(roundIndex, matchIndex)),
    });
    roundIndex += 1;
  }
  return rounds;
}

function recomputeKnockoutRounds(tournament) {
  for (let roundIndex = 1; roundIndex < tournament.rounds.length; roundIndex += 1) {
    const previousMatches = tournament.rounds[roundIndex - 1].matches;
    tournament.rounds[roundIndex].matches.forEach((match, matchIndex) => {
      const homeTeamId = previousMatches[matchIndex * 2]?.winnerTeamId || null;
      const awayTeamId = previousMatches[matchIndex * 2 + 1]?.winnerTeamId || null;
      if (match.homeTeamId !== homeTeamId || match.awayTeamId !== awayTeamId) {
        const homeTeam = state.teams.find((team) => team.id === homeTeamId);
        const awayTeam = state.teams.find((team) => team.id === awayTeamId);
        Object.assign(match, {
          ...match,
          homeTeamId,
          homeTeamName: homeTeam?.name || "",
          awayTeamId,
          awayTeamName: awayTeam?.name || "",
          status: homeTeamId && awayTeamId ? "scheduled" : "pending",
          homeGoals: null,
          awayGoals: null,
          winnerTeamId: null,
        });
      }
    });
  }
}

function tournamentTeamName(tournament, fixture, side) {
  const id = fixture[`${side}TeamId`];
  const savedName = fixture[`${side}TeamName`];
  const team = state.teams.find((item) => item.id === id);
  return team?.name || savedName || (tournament.format === "single_elimination" ? "বাই / অপেক্ষমাণ" : "টিম");
}

function renderTournamentFixture(tournament, fixture) {
  const homeName = tournamentTeamName(tournament, fixture, "home");
  const awayName = tournamentTeamName(tournament, fixture, "away");
  const isBye = fixture.status === "bye";
  const hasScore = Number.isInteger(fixture.homeGoals) && Number.isInteger(fixture.awayGoals);
  const isDraw = hasScore && fixture.homeGoals === fixture.awayGoals && !fixture.winnerTeamId;
  const winnerTeamId = fixture.status === "completed" && hasScore
    ? fixture.homeGoals === fixture.awayGoals ? fixture.winnerTeamId : fixture.homeGoals > fixture.awayGoals ? fixture.homeTeamId : fixture.awayTeamId
    : isBye ? fixture.winnerTeamId : null;
  const winnerName = winnerTeamId && winnerTeamId === fixture.homeTeamId ? homeName : winnerNameForAway();
  function winnerNameForAway() {
    return winnerTeamId === fixture.awayTeamId ? awayName : "";
  }
  const statusText = isBye ? "BYE · পরের রাউন্ডে"
    : fixture.status === "completed" ? isDraw ? "ড্র" : `${winnerName} জয়ী${fixture.homeGoals === fixture.awayGoals ? " · টাইব্রেকার" : ""}`
      : fixture.status === "live" ? "LIVE · চলমান"
        : fixture.status === "pending" ? "পরের রাউন্ড"
          : "নির্ধারিত";
  const canEdit = Boolean(fixture.homeTeamId && fixture.awayTeamId && !isBye);
  return `<article class="tournament-fixture ${fixture.status} ${winnerTeamId ? "has-winner" : ""}">
    <div class="tournament-fixture-team ${winnerTeamId && winnerTeamId === fixture.homeTeamId ? "winner" : ""}"><span>${escapeHTML(homeName)}</span><strong>${hasScore ? digits(fixture.homeGoals) : "—"}</strong></div>
    <div class="tournament-fixture-team ${winnerTeamId && winnerTeamId === fixture.awayTeamId ? "winner" : ""}"><span>${escapeHTML(awayName)}</span><strong>${hasScore ? digits(fixture.awayGoals) : "—"}</strong></div>
    <div class="tournament-fixture-footer"><span class="tournament-fixture-status">${escapeHTML(statusText)}</span>${canEdit ? `<button type="button" class="tournament-result-button" data-tournament-id="${escapeHTML(tournament.id)}" data-tournament-round="${fixture.roundIndex}" data-tournament-match="${fixture.matchIndex}">${fixture.status === "completed" || fixture.status === "live" ? "ফলাফল এডিট" : "স্কোর / স্ট্যাটাস"}</button>` : ""}</div>
  </article>`;
}

function renderTournaments() {
  const tournaments = [...state.tournaments].sort((a, b) => b.createdAt - a.createdAt);
  $("#tournaments-total").textContent = `${digits(tournaments.length)} টুর্নামেন্ট`;
  $("#tournaments-empty").classList.toggle("hidden", tournaments.length > 0);
  $("#tournaments-list").innerHTML = tournaments.map((tournament) => {
    const isKnockout = tournament.format === "single_elimination";
    const winnerFixture = isKnockout ? tournament.rounds[tournament.rounds.length - 1]?.matches[0] : null;
    const champion = winnerFixture?.winnerTeamId
      ? tournamentTeamName(tournament, { ...winnerFixture, homeTeamId: winnerFixture.winnerTeamId, awayTeamId: null }, "home")
      : "";
    const rounds = tournament.rounds.map((round) => `<section class="tournament-round"><h4>${escapeHTML(round.name)}</h4><div class="tournament-round-fixtures">${round.matches.map((fixture) => renderTournamentFixture(tournament, fixture)).join("")}</div></section>`).join("");
    return `<article class="tournament-card">
      <header class="tournament-card-header"><div><p class="eyebrow">${isKnockout ? "KNOCKOUT BRACKET" : "ROUND ROBIN LEAGUE"}</p><h3>${escapeHTML(tournament.name)}</h3><span>${digits(tournament.teamIds.length)}টি টিম · ${isKnockout ? "Single elimination" : "Round robin"}</span></div><div class="tournament-card-actions"><span class="tournament-format-pill">${isKnockout ? "নকআউট" : "লিগ"}</span><button class="icon-button tournament-delete" type="button" data-delete-tournament="${escapeHTML(tournament.id)}" aria-label="টুর্নামেন্ট মুছুন">×</button></div></header>
      ${champion ? `<div class="tournament-champion"><span>🏆</span><div><small>চ্যাম্পিয়ন</small><strong>${escapeHTML(champion)}</strong></div></div>` : ""}
      <div class="tournament-rounds ${isKnockout ? "knockout-rounds" : "league-rounds"}">${rounds}</div>
    </article>`;
  }).join("");
}

function openTournamentForm() {
  if (state.teams.length < 2) {
    showToast("টুর্নামেন্ট তৈরির আগে অন্তত দুটি টিম তৈরি করুন।", true);
    return;
  }
  setFormError("tournament-form-error", "");
  $("#tournament-form").reset();
  $("#tournament-form").elements.format.value = state.settings.defaultTournamentFormat;
  $("#tournament-team-options").innerHTML = state.teams.map((team) => `
    <label class="tournament-team-option"><input type="checkbox" name="teamIds" value="${escapeHTML(team.id)}" checked /><span class="tournament-team-check"></span><strong>${escapeHTML(team.name)}</strong><small>${escapeHTML(team.shortName)}</small></label>`).join("");
  $("#tournament-modal-backdrop").classList.remove("hidden");
}

function updateTournamentScoreFields() {
  const form = $("#tournament-match-form");
  const isLiveOrCompleted = form.elements.status.value !== "scheduled";
  const isCompleted = form.elements.status.value === "completed";
  $("#tournament-match-score-fields").classList.toggle("hidden", !isLiveOrCompleted);
  form.querySelectorAll('.match-score-fields input[type="number"]').forEach((input) => {
    input.required = isCompleted;
  });
  const tournament = activeTournamentMatch
    ? state.tournaments.find((item) => item.id === activeTournamentMatch.tournamentId)
    : null;
  const homeGoals = form.elements.homeGoals.value;
  const awayGoals = form.elements.awayGoals.value;
  const needsTiebreaker = tournament?.format === "single_elimination"
    && isCompleted
    && homeGoals !== ""
    && awayGoals !== ""
    && Number(homeGoals) === Number(awayGoals);
  const tiebreakerField = $("#tournament-tiebreaker-field");
  tiebreakerField.classList.toggle("hidden", !needsTiebreaker);
  form.elements.winnerTeamId.required = needsTiebreaker;
}

function openTournamentMatch(tournament, fixture) {
  activeTournamentMatch = { tournamentId: tournament.id, fixtureId: fixture.id };
  const form = $("#tournament-match-form");
  form.reset();
  setFormError("tournament-match-error", "");
  $("#tournament-match-title").textContent = tournament.name;
  $("#tournament-match-round").textContent = `${tournament.format === "single_elimination" ? "Նকআউট" : "রাউন্ড রবিন"} · ${tournament.rounds[fixture.roundIndex].name}`;
  $("#tournament-match-home").textContent = tournamentTeamName(tournament, fixture, "home");
  $("#tournament-match-away").textContent = tournamentTeamName(tournament, fixture, "away");
  $("#tournament-home-label").textContent = tournamentTeamName(tournament, fixture, "home");
  $("#tournament-away-label").textContent = tournamentTeamName(tournament, fixture, "away");
  form.elements.winnerTeamId.innerHTML = `<option value="">বিজয়ী টিম বাছাই করুন</option><option value="${escapeHTML(fixture.homeTeamId)}">${escapeHTML(tournamentTeamName(tournament, fixture, "home"))}</option><option value="${escapeHTML(fixture.awayTeamId)}">${escapeHTML(tournamentTeamName(tournament, fixture, "away"))}</option>`;
  form.elements.winnerTeamId.value = fixture.winnerTeamId || "";
  form.elements.status.value = fixture.status === "live" || fixture.status === "completed" ? fixture.status : "scheduled";
  form.elements.homeGoals.value = Number.isInteger(fixture.homeGoals) ? fixture.homeGoals : "";
  form.elements.awayGoals.value = Number.isInteger(fixture.awayGoals) ? fixture.awayGoals : "";
  updateTournamentScoreFields();
  $("#tournament-match-modal-backdrop").classList.remove("hidden");
}

function openMatchForm(match = null) {
  if (state.teams.length < 2) {
    showToast("ম্যাচ তৈরির আগে অন্তত দুটি টিম তৈরি করুন।", true);
    return;
  }
  activeMatchId = match?.id || null;
  const form = $("#match-form");
  form.reset();
  setFormError("match-form-error", "");
  const options = (selectedId, savedName) => {
    const teamOptions = state.teams.map((team) => `<option data-locale-skip value="${escapeHTML(team.id)}">${escapeHTML(team.name)}</option>`).join("");
    const missingTeam = selectedId && !state.teams.some((team) => team.id === selectedId)
      ? `<option value="${escapeHTML(selectedId)}" disabled>${escapeHTML(savedName || "টিম মুছে ফেলা হয়েছে")}</option>`
      : "";
    return `<option value="">টিম বাছাই করুন</option>${missingTeam}${teamOptions}`;
  };
  $("#match-home-team").innerHTML = options(match?.homeTeamId, match?.homeTeamName);
  $("#match-away-team").innerHTML = options(match?.awayTeamId, match?.awayTeamName);
  if (match) {
    $("#match-home-team").value = match.homeTeamId;
    $("#match-away-team").value = match.awayTeamId;
    form.elements.dateTime.value = match.dateTime;
    form.elements.status.value = match.status;
    form.elements.homeGoals.value = Number.isInteger(match.homeGoals) ? match.homeGoals : "";
    form.elements.awayGoals.value = Number.isInteger(match.awayGoals) ? match.awayGoals : "";
    form.elements.durationMinutes.value = Number.isInteger(match.durationMinutes) ? match.durationMinutes : 90;
    form.elements.elapsedMinutes.value = Number.isInteger(match.elapsedMinutes) ? match.elapsedMinutes : 0;
  } else {
    const kickoff = new Date(Date.now() + 60 * 60 * 1000);
    kickoff.setMinutes(kickoff.getMinutes() - kickoff.getTimezoneOffset());
    form.elements.dateTime.value = kickoff.toISOString().slice(0, 16);
    form.elements.durationMinutes.value = 90;
    form.elements.elapsedMinutes.value = 0;
  }
  updateMatchScoreFields();
  $("#match-modal-title").textContent = match ? "ম্যাচ এডিট করুন" : "নতুন ম্যাচ তৈরি করুন";
  $("#match-submit").innerHTML = match ? "পরিবর্তন সেভ করুন <span>→</span>" : "ম্যাচ সেভ করুন <span>→</span>";
  showModal("match-modal-backdrop");
  if (!match) $("#match-home-team").focus();
}

function createMatchId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  const suffix = uuid || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `match-${suffix}`;
}

function renderTeamProfile(teamId) {
  const team = state.teams.find((item) => item.id === teamId);
  if (!team) return false;
  activeProfileTeamId = team.id;
  const roster = state.players.filter((player) => player.teamId === team.id);
  const availableSlots = Math.max(0, teamCapacity(team) - roster.length);
  const logo = team.logo
    ? `<img src="${escapeHTML(team.logo)}" alt="${escapeHTML(team.name)} লোগো" />`
    : escapeHTML(team.shortName || [...team.name].slice(0, 3).join(""));
  const photos = Array.isArray(team.photos) ? team.photos : [];
  $("#team-profile-title").innerHTML = `<span data-locale-skip>${escapeHTML(team.name)}</span> · প্রোফাইল`;
  $("#team-profile-view").innerHTML = `
    <div class="team-profile-banner">
      <span class="team-profile-emblem">${logo}</span>
      <div class="team-profile-title-copy"><span>অফিশিয়াল টিম প্রোফাইল</span><h3>${escapeHTML(team.name)}</h3><small><span data-locale-skip>${escapeHTML(team.shortName)}</span> · সিজন ২০২৬</small></div>
      <button class="button button-secondary team-profile-edit" type="button" id="team-profile-edit">প্রোফাইল এডিট <span>✎</span></button>
    </div>
    <div class="team-profile-stats">
      <div><span>স্কোয়াড</span><strong>${digits(roster.length)} <small>/ ${digits(teamCapacity(team))}</small></strong></div>
      <div><span>স্লট বাকি</span><strong>${digits(availableSlots)}</strong></div>
      <div><span>অ্যালবাম</span><strong>${digits(photos.length)} <small>টি ছবি</small></strong></div>
    </div>
    <div class="team-profile-payment"><div><span>টিম রেজিস্ট্রেশন ফি</span><strong>${taka(team.registrationFee ?? TEAM_REGISTRATION_FEE)}</strong></div><div><span>পেমেন্ট স্ট্যাটাস</span>${paymentBadge(team, "team", team.id)}</div></div>
    <div class="team-profile-info">
      <div><span>কোচ</span><strong ${team.coach ? "data-locale-skip" : ""}>${escapeHTML(team.coach || "তথ্য যোগ করা হয়নি")}</strong></div>
      <div><span>হোম গ্রাউন্ড</span><strong ${team.homeGround ? "data-locale-skip" : ""}>${escapeHTML(team.homeGround || "তথ্য যোগ করা হয়নি")}</strong></div>
    </div>
    <section class="team-profile-about"><h4>টিম পরিচিতি</h4><p ${team.description ? "data-locale-skip" : ""}>${escapeHTML(team.description || "এই টিমের পরিচিতি এখনো যোগ করা হয়নি। প্রোফাইল এডিট করে টিম সম্পর্কে লিখুন।")}</p></section>
    <section class="team-profile-squad">
      <div class="team-profile-section-heading"><div><h4>টিম স্কোয়াড</h4><span>${digits(roster.length)} ${roster.length === 1 ? "player" : "players"}</span></div><button class="button button-secondary team-roster-download" type="button" data-download-roster="${escapeHTML(team.id)}">↓ CSV ডাউনলোড</button></div>
      ${roster.length ? `<div class="team-profile-roster">${roster.map((player) => `<button class="team-profile-player" type="button" data-team-player="${escapeHTML(player.id)}">${playerAvatar(player, "team-profile-player-avatar")}<span><strong>${escapeHTML(player.name)}</strong><small>${escapeHTML(player.position)} · #${player.jerseyNumber == null ? "—" : digits(player.jerseyNumber)} · ${escapeHTML(player.jerseySize || "—")}</small></span><span class="team-profile-player-arrow" aria-hidden="true">→</span></button>`).join("")}</div>` : '<div class="roster-empty">এই টিমে এখনো কোনো প্লেয়ার নেই।</div>'}
    </section>
    <section class="team-profile-album">
      <div class="team-profile-section-heading"><div><h4>টিম অ্যালবাম</h4><span>${digits(photos.length)} / 6 photos</span></div><button class="text-button" type="button" data-profile-album="${escapeHTML(team.id)}">${photos.length ? "অ্যালবাম খুলুন" : "＋ ছবি যোগ করুন"} <span>→</span></button></div>
      ${photos.length ? `<div class="team-profile-photos">${photos.slice(0, 4).map((photo) => `<img src="${escapeHTML(photo.src)}" alt="${escapeHTML(photo.name || `${team.name} টিমের ছবি`)}" />`).join("")}</div>` : '<p class="team-profile-empty-album">টিমের ছবি যোগ করে প্রোফাইলকে আরও আকর্ষণীয় করুন।</p>'}
    </section>`;
  const form = $("#team-profile-form");
  form.elements.namedItem("name").value = team.name;
  form.elements.namedItem("shortName").value = team.shortName || "";
  form.elements.namedItem("coach").value = team.coach || "";
  form.elements.namedItem("homeGround").value = team.homeGround || "";
  form.elements.namedItem("description").value = team.description || "";
  form.elements.namedItem("logo").value = "";
  form.classList.add("hidden");
  $("#team-profile-view").classList.remove("hidden");
  setFormError("team-profile-error", "");
  return true;
}

function downloadTeamRosterCSV(teamId) {
  const team = state.teams.find((item) => item.id === teamId);
  if (!team) return showToast("টিমটি পাওয়া যায়নি। আবার প্রোফাইল খুলুন।", true);
  const roster = state.players
    .filter((player) => player.teamId === team.id)
    .sort((a, b) => (a.jerseyNumber ?? 100) - (b.jerseyNumber ?? 100) || a.name.localeCompare(b.name, "en"));
  const rows = [
    ["প্লেয়ারের নাম", "বয়স", "পজিশন", "জার্সি নম্বর", "জার্সি সাইজ", "টিম", "রেজিস্ট্রেশন ফি (BDT)", "পেমেন্ট স্ট্যাটাস"],
    ...roster.map((player) => [
      player.name,
      player.age == null ? "" : digits(player.age),
      player.position || "",
      player.jerseyNumber == null ? "" : digits(player.jerseyNumber),
      player.jerseySize || "",
      team.name,
      digits(player.registrationFee ?? PLAYER_REGISTRATION_FEE),
      player.paymentStatus === "paid" ? "Paid" : "Unpaid",
    ]),
  ];
  const csv = rows.map((row) => row.map((value) => {
    let text = String(value);
    if (/^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const safeName = (team.shortName || team.name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-");
  link.href = url;
  link.download = `${safeName}-squad.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`${team.name}-এর ${digits(roster.length)} জন প্লেয়ারের CSV ডাউনলোড হয়েছে।`);
}

function renderPlayerDetails(playerId) {
  const player = state.players.find((item) => item.id === playerId);
  if (!player) return showToast("প্লেয়ারটি পাওয়া যায়নি।", true);
  const team = teamForPlayer(player);
  const avatar = player.photo
    ? `<img src="${escapeHTML(player.photo)}" alt="${escapeHTML(player.name)}-এর ছবি" />`
    : escapeHTML(initials(player.name));
  const registeredAt = Number.isFinite(Number(player.createdAt)) && Number(player.createdAt) > 10000000000
    ? new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric" }).format(new Date(Number(player.createdAt)))
    : "তথ্য নেই";
  $("#player-details-title").innerHTML = `<span data-locale-skip>${escapeHTML(player.name)}</span> · প্লেয়ার প্রোফাইল`;
  $("#player-details-content").innerHTML = `
    <div class="player-details-header"><span class="player-details-avatar">${avatar}</span><div><span class="player-details-kicker" ${team ? "data-locale-skip" : ""}>${team ? escapeHTML(team.name) : "টিম স্কোয়াড"}</span><h3>${escapeHTML(player.name)}</h3><span class="player-details-position">${escapeHTML(player.position || "পজিশন দেওয়া হয়নি")}</span></div></div>
    <div class="player-details-grid">
      <div><span>বয়স</span><strong>${player.age == null ? "—" : `${digits(player.age)} বছর`}</strong></div>
      <div><span>জার্সি নম্বর</span><strong>${player.jerseyNumber == null ? "—" : `#${digits(player.jerseyNumber)}`}</strong></div>
      <div><span>Category</span><strong>${escapeHTML(playerCategory(player))}</strong></div>
      <div><span>জার্সি সাইজ</span><strong>${escapeHTML(player.jerseySize || "—")}</strong></div>
      <div><span>রেজিস্ট্রেশন</span><strong>${registeredAt}</strong></div>
      <div class="player-details-team"><span>বর্তমান টিম</span><strong ${team ? "data-locale-skip" : ""}>${escapeHTML(team?.name || "এখনো টিমে যুক্ত হয়নি")}</strong></div>
      <div><span>প্লেয়ার রেজিস্ট্রেশন ফি</span><strong>${taka(player.registrationFee ?? PLAYER_REGISTRATION_FEE)}</strong></div>
      <div><span>পেমেন্ট স্ট্যাটাস</span>${paymentBadge(player, "player", player.id)}</div>
    </div>`;
  showModal("player-details-modal-backdrop");
}

function renderAll() {
  renderStats();
  renderRecentPlayers();
  renderSpotlight();
  renderApprovalQueue();
  renderPayments();
  renderNotifications();
  renderTeamMiniCards("#dashboard-teams");
  renderPlayersDirectory();
  renderPlayerCategories();
  renderDraftRoom();
  renderLotteryDraw();
  renderTeamManagement();
  renderPointTable();
  renderMatches();
  renderTournaments();
  renderSettings();
}

window.addEventListener("mathkorta:languagechange", renderMatches);
window.addEventListener("mathkorta:languagechange", renderNotifications);

const viewNames = {
  dashboard: "ড্যাশবোর্ড",
  players: "প্লেয়ার",
  approvals: "রেজিস্ট্রেশন অনুমোদন",
  payments: "ফি ও পেমেন্ট",
  "player-categories": "Player Category",
  draft: "প্লেয়ার ড্রাফট",
  "lottery-draw": "Lottery Draw",
  teams: "টিম ম্যানেজমেন্ট",
  "point-table": "পয়েন্ট টেবিল",
  matches: "ম্যাচ ম্যানেজমেন্ট",
  "league-setup": "লিগ ও টুর্নামেন্ট সেটআপ",
};

function setSidebarOpen(isOpen) {
  $("#sidebar").classList.toggle("open", isOpen);
  document.body.classList.toggle("sidebar-open", isOpen);
  $("#menu-toggle").setAttribute("aria-expanded", String(isOpen));
}

function navigate(viewName) {
  if (!viewNames[viewName]) return;
  $$(".view").forEach((view) => view.classList.toggle("active", view.id === `view-${viewName}`));
  $$(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.view === viewName));
  $("#breadcrumb-current").textContent = viewNames[viewName];
  setSidebarOpen(false);
  closeNotificationPanel();
  if (viewName === "draft") renderDraftRoom();
  if (viewName === "player-categories") renderPlayerCategories();
  if (viewName === "lottery-draw") renderLotteryDraw();
}

function closeNotificationPanel() {
  $("#notification-panel").classList.add("hidden");
  $("#notification-toggle").setAttribute("aria-expanded", "false");
}

function showModal(id) {
  const modal = $(`#${id}`);
  modal.classList.remove("hidden");
  const firstInput = $("input:not([type='hidden']):not(:disabled)", modal);
  const focusTarget = firstInput?.offsetParent ? firstInput : $(".close-modal", modal);
  focusTarget?.focus();
}

function closeModal(backdrop) {
  backdrop.classList.add("hidden");
}

function showToast(message, isError = false) {
  const toast = $("#toast");
  const userNames = [...new Set([
    ...state.players.map((player) => player.name),
    ...state.teams.map((team) => team.name),
  ])].filter((name) => name && message.includes(name)).sort((a, b) => b.length - a.length);
  const content = [];
  let remainder = message;
  while (remainder) {
    const next = userNames
      .map((name) => ({ name, index: remainder.indexOf(name) }))
      .filter((match) => match.index >= 0)
      .sort((a, b) => a.index - b.index || b.name.length - a.name.length)[0];
    if (!next) {
      content.push(document.createTextNode(remainder));
      break;
    }
    if (next.index) content.push(document.createTextNode(remainder.slice(0, next.index)));
    const name = document.createElement("span");
    name.dataset.localeSkip = "";
    name.textContent = next.name;
    content.push(name);
    remainder = remainder.slice(next.index + next.name.length);
  }
  toast.replaceChildren(...content);
  toast.style.color = isError ? "#a9433b" : "#277148";
  toast.style.background = isError ? "#fff3f1" : "#f1f9f3";
  toast.style.borderColor = isError ? "#f1d8d4" : "#d5e9db";
  toast.classList.remove("hidden");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.add("hidden"), 3200);
}

function setFormError(id, message) {
  const error = $(`#${id}`);
  error.textContent = message;
  error.classList.toggle("hidden", !message);
}

function downloadPlayersExcel() {
  if (!state.players.length) {
    showToast("ডাউনলোড করার মতো কোনো প্লেয়ার নেই।", true);
    return;
  }
  const headers = ["প্লেয়ারের নাম", "বয়স", "পজিশন", "ক্যাটাগরি", "জার্সি নম্বর", "জার্সি সাইজ", "টিম", "ড্রাফট স্ট্যাটাস", "রেজিস্ট্রেশন ফি (BDT)", "পেমেন্ট স্ট্যাটাস"];
  const rows = [...state.players]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((player) => [
      player.name,
      digits(player.age),
      player.position,
      playerCategory(player),
      player.jerseyNumber == null ? "" : digits(player.jerseyNumber),
      player.jerseySize || "",
      teamForPlayer(player)?.name || "",
      player.approvalStatus === "pending" ? "অনুমোদনের অপেক্ষায়"
        : player.teamId ? "দলে যুক্ত" : "ড্রাফটে আছে",
      digits(player.registrationFee ?? PLAYER_REGISTRATION_FEE),
      player.paymentStatus === "paid" ? "Paid" : "Unpaid",
    ]);
  const rowXML = (values, style = "") => `<Row>${values.map((value) =>
    `<Cell${style ? ` ss:StyleID="${style}"` : ""}><Data ss:Type="String">${escapeXML(value)}</Data></Cell>`
  ).join("")}</Row>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <DocumentProperties xmlns="urn:schemas-microsoft-com:office:office"><Title>প্লেয়ার তালিকা</Title><Subject>ফুটবল ম্যানেজমেন্ট প্লেয়ার তালিকা</Subject></DocumentProperties>
  <Styles><Style ss:ID="Header"><Font ss:Bold="1"/><Interior ss:Color="#EAF6EF" ss:Pattern="Solid"/></Style></Styles>
  <Worksheet ss:Name="প্লেয়ার"><Table>${rowXML(headers, "Header")}${rows.map((row) => rowXML(row)).join("")}</Table>
    <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane><ActivePane>2</ActivePane></WorksheetOptions>
  </Worksheet>
</Workbook>`;
  const blob = new Blob(["\uFEFF", workbook], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `football-players-${new Date().toISOString().slice(0, 10)}.xls`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`${digits(state.players.length)} জন প্লেয়ারের তথ্য Excel ফাইলে ডাউনলোড হয়েছে।`);
}

document.addEventListener("click", (event) => {
  const deleteNotice = event.target.closest("[data-delete-notice]");
  if (deleteNotice) {
    const noticeIndex = state.adminNotices.findIndex((notice) => notice.id === deleteNotice.dataset.deleteNotice);
    if (noticeIndex < 0) return;
    const [removedNotice] = state.adminNotices.splice(noticeIndex, 1);
    if (!saveState()) {
      state.adminNotices.splice(noticeIndex, 0, removedNotice);
      return;
    }
    renderNotifications();
    showToast("অ্যাডমিন নোট মুছে ফেলা হয়েছে।");
    return;
  }
  const nav = event.target.closest("[data-view], [data-navigate]");
  if (nav) {
    navigate(nav.dataset.view || nav.dataset.navigate);
    return;
  }
  const savePlayerCategoryButton = event.target.closest("[data-save-player-category]");
  if (savePlayerCategoryButton) {
    const player = state.players.find((item) => item.id === savePlayerCategoryButton.dataset.savePlayerCategory);
    if (!player || player.paymentStatus !== "paid") {
      renderPlayerCategories();
      return showToast("Only paid players can be assigned a lottery category.", true);
    }
    const category = savePlayerCategoryButton.closest("tr").querySelector("[data-player-category-select]").value;
    if (!PLAYER_CATEGORIES.includes(category)) {
      return showToast("Select a category from A to Z.", true);
    }
    const previousCategory = player.category;
    player.category = category;
    if (!saveState()) {
      player.category = previousCategory;
      renderAll();
      return;
    }
    renderAll();
    showToast(`${player.name} was assigned to category ${category}.`);
    return;
  }
  const deletePlayerButton = event.target.closest("[data-delete-player]");
  if (deletePlayerButton) {
    const player = state.players.find((item) => item.id === deletePlayerButton.dataset.deletePlayer);
    if (!player) return;
    const team = teamForPlayer(player);
    const teamNotice = team ? ` This also removes the player from ${team.name}.` : "";
    if (!window.confirm(`Permanently delete ${player.name}'s registration?${teamNotice} This cannot be undone.`)) return;
    const playerIndex = state.players.indexOf(player);
    state.players.splice(playerIndex, 1);
    if (!saveState({ deleteRegistrationId: player.id })) {
      state.players.splice(playerIndex, 0, player);
      renderAll();
      return;
    }
    if (selectedPlayerId === player.id) selectedPlayerId = null;
    renderAll();
    showToast(`${player.name}'s registration has been deleted.`);
    return;
  }
  const approveButton = event.target.closest("[data-approve-player]");
  if (approveButton) {
    const player = state.players.find((item) => item.id === approveButton.dataset.approvePlayer && item.approvalStatus === "pending");
    if (!player) return;
    player.approvalStatus = "approved";
    if (!saveState()) {
      player.approvalStatus = "pending";
      renderAll();
      return;
    }
    window.MathKortaFirebase.markRegistrationProcessed(player.id);
    renderAll();
    showToast(`${player.name}-এর রেজিস্ট্রেশন অনুমোদিত হয়েছে।`);
    return;
  }
  const paymentButton = event.target.closest("[data-payment-type][data-payment-id]");
  if (paymentButton) {
    const collection = paymentButton.dataset.paymentType === "team" ? state.teams : state.players;
    const record = collection.find((item) => item.id === paymentButton.dataset.paymentId);
    if (!record) return showToast("রেকর্ডটি পাওয়া যায়নি।", true);
    const previousStatus = record.paymentStatus;
    record.paymentStatus = previousStatus === "paid" ? "unpaid" : "paid";
    if (!saveState()) {
      record.paymentStatus = previousStatus;
      renderAll();
      if (activeProfileTeamId) renderTeamProfile(activeProfileTeamId);
      return;
    }
    renderAll();
    if (activeProfileTeamId) renderTeamProfile(activeProfileTeamId);
    if (!$("#player-details-modal-backdrop").classList.contains("hidden")) {
      renderPlayerDetails(record.id);
    }
    showToast(`${paymentButton.dataset.paymentType === "team" ? "টিম" : "প্লেয়ার"} পেমেন্ট ${record.paymentStatus === "paid" ? "Paid" : "Unpaid"} হিসেবে সেভ হয়েছে।`);
    return;
  }
  const profileButton = event.target.closest("[data-open-profile]");
  if (profileButton) {
    if (renderTeamProfile(profileButton.dataset.openProfile)) showModal("team-profile-modal-backdrop");
    return;
  }
  if (event.target.closest("#team-profile-edit")) {
    $("#team-profile-view").classList.add("hidden");
    $("#team-profile-form").classList.remove("hidden");
    $('input[name="name"]', $("#team-profile-form")).focus();
    return;
  }
  if (event.target.closest("#team-profile-cancel")) {
    if (activeProfileTeamId) renderTeamProfile(activeProfileTeamId);
    return;
  }
  const profileAlbumButton = event.target.closest("[data-profile-album]");
  if (profileAlbumButton) {
    const team = state.teams.find((item) => item.id === profileAlbumButton.dataset.profileAlbum);
    if (!team) return;
    closeModal($("#team-profile-modal-backdrop"));
    activeAlbumTeamId = team.id;
    renderAlbum(team);
    showModal("album-modal-backdrop");
    return;
  }
  const rosterDownloadButton = event.target.closest("[data-download-roster]");
  if (rosterDownloadButton) {
    downloadTeamRosterCSV(rosterDownloadButton.dataset.downloadRoster);
    return;
  }
  const profilePlayerButton = event.target.closest("[data-team-player]");
  if (profilePlayerButton) {
    renderPlayerDetails(profilePlayerButton.dataset.teamPlayer);
    return;
  }
  const action = event.target.closest("[data-action]");
  if (action?.dataset.action === "register") showModal("player-modal-backdrop");
  if (action?.dataset.action === "create-team") showModal("team-modal-backdrop");
  if (action?.dataset.action === "create-match") {
    openMatchForm();
    return;
  }
  if (action?.dataset.action === "create-tournament") {
    openTournamentForm();
    return;
  }
  const tournamentResultButton = event.target.closest("[data-tournament-match]");
  if (tournamentResultButton) {
    const tournament = state.tournaments.find((item) => item.id === tournamentResultButton.dataset.tournamentId);
    const fixture = tournament?.rounds[Number(tournamentResultButton.dataset.tournamentRound)]?.matches[Number(tournamentResultButton.dataset.tournamentMatch)];
    if (tournament && fixture) openTournamentMatch(tournament, fixture);
    return;
  }
  const deleteTournamentButton = event.target.closest("[data-delete-tournament]");
  if (deleteTournamentButton) {
    const tournament = state.tournaments.find((item) => item.id === deleteTournamentButton.dataset.deleteTournament);
    if (!tournament || !window.confirm(`“${tournament.name}” টুর্নামেন্টটি মুছে ফেলবেন?`)) return;
    state.tournaments = state.tournaments.filter((item) => item.id !== tournament.id);
    if (!saveState()) {
      state.tournaments.push(tournament);
      renderTournaments();
      return;
    }
    renderAll();
    showToast("টুর্নামেন্ট মুছে ফেলা হয়েছে।");
    return;
  }
  const editMatchButton = event.target.closest("[data-edit-match]");
  if (editMatchButton) {
    const match = state.matches.find((item) => item.id === editMatchButton.dataset.editMatch);
    if (match) openMatchForm(match);
    return;
  }
  const deleteMatchButton = event.target.closest("[data-delete-match]");
  if (deleteMatchButton) {
    const match = state.matches.find((item) => item.id === deleteMatchButton.dataset.deleteMatch);
    if (!match) return;
    if (!window.confirm("এই ম্যাচটি মুছে ফেলবেন? এই কাজটি ফিরিয়ে নেওয়া যাবে না।")) return;
    state.matches = state.matches.filter((item) => item.id !== match.id);
    if (!saveState()) {
      state.matches.push(match);
      renderMatches();
      return;
    }
    window.dispatchEvent(new Event("mathkorta:matcheschanged"));
    renderAll();
    showToast("ম্যাচটি মুছে ফেলা হয়েছে।");
    return;
  }
  if (event.target.closest(".close-modal")) {
    const backdrop = event.target.closest(".modal-backdrop");
    if (backdrop) closeModal(backdrop);
  }
  if (event.target.classList.contains("modal-backdrop")) {
    closeModal(event.target);
  }
  const playerRow = event.target.closest(".draft-player-row");
  if (playerRow) {
    selectedPlayerId = playerRow.dataset.playerId;
    renderDraftRoom();
  }
  const editTeamButton = event.target.closest("[data-edit-team]");
  if (editTeamButton) {
    const team = state.teams.find((item) => item.id === editTeamButton.dataset.editTeam);
    if (team) {
      const newName = window.prompt("টিমের নতুন নাম লিখুন:", team.name);
      if (newName === null) return;
      const cleanName = newName.trim();
      if (!cleanName) return showToast("টিমের নাম খালি রাখা যাবে না।", true);
      if (state.teams.some((item) => item.id !== team.id && item.name.toLocaleLowerCase() === cleanName.toLocaleLowerCase())) {
        return showToast("এই নামে একটি টিম আগে থেকেই আছে।", true);
      }
      team.name = cleanName;
      saveState({ teamProfileTeamId: team.id });
      renderAll();
      showToast("টিমের নাম আপডেট হয়েছে।");
    }
  }
  const deleteTeamButton = event.target.closest("[data-delete-team]");
  if (deleteTeamButton) {
    const team = state.teams.find((item) => item.id === deleteTeamButton.dataset.deleteTeam);
    if (!team) return;
    const rosterSize = state.players.filter((player) => player.teamId === team.id).length;
    const playerNotice = rosterSize
      ? ` ${digits(rosterSize)} জন প্লেয়ার ড্রাফটে ফিরে যাবে।`
      : "";
    if (!window.confirm(`“${team.name}” টিমটি ডিলিট করবেন?${playerNotice} এই কাজটি ফিরিয়ে নেওয়া যাবে না।`)) return;
    state.players.forEach((player) => {
      if (player.teamId === team.id) player.teamId = null;
    });
    state.teams = state.teams.filter((item) => item.id !== team.id);
    saveState();
    renderAll();
    showToast(`${team.name} টিম ডিলিট হয়েছে${rosterSize ? ` এবং ${digits(rosterSize)} জন প্লেয়ার ড্রাফটে ফিরেছে` : ""}।`);
  }
  const albumButton = event.target.closest("[data-open-album]");
  if (albumButton) {
    const team = state.teams.find((item) => item.id === albumButton.dataset.openAlbum);
    if (!team) return;
    activeAlbumTeamId = team.id;
    renderAlbum(team);
    showModal("album-modal-backdrop");
  }
  const photoDeleteButton = event.target.closest("[data-delete-photo]");
  if (photoDeleteButton) {
    const team = state.teams.find((item) => item.id === activeAlbumTeamId);
    if (!team) return;
    const previousPhotos = team.photos || [];
    team.photos = (team.photos || []).filter((photo) => photo.id !== photoDeleteButton.dataset.deletePhoto);
    if (!saveState()) {
      team.photos = previousPhotos;
      renderAlbum(team);
      return;
    }
    renderAlbum(team);
    renderTeamManagement();
    showToast("অ্যালবাম থেকে ছবিটি সরানো হয়েছে।");
  }
});

$("#match-form").elements.status.addEventListener("change", updateMatchScoreFields);
$("#match-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const values = new FormData(form);
  const homeTeam = state.teams.find((team) => team.id === values.get("homeTeamId"));
  const awayTeam = state.teams.find((team) => team.id === values.get("awayTeamId"));
  if (!homeTeam || !awayTeam) return setFormError("match-form-error", "দুটি টিমই তালিকা থেকে বেছে নিন।");
  if (homeTeam.id === awayTeam.id) return setFormError("match-form-error", "হোম ও অ্যাওয়ে টিম আলাদা হতে হবে।");
  const status = String(values.get("status"));
  if (!["scheduled", "live", "completed"].includes(status)) {
    return setFormError("match-form-error", "ম্যাচের সঠিক অবস্থা বেছে নিন।");
  }
  const homeGoals = Number(values.get("homeGoals"));
  const awayGoals = Number(values.get("awayGoals"));
  const durationMinutes = Number(values.get("durationMinutes"));
  const elapsedMinutes = Number(values.get("elapsedMinutes"));
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 300) {
    return setFormError("match-form-error", "ম্যাচের মোট সময় ১ থেকে ৩০০ মিনিটের মধ্যে পূর্ণ সংখ্যা হতে হবে।");
  }
  if (status === "live" && (!Number.isInteger(elapsedMinutes) || elapsedMinutes < 0 || elapsedMinutes > durationMinutes)) {
    return setFormError("match-form-error", "খেলা হওয়া মিনিট ০ থেকে ম্যাচের মোট সময়ের মধ্যে পূর্ণ সংখ্যা হতে হবে।");
  }
  if (status === "completed" && (!Number.isInteger(homeGoals) || !Number.isInteger(awayGoals) || homeGoals < 0 || awayGoals < 0 || homeGoals > 99 || awayGoals > 99)) {
    return setFormError("match-form-error", "Completed ম্যাচের দুই দলের স্কোর ০ থেকে ৯৯-এর মধ্যে পূর্ণ সংখ্যা হতে হবে।");
  }
  const existingMatch = state.matches.find((match) => match.id === activeMatchId);
  const match = {
    id: existingMatch?.id || createMatchId(),
    homeTeamId: homeTeam.id,
    homeTeamName: homeTeam.name,
    awayTeamId: awayTeam.id,
    awayTeamName: awayTeam.name,
    dateTime: String(values.get("dateTime")),
    status,
    durationMinutes,
    elapsedMinutes: status === "live" ? elapsedMinutes : existingMatch?.elapsedMinutes ?? 0,
    homeGoals: status === "completed" ? homeGoals : null,
    awayGoals: status === "completed" ? awayGoals : null,
  };
  if (existingMatch) {
    const matchIndex = state.matches.indexOf(existingMatch);
    state.matches[matchIndex] = match;
    if (!saveState()) {
      state.matches[matchIndex] = existingMatch;
      setFormError("match-form-error", "ম্যাচটি সংরক্ষণ করা যায়নি। ব্রাউজারের স্টোরেজ খালি করে আবার চেষ্টা করুন।");
      return renderMatches();
    }
  } else {
    state.matches.push(match);
    if (!saveState()) {
      state.matches.pop();
      setFormError("match-form-error", "ম্যাচটি সংরক্ষণ করা যায়নি। ব্রাউজারের স্টোরেজ খালি করে আবার চেষ্টা করুন।");
      return renderMatches();
    }
  }
  window.dispatchEvent(new Event("mathkorta:matcheschanged"));
  renderAll();
  closeModal($("#match-modal-backdrop"));
  showToast(existingMatch ? "ম্যাচের তথ্য আপডেট হয়েছে।" : "নতুন ম্যাচ ফিক্সচার তৈরি হয়েছে।");
});

$("#tournament-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const values = new FormData(form);
  const name = String(values.get("name")).trim();
  const selectedIds = new Set(values.getAll("teamIds").map(String));
  const teamIds = state.teams.filter((team) => selectedIds.has(team.id)).map((team) => team.id);
  if (teamIds.length < 2) return setFormError("tournament-form-error", "টুর্নামেন্টের জন্য অন্তত দুটি টিম বেছে নিন।");
  const format = String(values.get("format"));
  if (!["single_elimination", "round_robin"].includes(format)) {
    return setFormError("tournament-form-error", "সঠিক টুর্নামেন্ট ফরম্যাট বেছে নিন।");
  }
  const tournament = {
    id: `tournament-${crypto.randomUUID()}`,
    name,
    format,
    teamIds,
    createdAt: Date.now(),
    rounds: createTournamentRounds(format, teamIds),
  };
  state.tournaments.push(tournament);
  if (!saveState()) {
    state.tournaments.pop();
    return renderTournaments();
  }
  renderAll();
  closeModal($("#tournament-modal-backdrop"));
  showToast(`${name} ${format === "single_elimination" ? "নকআউট ব্র্যাকেট" : "রাউন্ড রবিন ফিক্সচার"} তৈরি হয়েছে।`);
});

$("#tournament-match-form").elements.status.addEventListener("change", updateTournamentScoreFields);
$("#tournament-match-form").elements.homeGoals.addEventListener("input", updateTournamentScoreFields);
$("#tournament-match-form").elements.awayGoals.addEventListener("input", updateTournamentScoreFields);
$("#tournament-match-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity() || !activeTournamentMatch) return;
  const tournament = state.tournaments.find((item) => item.id === activeTournamentMatch.tournamentId);
  const fixture = tournament?.rounds.flatMap((round) => round.matches).find((match) => match.id === activeTournamentMatch.fixtureId);
  if (!tournament || !fixture) {
    setFormError("tournament-match-error", "ম্যাচটি পাওয়া যায়নি। টুর্নামেন্টটি আবার খুলুন।");
    return;
  }
  const status = String(form.elements.status.value);
  const values = new FormData(form);
  const homeRaw = String(values.get("homeGoals")).trim();
  const awayRaw = String(values.get("awayGoals")).trim();
  const homeGoals = homeRaw === "" ? null : Number(homeRaw);
  const awayGoals = awayRaw === "" ? null : Number(awayRaw);
  const selectedWinner = String(values.get("winnerTeamId") || "");
  const validScore = (score) => score === null || (Number.isInteger(score) && score >= 0 && score <= 99);
  if (!validScore(homeGoals) || !validScore(awayGoals) || (status === "completed" && (homeGoals === null || awayGoals === null))) {
    return setFormError("tournament-match-error", "Completed ম্যাচের দুই দলের স্কোর ০ থেকে ৯৯-এর মধ্যে পূর্ণ সংখ্যা হতে হবে।");
  }
  if ((homeGoals === null) !== (awayGoals === null)) {
    return setFormError("tournament-match-error", "স্কোর দিতে হলে দুই দলের গোলই লিখুন।");
  }
  const isKnockoutDraw = tournament.format === "single_elimination"
    && status === "completed"
    && homeGoals === awayGoals;
  if (isKnockoutDraw && ![fixture.homeTeamId, fixture.awayTeamId].includes(selectedWinner)) {
    return setFormError("tournament-match-error", "নকআউট ম্যাচ ড্র হলে টাইব্রেকারে বিজয়ী টিম বেছে নিন।");
  }
  const previousTournament = structuredClone(tournament);
  fixture.status = status;
  fixture.homeGoals = status === "scheduled" ? null : homeGoals;
  fixture.awayGoals = status === "scheduled" ? null : awayGoals;
  fixture.winnerTeamId = status === "completed"
    ? homeGoals === awayGoals ? isKnockoutDraw ? selectedWinner : null : homeGoals > awayGoals ? fixture.homeTeamId : fixture.awayTeamId
    : null;
  if (tournament.format === "single_elimination") recomputeKnockoutRounds(tournament);
  if (!saveState()) {
    state.tournaments[state.tournaments.findIndex((item) => item.id === tournament.id)] = previousTournament;
    renderTournaments();
    return;
  }
  renderAll();
  closeModal($("#tournament-match-modal-backdrop"));
  activeTournamentMatch = null;
  showToast(status === "completed"
    ? fixture.homeGoals === fixture.awayGoals
      ? isKnockoutDraw ? "টাইব্রেকারে বিজয়ী নির্ধারিত হয়েছে; পরের রাউন্ডে এগিয়েছে।" : "ম্যাচ ড্র হয়েছে।"
      : "ম্যাচের ফলাফল সেভ হয়েছে। বিজয়ী পরের রাউন্ডে এগিয়েছে।"
    : "ম্যাচের অবস্থা আপডেট হয়েছে।");
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    $$(".modal-backdrop").forEach((modal) => closeModal(modal));
    setSidebarOpen(false);
    if (!$("#notification-panel").classList.contains("hidden")) {
      closeNotificationPanel();
      $("#notification-toggle").focus();
    }
  }
  if ((event.key === "Enter" || event.key === " ") && event.target.matches(".draft-player-row")) {
    event.preventDefault();
    selectedPlayerId = event.target.dataset.playerId;
    renderDraftRoom();
  }
});

$("#player-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const values = new FormData(form);
  const player = {
    id: `player-${crypto.randomUUID()}`,
    name: String(values.get("name")).trim(),
    age: Number(values.get("age")),
    position: String(values.get("position")),
    category: DEFAULT_PLAYER_CATEGORY,
    jerseyNumber: Number(values.get("jerseyNumber")),
    jerseySize: String(values.get("jerseySize")),
    teamId: null,
    approvalStatus: "approved",
    registrationFee: currentRegistrationFee("player"),
    paymentStatus: "unpaid",
    createdAt: Date.now(),
  };
  if (duplicatePlayerExists(state.players, player)) {
    return setFormError("player-form-error", "এই নাম, বয়স ও জার্সি নম্বরের প্লেয়ার আগে থেকেই রেজিস্টার করা আছে।");
  }
  setFormError("player-form-error", "");
  const submitButton = $('button[type="submit"]', form);
  submitButton.disabled = true;
  try {
    const photoFile = values.get("photo");
    player.photo = photoFile?.size ? await compressImage(photoFile, 512, 0.75) : null;
    state.players.push(player);
    if (!saveState()) {
      state.players.pop();
      return setFormError("player-form-error", "প্লেয়ার ও ছবি সংরক্ষণ করা যায়নি। ছোট ছবি দিয়ে আবার চেষ্টা করুন।");
    }
    selectedPlayerId = player.id;
    renderAll();
    form.reset();
    closeModal($("#player-modal-backdrop"));
    showToast(`${player.name} রেজিস্টার হয়েছে এবং ড্রাফটের জন্য প্রস্তুত।`);
  } catch (error) {
    console.error("প্লেয়ারের ছবি যোগ করা যায়নি:", error);
    setFormError("player-form-error", error instanceof Error ? error.message : "ছবি যোগ করা যায়নি। আবার চেষ্টা করুন।");
  } finally {
    submitButton.disabled = false;
  }
});

$("#team-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const values = new FormData(form);
  const name = String(values.get("name")).trim();
  const requestedShortName = String(values.get("shortName")).trim();
  if (state.teams.some((item) => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    return setFormError("team-form-error", "এই নামে একটি টিম আগে থেকেই আছে।");
  }
  const shortName = (requestedShortName || [...name].slice(0, 3).join("")).toLocaleUpperCase();
  if (state.teams.some((item) => item.shortName.toLocaleLowerCase() === shortName.toLocaleLowerCase())) {
    return setFormError("team-form-error", "এই সংক্ষিপ্ত নামটি অন্য টিম ব্যবহার করছে।");
  }
  setFormError("team-form-error", "");
  const submitButton = $('button[type="submit"]', form);
  submitButton.disabled = true;
  const logoFile = values.get("logo");
  try {
    const logo = logoFile?.size ? await compressImage(logoFile, 384, 0.75) : null;
    const team = {
      id: `team-${crypto.randomUUID()}`,
      name,
      shortName,
      playerCapacity: Number(values.get("playerCapacity")),
      logo,
      registrationFee: currentRegistrationFee("team"),
      paymentStatus: "unpaid",
      coach: String(values.get("coach")).trim(),
      homeGround: String(values.get("homeGround")).trim(),
      description: String(values.get("description")).trim(),
      photos: [],
    };
    state.teams.push(team);
    if (!saveState()) {
      state.teams.pop();
      setFormError("team-form-error", "ছবি ও টিম সংরক্ষণ করা যায়নি। অ্যালবামের ছবি কমিয়ে আবার চেষ্টা করুন।");
      return;
    }
    renderAll();
    form.reset();
    closeModal($("#team-modal-backdrop"));
    showToast(`${name} টিম তৈরি হয়েছে।`);
  } catch (error) {
    console.error("টিমের ছবি যোগ করা যায়নি:", error);
    setFormError("team-form-error", error instanceof Error ? error.message : "ছবি যোগ করা যায়নি। আবার চেষ্টা করুন।");
  } finally {
    submitButton.disabled = false;
  }
});

$("#team-profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const team = state.teams.find((item) => item.id === activeProfileTeamId);
  if (!team) return showToast("টিমটি পাওয়া যায়নি। আবার প্রোফাইল খুলুন।", true);
  const values = new FormData(form);
  const name = String(values.get("name")).trim();
  const requestedShortName = String(values.get("shortName")).trim();
  const shortName = (requestedShortName || [...name].slice(0, 3).join("")).toLocaleUpperCase();
  if (state.teams.some((item) => item.id !== team.id && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    return setFormError("team-profile-error", "এই নামে একটি টিম আগে থেকেই আছে।");
  }
  if (state.teams.some((item) => item.id !== team.id && item.shortName.toLocaleLowerCase() === shortName.toLocaleLowerCase())) {
    return setFormError("team-profile-error", "এই সংক্ষিপ্ত নামটি অন্য টিম ব্যবহার করছে।");
  }
  setFormError("team-profile-error", "");
  const submitButton = $('button[type="submit"]', form);
  submitButton.disabled = true;
  const previous = structuredClone(team);
  try {
    const logoFile = values.get("logo");
    team.name = name;
    team.shortName = shortName;
    team.coach = String(values.get("coach")).trim();
    team.homeGround = String(values.get("homeGround")).trim();
    team.description = String(values.get("description")).trim();
    if (logoFile?.size) team.logo = await compressImage(logoFile, 384, 0.75);
    if (!saveState({ teamProfileTeamId: team.id })) {
      Object.assign(team, previous);
      renderAll();
      renderTeamProfile(team.id);
      return;
    }
    renderAll();
    renderTeamProfile(team.id);
    showToast(`${team.name}-এর প্রোফাইল আপডেট হয়েছে।`);
  } catch (error) {
    Object.assign(team, previous);
    console.error("টিম প্রোফাইল আপডেট করা যায়নি:", error);
    setFormError("team-profile-error", error instanceof Error ? error.message : "প্রোফাইল আপডেট করা যায়নি। আবার চেষ্টা করুন।");
  } finally {
    submitButton.disabled = false;
  }
});

$("#album-photo-input").addEventListener("change", async (event) => {
  const team = state.teams.find((item) => item.id === activeAlbumTeamId);
  if (!team) return;
  const files = [...event.currentTarget.files];
  if (files.length > 6 - (team.photos?.length || 0)) {
    setFormError("album-form-error", `আর ${digits(6 - (team.photos?.length || 0))}টি ছবি যোগ করা যাবে।`);
    event.currentTarget.value = "";
    return;
  }
  setFormError("album-form-error", "");
  event.currentTarget.disabled = true;
  try {
    const photos = await Promise.all(files.map(async (file) => ({
      id: `photo-${crypto.randomUUID()}`,
      name: file.name,
      src: await compressImage(file, 720, 0.68),
    })));
    const previousPhotos = team.photos || [];
    team.photos = [...previousPhotos, ...photos];
    if (!saveState()) {
      team.photos = previousPhotos;
      renderAlbum(team);
      setFormError("album-form-error", "ছবিগুলো সংরক্ষণ করা যায়নি। কম ছবি দিয়ে আবার চেষ্টা করুন।");
      return;
    }
    renderAlbum(team);
    renderTeamManagement();
    showToast("টিমের অ্যালবামে ছবি যোগ হয়েছে।");
  } catch (error) {
    console.error("অ্যালবামে ছবি যোগ করা যায়নি:", error);
    setFormError("album-form-error", error instanceof Error ? error.message : "ছবি যোগ করা যায়নি। আবার চেষ্টা করুন।");
    event.currentTarget.disabled = false;
  }
});

$("#draft-submit").addEventListener("click", () => {
  const player = state.players.find((item) => item.id === selectedPlayerId
    && (!item.approvalStatus || item.approvalStatus === "approved") && !item.teamId);
  const team = state.teams.find((item) => item.id === $("#draft-team-select").value);
  if (!player) return showToast("ড্রাফটের জন্য একজন প্লেয়ার বাছাই করুন।", true);
  if (!team) return showToast("ড্রাফট করার আগে একটি টিম তৈরি করুন।", true);
  if (teamRosterSize(team) >= teamCapacity(team)) {
    renderDraftRoom();
    return showToast(`${team.name}-এর প্লেয়ার নেওয়ার সীমা পূর্ণ।`, true);
  }
  player.teamId = team.id;
  selectedPlayerId = null;
  saveState();
  renderAll();
  showToast(`${player.name} ${team.name}-এ যুক্ত হয়েছে।`);
});

$("#lottery-category-select").addEventListener("change", (event) => {
  selectedLotteryCategory = event.currentTarget.value;
  selectedLotteryPlayerId = null;
  renderLotteryDraw();
});

$("#lottery-spin").addEventListener("click", spinLotteryPlayer);

$("#lottery-assign").addEventListener("click", () => {
  const player = lotteryPlayers().find((item) =>
    item.id === selectedLotteryPlayerId
    && playerCategory(item) === selectedLotteryCategory
  );
  const team = state.teams.find((item) => item.id === $("#lottery-team-select").value);
  if (!player) return showToast("Spin to select an eligible player first.", true);
  if (!team) return showToast("Select a team for this player.", true);
  if (teamRosterSize(team) >= teamCapacity(team)) {
    renderLotteryDraw();
    return showToast(`${team.name} has no roster spaces left. Select another team.`, true);
  }

  const previousTeamId = player.teamId;
  player.teamId = team.id;
  if (!saveState()) {
    player.teamId = previousTeamId;
    renderAll();
    return;
  }
  selectedLotteryPlayerId = null;
  renderAll();
  showToast(`${player.name} was assigned to ${team.name}. Spin again for the next player.`);
});

$("#player-search").addEventListener("input", renderPlayersDirectory);
$("#player-filter").addEventListener("change", renderPlayersDirectory);
$("#export-players").addEventListener("click", downloadPlayersExcel);
$("#draft-team-select").addEventListener("change", renderDraftRoom);
$("#player-fee-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const fee = Number(new FormData(form).get("fee"));
  if (!Number.isInteger(fee) || fee < 0 || fee > 1000000) {
    return showToast("ফি ০ থেকে ১০,০০,০০০ টাকার মধ্যে পূর্ণ সংখ্যা হতে হবে।", true);
  }
  const previousFee = state.settings.playerRegistrationFee;
  state.settings.playerRegistrationFee = fee;
  if (!saveState()) {
    state.settings.playerRegistrationFee = previousFee;
    renderAll();
    return;
  }
  renderAll();
  showToast(`নতুন প্লেয়ার রেজিস্ট্রেশন ফি ${taka(fee)} নির্ধারণ হয়েছে। আগের রেকর্ড অপরিবর্তিত।`);
});
$("#team-fee-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const fee = Number(new FormData(form).get("fee"));
  if (!Number.isInteger(fee) || fee < 0 || fee > 1000000) {
    return showToast("ফি ০ থেকে ১০,০০,০০০ টাকার মধ্যে পূর্ণ সংখ্যা হতে হবে।", true);
  }
  const previousFee = state.settings.teamRegistrationFee;
  state.settings.teamRegistrationFee = fee;
  if (!saveState()) {
    state.settings.teamRegistrationFee = previousFee;
    renderAll();
    return;
  }
  renderAll();
  showToast(`নতুন টিম রেজিস্ট্রেশন ফি ${taka(fee)} নির্ধারণ হয়েছে। আগের রেকর্ড অপরিবর্তিত।`);
});

$("#league-settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const values = new FormData(form);
  const previousSettings = {
    leagueName: state.settings.leagueName,
    seasonName: state.settings.seasonName,
    leagueLogo: state.settings.leagueLogo,
  };
  const logoFile = values.get("leagueLogo");
  const submitButton = $('button[type="submit"]', form);
  submitButton.disabled = true;
  try {
    state.settings.leagueName = String(values.get("leagueName")).trim();
    state.settings.seasonName = String(values.get("seasonName")).trim();
    if (logoFile?.size) state.settings.leagueLogo = await compressImage(logoFile, 384, 0.8);
    else if (form.dataset.removeLogo === "true") state.settings.leagueLogo = "";
    if (!state.settings.leagueName || !state.settings.seasonName) {
      Object.assign(state.settings, previousSettings);
      return showToast("লিগ ও সিজনের নাম লিখুন।", true);
    }
    if (!saveState()) {
      Object.assign(state.settings, previousSettings);
      renderAll();
      return;
    }
    form.elements.leagueLogo.value = "";
    form.dataset.removeLogo = "false";
    if (leagueLogoPreviewUrl) URL.revokeObjectURL(leagueLogoPreviewUrl);
    leagueLogoPreviewUrl = "";
    renderAll();
    showToast("লিগ ও সিজনের সেটিংস সেভ হয়েছে।");
  } catch (error) {
    Object.assign(state.settings, previousSettings);
    if (leagueLogoPreviewUrl) URL.revokeObjectURL(leagueLogoPreviewUrl);
    leagueLogoPreviewUrl = "";
    form.elements.leagueLogo.value = "";
    form.dataset.removeLogo = "false";
    renderAll();
    console.error("লিগের লোগো সংরক্ষণ করা যায়নি:", error);
    showToast(error instanceof Error ? error.message : "লিগের লোগো সংরক্ষণ করা যায়নি।", true);
  } finally {
    submitButton.disabled = false;
  }
});

$("#league-settings-form").elements.leagueLogo.addEventListener("change", (event) => {
  const [file] = event.currentTarget.files;
  const form = $("#league-settings-form");
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    event.currentTarget.value = "";
    return showToast("শুধু ছবি আপলোড করা যাবে।", true);
  }
  if (file.size > 12 * 1024 * 1024) {
    event.currentTarget.value = "";
    return showToast("ছবির সাইজ ১২ MB-এর কম হতে হবে।", true);
  }
  form.dataset.removeLogo = "false";
  if (leagueLogoPreviewUrl) URL.revokeObjectURL(leagueLogoPreviewUrl);
  leagueLogoPreviewUrl = URL.createObjectURL(file);
  $("#league-logo-preview").src = leagueLogoPreviewUrl;
  $("#league-logo-preview").hidden = false;
  $("[data-settings-logo-fallback]").hidden = true;
  renderLeagueLogo(leagueLogoPreviewUrl);
  $("#remove-league-logo").disabled = false;
});

$("#remove-league-logo").addEventListener("click", () => {
  const form = $("#league-settings-form");
  form.elements.leagueLogo.value = "";
  form.dataset.removeLogo = "true";
  if (leagueLogoPreviewUrl) URL.revokeObjectURL(leagueLogoPreviewUrl);
  leagueLogoPreviewUrl = "";
  $("#league-logo-preview").removeAttribute("src");
  $("#league-logo-preview").hidden = true;
  $("[data-settings-logo-fallback]").hidden = false;
  renderLeagueLogo("");
  $("#remove-league-logo").disabled = true;
});

$("#tournament-settings-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const format = String(new FormData(event.currentTarget).get("defaultTournamentFormat"));
  if (!["single_elimination", "round_robin"].includes(format)) {
    return showToast("সঠিক ডিফল্ট টুর্নামেন্ট ফরম্যাট বেছে নিন।", true);
  }
  const previousFormat = state.settings.defaultTournamentFormat;
  state.settings.defaultTournamentFormat = format;
  if (!saveState()) {
    state.settings.defaultTournamentFormat = previousFormat;
    renderAll();
    return;
  }
  renderAll();
  showToast("নতুন টুর্নামেন্টের ডিফল্ট ফরম্যাট সেভ হয়েছে।");
});

$("#menu-toggle").addEventListener("click", () => setSidebarOpen(!$("#sidebar").classList.contains("open")));
$("#sidebar-backdrop").addEventListener("click", () => setSidebarOpen(false));
$("#notification-toggle").addEventListener("click", () => {
  const isOpen = !$("#notification-panel").classList.contains("hidden");
  $("#notification-panel").classList.toggle("hidden", isOpen);
  $("#notification-toggle").setAttribute("aria-expanded", String(!isOpen));
});
$("#admin-notification-message").addEventListener("input", (event) => {
  $("#notification-character-count").textContent = digits(event.currentTarget.value.length);
});
$("#admin-notification-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const message = String(new FormData(form).get("message") || "").trim();
  if (!message) {
    showToast("নোট লিখে পোস্ট করুন।", true);
    $("#admin-notification-message").focus();
    return;
  }
  if (message.length > 240) {
    showToast("নোটটি ২৪০ অক্ষরের মধ্যে লিখুন।", true);
    return;
  }
  state.adminNotices.push({
    id: `notice-${createMatchId()}`,
    message,
    createdAt: Date.now(),
  });
  if (!saveState()) {
    state.adminNotices.pop();
    return;
  }
  form.reset();
  $("#notification-character-count").textContent = digits(0);
  renderNotifications();
  showToast("অ্যাডমিন নোট পোস্ট হয়েছে।");
});
document.addEventListener("click", (event) => {
  if (!$("#notification-control").contains(event.target)) closeNotificationPanel();
});

window.addEventListener("storage", (event) => {
  if (event.key !== STORAGE_KEY) return;
  state = loadState();
  renderAll();
});

window.addEventListener("mathkorta:firebase-sync-error", () => {
  showToast("Firebase-এ সেভ বা সিঙ্ক হয়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।", true);
});

window.MathKortaApp = {
  getState: () => state,
  getPointTableRows,
  addPendingRegistration(player) {
    if (!player || state.players.some((item) => item.id === player.id)) return;
    state.players.push(player);
    saveState();
    renderAll();
  },
};

renderAll();
window.setInterval(updateMatchCountdowns, 60_000);
