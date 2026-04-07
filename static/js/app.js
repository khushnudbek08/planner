(function () {
    const THEME_KEY = "planner_assistant_theme";
    const LANGUAGE_KEY = "planner_assistant_language";
    const TRANSLATIONS_URL = "/static/i18n/translations.json";
    const CHART_JS_CDN = "https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js";
    const SUN_ICON = "\u2600";
    const MOON_ICON = "\u263D";

    let translationData = null;
    let translationPromise = null;
    let chartLoadPromise = null;
    let currentLanguage = "en";
    let themeBound = false;

    function languageToLocale(language) {
        const map = {
            en: "en-US",
            ru: "ru-RU",
            ja: "ja-JP",
            uz: "uz-UZ",
        };
        return map[language] || "en-US";
    }

    function getByPath(obj, path) {
        return path.split(".").reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
    }

    async function loadTranslations() {
        if (translationData) {
            return translationData;
        }
        if (!translationPromise) {
            translationPromise = fetch(TRANSLATIONS_URL, {cache: "no-store"})
                .then((response) => {
                    if (!response.ok) {
                        throw new Error("Unable to load translations");
                    }
                    return response.json();
                })
                .then((payload) => {
                    translationData = payload;
                    return payload;
                })
                .catch((error) => {
                    console.warn("Translation load failed", error);
                    translationData = {};
                    return translationData;
                });
        }
        return translationPromise;
    }

    function t(key, language) {
        if (!translationData) {
            return key;
        }
        const langPack = translationData[language] || translationData.en || {};
        const fallback = translationData.en || {};
        return getByPath(langPack, key) || getByPath(fallback, key) || key;
    }

    function applyTheme(mode) {
        const isDark = mode === "dark";
        document.body.classList.toggle("dark-mode", isDark);
        const toggleButton = document.getElementById("theme-toggle");
        if (toggleButton) {
            toggleButton.textContent = isDark ? SUN_ICON : MOON_ICON;
            toggleButton.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
            toggleButton.setAttribute("title", isDark ? "Light mode" : "Dark mode");
        }
    }

    function applyStoredTheme() {
        applyTheme(localStorage.getItem(THEME_KEY) || "light");
    }

    function toggleThemeMode() {
        const next = document.body.classList.contains("dark-mode") ? "light" : "dark";
        localStorage.setItem(THEME_KEY, next);
        applyTheme(next);
    }

    function setupThemeToggle() {
        const btn = document.getElementById("theme-toggle");
        if (!btn || themeBound) {
            return;
        }
        themeBound = true;
        btn.addEventListener("click", toggleThemeMode);
    }

    function updateChartLegendLabel() {
        if (!window.plannerKpiChart || !window.plannerKpiChart.data || !window.plannerKpiChart.data.datasets || !window.plannerKpiChart.data.datasets[0]) {
            return;
        }
        window.plannerKpiChart.data.datasets[0].label = t("chart.daily_kpi", currentLanguage);
        window.plannerKpiChart.update("none");
    }

    function localizeCalendar(language) {
        const locale = languageToLocale(language);

        document.querySelectorAll(".mini-calendar th[data-weekday]").forEach((element) => {
            const weekday = Number(element.dataset.weekday);
            if (!weekday) {
                return;
            }
            const probeDate = new Date(Date.UTC(2024, 0, weekday));
            element.textContent = new Intl.DateTimeFormat(locale, {weekday: "narrow"}).format(probeDate);
        });

        document.querySelectorAll(".calendar-month-label[data-year][data-month]").forEach((element) => {
            const year = Number(element.dataset.year);
            const month = Number(element.dataset.month);
            if (!year || !month) {
                return;
            }
            const monthDate = new Date(Date.UTC(year, month - 1, 1));
            element.textContent = new Intl.DateTimeFormat(locale, {month: "long", year: "numeric"}).format(monthDate);
        });
    }

    function applyTranslations(language) {
        document.querySelectorAll("[data-i18n]").forEach((element) => {
            element.textContent = t(element.dataset.i18n, language);
        });

        document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
            element.setAttribute("placeholder", t(element.dataset.i18nPlaceholder, language));
        });

        document.querySelectorAll("[data-i18n-title]").forEach((element) => {
            element.setAttribute("title", t(element.dataset.i18nTitle, language));
        });

        document.querySelectorAll("[data-i18n-aria-label]").forEach((element) => {
            element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel, language));
        });

        document.querySelectorAll("[data-i18n-confirm]").forEach((element) => {
            element.setAttribute("hx-confirm", t(element.dataset.i18nConfirm, language));
        });

        localizeCalendar(language);
        document.documentElement.lang = language;
        updateChartLegendLabel();
    }

    async function applyLanguage(language, persist) {
        const lang = language || "en";
        await loadTranslations();
        currentLanguage = lang;
        applyTranslations(lang);

        const selector = document.getElementById("language-selector");
        if (selector && selector.value !== lang) {
            selector.value = lang;
        }

        if (persist !== false) {
            localStorage.setItem(LANGUAGE_KEY, lang);
        }
    }

    function setupLanguageSelector() {
        const selector = document.getElementById("language-selector");
        if (!selector || selector.dataset.bound === "true") {
            return;
        }
        selector.dataset.bound = "true";
        selector.addEventListener("change", function () {
            applyLanguage(selector.value, true).catch(() => {
                console.warn("Language switch failed");
            });
        });
    }

    function selectedLanguage() {
        const selector = document.getElementById("language-selector");
        return localStorage.getItem(LANGUAGE_KEY) || (selector ? selector.value : "en") || "en";
    }

    function ensureChartLibrary() {
        if (typeof window.Chart !== "undefined") {
            return Promise.resolve(window.Chart);
        }
        if (chartLoadPromise) {
            return chartLoadPromise;
        }
        chartLoadPromise = new Promise((resolve) => {
            const existing = document.querySelector("script[data-chartjs-loader='1']");
            if (existing) {
                existing.addEventListener("load", () => resolve(window.Chart || null), {once: true});
                existing.addEventListener("error", () => resolve(null), {once: true});
                return;
            }
            const script = document.createElement("script");
            script.src = CHART_JS_CDN;
            script.defer = true;
            script.dataset.chartjsLoader = "1";
            script.onload = () => resolve(window.Chart || null);
            script.onerror = () => resolve(null);
            document.head.appendChild(script);
        });
        return chartLoadPromise;
    }

    window.toggleTheme = toggleThemeMode;

    function getDatesWithTasks() {
        const dashboardRoot = document.getElementById("dashboard-root");
        if (!dashboardRoot) {
            return {};
        }
        const raw = dashboardRoot.dataset.taskDates;
        if (!raw) {
            return {};
        }
        try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === "object" ? parsed : {};
        } catch (err) {
            console.warn("Unable to parse task date map", err);
            return {};
        }
    }

    function parseIsoToLocalDate(isoDate) {
        if (!isoDate || typeof isoDate !== "string") {
            return null;
        }
        const parts = isoDate.split("-");
        if (parts.length !== 3) {
            return null;
        }
        const year = Number(parts[0]);
        const month = Number(parts[1]);
        const day = Number(parts[2]);
        if (!year || !month || !day) {
            return null;
        }
        return new Date(year, month - 1, day);
    }

    function shouldShowIndicator(isoDate, count) {
        if (!count || count < 1) {
            return false;
        }
        const taskDate = parseIsoToLocalDate(isoDate);
        if (!taskDate) {
            return false;
        }
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        return taskDate >= today;
    }

    function applyCalendarTaskIndicators() {
        const datesWithTasks = getDatesWithTasks();
        document.querySelectorAll(".mini-calendar a[data-date]").forEach((link) => {
            const isoDate = link.dataset.date;
            const count = Number(datesWithTasks[isoDate] || 0);
            const show = shouldShowIndicator(isoDate, count);
            link.classList.toggle("has-task", show);
            link.classList.toggle("has-many-tasks", show && count > 3);
        });
    }

    window.getDatesWithTasks = getDatesWithTasks;

    async function saveBrowserTimezone() {
        const plannerPage = document.getElementById("planner-page");
        if (!plannerPage || document.body.dataset.authenticated !== "1") {
            return;
        }
        const endpoint = plannerPage.dataset.timezoneEndpoint;
        if (!endpoint) {
            return;
        }
        const timezoneName = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (!timezoneName) {
            return;
        }
        const cacheKey = "planner_assistant_last_timezone";
        if (localStorage.getItem(cacheKey) === timezoneName) {
            return;
        }
        const body = new URLSearchParams({timezone: timezoneName});
        try {
            const response = await fetch(endpoint, {
                method: "POST",
                headers: {
                    "X-CSRFToken": getCSRFToken(),
                    "Content-Type": "application/x-www-form-urlencoded"
                },
                body
            });
            if (response.ok) {
                localStorage.setItem(cacheKey, timezoneName);
            }
        } catch (err) {
            console.warn("Timezone sync failed", err);
        }
    }

    async function loadKpiChart() {
        const canvas = document.getElementById("kpi-chart");
        if (!canvas) {
            return;
        }
        const ChartLibrary = await ensureChartLibrary();
        if (!ChartLibrary) {
            return;
        }
        const apiUrl = canvas.dataset.apiUrl;
        const start = canvas.dataset.start;
        const end = canvas.dataset.end;
        if (!apiUrl || !start || !end) {
            return;
        }

        const response = await fetch(`${apiUrl}?start=${start}&end=${end}`);
        if (!response.ok) {
            return;
        }
        const payload = await response.json();
        const labels = payload.labels || [];
        const values = payload.kpi_values || [];

        if (window.plannerKpiChart) {
            window.plannerKpiChart.destroy();
        }

        window.plannerKpiChart = new ChartLibrary(canvas.getContext("2d"), {
            type: "line",
            data: {
                labels,
                datasets: [
                    {
                        label: t("chart.daily_kpi", currentLanguage),
                        data: values,
                        fill: false,
                        tension: 0.3,
                        borderWidth: 2,
                        borderColor: "#2a9d8f",
                        backgroundColor: "rgba(42,157,143,0.18)",
                        pointRadius: 2,
                        pointHoverRadius: 3,
                        pointBackgroundColor: "#2a9d8f"
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        labels: {
                            color: "rgba(44,44,44,0.75)",
                            boxWidth: 18
                        }
                    }
                },
                scales: {
                    y: {
                        min: 0,
                        max: 100,
                        grid: {
                            color: "rgba(44,44,44,0.08)"
                        },
                        ticks: {
                            color: "rgba(44,44,44,0.6)"
                        }
                    },
                    x: {
                        grid: {
                            color: "rgba(44,44,44,0.05)"
                        },
                        ticks: {
                            color: "rgba(44,44,44,0.55)"
                        }
                    }
                }
            }
        });
    }

    function cleanupPlaceholderRows() {
        const tbody = document.getElementById("tasks-body");
        if (!tbody) {
            return;
        }
        if (tbody.querySelector("[id^='task-row-']")) {
            tbody.querySelectorAll(".placeholder-row").forEach((row) => row.remove());
        }
    }

    function parseFormError(responseText) {
        if (!responseText) {
            return t("errors.unable_add", currentLanguage);
        }
        try {
            const parsed = JSON.parse(responseText);
            const firstField = Object.keys(parsed)[0];
            if (firstField && parsed[firstField] && parsed[firstField][0] && parsed[firstField][0].message) {
                return parsed[firstField][0].message;
            }
        } catch (err) {
            // Fallback to raw response.
        }
        return responseText;
    }

    function showAddTaskError(message) {
        const errorBox = document.getElementById("add-task-error");
        if (!errorBox) {
            return;
        }
        errorBox.textContent = message;
        errorBox.style.display = "block";
        errorBox.style.color = "#e74c3c";
    }

    function clearAddTaskError() {
        const errorBox = document.getElementById("add-task-error");
        if (!errorBox) {
            return;
        }
        errorBox.textContent = "";
        errorBox.style.display = "none";
    }

    async function refreshDynamicUI() {
        applyStoredTheme();
        setupThemeToggle();
        setupLanguageSelector();
        await applyLanguage(selectedLanguage(), false);
        applyCalendarTaskIndicators();
        await loadKpiChart();
        cleanupPlaceholderRows();
    }

    async function submitAddTaskForm(form) {
        clearAddTaskError();
        const formData = new FormData(form);
        const title = (formData.get("title") || "").toString().trim();
        if (!title) {
            showAddTaskError(t("task.task_title", currentLanguage));
            return;
        }

        const response = await fetch(form.action, {
            method: "POST",
            headers: {
                "X-CSRFToken": getCSRFToken(),
                "HX-Request": "true"
            },
            body: formData
        });

        if (!response.ok) {
            const responseText = await response.text();
            showAddTaskError(parseFormError(responseText));
            return;
        }

        const html = await response.text();
        const dashboardRoot = document.getElementById("dashboard-root");
        if (!dashboardRoot) {
            showAddTaskError(t("errors.unable_add", currentLanguage));
            return;
        }

        dashboardRoot.outerHTML = html;
        await refreshDynamicUI();
    }

    document.addEventListener("DOMContentLoaded", function () {
        refreshDynamicUI().catch(() => {
            console.warn("UI refresh on load failed");
        });
        saveBrowserTimezone();
    });

    document.body.addEventListener("kpi-updated", function () {
        refreshDynamicUI().catch(() => {
            console.warn("UI refresh on KPI update failed");
        });
    });

    document.body.addEventListener("htmx:afterSwap", function () {
        refreshDynamicUI().catch(() => {
            console.warn("UI refresh after swap failed");
        });
    });

    document.body.addEventListener("htmx:beforeRequest", function (event) {
        if (event.detail && event.detail.elt && event.detail.elt.id === "add-task-form") {
            clearAddTaskError();
        }
    });

    document.body.addEventListener("htmx:responseError", function (event) {
        if (!event.detail || !event.detail.elt || event.detail.elt.id !== "add-task-form") {
            return;
        }
        const message = parseFormError(event.detail.xhr ? event.detail.xhr.responseText : "");
        showAddTaskError(message);
    });

    document.addEventListener("change", function (event) {
        const target = event.target;
        if (!(target instanceof HTMLElement)) {
            return;
        }
        if (!target.classList.contains("task-edit-input")) {
            return;
        }
        const formId = target.dataset.editForm;
        if (!formId) {
            return;
        }
        const form = document.getElementById(formId);
        if (form) {
            form.requestSubmit();
        }
    });

    document.addEventListener("submit", function (event) {
        const form = event.target;
        if (!(form instanceof HTMLFormElement) || form.id !== "add-task-form") {
            return;
        }
        event.preventDefault();
        submitAddTaskForm(form).catch((err) => {
            console.warn("Add task submit failed", err);
            showAddTaskError(t("errors.unable_add", currentLanguage));
        });
    }, true);
})();
