(() => {
  "use strict";

  const EXPENSE_CATEGORIES = ["Food", "Shopping", "Transportation", "Entertainment", "Education", "Bills & Utilities", "Healthcare", "Other"];
  const INCOME_CATEGORIES = ["Salary", "Freelancing", "Business", "Gift", "Other"];
  const CATEGORY_COLORS = ["#13967b", "#e7a54a", "#55a8ce", "#e87970", "#6db68e", "#d27db1", "#7891c8", "#a4adbb"];
  const CURRENCIES = {
    INR: { symbol: "₹", locale: "en-IN" },
    USD: { symbol: "$", locale: "en-US" },
    EUR: { symbol: "€", locale: "de-DE" },
    GBP: { symbol: "£", locale: "en-GB" }
  };
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const now = new Date();
  const monthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  const currentMonth = monthKey(now);
  let state = { transactions: [], budgetsByMonth: {}, currency: "INR", theme: "light" };
  let currentUser = null;
  let isGuest = false;
  let budgetMonth = currentMonth;
  let dashboardMonth = currentMonth;
  let reportMonth = currentMonth;
  let activeType = "expense";
  let pendingConfirm = null;
  let settingsWriteQueue = Promise.resolve();
  const charts = {};
  // @include workspace

  function validNonNegative(value) {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : 0;
  }

  function isValidTransaction(item) {
    const categories = item && item.type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    const [year, month, day] = item && typeof item.date === "string" ? item.date.split("-").map(Number) : [];
    const parsedDate = new Date(Date.UTC(year, month - 1, day));
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(item && item.date || "") &&
      parsedDate.getUTCFullYear() === year && parsedDate.getUTCMonth() === month - 1 && parsedDate.getUTCDate() === day;
    return item && typeof item === "object" &&
      typeof item.id === "string" && item.id.length > 0 &&
      typeof item.title === "string" && item.title.trim().length > 0 &&
      Number.isFinite(Number(item.amount)) && Number(item.amount) > 0 &&
      (item.type === "income" || item.type === "expense") &&
      typeof item.category === "string" && categories.includes(item.category) &&
      validDate;
  }

  function normalizeTransactionForMigration(item) {
    const transaction = item && typeof item === "object" ? { ...item } : null;
    if (!transaction) return null;
    const title = typeof transaction.title === "string" ? transaction.title.trim() : "";
    const amount = Number(transaction.amount);
    const category = typeof transaction.category === "string" ? transaction.category : "";
    const date = typeof transaction.date === "string" ? transaction.date : "";
    const notes = typeof transaction.notes === "string" ? transaction.notes.trim() : "";
    const type = transaction.type === "income" || transaction.type === "expense" ? transaction.type : "expense";
    if (!title || !Number.isFinite(amount) || amount <= 0 || !category || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    return {
      ...transaction,
      title,
      amount: Number(amount.toFixed(2)),
      category,
      date,
      notes,
      type
    };
  }

  function dedupeTransactions(items) {
    const seen = new Set();
    return (Array.isArray(items) ? items : []).filter((item) => {
      const normalized = normalizeTransactionForMigration(item);
      if (!normalized) return false;
      const identity = [
        normalized.type,
        normalized.title.toLowerCase(),
        Number(normalized.amount).toFixed(2),
        normalized.category,
        normalized.date,
        normalized.notes.toLowerCase()
      ].join("::");
      if (seen.has(identity)) return false;
      seen.add(identity);
      return true;
    });
  }

  function budgetsFor(month) {
    return state.budgetsByMonth[month] || { monthly: 0, categories: {} };
  }

  async function api(path, options = {}) {
    const requestOptions = {
      method: options.method || "GET",
      credentials: "same-origin",
      headers: { "accept": "application/json", ...(options.body ? { "content-type": "application/json" } : {}), ...(options.headers || {}) },
      ...(options.body ? { body: JSON.stringify(options.body) } : {})
    };
    const owner = currentUser?.id;
    if (owner && options.auth !== false) requestOptions.headers["X-Moneta-User"] = owner;
    let response;
    if (window.Capacitor?.isNativePlatform?.()) {
      if (!window.monetaOrigin) throw new Error("Set MONETA_API_ORIGIN for this Android build.");
      const result = await window.Capacitor.Plugins.CapacitorHttp.request({
        url: window.monetaOrigin + path, method: requestOptions.method,
        headers: requestOptions.headers, data: options.body, connectTimeout: 15000, readTimeout: 20000
      });
      response = new Response(JSON.stringify(result.data), { status: result.status });
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        response = await fetch(path, { ...requestOptions, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    }
    if (owner && owner !== currentUser?.id) throw new Error("Session changed.");
    let payload = {};
    try {
      payload = await response.json();
    } catch (error) {
      if (response.ok) throw new Error("Moneta API unavailable. Use the Pages deployment or npm run dev.");
    }
    if (!payload || typeof payload !== "object") throw new Error("Invalid API response.");
    if (!response.ok) {
      if (response.status === 401 && currentUser && !$("#app-shell").hidden && options.auth !== false) handleSessionExpired();
      const requestError = new Error(payload.error || `Request failed (${response.status}).`);
      requestError.status = response.status;
      throw requestError;
    }
    return payload;
  }

  function saveSettings() {
    if (isGuest) return Promise.resolve();
    const write = settingsWriteQueue.catch(() => {}).then(() => api("/api/settings", {
      method: "PUT",
      body: { currency: state.currency, theme: state.theme }
    }));
    settingsWriteQueue = write;
    return write;
  }

  function handleSessionExpired() {
    currentUser = null;
    $("#app-shell").hidden = true;
    location.reload();
  }

  function authBusy(busy) {
    $$("#auth-screen button").forEach(button => button.disabled = busy);
  }

  function setAuthView(view) {
    const registering = view === "register";
    $("#login-form").hidden = registering;
    $("#register-form").hidden = !registering;
    $("#auth-heading").textContent = registering ? "Create your account" : translate("Welcome back");
    $("#auth-subtitle").textContent = registering ? "Your private finance space starts here." : "Sign in to your private finance dashboard.";
    $("#login-error").textContent = "";
    $("#register-error").textContent = "";
  }

  async function showAuthenticatedApp(user) {
    isGuest = false;
    document.body.classList.remove("guest-mode");
    currentUser = user;
    plans = [];
    await loadBooks(user);
    await syncPlans();
    const [transactionData, budgetData, settingData] = await Promise.all([
      api("/api/transactions"),
      api("/api/budgets"),
      api("/api/settings")
    ]);
    state.transactions = transactionData.transactions;
    overlayPending();
    lastSync = Date.now();
    state.budgetsByMonth = {};
    budgetData.budgets.forEach((budget) => {
      const monthBudgets = state.budgetsByMonth[budget.month] || { monthly: 0, categories: {} };
      if (budget.category) monthBudgets.categories[budget.category] = budget.amount;
      else monthBudgets.monthly = budget.amount;
      state.budgetsByMonth[budget.month] = monthBudgets;
    });
    state.currency = CURRENCIES[settingData.settings.currency] ? settingData.settings.currency : "INR";
    state.theme = settingData.settings.theme === "dark" ? "dark" : "light";
    showWorkspace(user);
    if (pending.length) synchronize();
    offerGuestImport();
  }

  function showWorkspace(user) {
    if(native) reviewInbox().catch(e=>toast(e.message,"error"));
    $("#sidebar-user-name").textContent = user.fullName;
    $("#sidebar-user-email").textContent = user.email;
    $("#profile-name").value = user.fullName;
    $("#profile-email").value = user.email;
    $("#guest-notice").hidden = true;
    $("#logout-button").innerHTML = `${icon("log-out")}<span>Sign out</span>`;
    $("#auth-screen").hidden = true;
    $("#app-shell").hidden = false;
    setTheme(state.theme, false);
    updateCurrencyControls();
    renderAll();
    refreshIcons();
  }

  function showGuestApp() {
    demoMode=false; lastBalance=null;
    $("#migrate").hidden=false;
    $("#guest-notice strong").textContent="Guest mode";
    currentUser = null;
    $("#messages").replaceChildren();$("#ai-consent").checked=false;
    guestBackup=null;
    isGuest = true;
    books = emptyBooks();
    plans = [];
    pending = [];
    enhanced = true;
    document.body.classList.add("guest-mode");
    state = { transactions: [], budgetsByMonth: {}, currency: "INR", theme: "light" };
    dashboardMonth = currentMonth;
    reportMonth = currentMonth;
    $("#sidebar-user-name").textContent = "Guest";
    $("#sidebar-user-email").textContent = "Temporary session";
    $("#logout-button").innerHTML = `${icon("log-out")}<span>Exit guest</span>`;
    $("#guest-notice").hidden = false;
    $("#auth-screen").hidden = true;
    $("#app-shell").hidden = false;
    setPage("dashboard");
    setTheme("light", false);
    updateCurrencyControls();
    renderAll();
    refreshIcons();
  }

  function exitGuestMode() {
    isGuest = false;
    books=emptyBooks();
    plans=[];
    demoMode=false; lastBalance=null;
    $("#messages").replaceChildren();
    document.body.classList.remove("guest-mode");
    currentUser = null;
    state = { transactions: [], budgetsByMonth: {}, currency: "INR", theme: "light" };
    dashboardMonth = currentMonth;
    reportMonth = currentMonth;
    $("#guest-notice").hidden = true;
    $("#app-shell").hidden = true;
    $("#auth-screen").hidden = false;
    $("#logout-button").innerHTML = `${icon("log-out")}<span>Sign out</span>`;
    setTheme("light", false);
    setPage("dashboard");
    setAuthView("login");
    renderAll();
    refreshIcons();
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function categoryColor(category) {
    const pool = category === "Income" ? "#20a879" : CATEGORY_COLORS;
    if (typeof pool === "string") return pool;
    let hash = 0;
    for (let index = 0; index < category.length; index += 1) hash = (hash * 31 + category.charCodeAt(index)) | 0;
    return pool[Math.abs(hash) % pool.length];
  }

  function formatMoney(value, options = {}) {
    if (masked) return "••••";
    const currency = CURRENCIES[state.currency] ? state.currency : "INR";
    const amount = Number.isFinite(Number(value)) ? Number(value) : 0;
    try {
      return new Intl.NumberFormat(language==="en"?CURRENCIES[currency].locale:locale, {
        style: "currency", currency, maximumFractionDigits: 2,
        minimumFractionDigits: 0, ...options
      }).format(amount);
    } catch (error) {
      console.error("Could not format currency:", error);
      return `${CURRENCIES[currency].symbol}${amount.toFixed(2)}`;
    }
  }

  function formatDate(dateString, options = { day: "numeric", month: "short", year: "numeric" }) {
    const date = new Date(`${dateString}T12:00:00`);
    if (Number.isNaN(date.getTime())) return dateString;
    return new Intl.DateTimeFormat(locale, options).format(date);
  }

  function monthDate(value) {
    const [year, month] = value.split("-").map(Number);
    return new Date(year, month - 1, 1);
  }

  function monthLabel(value, options = { month: "long", year: "numeric" }) {
    return new Intl.DateTimeFormat(locale, options).format(monthDate(value));
  }

  function isValidMonthKey(value) {
    if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false;
    const year = Number(value.slice(0, 4));
    return year >= 1900 && year <= 9999;
  }

  function isValidBackupBudget(budget) {
    if (!budget || typeof budget !== "object" || Array.isArray(budget)) return false;
    if (budget.monthly !== undefined && (typeof budget.monthly !== "number" || !Number.isFinite(budget.monthly) || budget.monthly < 0)) return false;
    if (budget.categories === undefined) return true;
    if (!budget.categories || typeof budget.categories !== "object" || Array.isArray(budget.categories)) return false;
    return Object.entries(budget.categories).every(([category, amount]) =>
      EXPENSE_CATEGORIES.includes(category) && typeof amount === "number" && Number.isFinite(amount) && amount >= 0);
  }

  function getMonthTransactions(month, type) {
    return state.transactions.filter((item) => item.date.slice(0, 7) === month && (!type || item.type === type));
  }

  function sum(items) {
    return items.reduce((total, item) => total + Number(item.amount), 0);
  }

  function icon(name, className = "") {
    return `<i data-lucide="${name}"${className ? ` class="${className}"` : ""}></i>`;
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
  }

  function toast(message, type = "success") {
    const region = $("#toast-region");
    const node = document.createElement("div");
    node.className = `toast${type === "error" ? " error" : ""}`;
    node.innerHTML = `${icon(type === "error" ? "circle-alert" : "circle-check")}<span>${escapeHtml(message)}</span>`;
    region.appendChild(node);
    refreshIcons();
    window.setTimeout(() => node.remove(), 3400);
  }

  function categoryOptions(type, selected = "") {
    const categories = type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    return categories.map((category) => `<option value="${escapeHtml(category)}"${category === selected ? " selected" : ""}>${escapeHtml(category)}</option>`).join("");
  }

  function populateCategorySelects() {
    const categorySelect = $("#transaction-category");
    categorySelect.innerHTML = categoryOptions(activeType);
    const previousFilter = $("#category-filter").value;
    const allCategories = [...new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES])].sort((a, b) => a.localeCompare(b));
    $("#category-filter").innerHTML = `<option value="all">All categories</option>${allCategories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join("")}`;
    if (allCategories.includes(previousFilter)) $("#category-filter").value = previousFilter;
  }

  function setTheme(theme, save = true) {
    if (save) { $("#system").checked=false; localStorage.removeItem("follow-system"); }
    if ($("#system").checked) theme = systemTheme.matches ? "dark" : "light";
    const previousTheme = state.theme;
    state.theme = theme === "dark" ? "dark" : "light";
    const requestedTheme = state.theme;
    document.body.classList.toggle("dark", state.theme === "dark");
    $$(".theme-icon").forEach((el) => { el.setAttribute("data-lucide", state.theme === "dark" ? "sun" : "moon"); });
    if (save && currentUser) {
      saveSettings()
        .catch((error) => {
          if (currentUser && state.theme === requestedTheme) {
            state.theme = previousTheme;
            document.body.classList.toggle("dark", state.theme === "dark");
            $$(".theme-icon").forEach((el) => { el.setAttribute("data-lucide", state.theme === "dark" ? "sun" : "moon"); });
            refreshIcons();
            updateCharts();
          }
          toast(error.message, "error");
        });
    }
    refreshIcons();
    updateCharts();
  }

  function updateCurrencyControls() {
    $("#currency-select").value = state.currency;
    $("#settings-currency").value = state.currency;
    $("#amount-symbol").textContent = CURRENCIES[state.currency].symbol;
    $("#budget-symbol").textContent = CURRENCIES[state.currency].symbol;
  }

  function renderEstimate() {
    const month = $("#ai-month").value || currentMonth;
    const limit = budgetsFor(month).monthly;
    const spent = sum(getMonthTransactions(month, "expense"));
    const purchase = Math.max(0, Number($("#purchase").value));
    const bills = plans.filter(p => p.kind === "bill" && !p.paused && p.due.startsWith(month)).sort((a,b) => a.due.localeCompare(b.due));
    const due = sum(bills);
    const remaining = Math.round((limit-spent-due-purchase)*100)/100;
    const row = (label, amount) => `<div class="sim-row"><span>${escapeHtml(label)}</span><strong>${formatMoney(amount)}</strong></div>`;
    $("#estimate").innerHTML = purchaseEstimate(purchase,row)+`
      ${limit ? row("Monthly limit",limit) : ""}
      ${row("Recorded expenses",spent)}
      ${row("Next bills in month",due)}
      ${bills.map(p => row(formatDate(p.due,{month:"short",day:"numeric"}) + " · " + p.title,p.amount)).join("")}
      <div class="sim-result ${limit && remaining < 0 ? "deficit" : ""}">
        <small>${!limit ? "Total with purchase" : remaining < 0 ? "Over budget by" : "Left after purchase"}</small>
        <strong>${formatMoney(limit ? Math.abs(remaining) : spent+due+purchase)}</strong>
      </div>
      <p>${!limit ? "Set a monthly limit to check affordability." : "Includes only recorded expenses and the next scheduled charge per bill in this month."}</p>`;
  }

  function setupAssistant() {
    const threads = $("#threads");
    const log = $("#messages");
    const field = $("#question");
    const month = $("#ai-month");
    month.value = currentMonth;
    month.onchange = () => {
      if (!isValidMonthKey(month.value)) month.value = currentMonth;
      renderEstimate();
    };
    $("#purchase").oninput = $("#buy-date").oninput = renderEstimate;
    $("#adjust-budget").addEventListener("click", () => {
      budgetMonth = $("#budget-month").value = month.value;
      renderBudgets();
    });
    let busy = false;
    function lock(value) {
      busy = value;
      for (const el of $$("#page-ai .chat-card button, #threads, #question, #ai-month")) el.disabled = value;
      log.setAttribute("aria-busy", String(value));
    }
    function welcome() {
      log.innerHTML = `<div class="chat-welcome">${icon("sparkles")}<h2>What’s on your mind?</h2>
        <p>${isGuest ? "Ask for local calculations. Guest conversations are temporary." : "Ask about your budget, savings or spending for the selected month."}</p></div>`;
      refreshIcons();
      $("#remove-thread").hidden = !threads.value;
    }
    function bubble(role, content) {
      const node = document.createElement("div");
      node.className = role === "user" ? "bubble mine" : "bubble";
      node.textContent = content;
      log.append(node);
      log.scrollTop = log.scrollHeight;
      return node;
    }
    function path() {
      return "/api/ai" + (threads.value ? "?id=" + encodeURIComponent(threads.value) : "");
    }
    async function history() {
      const selected = threads.value;
      const { chats } = await api("/api/ai");
      threads.replaceChildren(new Option("New conversation",""), ...chats.map(c => new Option(c.title,c.id)));
      threads.value = chats.some(c => c.id === selected) ? selected : "";
      $("#remove-thread").hidden = !threads.value;
    }
    async function run(action) {
      if (busy) return;
      lock(true);
      try { await action(); }
      catch (error) { toast(error.message,"error"); }
      finally { lock(false); }
    }
    $("#new-thread").onclick = () => {
      threads.value = "";
      field.value = "";
      welcome();
      field.focus();
    };
    threads.onchange = () => run(async () => {
      field.value = "";
      welcome();
      if (!threads.value) return;
      const { messages } = await api(path());
      log.replaceChildren();
      for (const m of messages) bubble(m.role,m.content);
    });
    $("#remove-thread").onclick = () => {
      const target = path();
      requestConfirmation("Permanently delete this conversation and its messages?", "Delete chat", () => run(async () => {
        await api(target,{ method:"DELETE" });
        threads.selectedOptions[0].remove();
        threads.value = "";
        welcome();
      }));
    };
    $("#ask").onsubmit = event => {
      event.preventDefault();
      const message = field.value.trim();
      if (!message) return;
      run(async () => {
        $(".chat-welcome",log)?.remove();
        const sent = bubble("user",message);
        const pending = bubble("assistant","Reviewing your month…");
        field.value = "";
        try {
          if (!$("#ai-consent").checked) {
            const reply = calculateReply(message, month.value);
            if (reply || !enhanced || isGuest) {
              pending.textContent = reply || "Ask about your spending, subscriptions or daily allowance.";
              return;
            }
          }
          const result = await api(path(), { method:"POST",body:{message,month:month.value,consent:$("#ai-consent").checked} });
          pending.textContent = result.reply;
          log.scrollTop = log.scrollHeight;
          if (!threads.value) threads.add(new Option(message.slice(0,65),result.id),1);
          threads.value = result.id;
          $("#remove-thread").hidden = false;
        } catch (error) {
          sent.remove();
          pending.remove();
          field.value = message;
          throw error;
        }
      });
    };
    field.onkeydown = e => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        $("#ask").requestSubmit();
      }
    };
    for (const button of $$(".suggestions button")) button.onclick = () => {
      field.value = button.textContent;
      field.focus();
    };
    return () => {
      renderEstimate();
      if (!log.childElementCount || $(".chat-welcome",log)) welcome();
      if (isGuest) { lock(false); $("#threads").disabled=true; $("#ai-consent").checked=false; }
      else {
        if ($("#chat-disclosure").hidden) lock(false);
        run(history);
      }
      $("#chat-disclosure").hidden = isGuest;
    };
  }

  function setupShortcuts() {
    const dialog = $("#commands");
    const search = $("#command-search");
    const list = $("#command-results");
    const actions = $$(".nav-link").map(link => [link.querySelector("span").textContent, () => setPage(link.dataset.nav)]);
    actions.push(["Add transaction", () => openTransactionModal()], ["Export filtered CSV", exportCsv],
      ["Switch theme", () => $("#theme-toggle").click()]);
    function filter() {
      const query = search.value.toLowerCase().trim();
      list.replaceChildren();
      const matches = actions.filter(([label]) => label.toLowerCase().includes(query));
      if (query) {
        const records = state.transactions.filter(item => item.title.toLowerCase().includes(query)).slice(0,6);
        for (const item of records) matches.push([item.title + " · " + formatMoney(item.amount) + " · " + item.date, () => openTransactionModal(item)]);
      }
      for (const [label,action] of matches) {
        const button = document.createElement("button");
        button.textContent = label;
        button.onclick = () => { dialog.close(); action(); };
        list.append(button);
      }
      if (!matches.length) list.textContent = "No matches";
    }
    $("#quick-search").onclick = () => {
      search.value = "";
      filter();
      dialog.showModal();
      search.focus();
    };
    $("#command-close").onclick = () => dialog.close();
    search.oninput = filter;
    search.onkeydown = e => {
      if (e.key === "Enter") list.firstElementChild?.click();
    };
    document.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !$("#app-shell").hidden && !$(".modal-backdrop.open")) {
        e.preventDefault();
        if (!dialog.open) $("#quick-search").click();
      }
    });
  }

  let openAssistant;
  function setPage(name) {
    const fromDashboard = $("#page-dashboard").classList.contains("active");
    const pageName = name;
    $$(".page-section").forEach((section) => section.classList.toggle("active", section.id === `page-${pageName}`));
    $$(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.nav === pageName));
    $$(".dock button").forEach(el=>el.classList.toggle("active",el.dataset.nav===name));
    const crumbs = { tools:"Money tools", wallets:"Accounts", ai: "AI Assistant", dashboard: "Overview", transactions: "Transactions", budgets: "Budgets", reports: "Reports", plans: "Goals & bills", settings: "Settings" };
    $("#page-crumb").textContent = crumbs[pageName] || "Overview";
    $("#sidebar").classList.remove("open");
    $("#mobile-backdrop").classList.remove("open");
    window.scrollTo({ top: 0, behavior: "smooth" });
    if(pageName==="dashboard") updateCharts();
    if (pageName === "ai") openAssistant();
    if (pageName === "reports") updateReports();
    if (pageName === "budgets" && fromDashboard) {
      $("#budget-month").value = budgetMonth = dashboardMonth;
      renderBudgets();
    }
    refreshIcons();
  }

  let plans = [];

  async function syncPlans() {
    try {
      let result;
      do {
        result = await api("/api/plans", { method: "POST", body: { action: "sync" } });
      } while (result.more);
      plans = result.plans;
      $("#plan-status").textContent = "";
    } catch (error) {
      if (error.status === 401) throw error;
      $("#plan-status").textContent = error.message;
    }
  }

  function renderPlans() {
    $("#plan-status").hidden = isGuest;
    $("#page-plans .plan-grid").hidden = isGuest;
    if (isGuest) {
      $("#plan-status").hidden = false;
      $("#plan-status").textContent = "Sign in to save goals and schedule monthly expenses.";
      return;
    }
    const cost=sum(plans.filter(p=>p.kind==="bill"&&!p.paused));
    $("#bill-totals").innerHTML=line("Monthly",formatMoney(cost))+line("Annual at current rates",formatMoney(cost*12))+"<small>Stopping tracking does not cancel your subscription with the provider.</small>";
    for (const kind of ["goal", "bill"]) {
      const entries = plans.filter(plan => plan.kind === kind);
      const goal = kind === "goal";
      $("#" + kind + "s").innerHTML = entries.map(plan => `
        <div class="plan-entry">
          <strong>${escapeHtml(plan.title)} · ${formatMoney(plan.amount)}</strong>
          ${goal ? `<p>${formatMoney(plan.saved)} saved · ${Math.round(plan.saved / plan.amount * 100)}%</p>
            ${goalForecast(plan)}
            ${books.history.filter(h=>h.goal===plan.id).map(h=>'<small class="line">'+new Date(h.recorded*1000).toLocaleDateString()+' · '+(h.delta>0?'Contribution ':'Withdrawal ')+formatMoney(Math.abs(h.delta)/100)+'</small>').join("")}
            <progress value="${plan.saved}" max="${plan.amount}" aria-label="Savings progress"></progress>
            <form data-progress="${plan.id}">
              <input class="select-control" aria-label="Total saved" type="number" name="saved" min="0" step=".01" value="${plan.saved}" required>
              <button class="button button-secondary">Update saved</button>
            </form>` : `<p>${escapeHtml(plan.category)} · ${plan.paused?"Paused":"Next on "+formatDate(plan.due)}</p>
              ${enhanced?`<div class="line"><button class="text-button" data-schedule="${plan.id}" data-action="${plan.paused?"resume":"pause"}">${plan.paused?"Resume":"Pause"}</button>
              ${plan.paused?"":`<button class="text-button" data-schedule="${plan.id}" data-action="pay">Record paid today</button>`}</div>`:""}`}
          <button class="text-button" data-remove="${plan.id}">${goal ? "Remove goal" : "Stop future charges"}</button>
        </div>`).join("") || '<p class="heading-subtitle">No ' + (goal ? "goals" : "expenses") + ' yet.</p>';
    }
  }

  async function changePlan(body, form) {
    const button = form?.querySelector("button");
    if (button) button.disabled = true;
    try {
      if (pending.length || syncing) throw Error("Sync your pending transactions first.");
      await api("/api/plans", { method: "POST", body });
      if(enhanced) books = await api("/api/wallets");
      form?.reset();
      await syncPlans();
      state.transactions = (await api("/api/transactions")).transactions;
      renderAll();
    } catch (error) {
      toast(error.message, "error");
    } finally {
      if (button) button.disabled = false;
    }
  }

  function setupPlans() {
    $("#bill-category").innerHTML = categoryOptions("expense");
    $("#page-plans").addEventListener("submit", event => {
      event.preventDefault();
      const form = event.target;
      const values = Object.fromEntries(new FormData(form));
      const id = form.dataset.progress;
      changePlan(id ? { action: "progress", id, saved: Number(values.saved) } :
        { action: "create", kind: form.id, ...values, amount: Number(values.amount) }, form);
    });
    $("#page-plans").addEventListener("click", event => {
      const schedule=event.target.closest("[data-schedule]");
      if(schedule){
        const p=plans.find(p=>p.id===schedule.dataset.schedule);
        const action=schedule.dataset.action;
        if(action==="pay") requestConfirmation("Record this payment now and advance the schedule by one month?","Record",()=>changePlan({id:p.id,due:p.due,action}));
        else changePlan({id:p.id,due:p.due,action});
      }
      const id = event.target.closest("[data-remove]")?.dataset.remove;
      if (id) requestConfirmation("Remove this plan? Past transactions will stay in your history.", "Remove", () => changePlan({ action: "remove", id }));
    });
  }

  function renderDashboard() {
    renderBooks();
    renderTools();
    const monthTransactions = scoped(getMonthTransactions(dashboardMonth));
    const budgets = budgetsFor(dashboardMonth);
    const income = sum(monthTransactions.filter((item) => item.type === "income"));
    const expenses = sum(monthTransactions.filter((item) => item.type === "expense"));
    const totalBalance = balance($("#scope").value);
    const allSpent = sum(getMonthTransactions(dashboardMonth,"expense"));
    const budgetRemaining = budgets.monthly - allSpent;
    renderHero(monthTransactions);
    $("#current-month-label").textContent = monthLabel(dashboardMonth);
    $("#dashboard-month").value = dashboardMonth;
    animateBalance(totalBalance);
    $("#total-income").textContent = formatMoney(income);
    $("#total-expenses").textContent = formatMoney(expenses);
    $("#monthly-savings").textContent = formatMoney(income - expenses);
    const monthlyBudget = budgets.monthly;
    const percent = monthlyBudget > 0 ? Math.round((allSpent / monthlyBudget) * 100) : 0;
    $("#budget-used").textContent = formatMoney(allSpent);
    $("#budget-total").textContent = monthlyBudget > 0 ? formatMoney(monthlyBudget) : "no limit";
    $("#budget-left").textContent = monthlyBudget > 0
      ? (budgetRemaining >= 0 ? `${formatMoney(budgetRemaining)} remaining` : `${formatMoney(Math.abs(budgetRemaining))} over budget`)
      : "Set a monthly budget";
    $("#budget-percent").textContent = `${percent}%`;
    const budgetProgress = $("#budget-progress");
    budgetProgress.style.width = `${Math.min(percent, 100)}%`;
    budgetProgress.className = percent >= 100 ? "over" : percent >= 80 ? "warning" : "";
    renderDonut();

    const recent = scoped(state.transactions).sort((a, b) => b.date.localeCompare(a.date) || (b.clock||"").localeCompare(a.clock||"")).slice(0, 4);
    $("#recent-transactions").innerHTML = recent.length
      ? recent.map((item) => transactionRow(item, false)).join("")
      : `<div class="empty-inline">No transactions yet. Add one to get started.</div>`;
    $("#transaction-count").textContent = String(state.transactions.length);
    $("#summary-note").innerHTML = income || expenses
      ? `${icon("lightbulb")}<span>${expenses > income ? "Your spending is higher than income this month. Consider reviewing your budget." : `You have ${formatMoney(income - expenses)} left after expenses this month.`}</span>`
      : `${icon("lightbulb")}<span>Start adding transactions to get your monthly insights.</span>`;
    updateCharts();
    refreshIcons();
  }

  function monthlyBudgetValue() {
    return validNonNegative(budgetsFor(dashboardMonth).monthly);
  }

  function transactionRow(item, withActions = true) {
    const symbol = {Food:"utensils",Shopping:"shopping-bag",Transportation:"bus",Education:"book",Healthcare:"heart-pulse",Entertainment:"film","Bills & Utilities":"receipt"}[item.category] || (item.type === "income" ? "arrow-down-left" : "arrow-up-right");
    const detail = [item.category,item.payment,item.clock].filter(Boolean).map(escapeHtml).join(" · ");
    const amountClass = item.type === "income" ? "income-amount" : "";
    if (!withActions) {
      return `<button class="transaction-row" data-edit="${escapeHtml(item.id)}"><span class="transaction-symbol">${icon(symbol)}</span><span class="transaction-main"><strong>${escapeHtml(item.title)}</strong><small>${detail} · ${formatDate(item.date, { day: "numeric", month: "short" })}</small></span><span class="transaction-amount ${amountClass}">${item.type === "income" ? "+" : "−"}${formatMoney(item.amount)}</span></button>`;
    }
    return `<tr>
      <td><div class="table-transaction"><input class="selection" type="checkbox" aria-label="Select ${escapeHtml(item.title)}" value="${escapeHtml(item.id)}"><span class="transaction-symbol">${icon(symbol)}</span><span><strong>${escapeHtml(item.title)}</strong><small>${detail}</small></span></div></td>
      <td><span class="category-chip">${escapeHtml(item.category)}</span></td>
      <td>${formatDate(item.date)}</td><td>${escapeHtml(item.notes || "—")}</td>
      <td class="table-amount ${amountClass}">${item.type === "income" ? "+" : "−"}${formatMoney(item.amount)}</td>
      <td><div class="row-actions"><button class="row-action" data-edit="${escapeHtml(item.id)}" aria-label="Edit ${escapeHtml(item.title)}" title="Edit">${icon("pencil")}</button><button class="row-action delete" data-delete="${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.title)}" title="Delete">${icon("trash-2")}</button></div></td>
    </tr>`;
  }

  function filteredTransactions() {
    const query = $("#transaction-search").value.trim().toLocaleLowerCase();
    const type = $("#type-filter").value;
    const category = $("#category-filter").value;
    const selectedMonth = $("#date-filter").value;
    const minimum = Number($("#minimum").value || 0);
    const maximum = Number($("#maximum").value || Infinity);
    const sort = $("#sort-filter").value;
    let items = state.transactions.filter((item) => {
      const matchesQuery = !query || [item.title, item.category, item.notes || "", item.payment || ""].some((value) => value.toLocaleLowerCase().includes(query));
      return matchesQuery && item.amount >= minimum && item.amount <= maximum && (type === "all" || item.type === type) && (category === "all" || item.category === category) && (!selectedMonth || item.date.slice(0, 7) === selectedMonth);
    });
    items.sort((a, b) => {
      if (sort === "oldest") return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
      if (sort === "highest") return Number(b.amount) - Number(a.amount) || b.date.localeCompare(a.date);
      if (sort === "lowest") return Number(a.amount) - Number(b.amount) || b.date.localeCompare(a.date);
      return b.date.localeCompare(a.date) || b.id.localeCompare(a.id);
    });
    return items;
  }

  function renderTransactions() {
    $("#select-all").checked=false;
    $("#selected-csv").disabled=true;
    const items = filteredTransactions();
    $("#transaction-table-body").innerHTML = items.map((item) => transactionRow(item)).join("");
    const empty = $("#transactions-empty");
    empty.style.display = items.length ? "none" : "flex";
    $("#transaction-result-count").textContent = `Showing ${items.length} of ${state.transactions.length} transaction${state.transactions.length === 1 ? "" : "s"}`;
    refreshIcons();
  }

  function renderBudgets() {
    const budgets = budgetsFor(budgetMonth);
    const spent = sum(getMonthTransactions(budgetMonth, "expense"));
    const monthlyBudget = budgets.monthly;
    forecast();
    $("#budgets-total").textContent = formatMoney(monthlyBudget);
    $("#budgets-spent").textContent = formatMoney(spent);
    $("#budgets-remaining").textContent = monthlyBudget > 0 ? formatMoney(monthlyBudget - spent) : "—";
    $("#budgets-period").textContent = monthLabel(budgetMonth);
    $("#budgets-month-label").textContent = monthLabel(budgetMonth);
    $("#budgets-spent-caption").textContent = monthlyBudget > 0 ? `${Math.round(spent / monthlyBudget * 100)}% of total budget` : "Across all categories";
    $("#budgets-remaining-caption").textContent = monthlyBudget > 0 ? (spent > monthlyBudget ? "You are over your monthly limit" : "Available for the rest of the month") : "Set a limit to track progress";

    $("#category-budgets-list").innerHTML = EXPENSE_CATEGORIES.map((category) => {
      const amount = sum(getMonthTransactions(budgetMonth, "expense").filter((item) => item.category === category));
      const limit = validNonNegative(budgets.categories[category]);
      const percent = limit > 0 ? Math.round(amount / limit * 100) : 0;
      const progressClass = percent >= 100 ? "over" : percent >= 80 ? "warning" : "";
      return `<div class="category-budget-row">
        <div class="category-budget-head"><span class="category-budget-name"><i class="category-color-dot" style="background:${categoryColor(category)}"></i><span><strong>${escapeHtml(category)}</strong><small>${limit > 0 ? `${formatMoney(amount)} spent` : `${formatMoney(amount)} spent this month`}</small></span></span>
          ${limit > 0 ? `<span class="category-budget-stat"><strong>${formatMoney(amount)}</strong> / ${formatMoney(limit)}</span>` : `<span class="category-unset">No limit</span>`}</div>
        ${limit > 0 ? `<div class="progress-track category-progress"><span class="${progressClass}" style="width:${Math.min(percent, 100)}%"></span></div><div class="category-budget-meta"><span>${amount > limit ? `${formatMoney(amount - limit)} over limit` : `${formatMoney(limit - amount)} remaining`}</span><span>${percent}%</span></div>` : ""}
      </div>`;
    }).join("");
    refreshIcons();
  }

  function chartOptions() {
    const dark = document.body.classList.contains("dark");
    const tickColor = dark ? "#8791a3" : "#929bad";
    const gridColor = dark ? "#2b3240" : "#edf0f5";
    return {
      responsive: true, maintainAspectRatio: false,
      interaction: { intersect: false, mode: "index" },
      plugins: {
        legend: { display: false },
        tooltip: { backgroundColor: dark ? "#2a3040" : "#202636", padding: 10, titleFont: { family: "Manrope", size: 10 }, bodyFont: { family: "Manrope", size: 10 }, displayColors: true }
      },
      scales: {
        x: { grid: { display: false }, border: { display: false }, ticks: { color: tickColor, font: { family: "Manrope", size: 9 }, maxRotation: 0 } },
        y: { beginAtZero: true, border: { display: false }, grid: { color: gridColor }, ticks: { color: tickColor, font: { family: "Manrope", size: 9 }, maxTicksLimit: 5, callback: (value) => compactMoney(value) } }
      }
    };
  }

  function compactMoney(value) {
    const symbol = CURRENCIES[state.currency].symbol;
    if (Math.abs(value) >= 1000000) return `${symbol}${(value / 1000000).toFixed(1)}m`;
    if (Math.abs(value) >= 1000) return `${symbol}${(value / 1000).toFixed(0)}k`;
    return `${symbol}${value}`;
  }

  function drawChart(key, canvasId, type, data, options, hasData, emptyId) {
    const empty = document.getElementById(emptyId);
    const canvas = document.getElementById(canvasId);
    hasData = hasData && !masked;
    if (!window.Chart) {
      empty.textContent = hasData ? "Charts are unavailable while offline. Your data is saved." : "Add transactions to see your insights.";
      empty.style.display = "flex";
      canvas.style.visibility = "hidden";
      return;
    }
    canvas.style.visibility = hasData ? "visible" : "hidden";
    empty.textContent = "Add transactions to see your insights.";
    empty.style.display = hasData ? "none" : "flex";
    if (charts[key]) charts[key].destroy();
    if (!hasData) return;
    options.animation = matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 520 };
    charts[key] = new Chart(canvas, { type, data, options });
  }

  function updateCharts() {
    if (!$("#overview-chart")) return;
    const {labels,income,expenses,activeDays} = cashFlow();
    drawChart("overview", "overview-chart", "line", {
      labels, datasets: [
        { label: "Income", data: income, borderColor: "#20a879", backgroundColor: "rgba(32,168,121,.08)", pointRadius: 0, pointHoverRadius: 4, fill: true, tension: .38, borderWidth: 2 },
        { label: "Expenses", data: expenses, borderColor: "#e77869", backgroundColor: "rgba(231,120,105,.07)", pointRadius: 0, pointHoverRadius: 4, fill: true, tension: .38, borderWidth: 2 }
      ]
    }, { ...chartOptions(), scales: { ...chartOptions().scales, x: { ...chartOptions().scales.x, ticks: { ...chartOptions().scales.x.ticks, callback: (value, index) => labels[index] || "" } } } }, activeDays.length > 0, "overview-chart-empty");
    updateReportsCharts();
  }

  function previousMonths(month, count) {
    const start = monthDate(month);
    return Array.from({ length: count }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth() - (count - 1 - index), 1);
      return monthKey(date);
    });
  }

  function inspectCategory(category) {
    clearFilters();
    $("#type-filter").value = "expense";
    $("#category-filter").value = category;
    $("#date-filter").value = reportMonth;
    renderTransactions();
    setPage("transactions");
  }

  function updateReportsCharts() {
    if (!$("#page-reports").classList.contains("active")) return;
    const selectedItems = getMonthTransactions(reportMonth);
    const base = monthDate(reportMonth);
    const days = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    const daily = Array(days).fill(0);
    selectedItems.filter((item) => item.type === "expense").forEach((item) => { daily[Number(item.date.slice(8, 10)) - 1] += Number(item.amount); });
    const hasExpenses = daily.some((value) => value > 0);
    const labels = daily.map((_, index) => (index % 4 === 0 || index === days - 1 ? String(index + 1) : ""));
    drawChart("spending", "spending-chart", "bar", {
      labels, datasets: [{ label: "Expenses", data: daily, backgroundColor: "rgba(231,120,105,.78)", hoverBackgroundColor: "#e77869", borderRadius: 4, maxBarThickness: 15 }]
    }, chartOptions(), hasExpenses, "spending-chart-empty");

    const months = previousMonths(reportMonth, 6);
    const monthlyIncome = months.map((month) => sum(getMonthTransactions(month, "income")));
    const monthlyExpenses = months.map((month) => sum(getMonthTransactions(month, "expense")));
    drawChart("comparison", "comparison-chart", "bar", {
      labels: months.map((month) => monthLabel(month, { month: "short" })),
      datasets: [
        { label: "Income", data: monthlyIncome, backgroundColor: "rgba(32,168,121,.78)", borderRadius: 4, maxBarThickness: 22 },
        { label: "Expenses", data: monthlyExpenses, backgroundColor: "rgba(231,120,105,.78)", borderRadius: 4, maxBarThickness: 22 }
      ]
    }, chartOptions(), monthlyIncome.some(Boolean) || monthlyExpenses.some(Boolean), "comparison-chart-empty");

    const categories = {};
    selectedItems.filter((item) => item.type === "expense").forEach((item) => { categories[item.category] = (categories[item.category] || 0) + Number(item.amount); });
    const categoryEntries = Object.entries(categories).sort((a, b) => b[1] - a[1]);
    drawChart("category", "category-chart", "doughnut", {
      labels: categoryEntries.map(([category]) => category),
      datasets: [{ data: categoryEntries.map(([, amount]) => amount), backgroundColor: categoryEntries.map(([category]) => categoryColor(category)), borderWidth: 0, hoverOffset: 4 }]
    }, { responsive: true, maintainAspectRatio: false, cutout: "70%",
      onClick: (_, hits) => {
        if (hits.length) inspectCategory(categoryEntries[hits[0].index][0]);
      },
      plugins: { legend: { display: false }, tooltip: chartOptions().plugins.tooltip } }, categoryEntries.length > 0, "category-chart-empty");
    $("#category-legend").innerHTML = categoryEntries.map(([category, amount]) => `<button class="category-legend-item" data-category="${escapeHtml(category)}"><i class="category-color-dot" style="background:${categoryColor(category)}"></i>${escapeHtml(category)} · ${Math.round(amount/sum(getMonthTransactions(reportMonth,"expense"))*100)}% · ${formatMoney(amount)}</button>`).join("");

    const weekly = [0, 0, 0, 0, 0];
    selectedItems.filter((item) => item.type === "expense").forEach((item) => { weekly[Math.min(4, Math.floor((Number(item.date.slice(8, 10)) - 1) / 7))] += Number(item.amount); });
    drawChart("weekly", "weekly-chart", "bar", {
      labels: ["Week 1", "Week 2", "Week 3", "Week 4", "Week 5"],
      datasets: [{ label: "Expenses", data: weekly, backgroundColor: ["#13967b", "#13967b", "#13967b", "#13967b", "#13967b"], borderRadius: 5, maxBarThickness: 38 }]
    }, chartOptions(), weekly.some(Boolean), "weekly-chart-empty");
  }

  function updateReports() {
    renderCalendar();
    renderRange();
    $("#report-month").value = reportMonth;
    const selected = getMonthTransactions(reportMonth);
    const expenses = selected.filter((item) => item.type === "expense");
    const income = sum(selected.filter((item) => item.type === "income"));
    const spent = sum(expenses);
    const categoryTotals = {};
    expenses.forEach((item) => { categoryTotals[item.category] = (categoryTotals[item.category] || 0) + Number(item.amount); });
    const top = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1])[0];
    const prior = previousMonths(reportMonth, 2)[0];
    const priorSpent = sum(getMonthTransactions(prior, "expense"));
    const change = spent - priorSpent;
    $("#comparison").textContent = priorSpent
      ? change === 0 ? `Spending matches the full ${monthLabel(prior)} total.` : `Spending is ${formatMoney(Math.abs(change))} ${change > 0 ? "above" : "below"} the full ${monthLabel(prior)} total of ${formatMoney(priorSpent)}.`
      : top ? `${top[0]} accounts for ${Math.round(top[1] / spent * 100)}% of your spending this month.` : "Add expenses to compare monthly spending.";
    $("#top-category").textContent = top ? top[0] : "—";
    $("#top-category-amount").textContent = top ? formatMoney(top[1]) : "No spending yet";
    const currentDate = monthDate(reportMonth);
    const elapsedDays = reportMonth === currentMonth ? now.getDate() : new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate();
    $("#daily-average").textContent = formatMoney(elapsedDays > 0 ? spent / elapsedDays : 0);
    $("#report-savings").textContent = formatMoney(income - spent);
    $("#savings-rate").textContent = income > 0 ? `${Math.round(((income - spent) / income) * 100)}% savings rate` : "Income less expenses";
    updateReportsCharts();
  }

  function openModal(id) {
    const modal = document.getElementById(id);
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    const firstInput = modal.querySelector("input:not([type=hidden]), select, button");
    if (firstInput) window.setTimeout(() => firstInput.focus(), 30);
  }

  function closeModal(modal) {
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    if (!$(".modal-backdrop.open")) document.body.style.overflow = "";
  }

  function openTransactionModal(item = null) {
    $("#transaction-form").reset();
    $("#form-error").textContent = "";
    $("#transaction-id").value = item?.id || "";
    $("#transaction-modal-title").textContent = translate(item?.id ? "Edit transaction" : "Add transaction");
    $("#save-transaction").innerHTML = `${icon("check")}${item?.id ? "Save changes" : translate("Save transaction")}`;
    activeType = item ? item.type : "expense";
    $$(".type-option").forEach((button) => button.classList.toggle("selected", button.dataset.type === activeType));
    $("#transaction-type").value = activeType;
    $("#transaction-title").value = item ? item.title : "";
    $("#transaction-amount").value = item ? item.amount : "";
    $("#transaction-date").value = item ? item.date : Finance.day();
    $("#transaction-notes").value = item ? item.notes || "" : "";
    populateCategorySelects();
    if (item) $("#transaction-category").value = item.category;
    updateCurrencyControls();
    fillEntry(item);
    openModal("transaction-modal");
    setTimeout(()=>$("#transaction-amount").focus(),60);
    refreshIcons();
  }

  async function saveTransaction(event) {
    event.preventDefault();
    const title = $("#transaction-title").value.trim() || $("#transaction-category").value;
    const amount = Number($("#transaction-amount").value);
    const date = $("#transaction-date").value;
    const category = $("#transaction-category").value;
    const id = $("#transaction-id").value;
    if (!title) return showFormError("Please enter a transaction title.");
    if (!Number.isFinite(amount) || amount <= 0) return showFormError("Enter an amount greater than zero.");
    if (amount > 9999999999.99) return showFormError("That amount is too large.");
    if (!date || Number.isNaN(new Date(`${date}T12:00:00`).getTime())) return showFormError("Choose a valid transaction date.");
    if (!(activeType === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).includes(category)) return showFormError("Choose a valid category.");
    const transaction = {
      id: id || (window.crypto && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`),
      wallet:$("#wallet").value, payment:$("#payment").value, clock:$("#clock").value,
      revision: Number($("#transaction-id").dataset.revision)||undefined,
      title, amount, type: activeType, category, date, notes: $("#transaction-notes").value.trim()
    };
    try {
      if ($("#save-transaction").disabled) return;
      $("#save-transaction").disabled = true;
      const existingIndex = state.transactions.findIndex(t=>t.id===id);
      if(id && existingIndex<0) throw Error("This transaction was removed. Close the form and refresh.");
      if(id && state.transactions[existingIndex].revision!==transaction.revision) throw Error("This transaction changed. Reopen it to review the latest version.");
      const saved=await writeEntry(transaction,existingIndex<0?"POST":"PUT");
      if ($("#keep-photo").checked && $("#photo").files[0]) await receiptStore("save",saved?.id||transaction.id,$("#photo").files[0]).catch(()=>toast("Saved without receipt. Storage unavailable.","error"));
      if (detection) await reviewInbox(detection).catch(()=>toast("Saved. Dismiss the notification manually.","error"));
      native?.Haptics?.impact({style:"Light"});
      closeModal($("#transaction-modal"));
      renderAll();
      toast(existingIndex >= 0 ? "Transaction updated." : "Transaction added.");
    } catch (error) {
      showFormError(error.message);
    } finally { $("#save-transaction").disabled=false; }
  }

  function showFormError(message) {
    $("#form-error").textContent = message;
    $("#form-error").focus();
  }

  function requestConfirmation(message, acceptText, callback) {
    $("#confirm-message").textContent = message;
    $("#confirm-accept").textContent = acceptText;
    pendingConfirm = callback;
    openModal("confirm-modal");
  }

  function askDelete(id) {
    const item = state.transactions.find((transaction) => transaction.id === id);
    if (!item) return;
    requestConfirmation(`Delete “${item.title}”? This transaction will be permanently removed.`, "Delete", async () => {
      try {
        await writeEntry(item,"DELETE");
        await receiptStore("remove",item.id).catch(()=>toast("Local receipt could not be removed.","error"));
        renderAll();
        toast("Transaction deleted.");
        const undo=document.createElement("button");
        undo.className="text-button";
        undo.textContent="Undo";
        undo.onclick=async()=>{
          undo.disabled=true;
          try { await writeEntry({...item,id:crypto.randomUUID(),revision:undefined},"POST"); renderAll(); }
          catch(e){toast(e.message,"error");}
        };
        $("#toast-region").lastElementChild?.append(undo);
      } catch (error) {
        toast(error.message, "error");
      }
    });
  }

  function openBudgetModal() {
    const budgets = budgetsFor(budgetMonth);
    $("#budget-form").dataset.month = budgetMonth;
    $("#monthly-budget-input").value = budgets.monthly || "";
    $("#category-budget-inputs").innerHTML = EXPENSE_CATEGORIES.map((category) => `<div class="category-budget-field"><label for="category-budget-${slug(category)}">${escapeHtml(category)}</label><input id="category-budget-${slug(category)}" data-budget-category="${escapeHtml(category)}" type="number" min="0" step="0.01" inputmode="decimal" placeholder="No limit" value="${budgets.categories[category] || ""}"></div>`).join("");
    updateCurrencyControls();
    openModal("budget-modal");
  }

  function slug(value) {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  async function saveBudgets(event) {
    event.preventDefault();
    const monthlyText = $("#monthly-budget-input").value.trim();
    const monthly = monthlyText === "" ? 0 : Number(monthlyText);
    if (!Number.isFinite(monthly) || monthly < 0) return toast("Enter a valid monthly budget.", "error");
    const categories = {};
    let invalid = false;
    $$("[data-budget-category]").forEach((input) => {
      const raw = input.value.trim();
      if (!raw) return;
      const amount = Number(raw);
      if (!Number.isFinite(amount) || amount < 0) invalid = true;
      else if (amount > 0) categories[input.dataset.budgetCategory] = amount;
    });
    if (invalid) return toast("Category budgets must be zero or a positive amount.", "error");
    const month = $("#budget-form").dataset.month || currentMonth;
    try {
      const monthBudgets = { monthly: 0, categories: {} };
      if (isGuest) {
        monthBudgets.monthly = monthly;
        monthBudgets.categories = categories;
      } else {
        const result = await api("/api/budgets", { method: "POST", body: { month, monthly, categories } });
        result.budgets.forEach((budget) => {
          if (budget.category) monthBudgets.categories[budget.category] = budget.amount;
          else monthBudgets.monthly = budget.amount;
        });
      }
      state.budgetsByMonth[month] = monthBudgets;
      closeModal($("#budget-modal"));
      renderAll();
      toast("Budgets saved.");
    } catch (error) {
      toast(error.message, "error");
    }
  }

  function csvEscape(value) {
    let text = String(value ?? "");
    if (/^\s*[=+\-@\t\r\n]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  async function downloadFile(filename, contents, type) {
    if (window.Capacitor?.isNativePlatform?.()) {
      try {
        const { Filesystem, Share } = window.Capacitor.Plugins;
        if (!Filesystem || !Share) throw new Error("Install Capacitor Filesystem and Share to export files.");
        const file = await Filesystem.writeFile({ directory: "CACHE", path: filename, data: contents, encoding: "utf8" });
        await Share.share({ files: [file.uri], title: filename });
      } catch (error) {
        toast(error.message, "error");
      }
      return;
    }
    const blob = new Blob([contents], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Download started.");
  }

  function offerLegacyBackup() {
    try {
      const saved = localStorage.getItem("moneta-expense-tracker-v1");
      if (!saved) return;
      const legacyData = JSON.parse(saved);
      if (!legacyData || !Array.isArray(legacyData.transactions)) return;
      $("#legacy-recovery").hidden = false;
      $("#export-legacy-backup").addEventListener("click", () => {
        downloadFile("moneta-previous-local-data.json", saved, "application/json");
      }, { once: true });
    } catch (error) {
      console.error("Could not inspect previous local Moneta data.");
    }
  }

  function exportCsv(selected) {
    const rows = [["Date", "Type", "Title", "Category", "Amount", "Notes"]];
    (Array.isArray(selected)?selected:filteredTransactions().filter(t=>!(selected instanceof Set)||selected.has(t.id))).forEach((item) => rows.push([item.date, item.type, item.title, item.category, item.amount, item.notes || ""]));
    const csv = `\uFEFF${rows.map((row) => row.map(csvEscape).join(",")).join("\r\n")}`;
    downloadFile(`moneta-transactions-${currentMonth}.csv`, csv, "text/csv;charset=utf-8");
  }

  function exportJson() {
    const backup = {
      app: "mtrx",
      version: 2,
      exportedAt: new Date().toISOString(),
      transactions: state.transactions,
      accounts: books, plans,
      budgetsByMonth: state.budgetsByMonth,
      budgets: budgetsFor(currentMonth),
      currency: state.currency,
      theme: state.theme
    };
    downloadFile(`moneta-backup-${currentMonth}.json`, JSON.stringify(backup, null, 2), "application/json");
  }

  function importJsonFile(file) {
    if (!file) return;
    if (demoMode) return toast("Leave the sample workspace before importing.","error");
    if (file.size > 5_000_000) {
      toast("Backup file must be smaller than 5 MB.", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      let backup;
      try {
        backup = JSON.parse(String(reader.result));
      } catch (error) {
        console.error("Invalid JSON backup:", error);
        toast("That file is not valid JSON.", "error");
        return;
      }
      if (!backup || !Array.isArray(backup.transactions)) {
        toast("This file is not a valid Moneta backup.", "error");
        return;
      }
      const transactionsValid = backup.transactions.length <= 5000 && backup.transactions.every(isValidTransaction);
      if (!transactionsValid) {
        toast("The backup contains invalid transactions or exceeds the 5,000 transaction import limit.", "error");
        return;
      }
      const importTransactions = dedupeTransactions(backup.transactions);
      const duplicateCount = backup.transactions.length - importTransactions.length;
      const budgetsByMonth = backup.budgetsByMonth && typeof backup.budgetsByMonth === "object"
        ? backup.budgetsByMonth
        : backup.budgets && typeof backup.budgets === "object"
          ? { [currentMonth]: backup.budgets }
          : {};
      if (Object.keys(budgetsByMonth).length > 120 || Object.entries(budgetsByMonth).some(([month, budget]) => !isValidMonthKey(month) || !isValidBackupBudget(budget))) {
        toast("The backup contains invalid budget months.", "error");
        return;
      }
      const guestImport = isGuest;
      requestConfirmation(
        guestImport
          ? `Transactions will be added to this temporary guest session, and matching budgets and preferences will be replaced. Nothing will be saved after you leave.${duplicateCount ? ` ${duplicateCount} duplicate transaction(s) will be ignored.` : ""}`
          : `Transactions will be added to your account. Budgets for matching months and your currency/theme settings will be updated. Existing transactions will not be removed.${duplicateCount ? ` ${duplicateCount} duplicate transaction(s) will be ignored.` : ""}`,
        "Import backup",
        async () => {
        try {
          if (guestImport) {
            state.transactions.push(...importTransactions.map((item) => ({
              ...item,
              id: window.crypto && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
            })));
            Object.entries(budgetsByMonth).forEach(([month, budget]) => {
              const categories = budget && budget.categories && typeof budget.categories === "object"
                ? Object.fromEntries(Object.entries(budget.categories).filter(([category, amount]) => EXPENSE_CATEGORIES.includes(category) && Number.isFinite(Number(amount)) && Number(amount) > 0))
                : {};
              state.budgetsByMonth[month] = { monthly: validNonNegative(budget && budget.monthly), categories };
            });
            state.currency = CURRENCIES[backup.currency] ? backup.currency : state.currency;
            state.theme = backup.theme === "dark" ? "dark" : "light";
            setTheme(state.theme, false);
            updateCurrencyControls();
            renderAll();
            toast("Backup loaded for this temporary session only.");
            return;
          }
          for (const item of importTransactions) {
            const { title, amount, type, category, date, notes = "" } = item;
            await api("/api/transactions", { method: "POST", body: { title, amount, type, category, date, notes } });
          }
          for (const [month, budget] of Object.entries(budgetsByMonth)) {
            const monthly = validNonNegative(budget && budget.monthly);
            const categories = budget && budget.categories && typeof budget.categories === "object"
              ? Object.fromEntries(Object.entries(budget.categories).filter(([category, amount]) => EXPENSE_CATEGORIES.includes(category) && Number.isFinite(Number(amount)) && Number(amount) > 0))
              : {};
            await api("/api/budgets", { method: "POST", body: { month, monthly, categories } });
          }
          const currency = CURRENCIES[backup.currency] ? backup.currency : state.currency;
          const theme = backup.theme === "dark" ? "dark" : "light";
          await api("/api/settings", { method: "PUT", body: { currency, theme } });
          const [transactionData, budgetData] = await Promise.all([api("/api/transactions"), api("/api/budgets")]);
          state.transactions = transactionData.transactions;
    overlayPending();
    lastSync = Date.now();
          state.budgetsByMonth = {};
          budgetData.budgets.forEach((item) => {
            const monthBudgets = state.budgetsByMonth[item.month] || { monthly: 0, categories: {} };
            if (item.category) monthBudgets.categories[item.category] = item.amount;
            else monthBudgets.monthly = item.amount;
            state.budgetsByMonth[item.month] = monthBudgets;
          });
          state.currency = currency;
          state.theme = theme;
          setTheme(theme, false);
          updateCurrencyControls();
          renderAll();
          toast("Backup imported. Transactions were added without removing existing records.");
        } catch (error) {
          if (guestImport) {
            toast(`Backup import stopped: ${error.message}`, "error");
            return;
          }
          try {
            const [transactionData, budgetData] = await Promise.all([api("/api/transactions"), api("/api/budgets")]);
            state.transactions = transactionData.transactions;
    overlayPending();
    lastSync = Date.now();
            state.budgetsByMonth = {};
            budgetData.budgets.forEach((item) => {
              const monthBudgets = state.budgetsByMonth[item.month] || { monthly: 0, categories: {} };
              if (item.category) monthBudgets.categories[item.category] = item.amount;
              else monthBudgets.monthly = item.amount;
              state.budgetsByMonth[item.month] = monthBudgets;
            });
            renderAll();
          } catch (refreshError) {
            console.error("Could not refresh data after a partial import.");
          }
          toast(`Backup import stopped: ${error.message}`, "error");
        }
      });
    };
    reader.onerror = () => {
      console.error("Could not read selected backup file:", reader.error);
      toast("Could not read that file.", "error");
    };
    reader.readAsText(file);
  }

  function clearFilters() {
    $("#transaction-search").value = "";
    $("#type-filter").value = "all";
    $("#category-filter").value = "all";
    $("#date-filter").value = "";
    $("#minimum").value = $("#maximum").value = "";
    $("#sort-filter").value = "newest";
    renderTransactions();
  }

  function renderAll() {
    cacheWorkspace().catch(e=>toast(e.message,"error"));
    renderEstimate();
    renderPlans();
    renderDashboard();
    renderTransactions();
    renderBudgets();
    updateReports();
    updateCurrencyControls();
  }

  function attachEvents() {
    $$("[data-auth-view]").forEach((button) => button.addEventListener("click", () => setAuthView(button.dataset.authView)));
    $("#guest-mode-button").addEventListener("click", showGuestApp);
    $("#login-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      $("#login-error").textContent = "";
      try {
        authBusy(true);
        const result = await api("/api/auth/login", {
          method: "POST",
          auth: false,
          body: { email: $("#login-email").value, password: $("#login-password").value, rememberMe: $("#remember-me").checked }
        });
        $("#login-form").reset();
        await showAuthenticatedApp(result.user);
      } catch (error) {
        currentUser = null;
        $("#login-error").textContent = error.message;
      } finally {
        authBusy(false);
      }
    });
    $("#register-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      $("#register-error").textContent = "";
      if ($("#register-password").value !== $("#register-confirm").value) {
        $("#register-error").textContent = "Passwords do not match.";
        return;
      }
      try {
        authBusy(true);
        const result = await api("/api/auth/register", {
          method: "POST",
          auth: false,
          body: {
            fullName: $("#register-name").value,
            email: $("#register-email").value,
            password: $("#register-password").value,
            confirmPassword: $("#register-confirm").value
          }
        });
        const importing=Boolean(guestBackup);
        $("#register-form").reset();
        await showAuthenticatedApp(result.user);
        if(!importing && enhanced) onboarding();
      } catch (error) {
        currentUser = null;
        $("#register-error").textContent = error.message;
      } finally {
        authBusy(false);
      }
    });
    $("#logout-button").addEventListener("click", async () => {
      if (isGuest) {
        exitGuestMode();
        toast("Guest session ended. Changes were not saved.");
        return;
      }
      try {
        await signOut(false);
        location.reload();
      } catch (error) {
        toast(error.message, "error");
      }
    });
    $$(".nav-link, [data-nav]").forEach((element) => element.addEventListener("click", () => setPage(element.dataset.nav)));
    $("#quick-add").addEventListener("click", () => openTransactionModal());
    $("#add-transaction").addEventListener("click", () => openTransactionModal());
    $$("[data-add-first]").forEach((button) => button.addEventListener("click", () => openTransactionModal()));
    $("#transaction-form").addEventListener("submit", saveTransaction);
    $$(".type-option").forEach((button) => button.addEventListener("click", () => {
      activeType = button.dataset.type;
      $("#transaction-type").value = activeType;
      $$(".type-option").forEach((option) => option.classList.toggle("selected", option === button));
      const selectedCategory = $("#transaction-category").value;
      $("#transaction-category").innerHTML = categoryOptions(activeType);
      const previousCategories = activeType === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
      if (previousCategories.includes(selectedCategory)) $("#transaction-category").value = selectedCategory;
    }));
    $$("[data-close-modal]").forEach((button) => button.addEventListener("click", () => closeModal(button.closest(".modal-backdrop"))));
    $$(".modal-backdrop").forEach((backdrop) => backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) closeModal(backdrop);
    }));
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        const opened = $(".modal-backdrop.open");
        if (opened) closeModal(opened);
        $("#sidebar").classList.remove("open");
        $("#mobile-backdrop").classList.remove("open");
      }
    });
    $("#transaction-search").addEventListener("input", renderTransactions);
    for (const input of $$("#minimum, #maximum")) input.addEventListener("input", renderTransactions);
    ["type-filter", "category-filter", "date-filter", "sort-filter"].forEach((id) => $(`#${id}`).addEventListener("change", renderTransactions));
    $("#transaction-table-body").addEventListener("click", (event) => {
      const edit = event.target.closest("[data-edit]");
      const remove = event.target.closest("[data-delete]");
      if (edit) openTransactionModal(state.transactions.find((item) => item.id === edit.dataset.edit));
      if (remove) askDelete(remove.dataset.delete);
    });
    $("#clear-filters").addEventListener("click", clearFilters);
    $("#export-csv").addEventListener("click", exportCsv);
    $("#budget-month").value = budgetMonth;
    $("#budget-month").addEventListener("change", event => {
      budgetMonth = event.target.value || currentMonth;
      event.target.value = budgetMonth;
      renderBudgets();
      refreshIcons();
    });
    $("#edit-budget").addEventListener("click", openBudgetModal);
    $("#budget-tip-action").addEventListener("click", openBudgetModal);
    $("#budget-form").addEventListener("submit", saveBudgets);
    $("#dashboard-month").addEventListener("change", (event) => {
      if (/^\d{4}-\d{2}$/.test(event.target.value)) {
        dashboardMonth = event.target.value;
        renderDashboard();
      }
    });
    $("#report-month").addEventListener("change", (event) => {
      if (/^\d{4}-\d{2}$/.test(event.target.value)) {
        reportMonth = event.target.value;
        updateReports();
      }
    });
    $("#currency-select").addEventListener("change", (event) => changeCurrency(event.target.value));
    $("#settings-currency").addEventListener("change", (event) => changeCurrency(event.target.value));
    $("#theme-toggle").addEventListener("click", () => setTheme(state.theme === "dark" ? "light" : "dark"));
    $("#settings-theme").addEventListener("click", () => setTheme(state.theme === "dark" ? "light" : "dark"));
    $("#export-json").addEventListener("click", exportJson);
    $("#import-json").addEventListener("click", () => $("#import-file").click());
    $("#import-file").addEventListener("change", (event) => {
      importJsonFile(event.target.files[0]);
      event.target.value = "";
    });
    $("#clear-data").addEventListener("click", () => requestConfirmation(
      isGuest
        ? "Clear all transactions, wallets, transfers, budgets and plans from this temporary guest session? This cannot be undone."
        : "This permanently removes all transactions, wallets, transfers, budgets and plans in your account. Your account and preferences will remain.",
      "Clear financial data",
      async () => {
      try {
        if (!isGuest) await api("/api/account/data", { method: "DELETE", body: {} });
        await receiptStore("clear").catch(()=>toast("Unable to remove local receipts.","error"));
        books=emptyBooks(); pending=[]; plans = [];
        state.transactions = [];
        state.budgetsByMonth = {};
        dashboardMonth = currentMonth;
        reportMonth = currentMonth;
        renderAll();
        clearFilters();
        toast("Your financial data has been cleared.");
      } catch (error) {
        toast(error.message, "error");
      }
      }
    ));
    $("#confirm-cancel").addEventListener("click", () => {
      closeModal($("#confirm-modal"));
      pendingConfirm = null;
    });
    $("#confirm-accept").addEventListener("click", () => {
      const callback = pendingConfirm;
      pendingConfirm = null;
      closeModal($("#confirm-modal"));
      if (callback) callback();
    });
    setupPlans();
    openAssistant = setupAssistant();
    setupShortcuts();
    $("#copy-budget").onclick = () => {
      const prior = previousMonths(budgetMonth,2)[0];
      const source = budgetsFor(prior);
      if (!source.monthly && !Object.keys(source.categories).length) return toast("No limits saved for " + monthLabel(prior), "error");
      $("#monthly-budget-input").value = source.monthly || "";
      $$("[data-budget-category]").forEach(input => {
        input.value = source.categories[input.dataset.budgetCategory] || "";
      });
      toast("Copied limits from " + monthLabel(prior) + ". Review before saving.");
    };
    $("#category-legend").addEventListener("click", event => {
      const button = event.target.closest("[data-category]");
      if (button) inspectCategory(button.dataset.category);
    });
    $("#mobile-menu").addEventListener("click", () => {
      $("#sidebar").classList.add("open");
      $("#mobile-backdrop").classList.add("open");
    });
    $("#mobile-backdrop").addEventListener("click", () => {
      $("#sidebar").classList.remove("open");
      $("#mobile-backdrop").classList.remove("open");
    });
    $("#profile-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      $("#profile-error").textContent = "";
      if (isGuest) {
        $("#profile-error").textContent = "Sign in to update account details.";
        return;
      }
      try {
        const result = await api("/api/account/profile", {
          method: "PUT",
          body: { fullName: $("#profile-name").value, email: $("#profile-email").value, password: $("#email-password").value }
        });
        currentUser = result.user;
        $("#email-password").value="";
        $("#sidebar-user-name").textContent = currentUser.fullName;
        $("#sidebar-user-email").textContent = currentUser.email;
        toast("Profile updated.");
      } catch (error) {
        $("#profile-error").textContent = error.message;
      }
    });
    $("#password-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      $("#password-error").textContent = "";
      if (isGuest) {
        $("#password-error").textContent = "Sign in to change your password.";
        return;
      }
      try {
        await api("/api/auth/change-password", {
          method: "POST",
          body: {
            currentPassword: $("#current-password").value,
            newPassword: $("#new-password").value,
            confirmPassword: $("#confirm-new-password").value
          }
        });
        $("#password-form").reset();
        toast("Password updated. Other sessions have been signed out.");
      } catch (error) {
        $("#password-error").textContent = error.message;
      }
    });
    $("#delete-account").addEventListener("click", () => {
      if (isGuest) return;
      $("#delete-account-form").reset();
      $("#delete-account-error").textContent = "";
      openModal("account-delete-modal");
    });
    $("#delete-account-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      $("#delete-account-error").textContent = "";
      if (isGuest) {
        $("#delete-account-error").textContent = "Sign in to delete an account.";
        return;
      }
      try {
        await api("/api/account", { method: "DELETE", body: { password: $("#delete-account-password").value } });
        await clearCache();
        location.reload();
      } catch (error) {
        $("#delete-account-error").textContent = error.message;
      }
    });
  }

  async function changeCurrency(currency) {
    if (!CURRENCIES[currency]) return;
    if (currency!==state.currency && (state.transactions.length||plans.length||books.wallets.length) && !confirm("Show existing amounts in "+currency+" without changing the numbers? No exchange rate is applied.")) return updateCurrencyControls();
    const previous = state.currency;
    state.currency = currency;
    updateCurrencyControls();
    try {
      await saveSettings();
      updateCurrencyControls();
      renderAll();
    } catch (error) {
      if (currentUser && state.currency === currency) state.currency = previous;
      updateCurrencyControls();
      toast(error.message, "error");
    }
  }

  async function initialize() {
    populateCategorySelects();
    attachEvents();
    setupWorkspace();
    authBusy(true);
    offerLegacyBackup();
    $("#today-label").textContent = `YOUR MONEY, AT A GLANCE · ${new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(now).toUpperCase()}`;
    $("#dashboard-month").value = dashboardMonth;
    $("#report-month").value = reportMonth;
    refreshIcons();
    try {
      await initializeNative();
      const { user } = await api("/api/auth/me", { auth: false });
      await showAuthenticatedApp(user);
    } catch (error) {
      if ((!error.status || error.status>=500) && await openOffline()) return;
      currentUser = null;
      if (error.status === 401 && /expired|changed/i.test(error.message)) {
        $("#login-error").textContent = "Your session changed or expired. Please sign in again.";
      }
      if (error.status !== 401) {
        $("#login-error").textContent = error.message;
        toast(error.message, "error");
      }
      $("#auth-screen").hidden = false;
      $("#app-shell").hidden = true;
      setTheme("light", false);
    } finally {
      authBusy(false);
    }
  }

  initialize();
})();
