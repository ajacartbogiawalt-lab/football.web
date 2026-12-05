(function () {
  const { auth, isAdmin, initializeAdminData, watchAdminData } = window.MathKortaFirebase;
  const { STORAGE_KEY, initialState } = window.MathKortaShared;
  const gate = document.querySelector("#firebase-auth-gate");
  const form = document.querySelector("#firebase-login-form");
  const message = document.querySelector("#firebase-auth-message");
  const emailInput = form.querySelector('input[name="email"]');
  const forgotPasswordButton = document.querySelector("#firebase-forgot-password");
  const submitButton = form.querySelector('button[type="submit"]');
  const passwordInput = form.querySelector('input[name="password"]');
  const passwordToggle = document.querySelector("#firebase-password-toggle");
  const profileEditButton = document.querySelector("#firebase-profile-edit");
  const profileModal = document.querySelector("#admin-profile-modal-backdrop");
  const profileForm = document.querySelector("#admin-profile-form");
  const profileNameInput = document.querySelector("#admin-profile-name");
  const profileEmailInput = document.querySelector("#admin-profile-email");
  const profileError = document.querySelector("#admin-profile-error");
  const profileSaveButton = document.querySelector("#admin-profile-save");
  const submitLabel = submitButton.querySelector(".login-submit-label");
  const submitArrow = submitButton.querySelector(".login-submit-arrow");
  const submitSpinner = submitButton.querySelector(".login-submit-spinner");
  let appLoaded = false;
  let unsubscribeAdminData = null;
  let authWarning = "";

  function showMessage(text, isSuccess = false) {
    message.textContent = text;
    message.classList.toggle("hidden", !text);
    message.classList.toggle("is-success", Boolean(text) && isSuccess);
  }

  function getFirestoreErrorMessage(error) {
    const code = String(error?.code || "").split("/").pop();
    const detail = [error?.name, error?.message]
      .filter((value) => typeof value === "string" && value.trim())
      .join(": ")
      .replace(/\s+/g, " ")
      .slice(0, 180);
    if (code === "permission-denied") {
      return "Firestore denied access. Verify the Admin email and deploy the rules from firestore.rules.";
    }
    if (code === "failed-precondition" || code === "not-found") {
      return "Cloud Firestore is not set up for this project. Create a Firestore database in the Firebase console, then try again.";
    }
    if (code === "unavailable" || code === "deadline-exceeded") {
      return "Could not reach Cloud Firestore. Check your internet connection and Firebase service status, then try again.";
    }
    const summary = code
      ? `Could not load league data from Firestore (error: ${code}).`
      : "Could not load league data from Firestore.";
    return `${summary}${detail ? ` Details: ${detail}.` : ""} Check the Firebase project setup and deployed rules.`;
  }

  function renderAdminProfile(user) {
    const displayName = user?.displayName?.trim() || "Admin";
    const initial = [...displayName][0]?.toLocaleUpperCase() || "A";
    document.querySelector("#firebase-admin-name").textContent = displayName;
    document.querySelector("#firebase-admin-email").textContent = user?.email || "League manager";
    document.querySelector("#admin-sidebar-avatar").textContent = initial;
    document.querySelector("#admin-top-avatar").textContent = initial;
    profileNameInput.value = displayName;
    profileEmailInput.value = user?.email || "";
  }

  function closeProfileModal() {
    profileModal.classList.add("hidden");
    profileEditButton.focus();
  }

  profileEditButton.addEventListener("click", () => {
    const user = auth.currentUser;
    if (!isAdmin(user)) return;
    renderAdminProfile(user);
    profileError.textContent = "";
    profileError.classList.add("hidden");
    profileModal.classList.remove("hidden");
    profileNameInput.focus();
  });

  document.querySelector("#admin-profile-close").addEventListener("click", closeProfileModal);
  document.querySelector("#admin-profile-cancel").addEventListener("click", closeProfileModal);
  profileModal.addEventListener("click", (event) => {
    if (event.target === profileModal) closeProfileModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !profileModal.classList.contains("hidden")) closeProfileModal();
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!profileForm.reportValidity()) return;
    const user = auth.currentUser;
    const displayName = profileNameInput.value.trim();
    if (!isAdmin(user)) {
      profileError.textContent = "Your admin session has expired. Sign in again.";
      profileError.classList.remove("hidden");
      return;
    }
    if (!displayName) {
      profileError.textContent = "Enter a display name.";
      profileError.classList.remove("hidden");
      profileNameInput.focus();
      return;
    }

    profileSaveButton.disabled = true;
    profileError.textContent = "";
    profileError.classList.add("hidden");
    try {
      await user.updateProfile({ displayName });
      renderAdminProfile(user);
      closeProfileModal();
    } catch (error) {
      console.error("Could not update the Firebase admin profile:", error);
      profileError.textContent = "Could not update your profile. Please try again.";
      profileError.classList.remove("hidden");
    } finally {
      profileSaveButton.disabled = false;
    }
  });

  function setSubmitting(isSubmitting) {
    submitButton.disabled = isSubmitting;
    form.setAttribute("aria-busy", String(isSubmitting));
    submitLabel.textContent = isSubmitting ? "Signing in..." : "Sign in securely";
    submitArrow.classList.toggle("hidden", isSubmitting);
    submitSpinner.classList.toggle("hidden", !isSubmitting);
  }

  function loadDashboard() {
    if (appLoaded) {
      unsubscribeAdminData = watchAdminData(STORAGE_KEY);
      window.dispatchEvent(new Event("mathkorta:admin-ready"));
      return;
    }
    appLoaded = true;
    const script = document.createElement("script");
    script.src = "app.js?v=20261203-remove-backup-reset-1";
    script.onload = () => {
      unsubscribeAdminData = watchAdminData(STORAGE_KEY);
      window.dispatchEvent(new Event("mathkorta:admin-ready"));
    };
    script.onerror = () => {
      appLoaded = false;
      document.body.classList.remove("firebase-authenticated");
      gate.hidden = false;
      showMessage("The dashboard could not be loaded. Refresh the page and try again.");
    };
    document.body.append(script);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    const email = String(values.get("email")).trim();
    const adminEmail = String(window.FIREBASE_ADMIN_EMAIL || "").trim();
    showMessage("");
    if (adminEmail && email.toLocaleLowerCase() !== adminEmail.toLocaleLowerCase()) {
      showMessage("Only the configured Admin account can sign in here. Team Owners should use Team Owner Access.");
      return;
    }

    setSubmitting(true);
    try {
      await auth.signInWithEmailAndPassword(
        email,
        String(values.get("password")),
      );
    } catch (error) {
      console.error("Firebase sign-in failed:", error);
      showMessage("Could not sign in. Check your email and password.");
      setSubmitting(false);
    }
  });

  passwordToggle.addEventListener("click", () => {
    const showPassword = passwordInput.type === "password";
    passwordInput.type = showPassword ? "text" : "password";
    passwordToggle.setAttribute("aria-pressed", String(showPassword));
    passwordToggle.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
    passwordInput.focus();
  });

  forgotPasswordButton.addEventListener("click", async () => {
    if (!emailInput.reportValidity()) return;
    const email = emailInput.value.trim();
    forgotPasswordButton.disabled = true;
    showMessage("");
    try {
      await auth.sendPasswordResetEmail(email);
      showMessage("If an account exists for that email, a password reset link has been sent.", true);
    } catch (error) {
      if (error.code === "auth/user-not-found") {
        showMessage("If an account exists for that email, a password reset link has been sent.", true);
      } else {
        console.error("Firebase password reset request failed:", error);
        showMessage("Could not send a password reset email. Check the address and try again.");
      }
    } finally {
      forgotPasswordButton.disabled = false;
    }
  });

  document.querySelectorAll("[data-firebase-signout]").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await auth.signOut();
      } catch (error) {
        console.error("Firebase থেকে সাইন আউট করা যায়নি:", error);
        window.dispatchEvent(new CustomEvent("mathkorta:firebase-sync-error", { detail: error }));
      }
    });
  });

  auth.onAuthStateChanged(async (user) => {
    if (!user) {
      if (unsubscribeAdminData) {
        unsubscribeAdminData();
        unsubscribeAdminData = null;
      }
      document.body.classList.remove("firebase-authenticated");
      gate.hidden = false;
      renderAdminProfile(null);
      showMessage(authWarning);
      authWarning = "";
      setSubmitting(false);
      return;
    }

    if (
      user.email
      && user.email.toLocaleLowerCase() === window.FIREBASE_ADMIN_EMAIL.toLocaleLowerCase()
      && !user.emailVerified
    ) {
      try {
        await user.sendEmailVerification();
        authWarning = "A verification email has been sent. Check your inbox or spam folder, follow the link, then sign in again.";
      } catch (error) {
        console.error("Could not send verification email:", error);
        authWarning = "Could not send the verification email. Check Firebase email settings and try again later.";
      }
      try {
        await auth.signOut();
      } catch (error) {
        console.error("Could not sign out the unverified Firebase session:", error);
        showMessage(authWarning);
      }
      return;
    }

    if (!isAdmin(user)) {
      window.location.replace("team-owner-dashboard.html");
      return;
    }

    showMessage("");
    try {
      await initializeAdminData(initialState, STORAGE_KEY);
      gate.hidden = true;
      document.body.classList.add("firebase-authenticated");
      setSubmitting(false);
      renderAdminProfile(user);
      loadDashboard();
    } catch (error) {
      console.error("Could not load league data from Firestore:", error);
      document.body.classList.remove("firebase-authenticated");
      gate.hidden = false;
      showMessage(getFirestoreErrorMessage(error));
      setSubmitting(false);
    }
  }, (error) => {
    console.error("Could not read Firebase authentication state:", error);
    showMessage("Could not connect to Firebase Authentication. Check your network and Firebase configuration.");
  });
}());
