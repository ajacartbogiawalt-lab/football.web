(function () {
  const STORAGE_KEY = "mathkorta-football-manager-v1";
  const PLAYER_REGISTRATION_FEE = 100;
  const TEAM_REGISTRATION_FEE = 100;
  const DEFAULT_PLAYER_CATEGORY = "Unassigned";

  const initialState = {
    settings: {
      playerRegistrationFee: PLAYER_REGISTRATION_FEE,
      teamRegistrationFee: TEAM_REGISTRATION_FEE,
      leagueName: "Football",
      leagueLogo: "",
      seasonName: "2026 · Season 1",
      defaultTournamentFormat: "single_elimination",
    },
    teams: [
      { id: "team-1", name: "Dhaka Falcons", shortName: "DHK", playerCapacity: 18 },
      { id: "team-2", name: "Chattogram Kings", shortName: "CTG", playerCapacity: 18 },
      { id: "team-3", name: "Rajshahi Royals", shortName: "RJS", playerCapacity: 18 },
      { id: "team-4", name: "Sylhet Strikers", shortName: "SYL", playerCapacity: 18 },
    ],
    matches: [],
    tournaments: [],
    adminNotices: [],
    players: [
      { id: "player-1", name: "Shakib Rahman", age: 24, position: "Midfielder", category: DEFAULT_PLAYER_CATEGORY, jerseyNumber: 10, jerseySize: "M", teamId: null, createdAt: 4 },
      { id: "player-2", name: "Tanvir Ahmed", age: 22, position: "Forward", category: DEFAULT_PLAYER_CATEGORY, jerseyNumber: 9, jerseySize: "L", teamId: null, createdAt: 3 },
      { id: "player-3", name: "Rakib Hasan", age: 26, position: "Defender", category: DEFAULT_PLAYER_CATEGORY, jerseyNumber: 4, jerseySize: "L", teamId: "team-1", createdAt: 2 },
      { id: "player-4", name: "Imran Hossain", age: 21, position: "Goalkeeper", category: DEFAULT_PLAYER_CATEGORY, jerseyNumber: 1, jerseySize: "XL", teamId: null, createdAt: 1 },
      { id: "player-5", name: "Nabil Khan", age: 23, position: "Midfielder", category: DEFAULT_PLAYER_CATEGORY, jerseyNumber: 8, jerseySize: "M", teamId: "team-2", createdAt: 0 },
    ],
  };

  const normalizePlayerName = (value) =>
    String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();

  function migratePaymentFields(data) {
    if (!data || typeof data !== "object") {
      return structuredClone(initialState);
    }

    data.settings = data.settings && typeof data.settings === "object" ? data.settings : {};
    if (!Array.isArray(data.matches)) data.matches = [];
    if (!Array.isArray(data.tournaments)) data.tournaments = [];
    if (!Array.isArray(data.adminNotices)) data.adminNotices = [];
    data.adminNotices = data.adminNotices
      .filter((notice) =>
        notice
        && typeof notice === "object"
        && typeof notice.id === "string"
        && typeof notice.message === "string"
        && notice.message.trim()
        && Number.isFinite(notice.createdAt)
        && Number.isFinite(new Date(notice.createdAt).getTime())
      )
      .map((notice) => ({ ...notice, message: notice.message.trim().slice(0, 240) }));
    if (!Array.isArray(data.players)) data.players = [];
    if (!Array.isArray(data.teams)) data.teams = structuredClone(initialState.teams);

    if (typeof data.settings.leagueName !== "string" || !data.settings.leagueName.trim()) {
      data.settings.leagueName = "Football";
    }
    if (data.settings.leagueName === "মাঠকর্তা") data.settings.leagueName = "Football";
    if (typeof data.settings.leagueLogo !== "string") data.settings.leagueLogo = "";
    if (data.settings.seasonName === "২০২৬ · সিজন ১") {
      data.settings.seasonName = "2026 · Season 1";
    }
    if (typeof data.settings.seasonName !== "string" || !data.settings.seasonName.trim()) {
      data.settings.seasonName = "2026 · Season 1";
    }
    const legacyTeams = new Map([
      ["team-1", ["ঢাকা ফ্যালকনস", "Dhaka Falcons"]],
      ["team-2", ["চট্টগ্রাম কিংস", "Chattogram Kings"]],
      ["team-3", ["রাজশাহী রয়্যালস", "Rajshahi Royals"]],
      ["team-4", ["সিলেট স্ট্রাইকার্স", "Sylhet Strikers"]],
    ]);
    data.teams.forEach((team) => {
      const legacy = team && legacyTeams.get(team.id);
      if (legacy && team.name === legacy[0]) team.name = legacy[1];
    });
    const legacyPlayers = new Map([
      ["player-1", ["সাকিব রহমান", "Shakib Rahman"]],
      ["player-2", ["তানভীর আহমেদ", "Tanvir Ahmed"]],
      ["player-3", ["রাকিব হাসান", "Rakib Hasan"]],
      ["player-4", ["ইমরান হোসেন", "Imran Hossain"]],
      ["player-5", ["নাবিল খান", "Nabil Khan"]],
    ]);
    data.players.forEach((player) => {
      const legacy = player && legacyPlayers.get(player.id);
      if (!legacy) return;
      if (player.name === legacy[0]) player.name = legacy[1];
    });
    if (!["single_elimination", "round_robin"].includes(data.settings.defaultTournamentFormat)) {
      data.settings.defaultTournamentFormat = "single_elimination";
    }
    if (!Number.isInteger(data.settings.playerRegistrationFee) || data.settings.playerRegistrationFee < 0) {
      data.settings.playerRegistrationFee = PLAYER_REGISTRATION_FEE;
    }
    if (!Number.isInteger(data.settings.teamRegistrationFee) || data.settings.teamRegistrationFee < 0) {
      data.settings.teamRegistrationFee = TEAM_REGISTRATION_FEE;
    }

    const positionTranslations = new Map([
      ["গোলকিপার", "Goalkeeper"],
      ["ডিফেন্ডার", "Defender"],
      ["মিডফিল্ডার", "Midfielder"],
      ["ফরোয়ার্ড", "Forward"],
    ]);
    data.players.forEach((player) => {
      if (!player || typeof player !== "object") return;
      const savedCategory = typeof player.category === "string" ? player.category.trim() : "";
      player.category = /^[A-Z]$/.test(savedCategory) ? savedCategory : DEFAULT_PLAYER_CATEGORY;
      if (!Number.isFinite(player.registrationFee)) player.registrationFee = PLAYER_REGISTRATION_FEE;
      if (player.paymentStatus !== "paid" && player.paymentStatus !== "unpaid") player.paymentStatus = "unpaid";
      const translatedPosition = positionTranslations.get(player.position);
      if (translatedPosition) player.position = translatedPosition;
    });

    data.teams.forEach((team) => {
      if (!team || typeof team !== "object") return;
      if (!Number.isFinite(team.registrationFee)) team.registrationFee = TEAM_REGISTRATION_FEE;
      if (team.paymentStatus !== "paid" && team.paymentStatus !== "unpaid") team.paymentStatus = "unpaid";
    });

    return data;
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return migratePaymentFields(structuredClone(initialState));
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed.players) || !Array.isArray(parsed.teams)) {
        throw new Error("সংরক্ষিত ডেটার গঠন সঠিক নয়");
      }
      return migratePaymentFields(parsed);
    } catch (error) {
      console.error("সংরক্ষিত ডেটা লোড করা যায়নি:", error);
      return migratePaymentFields(structuredClone(initialState));
    }
  }

  function readState() {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : structuredClone(initialState);
    if (!Array.isArray(parsed.players) || !Array.isArray(parsed.teams)) {
      throw new Error("ড্যাশবোর্ডের ডেটা পড়া যাচ্ছে না।");
    }
    return migratePaymentFields(parsed);
  }

  function currentPlayerFee() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return PLAYER_REGISTRATION_FEE;
    const parsed = JSON.parse(saved);
    const fee = parsed.settings?.playerRegistrationFee;
    return Number.isInteger(fee) && fee >= 0 ? fee : PLAYER_REGISTRATION_FEE;
  }

  function duplicatePlayerExists(players, candidate) {
    const normalizedName = normalizePlayerName(candidate.name);
    return players.some((player) =>
      normalizePlayerName(player.name) === normalizedName
      && Number(player.age) === candidate.age
      && Number(player.jerseyNumber) === candidate.jerseyNumber
    );
  }

  window.MathKortaShared = {
    STORAGE_KEY,
    PLAYER_REGISTRATION_FEE,
    TEAM_REGISTRATION_FEE,
    DEFAULT_PLAYER_CATEGORY,
    initialState,
    migratePaymentFields,
    loadState,
    readState,
    currentPlayerFee,
    duplicatePlayerExists,
  };
}());
