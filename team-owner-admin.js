(function () {
  const firebase = window.MathKortaFirebase;
  const list = document.querySelector("#team-owner-account-list");
  const count = document.querySelector("#team-owner-account-count");
  let assignments = {};
  let stopWatching = null;

  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);

  function render() {
    const teams = window.MathKortaApp?.getState().teams;
    if (!Array.isArray(teams)) return;
    const assignedCount = teams.filter((team) => assignments[team.id]).length;
    count.textContent = `${window.MathKortaI18n?.formatNumber(assignedCount) || assignedCount} / ${window.MathKortaI18n?.formatNumber(teams.length) || teams.length}`;
    if (!teams.length) {
      list.innerHTML = '<p class="team-owner-account-empty">আগে একটি টিম তৈরি করুন; প্রতিটি টিমের জন্য একটি Owner account তৈরি করা যাবে।</p>';
      return;
    }
    list.innerHTML = teams.map((team) => {
      const owner = assignments[team.id];
      return `<article class="team-owner-account-card">
        <div class="team-owner-account-team"><span class="team-owner-account-icon">⚑</span><div><strong>${escapeHTML(team.name)}</strong><small>${escapeHTML(team.shortName || "")}</small></div></div>
        ${owner
          ? `<div class="team-owner-account-details"><span class="team-owner-account-status">Account assigned</span><strong>${escapeHTML(owner.email)}</strong><div class="team-owner-account-actions"><button class="button button-secondary" type="button" data-owner-action="resend" data-team-id="${escapeHTML(team.id)}">Resend setup link</button><button class="text-button team-owner-revoke" type="button" data-owner-action="revoke" data-team-id="${escapeHTML(team.id)}">Remove access</button></div></div>`
          : `<form class="team-owner-create-form" data-owner-create="${escapeHTML(team.id)}"><label class="sr-only" for="owner-email-${escapeHTML(team.id)}">Team Owner email for ${escapeHTML(team.name)}</label><input id="owner-email-${escapeHTML(team.id)}" name="email" type="email" autocomplete="email" maxlength="254" placeholder="owner@example.com" required /><button class="button button-primary" type="submit">Create account &amp; send setup link</button></form>`
        }
        <p class="team-owner-account-message hidden" data-owner-message="${escapeHTML(team.id)}" role="status" aria-live="polite"></p>
      </article>`;
    }).join("");
  }

  function setMessage(teamId, text, isError) {
    const message = list.querySelector(`[data-owner-message="${CSS.escape(teamId)}"]`);
    if (!message) return;
    message.textContent = text;
    message.classList.toggle("hidden", !text);
    message.classList.toggle("is-error", Boolean(text) && isError);
  }

  function startWatching() {
    if (stopWatching || !firebase.isAdmin(firebase.auth.currentUser)) return;
    stopWatching = firebase.watchTeamOwnerAssignments((nextAssignments) => {
      assignments = nextAssignments;
      render();
    }, (error) => {
      console.error("Team Owner accounts could not be loaded:", error);
      list.textContent = "Team Owner accounts could not be loaded. Check the Firebase connection and rules.";
    });
    render();
  }

  firebase.auth.onAuthStateChanged((user) => {
    if (firebase.isAdmin(user)) {
      startWatching();
    } else if (stopWatching) {
      stopWatching();
      stopWatching = null;
      assignments = {};
    }
  }, (error) => {
    console.error("Team Owner account manager could not read auth state:", error);
  });

  window.addEventListener("mathkorta:admin-ready", startWatching);
  window.addEventListener("mathkorta:statechanged", render);

  list.addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-owner-create]");
    if (!form) return;
    event.preventDefault();
    if (!form.reportValidity()) return;
    const teamId = form.dataset.ownerCreate;
    const email = String(new FormData(form).get("email")).trim();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    setMessage(teamId, "", false);
    try {
      const result = await firebase.createTeamOwner(teamId, email);
      if (result.setupEmailSent) {
        setMessage(teamId, "Account created. A password setup link was sent to the Team Owner.", false);
      } else {
        setMessage(teamId, "Account created, but the setup email could not be sent. Use Resend setup link.", true);
      }
    } catch (error) {
      console.error("Team Owner account could not be created:", error);
      setMessage(teamId, error instanceof Error ? error.message : "Could not create the Team Owner account.", true);
    } finally {
      submit.disabled = false;
    }
  });

  list.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-owner-action]");
    if (!button) return;
    const teamId = button.dataset.teamId;
    const owner = assignments[teamId];
    if (!owner) return;
    const action = button.dataset.ownerAction;
    if (action === "revoke" && !window.confirm(`Remove Team Owner access for ${owner.email}?`)) return;
    button.disabled = true;
    setMessage(teamId, "", false);
    try {
      if (action === "resend") {
        await firebase.sendTeamOwnerSetupLink(owner.email);
        setMessage(teamId, "Password setup link sent.", false);
      } else if (action === "revoke") {
        await firebase.revokeTeamOwner(teamId);
        setMessage(teamId, "Team Owner access removed.", false);
      }
    } catch (error) {
      console.error(`Team Owner ${action} action failed:`, error);
      setMessage(teamId, error instanceof Error ? error.message : "The request could not be completed.", true);
    } finally {
      button.disabled = false;
    }
  });
}());
