(function () {
  const firebase = window.MathKortaFirebase;
  const auth = firebase.auth;
  const loginPanel = document.querySelector("#team-owner-login");
  const loginMessage = document.querySelector("#team-owner-login-message");
  const publicNavigation = document.querySelector("#team-owner-public-navigation");
  const verificationPanel = document.querySelector("#team-owner-verifying");
  const verificationMessage = document.querySelector("#team-owner-verification-message");
  const retryVerificationButton = document.querySelector("#team-owner-retry-verification");
  const dashboard = document.querySelector("#team-owner-dashboard");
  const dashboardDataMessage = document.querySelector("#team-owner-data-message");
  const notificationControl = document.querySelector("#team-owner-notification-control");
  const notificationToggle = document.querySelector("#team-owner-notification-toggle");
  const notificationCount = document.querySelector("#team-owner-notification-count");
  const notificationPanel = document.querySelector("#team-owner-notification-panel");
  const notificationTotal = document.querySelector("#team-owner-notification-total");
  const notificationList = document.querySelector("#team-owner-notification-list");
  const profileForm = document.querySelector("#team-owner-profile-form");
  const profileMessage = document.querySelector("#team-owner-profile-message");
  let teamOwner = null;
  let ownerDashboardData = null;
  let stopWatchingOwnerDashboard = null;
  let verificationAttempt = 0;

  const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);

  function showMessage(element, text, isSuccess) {
    element.textContent = text;
    element.classList.toggle("hidden", !text);
    element.classList.toggle("is-success", Boolean(text) && isSuccess);
  }

  function selectOwnerView(viewName) {
    document.querySelectorAll("[data-owner-view]").forEach((button) => {
      const selected = button.dataset.ownerView === viewName;
      button.classList.toggle("active", selected);
      if (selected) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    document.querySelectorAll(".team-owner-view").forEach((view) => {
      view.classList.toggle("hidden", view.id !== `team-owner-view-${viewName}`);
    });
  }

  function ownerTeamName(teamId, fallback) {
    return teamId === teamOwner?.teamId ? teamOwner.profile.name || fallback : fallback;
  }

  function renderOwnerNotifications(notices) {
    const items = (Array.isArray(notices) ? notices : [])
      .filter((notice) =>
        notice
        && typeof notice.id === "string"
        && typeof notice.message === "string"
        && Number.isFinite(notice.createdAt)
      )
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20);
    const count = items.length;
    notificationCount.textContent = count > 99 ? "99+" : String(count);
    notificationCount.classList.toggle("hidden", count === 0);
    notificationTotal.textContent = String(count);
    notificationToggle.setAttribute(
      "aria-label",
      count ? `Notifications, ${count} Admin updates` : "Notifications",
    );
    notificationList.innerHTML = count
      ? items.map((notice) => {
        const date = new Date(notice.createdAt);
        const dateLabel = Number.isFinite(date.getTime())
          ? new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date)
          : "";
        const dateTime = dateLabel ? date.toISOString() : "";
        return `<article class="notification-item notification-notice">
          <span class="notification-icon" aria-hidden="true">✦</span>
          <span class="notification-copy">
            <strong>Admin update</strong>
            <small>${escapeHTML(notice.message)}</small>
            ${dateLabel ? `<time datetime="${dateTime}">${escapeHTML(dateLabel)}</time>` : ""}
          </span>
        </article>`;
      }).join("")
      : `<div class="notification-empty">
          <span aria-hidden="true">✓</span>
          <strong>No admin updates yet</strong>
          <small>Updates posted by your league Admin will appear here.</small>
        </div>`;
  }

  function renderOwnerDashboardData(data) {
    ownerDashboardData = data;
    dashboardDataMessage.classList.add("hidden");
    renderOwnerNotifications(data.adminNotices);

    const standings = Array.isArray(data.standings) ? data.standings : [];
    document.querySelector("#team-owner-points-body").innerHTML = standings.map((row) => {
      const shortName = row.teamId === teamOwner?.teamId
        ? teamOwner.profile.shortName || row.teamShortName
        : row.teamShortName;
      return `
      <tr class="${row.position === 1 ? "team-owner-standing-first" : ""}">
        <td>${escapeHTML(row.position)}</td>
        <td>${escapeHTML(ownerTeamName(row.teamId, row.teamName))}${shortName ? ` <small>(${escapeHTML(shortName)})</small>` : ""}</td>
        <td>${escapeHTML(row.played)}</td><td>${escapeHTML(row.wins)}</td><td>${escapeHTML(row.draws)}</td>
        <td>${escapeHTML(row.losses)}</td><td><strong>${escapeHTML(row.points)}</strong></td>
      </tr>`;
    }).join("");
    document.querySelector("#team-owner-points-empty").classList.toggle("hidden", standings.length > 0);

    const matches = Array.isArray(data.matches) ? [...data.matches] : [];
    matches.sort((a, b) => String(a.dateTime || "").localeCompare(String(b.dateTime || "")));
    const statusLabels = {
      scheduled: "Scheduled",
      live: "Live",
      completed: "Completed",
      pending: "Pending",
      bye: "Bye",
    };
    document.querySelector("#team-owner-match-list").innerHTML = matches.map((match) => {
      const date = match.dateTime ? new Date(match.dateTime) : null;
      const dateLabel = date && Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(date)
        : escapeHTML(match.dateTime || "Date not set");
      const homeName = ownerTeamName(match.homeTeamId, match.homeTeamName);
      const awayName = ownerTeamName(match.awayTeamId, match.awayTeamName);
      const hasScore = Number.isInteger(match.homeGoals) && Number.isInteger(match.awayGoals);
      const score = hasScore ? `${match.homeGoals} - ${match.awayGoals}` : "VS";
      const round = [match.competition, match.round].filter(Boolean).join(" · ");
      return `<article class="team-owner-match-card">
        <div>
          <div class="team-owner-match-meta"><span>${escapeHTML(dateLabel)}</span><span>${escapeHTML(statusLabels[match.status] || "Scheduled")}</span><span>${escapeHTML(round)}</span></div>
          <div class="team-owner-match-teams">${escapeHTML(homeName)} <span>vs</span> ${escapeHTML(awayName)}</div>
        </div>
        <strong class="team-owner-match-score">${escapeHTML(score)}</strong>
      </article>`;
    }).join("");
    document.querySelector("#team-owner-matches-empty").classList.toggle("hidden", matches.length > 0);

    const players = Array.isArray(data.players) ? [...data.players] : [];
    players.sort((a, b) => (a.jerseyNumber ?? 100) - (b.jerseyNumber ?? 100) || String(a.name).localeCompare(String(b.name), "en"));
    document.querySelector("#team-owner-players-body").innerHTML = players.map((player) => `
      <tr><td>${escapeHTML(player.name)}</td><td>${escapeHTML(player.age ?? "—")}</td>
      <td>${escapeHTML(player.position || "—")}</td><td>${escapeHTML(player.category || "—")}</td>
      <td>${player.jerseyNumber == null ? "—" : `#${escapeHTML(player.jerseyNumber)}`}</td>
      <td>${escapeHTML(player.jerseySize || "—")}</td></tr>`).join("");
    document.querySelector("#team-owner-players-empty").classList.toggle("hidden", players.length > 0);
  }

  function stopWatchingOwnerDashboardData() {
    if (stopWatchingOwnerDashboard) {
      stopWatchingOwnerDashboard();
      stopWatchingOwnerDashboard = null;
    }
    ownerDashboardData = null;
  }

  function downloadOwnerPlayersCSV() {
    if (!teamOwner || !ownerDashboardData) return;
    const players = Array.isArray(ownerDashboardData.players) ? ownerDashboardData.players : [];
    const rows = [
      ["Player name", "Age", "Position", "Category", "Jersey number", "Jersey size", "Team"],
      ...players.map((player) => [
        player.name,
        player.age ?? "",
        player.position || "",
        player.category || "",
        player.jerseyNumber ?? "",
        player.jerseySize || "",
        teamOwner.profile.name || "",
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
    const safeName = (teamOwner.profile.shortName || teamOwner.profile.name || "team")
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-");
    link.href = url;
    link.download = `${safeName}-players.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  document.querySelectorAll("[data-owner-view]").forEach((button) => {
    button.addEventListener("click", () => selectOwnerView(button.dataset.ownerView));
  });
  notificationToggle.addEventListener("click", () => {
    const isOpen = !notificationPanel.classList.contains("hidden");
    notificationPanel.classList.toggle("hidden", isOpen);
    notificationToggle.setAttribute("aria-expanded", String(!isOpen));
  });
  document.addEventListener("click", (event) => {
    if (notificationControl.contains(event.target)) return;
    notificationPanel.classList.add("hidden");
    notificationToggle.setAttribute("aria-expanded", "false");
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || notificationPanel.classList.contains("hidden")) return;
    notificationPanel.classList.add("hidden");
    notificationToggle.setAttribute("aria-expanded", "false");
    notificationToggle.focus();
  });
  document.querySelector("#team-owner-download-players").addEventListener("click", downloadOwnerPlayersCSV);

  function renderProfile(profile) {
    document.querySelector("#team-owner-team-name").textContent = profile.name || "Your team";
    const logo = document.querySelector("#team-owner-logo");
    if (profile.logo) {
      const image = document.createElement("img");
      image.src = profile.logo;
      image.alt = "";
      logo.replaceChildren(image);
    } else {
      logo.textContent = profile.shortName || "⚑";
    }
    profileForm.elements.name.value = profile.name || "";
    profileForm.elements.shortName.value = profile.shortName || "";
    profileForm.elements.coach.value = profile.coach || "";
    profileForm.elements.homeGround.value = profile.homeGround || "";
    profileForm.elements.description.value = profile.description || "";
    profileForm.elements.logo.value = "";
  }

  async function compressLogo(file) {
    if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
    if (file.size > 12 * 1024 * 1024) throw new Error("The image must be smaller than 12 MB.");
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("The image could not be prepared.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/webp", 0.68);
      if (dataUrl.length > 480000) throw new Error("The resized logo is too large. Choose a smaller image.");
      return dataUrl;
    } finally {
      bitmap.close();
    }
  }

  document.querySelector("#team-owner-signout").addEventListener("click", async () => {
    try {
      await auth.signOut();
      teamOwner = null;
      window.location.replace("admin-login.html");
    } catch (error) {
      console.error("Team Owner sign-out failed:", error);
      showMessage(profileMessage, "Could not sign out. Please try again.", false);
    }
  });

  retryVerificationButton.addEventListener("click", () => {
    const user = auth.currentUser;
    if (user) verifyTeamOwner(user, ++verificationAttempt);
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!profileForm.reportValidity() || !teamOwner) return;
    const values = new FormData(profileForm);
    const name = String(values.get("name")).trim();
    const requestedShortName = String(values.get("shortName")).trim();
    const profile = {
      name,
      shortName: (requestedShortName || [...name].slice(0, 3).join("")).toLocaleUpperCase(),
      coach: String(values.get("coach")).trim(),
      homeGround: String(values.get("homeGround")).trim(),
      description: String(values.get("description")).trim(),
      logo: teamOwner.profile.logo || "",
    };
    const submit = profileForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    showMessage(profileMessage, "", false);
    try {
      const logoFile = values.get("logo");
      if (logoFile?.size) profile.logo = await compressLogo(logoFile);
      await firebase.updateOwnedTeamProfile(teamOwner.teamId, profile);
      teamOwner.profile = profile;
      renderProfile(profile);
      showMessage(profileMessage, "Team profile saved.", true);
    } catch (error) {
      console.error("Team Owner profile update failed:", error);
      showMessage(profileMessage, error instanceof Error ? error.message : "Could not save your team profile.", false);
    } finally {
      submit.disabled = false;
    }
  });

  async function verifyTeamOwner(user, attempt) {
    stopWatchingOwnerDashboardData();
    teamOwner = null;
    selectOwnerView("profile");
    publicNavigation.classList.add("hidden");
    loginPanel.classList.add("hidden");
    dashboard.classList.add("hidden");
    verificationPanel.classList.remove("hidden");
    verificationMessage.textContent = "Please wait while we verify your access.";
    retryVerificationButton.classList.add("hidden");
    dashboardDataMessage.classList.add("hidden");

    if (firebase.isAdmin(user)) {
      try {
        await auth.signOut();
        showMessage(loginMessage, "This is an Admin account. Please use Admin Login instead.", false);
      } catch (error) {
        console.error("Could not sign out an Admin session from Team Owner access:", error);
        loginPanel.classList.add("hidden");
        verificationMessage.textContent = "This is an Admin account. We could not safely end this session. Please try again.";
        retryVerificationButton.classList.remove("hidden");
      }
      return;
    }

    try {
      const owner = await firebase.getCurrentTeamOwner();
      if (attempt !== verificationAttempt || auth.currentUser?.uid !== user.uid) return;
      if (!owner) {
        showMessage(loginMessage, "This account does not have active access to a team.", false);
        await auth.signOut();
        return;
      }

      teamOwner = owner;
      document.querySelector("#team-owner-email").textContent = owner.email || "";
      renderProfile(owner.profile);
      showMessage(loginMessage, "", false);
      verificationPanel.classList.add("hidden");
      dashboard.classList.remove("hidden");
      const ownerUid = user.uid;
      stopWatchingOwnerDashboard = firebase.watchTeamOwnerDashboard(owner.teamId, (data) => {
        if (auth.currentUser?.uid === ownerUid) renderOwnerDashboardData(data);
      }, (error) => {
        if (auth.currentUser?.uid !== ownerUid) return;
        console.error("Team Owner dashboard data could not be loaded:", error);
        dashboardDataMessage.textContent = "Team information could not be loaded. Check the Firebase connection and rules, then refresh this page.";
        dashboardDataMessage.classList.remove("hidden");
      });
    } catch (error) {
      if (attempt !== verificationAttempt || auth.currentUser?.uid !== user.uid) return;
      console.error("Team Owner account verification failed:", error);
      verificationMessage.textContent = "We could not verify your team account because of a connection or access error. Check the connection and try again.";
      retryVerificationButton.classList.remove("hidden");
    }
  }

  auth.onAuthStateChanged(async (user) => {
    verificationAttempt += 1;
    if (!user) {
      stopWatchingOwnerDashboardData();
      teamOwner = null;
      dashboard.classList.add("hidden");
      verificationPanel.classList.add("hidden");
      loginPanel.classList.remove("hidden");
      publicNavigation.classList.remove("hidden");
      notificationPanel.classList.add("hidden");
      notificationToggle.setAttribute("aria-expanded", "false");
      document.querySelector("#team-owner-email").textContent = "";
      return;
    }
    verifyTeamOwner(user, verificationAttempt);
  }, (error) => {
    console.error("Team Owner auth state could not be read:", error);
    showMessage(loginMessage, "Could not connect to Firebase. Check your connection and try again.", false);
  });
}());
