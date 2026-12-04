(function () {
  const form = document.querySelector("#admin-account-form");
  const message = document.querySelector("#admin-account-message");
  const emailInput = form.querySelector('input[name="email"]');
  const passwordInput = form.querySelector('input[name="password"]');
  const confirmPasswordInput = form.querySelector('input[name="confirmPassword"]');
  const submitButton = form.querySelector('button[type="submit"]');
  const submitLabel = submitButton.querySelector(".login-submit-label");
  const submitArrow = submitButton.querySelector(".login-submit-arrow");
  const submitSpinner = submitButton.querySelector(".login-submit-spinner");

  emailInput.value = window.FIREBASE_ADMIN_EMAIL;

  function showMessage(text, isSuccess) {
    message.textContent = text;
    message.classList.toggle("hidden", !text);
    message.classList.toggle("is-success", Boolean(text) && isSuccess);
  }

  function setSubmitting(isSubmitting) {
    submitButton.disabled = isSubmitting;
    form.setAttribute("aria-busy", String(isSubmitting));
    submitLabel.textContent = isSubmitting ? "Creating account..." : "Create admin account";
    submitArrow.classList.toggle("hidden", isSubmitting);
    submitSpinner.classList.toggle("hidden", !isSubmitting);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const email = emailInput.value.trim();
    if (email.toLocaleLowerCase() !== window.FIREBASE_ADMIN_EMAIL.toLocaleLowerCase()) {
      showMessage(`${window.FIREBASE_ADMIN_EMAIL} is the only authorized Admin email. Use that address or ask the current Admin to authorize a different one.`, false);
      return;
    }
    if (passwordInput.value !== confirmPasswordInput.value) {
      showMessage("The passwords do not match.", false);
      confirmPasswordInput.focus();
      return;
    }

    setSubmitting(true);
    showMessage("", false);
    let registrationApp = null;
    let registrationAuth = null;
    let accountCreated = false;
    let verificationSent = false;
    try {
      registrationApp = firebase.initializeApp(
        window.FIREBASE_CONFIG,
        `admin-registration-${crypto.randomUUID()}`,
      );
      registrationAuth = registrationApp.auth();
      await registrationAuth.setPersistence(firebase.auth.Auth.Persistence.NONE);
      const credential = await registrationAuth.createUserWithEmailAndPassword(email, passwordInput.value);
      accountCreated = true;
      try {
        await credential.user.sendEmailVerification();
        verificationSent = true;
      } catch (error) {
        console.error("Could not send the admin verification email:", error);
        showMessage("The account was created, but the verification email could not be sent. Check Firebase email settings, then sign in to request another link.", false);
      }

      if (verificationSent) {
        form.reset();
        emailInput.value = window.FIREBASE_ADMIN_EMAIL;
        showMessage("Admin account created. Check your inbox or spam folder and verify your email before signing in.", true);
      }
    } catch (error) {
      console.error("Firebase admin account creation failed:", error);
      if (accountCreated) {
        showMessage("The account was created, but setup could not finish. Check your email and Firebase connection before trying again.", false);
      } else if (error.code === "auth/email-already-in-use") {
        showMessage("An account already exists. Return to sign in or use Forgot password.", false);
      } else if (error.code === "auth/weak-password") {
        showMessage("Choose a stronger password with at least 8 characters.", false);
      } else if (error.code === "auth/operation-not-allowed") {
        showMessage("Enable Email/Password sign-in in the Firebase console, then try again.", false);
      } else {
        showMessage("Could not create the admin account. Check your connection and Firebase settings, then try again.", false);
      }
    } finally {
      if (registrationAuth) {
        try {
          await registrationAuth.signOut();
        } catch (error) {
          console.error("Could not sign out the new admin account:", error);
        }
      }
      if (registrationApp) {
        try {
          await registrationApp.delete();
        } catch (error) {
          console.error("Could not close the temporary admin registration app:", error);
        }
      }
      setSubmitting(false);
    }
  });
}());
