(function () {
  const { auth } = window.MathKortaFirebase;
  const form = document.querySelector("#team-owner-login-form");
  const message = document.querySelector("#team-owner-login-message");
  const forgotButton = document.querySelector("#team-owner-forgot-password");

  function showMessage(text, isSuccess) {
    message.textContent = text;
    message.classList.toggle("hidden", !text);
    message.classList.toggle("is-success", Boolean(text) && isSuccess);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    const email = String(values.get("email")).trim();
    const adminEmail = String(window.FIREBASE_ADMIN_EMAIL || "").trim();
    if (adminEmail && email.toLocaleLowerCase() === adminEmail.toLocaleLowerCase()) {
      showMessage("This is an Admin account. Please use the Admin Login form.", false);
      return;
    }

    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    showMessage("", false);
    try {
      await auth.signInWithEmailAndPassword(
        email,
        String(values.get("password")),
      );
    } catch (error) {
      console.error("Team Owner sign-in failed:", error);
      showMessage("Could not sign in. Check your email and password.", false);
    } finally {
      submit.disabled = false;
    }
  });

  forgotButton.addEventListener("click", async () => {
    const email = form.elements.email;
    if (!email.reportValidity()) return;
    forgotButton.disabled = true;
    showMessage("", false);
    try {
      await auth.sendPasswordResetEmail(email.value.trim());
      showMessage("If an account exists for that email, a password reset link has been sent.", true);
    } catch (error) {
      if (error.code === "auth/user-not-found") {
        showMessage("If an account exists for that email, a password reset link has been sent.", true);
      } else {
        console.error("Team Owner password reset failed:", error);
        showMessage("Could not send a password reset email. Check the address and try again.", false);
      }
    } finally {
      forgotButton.disabled = false;
    }
  });
}());
