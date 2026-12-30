# Выбор настроек NOVA 2.1

Обзор источников от 30 декабря 2026 года. Цель каждого переключателя проверяется отдельно. Успешное чтение DWORD после записи подтверждает состояние реестра. Поведение оболочки зависит от сборки, политик и профиля пользователя. Публикации сообщества использованы для сопоставления имён, их скрипты не исполняются.

## Каталог HKCU

Точные ветки хранятся в [windows.js](../src/windows.js). Доступность, описания и рекомендации определены в [centers.js](../ui/centers.js) и [app.js](../ui/app.js). Любой переключатель можно пропустить. Если ключа не было, статус «По умолчанию» не предполагает, что эффект включён или выключен.

| REG_DWORD | Назначение, компромисс и способ проверки | Основание |
| --- | --- | --- |
| AutoGameModeEnabled | Сопоставьте режим игры в Windows с выбранным значением. Сравните время кадра при одинаковом фоне. Возможна задержка фоновых задач. | [Обсуждение Game Mode](https://www.elevenforum.com/t/windows-11-no-game-mode.37238/) |
| GameDVR_Enabled, AppCaptureEnabled | Если запись не нужна, можно ограничить захват. Проверьте запись короткого клипа и отдельно фоновую запись в параметрах Windows. Отключение лишает части возможностей Game Bar. | [Сопоставление в Win11Debloat](https://github.com/Raphire/Win11Debloat/blob/master/Regfiles/Disable_DVR.reg) |
| EnableTransparency | Уменьшает прозрачность панелей при 0. Оцените читаемость. Выигрыш производительности не установлен. | [Персонализация Windows](https://www.elevenforum.com/t/vm-windows-11-tester-needed-for-personalization-menu-changes.31644/) |
| AppsUseLightTheme, SystemUsesLightTheme | 0 выбирает тёмные приложения и оболочку соответственно. Проверьте панель задач и приложения отдельно. Некоторые программы используют свою тему. | [WinUtil](https://github.com/ChrisTitusTech/winutil/blob/main/docs/src/content/docs/code-reference/tweaks/Customize-Preferences/DarkMode.mdx) |
| HideFileExt | 0 показывает расширения. Сверьте имя известного файла в Проводнике. Возрастает риск случайно переименовать расширение. | [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/4053775/cant-hide-file-extensions) |
| AdvertisingInfo / Enabled | 0 ограничивает использование рекламного идентификатора. Проверьте параметры конфиденциальности. Реклама может остаться. | [ElevenForum](https://www.elevenforum.com/t/disable-ads-in-windows-11.8004/) |
| TaskbarAnimations | 0 уменьшает движение на панели задач там, где оболочка поддерживает параметр. Проверьте переключение окон после входа. На некоторых сборках эффект отсутствует. | [Обсуждение SysPerf](https://www.elevenforum.com/t/boost-windows-11-performance-with-sysperf-batch-script.33160/) |
| ShowTaskViewButton | Скрытие освобождает место, остаётся Win+Tab. Проверьте наличие кнопки. | [Task View](https://www.elevenforum.com/t/add-or-remove-task-view-button-on-taskbar-in-windows-11.1037/) |
| ShowSyncProviderNotifications | 0 убирает часть подсказок в Проводнике. Проверьте опции папок. Можно пропустить полезные рекомендации. | [Уведомления синхронизации](https://www.elevenforum.com/t/disable-ads-in-windows-11.8004/page-2) |
| UseCompactMode | Windows 11. Сравните высоту строк в одной папке. Компактный вид менее удобен для касаний. | [Compact View](https://www.elevenforum.com/t/turn-on-or-off-compact-view-in-file-explorer-in-windows-11.896/) |
| ShowSecondsInSystemClock | Проверьте часы после повторного входа. Обновления раз в секунду могут расходовать батарею. Консервативный порог NOVA для Windows 11 — 23H2. | [Часы Windows](https://www.elevenforum.com/t/turn-on-or-off-show-seconds-in-system-tray-clock-in-windows-11.10591/) |
| SystemPaneSuggestionsEnabled | Только Windows 10. Уменьшает число предложений в «Пуск». Проверьте настройки персонализации. | [Описание параметра](https://www.setupfoundry.com/dokumentation/richtlinien-anhang/hilfe-8a35041ddc18-systempanesuggestionsenabled) |

## Производительность и питание

- [Рекомендации Microsoft](https://support.microsoft.com/en-us/windows/experience/performance-optimization/tips-to-improve-pc-performance-in-windows) охватывают нагрузку приложений, визуальные эффекты, автозагрузку и место на диске. NOVA показывает активные процессы и открывает системные диалоги для конкретной программы. Массовое завершение процессов и отключение служб исключены.
- [Рекомендации по файлу подкачки](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/how-to-determine-the-appropriate-page-file-size-for-64-bit-versions-of-windows) связывают размер с нагрузкой и требованиями дампов. Сохранено управление Windows. Фиксированный размер для всех ПК не предлагается.
- [Замеры BabelTechReviews](https://babeltechreviews.com/hardware-accelerated-gpu-scheduling-performance/) относятся к конкретному оборудованию и драйверу. Выводы нельзя переносить на все игры. HAGS, VRR, оконные игры и выбор адаптера доступны через штатную страницу графики. Для сравнения повторите одну сцену с одинаковой версией драйвера, настройками игры и температурным режимом. Оценивайте время кадра и разброс нескольких прогонов.
- [Powercfg](https://learn.microsoft.com/en-us/windows-hardware/design/device-experiences/powercfg-command-line-options) и [политики питания](https://learn.microsoft.com/en-us/windows/win32/power/power-policy-settings). Источником доступных схем служит список конкретного ПК. Не внедряем скрытые схемы и не отключаем Modern Standby. Высокая частота может увеличить нагрев, шум и потребление. Пределы процессора не гарантируют конкретную частоту.

## Драйверы и диагностика

- [Свойства IWindowsDriverUpdate](https://learn.microsoft.com/en-us/windows/win32/wua_sdk/iwindowsdriverupdate-properties) и [поиск и установка WUA](https://learn.microsoft.com/en-us/windows/win32/wua_sdk/searching--downloading--and-installing-updates). Используется источник обновлений, настроенный в Windows. Строгий фильтр Hardware ID может пропускать пакеты, подходящие только по Compatible ID.
- [PnPUtil](https://learn.microsoft.com/en-us/windows-hardware/drivers/devtest/pnputil-command-syntax) и [Driver Store](https://learn.microsoft.com/en-us/windows-hardware/drivers/install/driver-store). Доверенная подпись каталога является предварительной проверкой. Окончательный выбор пакета оставлен Windows.
- [Get-StorageReliabilityCounter](https://learn.microsoft.com/en-us/powershell/module/storage/get-storagereliabilitycounter) и WMI используются, если контроллер выдаёт данные. Отсутствие прогноза отказа не гарантирует исправность накопителя.

## Программы и лицензии

39 идентификаторов в [каталоге](../src/catalog.json) сверены с [индексом WinGet](https://cdn.winget.microsoft.com/cache/source.msix). В [снимке метаданных](../src/licenses.json) сохранены версия, тип лицензии, ссылка на манифест [winget-pkgs](https://github.com/microsoft/winget-pkgs) и доступные адреса издателя или условий. Проверяйте условия для фактически устанавливаемой версии, особенно для коммерческого использования. Метаданные не предоставляют право распространения. Установщики не входят в NOVA.

Проверка установленных программ использует [winget list](https://learn.microsoft.com/en-us/windows/package-manager/winget/list). Источники для сверки названий и загрузок — [CPUID CPU-Z](https://www.cpuid.com/softwares/cpu-z.htm), [MSI Afterburner](https://www.msi.com/Landing/afterburner/afterburner), [Guru3D RTSS](https://www.guru3d.com/download/rtss-rivatuner-statistics-server-download/), [UL 3DMark](https://benchmarks.ul.com/3dmark) и [Battle.net](https://download.battle.net/). Последние три доступны по ссылкам, без автоматического запуска установщиков.
## Виртуализация и файл подкачки

[Win32_Processor](https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-processor) и [Win32_ComputerSystem](https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-computersystem) описывают то, что видит текущая Windows. При активном гипервизоре NOVA помечает отрицательные флаги CPU как нераскрытые. Наличие гипервизора само по себе не подтверждает установку роли Hyper-V. Для [VBS и целостности памяти](https://learn.microsoft.com/en-us/windows/security/hardware-security/enable-virtualization-based-protection-of-code-integrity) читается Win32_DeviceGuard. Если провайдер закрыт политикой или правами, значение остаётся неизвестным. [Win32_PageFileUsage](https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-pagefileusage) сообщает текущее состояние отдельно для каждого файла. Все эти запросы выполняются без изменения системы.
