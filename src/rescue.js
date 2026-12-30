// Native Electron dialogs only. Neither renderer assets nor timeline DB
// are necessary here. No IPC and no arbitrary registry paths from a file.
"use strict";
const core = require("./core");
const windows = require("./windows");
const { privateReport, checkJournal } = require("./recovery");
const fs = require("node:fs");
async function rescue({ app, dialog, folder }) {
  const ru = (process.env.NOVA_LANGUAGE || app.getLocale()).startsWith("ru");
  const t = (a, b) => (ru ? a : b);
  const title = "NOVA Rescue";
  let store;
  try {
    store = core.store(folder);
    checkJournal(store.data);
  } catch {
    dialog.showErrorBox(
      title,
      t(
        "Структура changes.json повреждена. Файл сохранён без изменений. Восстановите его из своей резервной копии.",
        "Invalid changes.json. The file was left intact. Restore a known good backup.",
      ),
    );
    return;
  }
  const adapter = windows.settings(app);
  const changes = core.journal(adapter, store);
  const ask = async (message, detail, buttons) =>
    (
      await dialog.showMessageBox({
        title,
        type: "question",
        message,
        detail,
        buttons,
        defaultId: buttons.length - 1,
        cancelId: buttons.length - 1,
        noLink: true,
      })
    ).response;
  const val = (x) => (x === null ? t("отсутствует", "absent") : String(x));
  const cancel = t("Отмена", "Cancel");
  let index = 0;
  while (true) {
    const ids = new Set();
    const available = store.data.filter((e) => {
      if (e.undoId || !["done", "pending"].includes(e.state) || ids.has(e.id))
        return false;
      ids.add(e.id);
      return true;
    });
    index %= Math.max(available.length, 1);
    const e = available[index];
    const label = e ? windows.registry[e.id]?.[1] || e.id : "";
    const pending = store.data.filter((x) => x.state === "pending").length;
    const message = e
      ? `${index + 1}/${available.length} · ${label}`
      : t("Нет доступных изменений", "No changes to undo");
    const detail = [
      t("Структура журнала проверена", "Journal structure checked"),
      t("Непроверенные записи", "Pending entries") + " · " + pending,
      ...(e
        ? [
            new Date(e.date).toLocaleString(),
            val(e.value) + " → " + val(e.before),
          ]
        : []),
    ].join("\n");
    const actions = [
      ...(e ? [["undo", t("Проверить и вернуть", "Review undo")]] : []),
      ...(available.length > 1 ? [["next", t("Далее", "Next")]] : []),
      ...(pending ? [["check", t("Сверить журнал", "Reconcile")]] : []),
      ["export", t("Сводка JSON", "Summary JSON")],
      ["close", t("Закрыть", "Close")],
    ];
    const action =
      actions[
        await ask(
          message,
          detail,
          actions.map((x) => x[1]),
        )
      ]?.[0];
    if (!action || action === "close") break;
    try {
      if (action === "next") {
        index++;
        continue;
      }
      if (action === "check") {
        await changes.recover();
      } else if (action === "export") {
        const payload = JSON.stringify(
          privateReport({ history: store.data }),
          null,
          2,
        );
        if ((await ask(title, payload, [t("Сохранить", "Save"), cancel])) !== 0)
          continue;
        const { filePath } = await dialog.showSaveDialog({
          defaultPath: "NOVA-rescue.json",
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (filePath && /\.json$/i.test(filePath))
          await fs.promises.writeFile(filePath, payload, {
            flag: "wx",
            flush: true,
          });
      } else if (action === "undo") {
        const current = await adapter.read(e.id);
        if (
          current !== e.value ||
          e.state !== "done" ||
          store.data.some((x) => x.id === e.id && x.state === "pending")
        )
          throw Error("Conflict");
        if (
          (await ask(
            t("Подтвердите откат", "Confirm undo"),
            label + " · " + val(current) + " → " + val(e.before),
            [t("Вернуть", "Restore"), cancel],
          )) !== 0
        )
          continue;
        await changes.undo(e.uid);
      }
    } catch {
      dialog.showErrorBox(
        title,
        t(
          "Операция не подтверждена. Сверьте журнал и текущие значения. Для экспорта нужно новое имя файла.",
          "Operation not verified. Reconcile the journal and check current values. Use a new filename to export.",
        ),
      );
    }
  }
}
module.exports = { rescue };
