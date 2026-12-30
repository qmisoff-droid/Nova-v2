"use strict";
let recoveryData,
  recoveryPending = false,
  recoveryTimer;

function recoveryTrialControls(changed) {
  const eligible = Object.keys(changed).every((k) =>
    [
      "game",
      "glass",
      "record",
      "capture",
      "power",
      "animations",
      "taskview",
      "dark",
      "systemDark",
    ].includes(k),
  );
  return (
    note(
      t(
        "При ошибке NOVA попытается отменить уже записанные параметры этой группы. Установки и ремонт не входят в группу.",
        "If a write fails NOVA will try to undo earlier writes in this group. Installations and repairs are separate.",
      ),
    ) +
    (!eligible
      ? ""
      : `<div class="item"><label for="trial-mode">${t("Пробный режим", "Trial mode")}</label>
      <select id="trial-mode">
      <option value="">${t("Без таймера · применить", "Apply normally")}</option>
      <option value="15">${t("15 минут", "15 minutes")}</option>
      <option value="60">${t("1 час", "1 hour")}</option>
      <option value="manual">${t("До решения или выхода", "Until decision or exit")}</option>
      </select></div>
      <div class="actions">${btn("recover:processes", t("Выбрать работающее приложение", "Choose a running app"), "AppWindow")}</div>
      ${note(
        t(
          "Проба заканчивается при закрытии NOVA или выбранного процесса. При сбое наблюдатель PowerShell попытается снова открыть NOVA для отката. Решение «Оставить» доступно в разделе восстановления.",
          "A trial ends on NOVA exit or when the selected process closes. On a crash a PowerShell helper attempts to reopen NOVA to undo the trial. Choose Keep in Recovery to make it permanent.",
        ),
      )}`)
  );
}

async function recoveryApply(changed, expected) {
  const trial = $("#trial-mode")?.value || null;
  const ok = await request("apply", { changes: changed, expected, trial });
  recoveryData = undefined;
  if (ok && trial) {
    page = "recovery";
    render(true);
  }
  return ok;
}

