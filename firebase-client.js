(function () {
  const { migratePaymentFields } = window.MathKortaShared;
  const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(window.FIREBASE_CONFIG);
  const auth = app.auth();
  const db = app.firestore();
  const stateRef = db.collection("league").doc("state");
  const publicSettingsRef = db.collection("settings").doc("public");
  const teamProfilesRef = db.collection("teamProfiles");
  const teamOwnersRef = db.collection("teamOwners");
  const teamOwnerTeamsRef = db.collection("teamOwnerTeams");
  const teamOwnerDashboardsRef = db.collection("teamOwnerDashboards");
  const teamProfileFields = ["name", "shortName", "coach", "homeGround", "description", "logo"];
  let stateWriteQueue = Promise.resolve();

  function isAdmin(user) {
    return user
      && user.email
      && user.email.toLocaleLowerCase() === window.FIREBASE_ADMIN_EMAIL.toLocaleLowerCase()
      && user.emailVerified;
  }

  function publicSettingsFromState(state) {
    return {
      playerRegistrationFee: state.settings.playerRegistrationFee,
      leagueName: state.settings.leagueName,
      leagueLogo: state.settings.leagueLogo,
      seasonName: state.settings.seasonName,
    };
  }

  function teamProfileFromTeam(team) {
    return {
      name: String(team.name || ""),
      shortName: String(team.shortName || ""),
      coach: String(team.coach || ""),
      homeGround: String(team.homeGround || ""),
      description: String(team.description || ""),
      logo: typeof team.logo === "string" ? team.logo : "",
    };
  }

  function ownerMatchFromMatch(match, teams, competition, round) {
    const homeTeam = teams.find((team) => team.id === match.homeTeamId);
    const awayTeam = teams.find((team) => team.id === match.awayTeamId);
    return {
      id: String(match.id || ""),
      competition: String(competition || "League"),
      round: String(round || ""),
      homeTeamId: typeof match.homeTeamId === "string" ? match.homeTeamId : "",
      homeTeamName: String(homeTeam?.name || match.homeTeamName || "Home team"),
      awayTeamId: typeof match.awayTeamId === "string" ? match.awayTeamId : "",
      awayTeamName: String(awayTeam?.name || match.awayTeamName || "Away team"),
      dateTime: typeof match.dateTime === "string" ? match.dateTime : "",
      status: ["scheduled", "live", "completed", "pending", "bye"].includes(match.status)
        ? match.status
        : "scheduled",
      homeGoals: Number.isInteger(match.homeGoals) ? match.homeGoals : null,
      awayGoals: Number.isInteger(match.awayGoals) ? match.awayGoals : null,
      durationMinutes: Number.isInteger(match.durationMinutes) ? match.durationMinutes : 90,
      elapsedMinutes: Number.isInteger(match.elapsedMinutes) ? match.elapsedMinutes : 0,
    };
  }

  function ownerDashboardFromState(state, teamId) {
    const teams = Array.isArray(state.teams) ? state.teams : [];
    const players = Array.isArray(state.players) ? state.players : [];
    const matches = Array.isArray(state.matches) ? state.matches : [];
    const tournaments = Array.isArray(state.tournaments) ? state.tournaments : [];
    const paidTeams = teams
      .filter((team) => team.paymentStatus === "paid")
      .map((team) => ({
        id: String(team.id),
        name: String(team.name || ""),
        shortName: String(team.shortName || ""),
      }));
    const standingsById = new Map(paidTeams.map((team) => [team.id, {
      teamId: team.id,
      teamName: team.name,
      teamShortName: team.shortName,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
    }]));
    const leagueMatches = [
      ...matches,
      ...tournaments
        .filter((tournament) => tournament.format === "round_robin")
        .flatMap((tournament) => (Array.isArray(tournament.rounds) ? tournament.rounds : [])
          .flatMap((round) => Array.isArray(round.matches) ? round.matches : [])),
    ];

    leagueMatches.forEach((match) => {
      if (
        match.status !== "completed"
        || !Number.isInteger(match.homeGoals)
        || !Number.isInteger(match.awayGoals)
      ) return;
      const home = standingsById.get(match.homeTeamId);
      const away = standingsById.get(match.awayTeamId);
      if (!home || !away) return;
      home.played += 1;
      away.played += 1;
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

    const standings = [...standingsById.values()]
      .sort((a, b) => b.points - a.points || b.wins - a.wins || a.teamName.localeCompare(b.teamName, "en"))
      .map((row, index) => ({ ...row, position: index + 1 }));

    const ownerMatches = matches
      .filter((match) => match.homeTeamId === teamId || match.awayTeamId === teamId)
      .map((match) => ownerMatchFromMatch(match, teams, state.settings?.leagueName, ""));
    tournaments.forEach((tournament) => {
      (Array.isArray(tournament.rounds) ? tournament.rounds : []).forEach((round) => {
        (Array.isArray(round.matches) ? round.matches : [])
          .filter((match) =>
            !["pending", "bye"].includes(match.status)
            && (match.homeTeamId === teamId || match.awayTeamId === teamId)
          )
          .forEach((match) => ownerMatches.push(ownerMatchFromMatch(
            match,
            teams,
            tournament.name || "Tournament",
            round.name || "",
          )));
      });
    });

    const adminNotices = (Array.isArray(state.adminNotices) ? state.adminNotices : [])
      .filter((notice) =>
        notice
        && typeof notice.id === "string"
        && typeof notice.message === "string"
        && Number.isFinite(notice.createdAt)
      )
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20)
      .map((notice) => ({
        id: notice.id,
        message: notice.message.trim().slice(0, 240),
        createdAt: notice.createdAt,
      }));

    return {
      players: players
        .filter((player) => player.teamId === teamId && typeof player.id === "string" && typeof player.name === "string")
        .map((player) => ({
          id: player.id,
          name: player.name,
          age: Number.isInteger(player.age) ? player.age : null,
          position: String(player.position || ""),
          category: String(player.category || ""),
          jerseyNumber: Number.isInteger(player.jerseyNumber) ? player.jerseyNumber : null,
          jerseySize: String(player.jerseySize || ""),
        })),
      matches: ownerMatches,
      standings,
      adminNotices,
    };
  }

  async function syncTeamOwnerDashboards(state) {
    const teams = Array.isArray(state.teams) ? state.teams : [];
    const existing = await teamOwnerDashboardsRef.get();
    const teamIds = new Set(teams.map((team) => team.id));
    const writes = teams.map((team) => (batch) => {
      batch.set(teamOwnerDashboardsRef.doc(team.id), ownerDashboardFromState(state, team.id));
    });
    existing.docs.forEach((document) => {
      if (!teamIds.has(document.id)) writes.push((batch) => batch.delete(document.ref));
    });
    for (let offset = 0; offset < writes.length; offset += 450) {
      const batch = db.batch();
      writes.slice(offset, offset + 450).forEach((write) => write(batch));
      await batch.commit();
    }
  }

  function applyTeamProfile(team, profile) {
    let changed = false;
    teamProfileFields.forEach((field) => {
      if (typeof profile[field] === "string" && team[field] !== profile[field]) {
        team[field] = profile[field];
        changed = true;
      }
    });
    return changed;
  }

  function requireAdmin() {
    if (!isAdmin(auth.currentUser)) throw new Error("Admin access is required.");
  }

  function cacheState(state, storageKey, notify) {
    const serialized = JSON.stringify(state);
    if (localStorage.getItem(storageKey) === serialized) return;
    localStorage.setItem(storageKey, serialized);
    if (notify) {
      window.dispatchEvent(new StorageEvent("storage", { key: storageKey }));
    }
  }

  async function initializeAdminData(initialState, storageKey) {
    const storedState = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(stateRef);
      if (snapshot.exists) return snapshot.data();
      const firstState = JSON.parse(JSON.stringify(initialState));
      transaction.set(stateRef, firstState);
      return firstState;
    });

    const serializedState = JSON.stringify(storedState);
    const state = migratePaymentFields(storedState);
    const stateChanged = JSON.stringify(state) !== serializedState;
    const profileSnapshots = await Promise.all(state.teams.map((team) => teamProfilesRef.doc(team.id).get()));
    const profileBatch = db.batch();
    let profileStateChanged = false;
    profileSnapshots.forEach((snapshot, index) => {
      const team = state.teams[index];
      if (snapshot.exists) {
        profileStateChanged = applyTeamProfile(team, snapshot.data()) || profileStateChanged;
      } else {
        profileBatch.set(snapshot.ref, teamProfileFromTeam(team));
      }
    });
    if (profileSnapshots.some((snapshot) => !snapshot.exists)) await profileBatch.commit();
    if (stateChanged || profileStateChanged) await stateRef.set(state);

    await publicSettingsRef.set(publicSettingsFromState(state));
    const pending = await db.collection("registrations").where("status", "==", "pending").get();
    const playerIds = new Set(state.players.map((player) => player.id));
    let hasNewRegistrations = false;
    pending.forEach((registration) => {
      const player = registration.data().player;
      if (player && typeof player.id === "string" && !playerIds.has(player.id)) {
        state.players.push(player);
        playerIds.add(player.id);
        hasNewRegistrations = true;
      }
    });
    if (hasNewRegistrations) {
      await stateRef.set(state);
      await publicSettingsRef.set(publicSettingsFromState(state));
    }

    try {
      await syncTeamOwnerDashboards(state);
    } catch (error) {
      reportSyncError(error);
    }
    cacheState(state, storageKey, true);
    return state;
  }

  function reportSyncError(error) {
    console.error("Firebase-এ ডেটা সিঙ্ক করা যায়নি:", error);
    window.dispatchEvent(new CustomEvent("mathkorta:firebase-sync-error", { detail: error }));
  }

  function persistAdminState(state, options = {}, storageKey) {
    const snapshot = JSON.parse(JSON.stringify(state));
    stateWriteQueue = stateWriteQueue.catch(() => {}).then(async () => {
      requireAdmin();
      const profileSnapshots = await teamProfilesRef.get();
      const profilesByTeam = new Map(profileSnapshots.docs.map((document) => [document.id, document]));
      const currentTeamIds = new Set(snapshot.teams.map((team) => team.id));
      const profileBatch = db.batch();
      let hasProfileWrites = false;

      snapshot.teams.forEach((team) => {
        const existing = profilesByTeam.get(team.id);
        if (options.teamProfileTeamId === team.id || options.syncAllTeamProfiles === true || !existing) {
          profileBatch.set(teamProfilesRef.doc(team.id), teamProfileFromTeam(team));
          hasProfileWrites = true;
        } else {
          applyTeamProfile(team, existing.data());
        }
      });

      const removedTeamIds = profileSnapshots.docs
        .map((document) => document.id)
        .filter((teamId) => !currentTeamIds.has(teamId));
      const removedAssignments = await Promise.all(removedTeamIds.map((teamId) =>
        teamOwnerTeamsRef.doc(teamId).get()
      ));
      const removedOwners = await Promise.all(removedAssignments.map((assignment) =>
        assignment.exists ? teamOwnersRef.doc(assignment.get("uid")).get() : null
      ));
      removedTeamIds.forEach((teamId, index) => {
        profileBatch.delete(teamProfilesRef.doc(teamId));
        hasProfileWrites = true;
        if (removedAssignments[index].exists) {
          profileBatch.delete(removedAssignments[index].ref);
          hasProfileWrites = true;
          const owner = removedOwners[index];
          if (owner?.exists) {
            profileBatch.update(owner.ref, { active: false, teamId: null });
            hasProfileWrites = true;
          }
        }
      });

      const stateBatch = db.batch();
      stateBatch.set(stateRef, snapshot);
      if (typeof options.deleteRegistrationId === "string" && options.deleteRegistrationId) {
        stateBatch.delete(db.collection("registrations").doc(options.deleteRegistrationId));
      }
      await stateBatch.commit();
      if (hasProfileWrites) await profileBatch.commit();
      await publicSettingsRef.set(publicSettingsFromState(snapshot));
      await syncTeamOwnerDashboards(snapshot);
      if (storageKey) cacheState(snapshot, storageKey, true);
    });
    return stateWriteQueue.catch((error) => {
      reportSyncError(error);
    });
  }

  function watchAdminData(storageKey) {
    const unsubscribeState = stateRef.onSnapshot((snapshot) => {
      if (snapshot.exists) cacheState(snapshot.data(), storageKey, true);
    }, reportSyncError);

    const unsubscribeRegistrations = db.collection("registrations")
      .where("status", "==", "pending")
      .onSnapshot((snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type !== "added") return;
          const player = change.doc.data().player;
          if (player) window.MathKortaApp?.addPendingRegistration(player);
        });
      }, reportSyncError);

    const unsubscribeTeamProfiles = teamProfilesRef.onSnapshot((snapshot) => {
      try {
        const serializedState = localStorage.getItem(storageKey);
        if (!serializedState) return;
        const state = JSON.parse(serializedState);
        let changed = false;
        snapshot.docs.forEach((document) => {
          const team = state.teams.find((item) => item.id === document.id);
          if (team) changed = applyTeamProfile(team, document.data()) || changed;
        });
        if (!changed) return;
        localStorage.setItem(storageKey, JSON.stringify(state));
        window.dispatchEvent(new StorageEvent("storage", { key: storageKey }));
        stateWriteQueue = stateWriteQueue.catch(() => {}).then(async () => {
          await stateRef.set(state);
          await syncTeamOwnerDashboards(state);
        });
        stateWriteQueue.catch(reportSyncError);
      } catch (error) {
        reportSyncError(error);
      }
    }, reportSyncError);

    return () => {
      unsubscribeState();
      unsubscribeRegistrations();
      unsubscribeTeamProfiles();
    };
  }

  function markRegistrationProcessed(playerId) {
    return db.collection("registrations").doc(playerId).update({ status: "processed" })
      .catch((error) => {
        reportSyncError(error);
      });
  }

  async function getPublicSettings() {
    const snapshot = await publicSettingsRef.get();
    if (!snapshot.exists) {
      throw new Error("Firebase এখনো প্রস্তুত নয়। অ্যাডমিনকে আগে একবার ড্যাশবোর্ডে লগইন করতে হবে।");
    }
    return snapshot.data();
  }

  function watchPublicSettings(onValue) {
    return publicSettingsRef.onSnapshot((snapshot) => {
      if (snapshot.exists) onValue(snapshot.data());
    }, (error) => {
      console.error("Firebase settings পড়া যায়নি:", error);
      onValue(null, error);
    });
  }

  async function submitRegistration(player) {
    await db.collection("registrations").doc(player.id).set({
      player,
      status: "pending",
      createdAt: player.createdAt,
    });
  }

  function watchTeamOwnerAssignments(callback, onError) {
    requireAdmin();
    return teamOwnerTeamsRef.onSnapshot((snapshot) => {
      callback(Object.fromEntries(snapshot.docs.map((document) => [document.id, document.data()])));
    }, onError || reportSyncError);
  }

  async function sendTeamOwnerSetupLink(email) {
    requireAdmin();
    await auth.sendPasswordResetEmail(email);
  }

  async function createTeamOwner(teamId, email) {
    requireAdmin();
    const cleanEmail = String(email).trim().toLocaleLowerCase();
    if (!teamId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error("Enter a valid Team Owner email.");
    }

    const teamProfile = await teamProfilesRef.doc(teamId).get();
    if (!teamProfile.exists) throw new Error("The selected team no longer exists.");
    const currentState = await stateRef.get();
    if (!currentState.exists) throw new Error("League data is not initialized yet.");
    await syncTeamOwnerDashboards(currentState.data());
    const assignmentRef = teamOwnerTeamsRef.doc(teamId);
    if ((await assignmentRef.get()).exists) throw new Error("This team already has a Team Owner account.");

    const matchingOwners = await teamOwnersRef.where("email", "==", cleanEmail).limit(1).get();
    let ownerUid = null;
    let createdUser = null;
    let secondaryApp = null;
    let secondaryAuth = null;
    if (matchingOwners.empty) {
      secondaryApp = firebase.initializeApp(window.FIREBASE_CONFIG, `team-owner-${crypto.randomUUID()}`);
      secondaryAuth = secondaryApp.auth();
      try {
        await secondaryAuth.setPersistence(firebase.auth.Auth.Persistence.NONE);
        const credential = await secondaryAuth.createUserWithEmailAndPassword(
          cleanEmail,
          `${crypto.randomUUID()}T7!`,
        );
        createdUser = credential.user;
        ownerUid = createdUser.uid;
      } catch (error) {
        await secondaryAuth.signOut().catch(reportSyncError);
        await secondaryApp.delete();
        if (error.code === "auth/email-already-in-use") {
          throw new Error("This email already has a Firebase account. Use a new email or ask the Admin to restore its existing Team Owner access.");
        }
        throw error;
      }
    } else {
      const existingOwner = matchingOwners.docs[0];
      if (existingOwner.get("active") === true) throw new Error("This email already belongs to an active Team Owner.");
      ownerUid = existingOwner.id;
    }

    const ownerRef = teamOwnersRef.doc(ownerUid);
    try {
      await db.runTransaction(async (transaction) => {
        const assignment = await transaction.get(assignmentRef);
        const owner = await transaction.get(ownerRef);
        if (assignment.exists) throw new Error("This team already has a Team Owner account.");
        if (owner.exists && owner.get("active") === true) {
          throw new Error("This email already belongs to an active Team Owner.");
        }
        transaction.set(ownerRef, {
          email: cleanEmail,
          teamId,
          active: true,
          createdAt: owner.exists ? owner.get("createdAt") : firebase.firestore.FieldValue.serverTimestamp(),
        });
        transaction.set(assignmentRef, {
          uid: ownerUid,
          email: cleanEmail,
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        });
      });
    } catch (error) {
      if (createdUser) {
        try {
          await createdUser.delete();
        } catch (cleanupError) {
          console.error("Could not remove the unassigned Firebase owner account:", cleanupError);
        }
      }
      throw error;
    } finally {
      if (secondaryAuth) await secondaryAuth.signOut().catch(reportSyncError);
      if (secondaryApp) await secondaryApp.delete().catch(reportSyncError);
    }

    let setupEmailSent = false;
    try {
      await auth.sendPasswordResetEmail(cleanEmail);
      setupEmailSent = true;
    } catch (error) {
      console.error("Could not send the Team Owner password setup email:", error);
    }
    return { setupEmailSent };
  }

  async function revokeTeamOwner(teamId) {
    requireAdmin();
    const assignmentRef = teamOwnerTeamsRef.doc(teamId);
    await db.runTransaction(async (transaction) => {
      const assignment = await transaction.get(assignmentRef);
      if (!assignment.exists) return;
      const ownerRef = teamOwnersRef.doc(assignment.get("uid"));
      const owner = await transaction.get(ownerRef);
      if (owner.exists) transaction.update(ownerRef, { active: false, teamId: null });
      transaction.delete(assignmentRef);
    });
  }

  async function getCurrentTeamOwner() {
    const user = auth.currentUser;
    if (!user) throw new Error("Sign in with your Team Owner account.");
    const ownerSnapshot = await teamOwnersRef.doc(user.uid).get();
    if (!ownerSnapshot.exists || ownerSnapshot.get("active") !== true) return null;
    const teamId = ownerSnapshot.get("teamId");
    if (typeof teamId !== "string" || !teamId) return null;
    const assignmentSnapshot = await teamOwnerTeamsRef.doc(teamId).get();
    if (!assignmentSnapshot.exists || assignmentSnapshot.get("uid") !== user.uid) return null;
    const profileSnapshot = await teamProfilesRef.doc(teamId).get();
    if (!profileSnapshot.exists) return null;
    return {
      teamId,
      email: user.email,
      profile: profileSnapshot.data(),
    };
  }

  function watchTeamOwnerDashboard(teamId, onValue, onError) {
    if (!auth.currentUser) throw new Error("Sign in with your Team Owner account.");
    return teamOwnerDashboardsRef.doc(teamId).onSnapshot((snapshot) => {
      if (!snapshot.exists) {
        (onError || reportSyncError)(new Error("Team Owner dashboard data is not available yet."));
        return;
      }
      onValue(snapshot.data());
    }, onError || reportSyncError);
  }

  async function updateOwnedTeamProfile(teamId, profile) {
    if (!auth.currentUser) throw new Error("Sign in with your Team Owner account.");
    const update = {};
    teamProfileFields.forEach((field) => {
      if (typeof profile[field] === "string") update[field] = profile[field];
    });
    await teamProfilesRef.doc(teamId).update(update);
  }

  window.MathKortaFirebase = {
    auth,
    isAdmin,
    initializeAdminData,
    persistAdminState,
    watchAdminData,
    markRegistrationProcessed,
    getPublicSettings,
    watchPublicSettings,
    submitRegistration,
    watchTeamOwnerAssignments,
    createTeamOwner,
    sendTeamOwnerSetupLink,
    revokeTeamOwner,
    getCurrentTeamOwner,
    watchTeamOwnerDashboard,
    updateOwnedTeamProfile,
  };
}());
