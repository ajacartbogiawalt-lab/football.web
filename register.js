const { initialState, DEFAULT_PLAYER_CATEGORY } = window.MathKortaShared;
const englishDigits = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const formatNumber = (value) => window.MathKortaI18n?.formatNumber(value) || englishDigits.format(value);
const $ = (selector) => document.querySelector(selector);
let publicSettings = null;

function updateRegistrationFeeLabel(settings) {
  try {
    if (!settings) throw new Error("Firebase থেকে লিগের তথ্য পাওয়া যায়নি।");
    publicSettings = settings;
    $("#registration-fee-amount").textContent = `৳${formatNumber(settings.playerRegistrationFee)}`;
    document.querySelectorAll("[data-league-name]").forEach((element) => {
      element.textContent = settings.leagueName || initialState.settings.leagueName;
    });
    document.querySelectorAll("[data-league-logo]").forEach((image) => {
      const logo = typeof settings.leagueLogo === "string" ? settings.leagueLogo : "";
      image.src = logo;
      image.hidden = !logo;
      image.previousElementSibling.hidden = Boolean(logo);
    });
    document.querySelectorAll("[data-season-name]").forEach((element) => {
      element.textContent = settings.seasonName || initialState.settings.seasonName;
    });
  } catch (error) {
    console.error("রেজিস্ট্রেশন ফি পড়া যায়নি:", error);
    showError("Firebase থেকে লিগের তথ্য পড়া যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।");
  }
}

function compressPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("শুধু ছবি আপলোড করা যাবে।"));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      reject(new Error("ছবির সাইজ ১২ MB-এর কম হতে হবে।"));
      return;
    }
    createImageBitmap(file).then((bitmap) => {
      const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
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
      resolve(canvas.toDataURL("image/webp", 0.75));
    }).catch(() => reject(new Error("ছবিটি খোলা যায়নি। অন্য ছবি দিয়ে চেষ্টা করুন।")));
  });
}

function showError(message) {
  const error = $("#registration-error");
  error.textContent = message;
  error.classList.toggle("hidden", !message);
}

$("#public-player-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  let registrationFee;
  try {
    publicSettings = await window.MathKortaFirebase.getPublicSettings();
    registrationFee = publicSettings.playerRegistrationFee;
    if (!Number.isInteger(registrationFee) || registrationFee < 0) {
      throw new Error("রেজিস্ট্রেশন ফি সঠিক নয়। অ্যাডমিনকে জানানো হয়েছে।");
    }
    $("#registration-fee-amount").textContent = `৳${formatNumber(registrationFee)}`;
  } catch (error) {
    console.error("রেজিস্ট্রেশন ফি পড়া যায়নি:", error);
    showError("Firebase থেকে রেজিস্ট্রেশন ফি পড়া যায়নি। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।");
    return;
  }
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
    approvalStatus: "pending",
    registrationFee,
    paymentStatus: "unpaid",
    createdAt: Date.now(),
    photo: null,
  };
  const submitButton = $('button[type="submit"]', form);
  submitButton.disabled = true;
  showError("");
  try {
    const file = values.get("photo");
    if (file?.size) player.photo = await compressPhoto(file);
    await window.MathKortaFirebase.submitRegistration(player);
    form.classList.add("hidden");
    const successMessage = $("#registration-success-message");
    const playerName = document.createElement("span");
    playerName.dataset.localeSkip = "";
    playerName.textContent = player.name;
    successMessage.replaceChildren(
      playerName,
      document.createTextNode(", your registration was submitted. Registration fee: ৳"),
      document.createTextNode(formatNumber(registrationFee)),
      document.createTextNode(". The player will be added to the draft after payment verification and admin approval."),
    );
    $("#registration-success").classList.remove("hidden");
  } catch (error) {
    console.error("Player registration failed:", error);
    showError(error instanceof Error ? error.message : "Registration could not be saved. Please try again.");
  } finally {
    submitButton.disabled = false;
  }
});

$("#register-another").addEventListener("click", () => {
  $("#public-player-form").reset();
  $("#public-player-form").classList.remove("hidden");
  $("#registration-success").classList.add("hidden");
  showError("");
  $('input[name="name"]').focus();
});

window.MathKortaFirebase.watchPublicSettings((settings, error) => {
  if (error) {
    showError("Firebase থেকে লিগের তথ্য পড়া যায়নি। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।");
    return;
  }
  if (settings) updateRegistrationFeeLabel(settings);
});
window.addEventListener("mathkorta:languagechange", () => {
  if (publicSettings) updateRegistrationFeeLabel(publicSettings);
});
