(function () {
    const TEST_PREFIX = "[PlannerUITests]";

    function logAction(actionName) {
        console.log("ACTION:", actionName);
    }

    function fail(message, error) {
        if (error) {
            console.error(TEST_PREFIX, message, error);
        } else {
            console.error(TEST_PREFIX, message);
        }
        return false;
    }

    function pass(message) {
        console.log(TEST_PREFIX, message);
        return true;
    }

    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    async function waitFor(conditionFn, timeoutMs = 6000, stepMs = 120) {
        const started = Date.now();
        while (Date.now() - started < timeoutMs) {
            try {
                if (conditionFn()) {
                    return true;
                }
            } catch (err) {
                // keep polling
            }
            await sleep(stepMs);
        }
        return false;
    }

    function getKpiText() {
        const kpiEl = document.getElementById("daily-kpi-summary");
        return kpiEl ? kpiEl.textContent.replace(/\s+/g, " ").trim() : "";
    }

    function getTaskRows() {
        return Array.from(document.querySelectorAll("#tasks-body tr[id^='task-row-']"));
    }

    async function testLanguageSwitch() {
        logAction("language_switch");
        const selector = document.getElementById("language-selector");
        if (!selector) {
            return fail("Language selector not found.");
        }

        const sampleTextEl = document.querySelector("[data-i18n='task.add']") || document.querySelector("[data-i18n='nav.today']");
        if (!sampleTextEl) {
            return fail("No translatable element found.");
        }

        const before = sampleTextEl.textContent.trim();
        const targetLang = selector.value === "ja" ? "en" : "ja";
        selector.value = targetLang;
        selector.dispatchEvent(new Event("change", {bubbles: true}));

        const changed = await waitFor(() => sampleTextEl.textContent.trim() !== before, 5000);
        if (!changed) {
            return fail("UI text did not update immediately after language change.");
        }

        const stored = localStorage.getItem("planner_assistant_language");
        if (stored !== targetLang) {
            return fail(`Language was not saved to localStorage. Expected "${targetLang}", got "${stored}".`);
        }

        return pass("Language switch updates UI text and persists selection.");
    }

    async function testThemeToggle() {
        logAction("theme_toggle");
        const btn = document.getElementById("theme-toggle");
        if (!btn) {
            return fail("Theme toggle button not found.");
        }

        const beforeIsDark = document.body.classList.contains("dark-mode");
        btn.click();
        await sleep(160);
        const afterIsDark = document.body.classList.contains("dark-mode");
        if (beforeIsDark === afterIsDark) {
            return fail("Theme toggle did not change body dark-mode class.");
        }

        const expectedStored = afterIsDark ? "dark" : "light";
        const stored = localStorage.getItem("planner_assistant_theme");
        if (stored !== expectedStored) {
            return fail(`Theme preference was not persisted. Expected "${expectedStored}", got "${stored}".`);
        }

        return pass("Theme toggles body class and persists in localStorage.");
    }

    async function testAddTask() {
        logAction("add_task");
        const form = document.getElementById("add-task-form");
        if (!form) {
            return fail("Add task form not found.");
        }

        const titleInput = form.querySelector("input[name='title']");
        const commentInput = form.querySelector("input[name='comment']");
        const timeInput = form.querySelector("input[name='time']");
        if (!titleInput || !commentInput || !timeInput) {
            return fail("Add task inputs are missing.");
        }

        const beforeRows = getTaskRows().length;
        const beforeKpi = getKpiText();
        const uniq = `UI Test Task ${Date.now()}`;
        titleInput.value = uniq;
        commentInput.value = "from ui test";
        timeInput.value = "";

        form.requestSubmit();

        const rowAdded = await waitFor(() => getTaskRows().length >= beforeRows + 1, 7000);
        if (!rowAdded) {
            return fail("Task row did not appear after Add Task submit.");
        }

        const titleCleared = await waitFor(() => {
            const liveForm = document.getElementById("add-task-form");
            const liveTitle = liveForm ? liveForm.querySelector("input[name='title']") : null;
            return liveTitle && liveTitle.value.trim() === "";
        }, 3000);
        if (!titleCleared) {
            return fail("Add task title input was not cleared after success.");
        }

        const afterKpi = getKpiText();
        if (!afterKpi) {
            return fail("KPI summary is missing after adding task.");
        }
        if (beforeKpi === afterKpi) {
            console.warn(TEST_PREFIX, "KPI text did not change after Add Task (possible if KPI ratio remains numerically unchanged).");
        }

        return pass("Add Task creates a new row, clears input, and refreshes KPI area.");
    }

    async function testCheckboxToggle() {
        logAction("checkbox_toggle");
        const row = getTaskRows()[0];
        if (!row) {
            return fail("No task rows available for checkbox toggle test.");
        }

        const checkbox = row.querySelector("input[type='checkbox']");
        if (!checkbox) {
            return fail("Checkbox not found in task row.");
        }

        const beforeChecked = checkbox.checked;
        const beforeKpi = getKpiText();
        const beforeChartSnapshot = JSON.stringify((window.plannerKpiChart && window.plannerKpiChart.data && window.plannerKpiChart.data.datasets && window.plannerKpiChart.data.datasets[0] && window.plannerKpiChart.data.datasets[0].data) || []);

        checkbox.click();

        const toggled = await waitFor(() => {
            const liveRow = document.getElementById(row.id);
            if (!liveRow) {
                return false;
            }
            const liveCheckbox = liveRow.querySelector("input[type='checkbox']");
            return liveCheckbox && liveCheckbox.checked !== beforeChecked;
        }, 7000);

        if (!toggled) {
            return fail("Checkbox toggle did not update task completion state.");
        }

        const afterKpi = getKpiText();
        if (!afterKpi || afterKpi === beforeKpi) {
            return fail("KPI did not update after checkbox toggle.");
        }

        const chartChanged = await waitFor(() => {
            if (!window.plannerKpiChart || !window.plannerKpiChart.data || !window.plannerKpiChart.data.datasets || !window.plannerKpiChart.data.datasets[0]) {
                return false;
            }
            const current = JSON.stringify(window.plannerKpiChart.data.datasets[0].data || []);
            return current !== beforeChartSnapshot;
        }, 7000);

        if (!chartChanged) {
            return fail("Graph did not update after checkbox toggle.");
        }

        return pass("Checkbox toggles completion and updates KPI + graph.");
    }

    async function testDeleteTask() {
        logAction("delete_task");
        const row = getTaskRows()[0];
        if (!row) {
            return fail("No task rows available to delete.");
        }

        const beforeRows = getTaskRows().length;
        const beforeKpi = getKpiText();
        const deleteForm = row.querySelector("form[hx-post*='/task/'][hx-post*='/delete/']");
        if (!deleteForm) {
            return fail("Delete form not found in task row.");
        }

        const originalConfirm = window.confirm;
        window.confirm = function () {
            return true;
        };
        try {
            deleteForm.requestSubmit();
        } finally {
            window.confirm = originalConfirm;
        }

        const removed = await waitFor(() => getTaskRows().length === Math.max(0, beforeRows - 1), 7000);
        if (!removed) {
            return fail("Task row was not removed after delete.");
        }

        const afterKpi = getKpiText();
        if (!afterKpi || afterKpi === beforeKpi) {
            console.warn(TEST_PREFIX, "KPI text did not visibly change after delete (possible in some ratios).");
        }

        return pass("Delete removes task row and refreshes KPI area.");
    }

    async function testCommentSave() {
        logAction("comment_save");
        const box = document.getElementById("day-comment-box");
        if (!box) {
            return fail("Day comment box not found.");
        }

        const form = box.querySelector("form");
        const textarea = box.querySelector("#day-comment-text");
        if (!form || !textarea) {
            return fail("Day comment form or textarea missing.");
        }

        const testText = `Comment test ${Date.now()}`;
        textarea.value = testText;
        form.requestSubmit();

        const saved = await waitFor(() => {
            const freshBox = document.getElementById("day-comment-box");
            if (!freshBox) {
                return false;
            }
            const freshArea = freshBox.querySelector("#day-comment-text");
            const msg = freshBox.textContent || "";
            return freshArea && freshArea.value === testText && /saved|saqlandi|保存|сохран/i.test(msg);
        }, 7000);

        if (!saved) {
            return fail("Comment was not saved or confirmation message not shown.");
        }

        return pass("Comment save keeps text and shows confirmation.");
    }

    async function testCalendarClick() {
        logAction("calendar_click");
        const selected = document.querySelector(".mini-calendar a.selected-day");
        if (!selected) {
            return fail("Selected calendar day link not found.");
        }

        const beforePath = window.location.pathname;
        const candidates = Array.from(document.querySelectorAll(".mini-calendar a"))
            .filter((a) => !a.classList.contains("selected-day"));
        if (!candidates.length) {
            return fail("No alternate day links available in calendar.");
        }

        candidates[0].click();

        const changed = await waitFor(() => {
            const afterPath = window.location.pathname;
            const newSelected = document.querySelector(".mini-calendar a.selected-day");
            return afterPath !== beforePath && !!newSelected;
        }, 7000);

        if (!changed) {
            return fail("Clicking calendar day did not load different day data.");
        }

        return pass("Calendar click loads a different day.");
    }

    async function runAll() {
        console.group(TEST_PREFIX + " runAll");
        const results = [];
        const tests = [
            testLanguageSwitch,
            testThemeToggle,
            testAddTask,
            testCheckboxToggle,
            testDeleteTask,
            testCommentSave,
            testCalendarClick,
        ];

        for (const testFn of tests) {
            try {
                const ok = await testFn();
                results.push({name: testFn.name, ok: !!ok});
            } catch (err) {
                fail(`Unhandled error in ${testFn.name}`, err);
                results.push({name: testFn.name, ok: false, error: String(err)});
            }
        }

        const failed = results.filter((r) => !r.ok);
        if (failed.length) {
            console.error(TEST_PREFIX, "Failed tests:", failed);
        } else {
            console.log(TEST_PREFIX, "All tests passed.");
        }
        console.table(results);
        console.groupEnd();
        return results;
    }

    window.PlannerUITests = {
        runAll,
        testLanguageSwitch,
        testThemeToggle,
        testAddTask,
        testCheckboxToggle,
        testDeleteTask,
        testCommentSave,
        testCalendarClick,
    };
})();
