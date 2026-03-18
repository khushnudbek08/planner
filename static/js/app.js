(function () {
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
        window.plannerKpiChart = new Chart(canvas.getContext("2d"), {
            type: "line",
            data: {
                labels,
                datasets: [
                    {
                        label: "Daily KPI (%)",
                        data: values,
                        fill: false,
                        tension: 0.3,
                        borderWidth: 2
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        min: 0,
                        max: 100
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

    document.addEventListener("DOMContentLoaded", function () {
        saveBrowserTimezone();
        loadKpiChart();
        cleanupPlaceholderRows();
    });

    document.body.addEventListener("kpi-updated", function () {
        loadKpiChart();
        cleanupPlaceholderRows();
    });

    document.body.addEventListener("htmx:afterSwap", function (event) {
        if (event.target && (event.target.id === "dashboard-root" || event.target.id === "tasks-body")) {
            loadKpiChart();
            cleanupPlaceholderRows();
        }
    });
})();