function recoveryView() {
  clearTimeout(recoveryTimer);
  const review = recoveryData?.groups || [];
  const active = review.find((g) => g.id === recoveryData.active);
  const pending = state.history.filter((e) => e.state === "pending").length;
  const load = btn(
    "recover:list",
    t("Обновить", "Refresh"),
    "RefreshCw",
    "",
    !state.windows,
  );
  const labels = {
    restored: t("Восстановлено", "Restored"),
    done: t("Применено", "Applied"),
    kept: t("Сохранено", "Kept"),
    trial: t("Идёт проба", "Trial active"),
    applying: t("Применение", "Applying"),
    restoring: t("Откат", "Restoring"),
    conflict: t("Проверьте конфликт", "Review conflict"),
  };
  if (
    state.windows &&
    !recoveryPending &&
    !job &&
    (!recoveryData ||
      recoveryData.historyLength !== state.history.length ||
      active)
  )
    recoveryTimer = setTimeout(
      () => {
        if (page === "recovery" && !job && !$("dialog").open)
          recoveryAction("list");
      },
      active ? 5000 : 0,
    );
  const description = (g) =>
    g.items
      .map((e) =>
        row(
          esc(definitions()[e.id]?.[1] || e.id),
          valueLabel(e.id, e.before) +
            " → " +
            valueLabel(e.id, e.value) +
            " · " +
            ({
              failed: t("Ошибка", "Failed"),
              pending: t("Проверить", "Check"),
              done: t("Применено", "Applied"),
              undone: t("Отменено", "Undone"),
            }[e.state] || na()),
        ),
      )
      .join("");
  const card = (g) => {
    const canUndo =
      g.items.some((e) => ["done", "pending"].includes(e.state)) && (!active || active === g);
    const trialEnds =
      active !== g
        ? ""
        : g.until_ms
          ? t("Автооткат в ", "Undo at ") + time(g.until_ms)
          : g.mode === "process"
            ? t("До выхода из приложения", "Until the app exits")
            : t("До решения или выхода из NOVA", "Until decision or exit");
    return `<details ${active === g || g.status === "conflict" ? "open" : ""}>
      <summary style="cursor:pointer;padding:12px 0">${time(g.created)} · ${badge(g.items.every((e) => e.state === "undone") ? labels.restored : labels[g.status] || na())}</summary>
      ${description(g)}
      ${item(
        esc(trialEnds),
        "",
        (active === g
          ? btn(
              "recover:keep-" + g.id,
              t("Оставить", "Keep"),
              "Check",
              "primary",
            )
          : "") +
          (canUndo
            ? btn(
                "recover:undo-" + g.id,
                t("Вернуть группу", "Undo group"),
                "Undo2",
              )
            : ""),
      )}</details>`;
  };
  return `<section class="stack">
    ${section(
      t("Группы и пробный режим", "Groups & trials"),
      item(
        t("Защита изменений", "Change protection"),
        t(
          "Откройте «Оптимизация», выберите параметр или профиль. В окне подтверждения для совместимых настроек доступна временная проба.",
          "Open Optimization and select a setting or profile. Compatible changes offer a trial at confirmation.",
        ),
        btn(
          "go:tweaks",
          t("Оптимизация", "Optimization"),
          "SlidersHorizontal",
        ) + load,
      ) +
        (pending
          ? note(
              t("Непроверенные записи", "Unverified entries") + " · " + pending,
            )
          : "") +
        (review.map(card).join("") ||
          note(
            !state.windows
              ? t(
                  "Журнал доступен в Windows.",
                  "History is available on Windows.",
                )
              : recoveryPending
                ? t("Загрузка…", "Loading…")
                : t(
                    "Новых групп пока нет. Предыдущие записи сохранены в истории.",
                    "No new groups yet. Earlier entries remain in History.",
                  ),
          )) +
        item(
          t("Отдельные изменения", "Individual changes"),
          t(
            "Сверяйте результат после отката. При конфликте NOVA пропустит параметр.",
            "Verify the result. NOVA skips conflicting settings.",
          ),
          btn("go:history", t("История", "History"), "History"),
        ),
      "Undo2",
    )}
    ${section(
      t("Конфиденциальный экспорт", "Privacy export"),
      item(
        t("Сводка без имён и путей", "Summary without names or paths"),
        t(
          "Только числовые показатели и версия Windows. Проверьте содержимое перед сохранением. Для экспорта укажите новое имя файла.",
          "Only numeric statistics and the Windows build. Review before saving. Choose a new filename.",
        ),
        btn(
          "recover:preview",
          t("Проверить JSON", "Review JSON"),
          "Eye",
          "",
          !state.windows,
        ),
      ),
      "Lock",
    )}
    ${section(
      "NOVA Rescue",
      note(
        t(
          "Если основное окно не работает, закройте NOVA и запустите NOVA-Rescue.cmd из папки приложения или NOVA.exe --rescue. Возврат отдельных параметров работает через системный диалог под той же учётной записью.",
          "If the main window fails, close NOVA and run NOVA-Rescue.cmd from the app folder or NOVA.exe --rescue. Review individual changes in a native dialog under the same account.",
        ),
      ),
      "ShieldCheck",
    )}
  </section>`;
}
async function recoveryAction(key) {
  const call = async (arg) => (await request("recovery", arg))?.result;
  if (key === "processes") {
    const list = await call({ op: key }),
      select = $("#trial-mode");
    if (!list || !select) return;
    if (!list.length) return toast(na());
    select.querySelectorAll("option[data-pid]").forEach((el) => el.remove());
    for (const p of list) {
      const o = document.createElement("option");
      o.value = p.token;
      o.dataset.pid = p.pid;
      o.textContent =
        t("До выхода · ", "Until exit · ") + p.name + " (" + p.pid + ")";
      select.append(o);
    }
    select.focus();
    toast(
      t(
        "Выберите процесс в списке пробного режима",
        "Select the process in the trial list",
      ),
    );
    return;
  }
  if (key === "preview") {
    const report = await call({ op: key });
    if (report)
      modal(
        t("Предпросмотр", "Preview"),
        `<pre style="white-space:pre-wrap;user-select:text">${esc(JSON.stringify(report.data, null, 2))}</pre>`,
        t("Сохранить JSON", "Save JSON"),
        async () => {
          const result = await call({ op: "export", token: report.token });
          if (result?.saved) toast(t("Сводка сохранена", "Summary saved"));
        },
      );
    return;
  }
  if (key === "list") {
    if (recoveryPending) return;
    recoveryPending = true;
    try {
      const result = await call({ op: key });
      if (result) {
        const previous = JSON.stringify(recoveryData);
        recoveryData = { ...result, historyLength: state.history.length };
        recoveryPending = false;
        if (page === "recovery") {
          if (previous !== JSON.stringify(recoveryData)) render();
          else if (result.active) {
            clearTimeout(recoveryTimer);
            recoveryTimer = setTimeout(() => {
              if (page === "recovery") recoveryAction("list");
            }, 5000);
          }
        }
      }
    } finally {
      recoveryPending = false;
    }
    return;
  }
  const id = key.slice(5);
  const group = recoveryData?.groups.find((g) => g.id === id);
  if (!group || !/^(keep|undo)-/.test(key)) return;
  const keep = key.startsWith("keep-");
  modal(
    keep
      ? t("Оставить настройки?", "Keep settings?")
      : t("Вернуть группу?", "Undo group?"),
    group.items
      .filter((e) => e.state === "done" || (!keep && e.state === "pending"))
      .map((e) =>
        row(
          esc(definitions()[e.id]?.[1] || e.id),
          (e.state === "pending" ? t("Не проверено · ", "Unverified · ") : "") +
            valueLabel(e.id, e.value) +
            (keep ? "" : " → " + valueLabel(e.id, e.before)),
        ),
      )
      .join("") +
      note(
        keep
          ? t("Автооткат будет отменён.", "Automatic undo will be cancelled.")
          : t(
              "При стороннем изменении параметр будет пропущен. Для некоторых изменений нужен повторный вход.",
              "Conflicting values are skipped. Some changes require signing in again.",
            ),
      ),
    keep ? t("Оставить", "Keep") : t("Вернуть", "Restore"),
    async () => {
      const result = await call({ op: keep ? "keep" : "rollback", id });
      if (!result) return;
      recoveryData = { ...result, historyLength: state.history.length };
      if (page === "recovery") render();
      if (result.groups.find((g) => g.id === id)?.status === "conflict")
        toast(
          t("Проверьте конфликт в группе", "Review the conflict in this group"),
        );
    },
  );
}
