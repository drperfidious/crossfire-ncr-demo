(() => {
  const button = document.getElementById("user-button");
  const menu = document.getElementById("user-menu");
  const user = sessionStorage.getItem("user");

  if (!button || !menu) {
    return;
  }

  const sidebar = document.getElementById("sidebar");
  const backdrop = document.getElementById("sidebar-backdrop");
  const menuButton = document.getElementById("menu-button");
  const closeButton = document.getElementById("sidebar-close");
  const userName = document.getElementById("current-user-name");
  const mobileQuery = window.matchMedia("(max-width: 980px)");

  let lastFocused = null;

  if (user && userName && !userName.textContent.trim()) {
    userName.textContent = user;
  }

  function closeMenu() {
    menu.hidden = true;
    button.setAttribute("aria-expanded", "false");
  }

  button.addEventListener("click", () => {
    if (!user) {
      window.location.href = "login.html";
      return;
    }

    const open = menu.hidden;
    menu.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  });

  document.addEventListener("click", event => {
    if (!event.target.closest(".dropdown")) {
      closeMenu();
    }
  });

  document.getElementById("logout")?.addEventListener("click", () => {
    sessionStorage.removeItem("user");
    sessionStorage.removeItem("previewDepartment");
    sessionStorage.removeItem("crossfire-guest-account");
    window.location.href = "login.html";
  });

  function setSidebar(open, returnFocus = false) {
    if (!sidebar) {
      return;
    }

    document.body.classList.toggle("sidebar-open", open);
    // Desktop also uses a hamburger/off-canvas sidebar; keep it out of tab order when closed.
    sidebar.inert = !open;
    for (const element of document.querySelectorAll(".main, .skip-link")) {
      // Mobile overlays content; desktop pushes layout so main stays interactive.
      element.inert = mobileQuery.matches && open;
    }
    menuButton?.setAttribute("aria-expanded", String(open));

    if (open) {
      lastFocused = document.activeElement && document.activeElement !== document.body
        ? document.activeElement
        : menuButton;
      closeButton?.focus();
    } else if (returnFocus) {
      (lastFocused ?? menuButton)?.focus();
      lastFocused = null;
    }
  }

  setSidebar(false);

  menuButton?.addEventListener("click", () => {
    setSidebar(!document.body.classList.contains("sidebar-open"));
  });

  closeButton?.addEventListener("click", () => setSidebar(false, true));
  backdrop?.addEventListener("click", () => setSidebar(false, true));

  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") {
      return;
    }

    if (document.body.classList.contains("sidebar-open")) {
      setSidebar(false, true);
    }

    if (!menu.hidden) {
      closeMenu();
    }
  });

  window.addEventListener("resize", () => {
    if (!mobileQuery.matches) {
      setSidebar(false);
    } else if (!document.body.classList.contains("sidebar-open")) {
      setSidebar(false);
    }
  });
})();
