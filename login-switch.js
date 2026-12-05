(function () {
  const buttons = [...document.querySelectorAll("[data-login-target]")];
  const panels = buttons
    .map((button) => document.getElementById(button.getAttribute("aria-controls")))
    .filter(Boolean);

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const targetPanel = document.getElementById(button.getAttribute("aria-controls"));
      if (!targetPanel) return;

      panels.forEach((panel) => {
        const isSelected = panel === targetPanel;
        panel.hidden = !isSelected;
        panel.classList.toggle("is-active", isSelected);
      });
      buttons.forEach((item) => {
        item.setAttribute("aria-expanded", String(item === button));
      });

      const emailInput = targetPanel.querySelector('input[name="email"]');
      if (emailInput) emailInput.focus();
    });
  });
}());
