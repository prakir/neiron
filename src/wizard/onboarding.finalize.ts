import fs from "node:fs/promises";
import path from "node:path";
import { DEFAULT_BOOTSTRAP_FILENAME } from "../agents/workspace.js";
import { formatCliCommand } from "../cli/command-format.js";
import {
  buildGatewayInstallPlan,
  gatewayInstallErrorHint,
} from "../commands/daemon-install-helpers.js";
import {
  DEFAULT_GATEWAY_DAEMON_RUNTIME,
  GATEWAY_DAEMON_RUNTIME_OPTIONS,
} from "../commands/daemon-runtime.js";
import { resolveGatewayInstallToken } from "../commands/gateway-install-token.js";
import { formatHealthCheckFailure } from "../commands/health-format.js";
import { healthCommand } from "../commands/health.js";
import {
  detectBrowserOpenSupport,
  formatControlUiSshHint,
  openUrl,
  probeGatewayReachable,
  waitForGatewayReachable,
  resolveControlUiLinks,
} from "../commands/onboard-helpers.js";
import type { OnboardOptions } from "../commands/onboard-types.js";
import type { OpenClawConfig } from "../config/config.js";
import { resolveGatewayService } from "../daemon/service.js";
import { isSystemdUserServiceAvailable } from "../daemon/systemd.js";
import { ensureControlUiAssetsBuilt } from "../infra/control-ui-assets.js";
import type { RuntimeEnv } from "../runtime.js";
import { restoreTerminalState } from "../terminal/restore.js";
import { runTui } from "../tui/tui.js";
import { resolveUserPath } from "../utils.js";
import { setupOnboardingShellCompletion } from "./onboarding.completion.js";
import { resolveOnboardingSecretInputString } from "./onboarding.secret-input.js";
import type { GatewayWizardSettings, WizardFlow } from "./onboarding.types.js";
import type { WizardPrompter } from "./prompts.js";

type FinalizeOnboardingOptions = {
  flow: WizardFlow;
  opts: OnboardOptions;
  baseConfig: OpenClawConfig;
  nextConfig: OpenClawConfig;
  workspaceDir: string;
  settings: GatewayWizardSettings;
  prompter: WizardPrompter;
  runtime: RuntimeEnv;
};

export async function finalizeOnboardingWizard(
  options: FinalizeOnboardingOptions,
): Promise<{ launchedTui: boolean }> {
  const { flow, opts, baseConfig, nextConfig, settings, prompter, runtime } = options;

  const withWizardProgress = async <T>(
    label: string,
    options: { doneMessage?: string },
    work: (progress: { update: (message: string) => void }) => Promise<T>,
  ): Promise<T> => {
    const progress = prompter.progress(label);
    try {
      return await work(progress);
    } finally {
      progress.stop(options.doneMessage);
    }
  };

  const systemdAvailable =
    process.platform === "linux" ? await isSystemdUserServiceAvailable() : true;
  if (process.platform === "linux" && !systemdAvailable) {
    await prompter.note(
      "Systemd user services недоступны. Пропускаем проверку lingering и установку сервиса.",
      "Systemd",
    );
  }

  if (process.platform === "linux" && systemdAvailable) {
    const { ensureSystemdUserLingerInteractive } = await import("../commands/systemd-linger.js");
    await ensureSystemdUserLingerInteractive({
      runtime,
      prompter: {
        confirm: prompter.confirm,
        note: prompter.note,
      },
      reason:
        "В Linux по умолчанию используется systemd user service. Без lingering systemd завершает пользовательскую сессию при выходе и останавливает Gateway.",
      requireConfirm: false,
    });
  }

  const explicitInstallDaemon =
    typeof opts.installDaemon === "boolean" ? opts.installDaemon : undefined;
  let installDaemon: boolean;
  if (explicitInstallDaemon !== undefined) {
    installDaemon = explicitInstallDaemon;
  } else if (process.platform === "linux" && !systemdAvailable) {
    installDaemon = false;
  } else if (flow === "quickstart") {
    installDaemon = true;
  } else {
    installDaemon = await prompter.confirm({
      message: "Установить сервис Gateway (рекомендуется)",
      initialValue: true,
    });
  }

  if (process.platform === "linux" && !systemdAvailable && installDaemon) {
    await prompter.note(
      "Systemd user services недоступны; установка сервиса пропущена. Используйте ваш супервизор контейнеров или `docker compose up -d`.",
      "Сервис Gateway",
    );
    installDaemon = false;
  }

  if (installDaemon) {
    const daemonRuntime =
      flow === "quickstart"
        ? DEFAULT_GATEWAY_DAEMON_RUNTIME
        : await prompter.select({
            message: "Среда выполнения сервиса Gateway",
            options: GATEWAY_DAEMON_RUNTIME_OPTIONS,
            initialValue: opts.daemonRuntime ?? DEFAULT_GATEWAY_DAEMON_RUNTIME,
          });
    if (flow === "quickstart") {
      await prompter.note(
        "QuickStart использует Node для сервиса Gateway (стабильный + поддерживаемый).",
        "Среда выполнения сервиса Gateway",
      );
    }
    const service = resolveGatewayService();
    const loaded = await service.isLoaded({ env: process.env });
    if (loaded) {
      const action = await prompter.select({
        message: "Сервис Gateway уже установлен",
        options: [
          { value: "restart", label: "Перезапустить" },
          { value: "reinstall", label: "Переустановить" },
          { value: "skip", label: "Пропустить" },
        ],
      });
      if (action === "restart") {
        await withWizardProgress(
          "Сервис Gateway",
          { doneMessage: "Сервис Gateway перезапущен." },
          async (progress) => {
            progress.update("Перезапуск сервиса Gateway…");
            await service.restart({
              env: process.env,
              stdout: process.stdout,
            });
          },
        );
      } else if (action === "reinstall") {
        await withWizardProgress(
          "Сервис Gateway",
          { doneMessage: "Сервис Gateway удалён." },
          async (progress) => {
            progress.update("Удаление сервиса Gateway…");
            await service.uninstall({ env: process.env, stdout: process.stdout });
          },
        );
      }
    }

    if (!loaded || (loaded && !(await service.isLoaded({ env: process.env })))) {
      const progress = prompter.progress("Сервис Gateway");
      let installError: string | null = null;
      try {
        progress.update("Подготовка сервиса Gateway…");
        const tokenResolution = await resolveGatewayInstallToken({
          config: nextConfig,
          env: process.env,
        });
        for (const warning of tokenResolution.warnings) {
          await prompter.note(warning, "Сервис Gateway");
        }
        if (tokenResolution.unavailableReason) {
          installError = [
            "Установка Gateway заблокирована:",
            tokenResolution.unavailableReason,
            "Исправьте настройки авторизации Gateway и перезапустите настройку.",
          ].join(" ");
        } else {
          const { programArguments, workingDirectory, environment } = await buildGatewayInstallPlan(
            {
              env: process.env,
              port: settings.port,
              runtime: daemonRuntime,
              warn: (message, title) => prompter.note(message, title),
              config: nextConfig,
            },
          );

          progress.update("Установка сервиса Gateway…");
          await service.install({
            env: process.env,
            stdout: process.stdout,
            programArguments,
            workingDirectory,
            environment,
          });
        }
      } catch (err) {
        installError = err instanceof Error ? err.message : String(err);
      } finally {
        progress.stop(
          installError ? "Ошибка установки сервиса Gateway." : "Сервис Gateway установлен.",
        );
      }
      if (installError) {
        await prompter.note(`Ошибка установки сервиса Gateway: ${installError}`, "Gateway");
        await prompter.note(gatewayInstallErrorHint(), "Gateway");
      }
    }
  }

  if (!opts.skipHealth) {
    const probeLinks = resolveControlUiLinks({
      bind: nextConfig.gateway?.bind ?? "loopback",
      port: settings.port,
      customBindHost: nextConfig.gateway?.customBindHost,
      basePath: undefined,
    });
    // Daemon install/restart can briefly flap the WS; wait a bit so health check doesn't false-fail.
    await waitForGatewayReachable({
      url: probeLinks.wsUrl,
      token: settings.gatewayToken,
      deadlineMs: 15_000,
    });
    try {
      await healthCommand({ json: false, timeoutMs: 10_000 }, runtime);
    } catch (err) {
      runtime.error(formatHealthCheckFailure(err));
      await prompter.note(
        [
          "Документация:",
          "https://neiron.net/docs/gateway/health",
          "https://neiron.net/docs/gateway/troubleshooting",
        ].join("\n"),
        "Проверка состояния",
      );
    }
  }

  const controlUiEnabled =
    nextConfig.gateway?.controlUi?.enabled ?? baseConfig.gateway?.controlUi?.enabled ?? true;
  if (!opts.skipUi && controlUiEnabled) {
    const controlUiAssets = await ensureControlUiAssetsBuilt(runtime);
    if (!controlUiAssets.ok && controlUiAssets.message) {
      runtime.error(controlUiAssets.message);
    }
  }

  await prompter.note(
    [
      "Подключите узлы для дополнительных возможностей:",
      "- Приложение macOS (системные + уведомления)",
      "- Приложение iOS (камера/холст)",
      "- Приложение Android (камера/холст)",
    ].join("\n"),
    "Дополнительные приложения",
  );

  const controlUiBasePath =
    nextConfig.gateway?.controlUi?.basePath ?? baseConfig.gateway?.controlUi?.basePath;
  const links = resolveControlUiLinks({
    bind: settings.bind,
    port: settings.port,
    customBindHost: settings.customBindHost,
    basePath: controlUiBasePath,
  });
  const authedUrl =
    settings.authMode === "token" && settings.gatewayToken
      ? `${links.httpUrl}#token=${encodeURIComponent(settings.gatewayToken)}`
      : links.httpUrl;
  let resolvedGatewayPassword = "";
  if (settings.authMode === "password") {
    try {
      resolvedGatewayPassword =
        (await resolveOnboardingSecretInputString({
          config: nextConfig,
          value: nextConfig.gateway?.auth?.password,
          path: "gateway.auth.password",
          env: process.env,
        })) ?? "";
    } catch (error) {
      await prompter.note(
        [
          "Could not resolve gateway.auth.password SecretRef for onboarding auth.",
          error instanceof Error ? error.message : String(error),
        ].join("\n"),
        "Gateway auth",
      );
    }
  }

  const gatewayProbe = await probeGatewayReachable({
    url: links.wsUrl,
    token: settings.authMode === "token" ? settings.gatewayToken : undefined,
    password: settings.authMode === "password" ? resolvedGatewayPassword : "",
  });
  const gatewayStatusLine = gatewayProbe.ok
    ? "Gateway: доступен"
    : `Gateway: не обнаружен${gatewayProbe.detail ? ` (${gatewayProbe.detail})` : ""}`;
  const bootstrapPath = path.join(
    resolveUserPath(options.workspaceDir),
    DEFAULT_BOOTSTRAP_FILENAME,
  );
  const hasBootstrap = await fs
    .access(bootstrapPath)
    .then(() => true)
    .catch(() => false);

  await prompter.note(
    [
      `Веб-интерфейс: ${links.httpUrl}`,
      settings.authMode === "token" && settings.gatewayToken
        ? `Веб-интерфейс (с токеном): ${authedUrl}`
        : undefined,
      `Gateway WS: ${links.wsUrl}`,
      gatewayStatusLine,
      "Документация: https://neiron.net/docs/web/control-ui",
    ]
      .filter(Boolean)
      .join("\n"),
    "Панель управления",
  );

  let controlUiOpened = false;
  let controlUiOpenHint: string | undefined;
  let seededInBackground = false;
  let hatchChoice: "tui" | "web" | "later" | null = null;
  let launchedTui = false;

  if (!opts.skipUi && gatewayProbe.ok) {
    if (hasBootstrap) {
      await prompter.note(
        [
          "Это главное действие, которое определяет вашего агента.",
          "Не торопитесь.",
          "Чем больше вы расскажете, тем лучше будет результат.",
          "Мы отправим: «Проснись, друг!»",
        ].join("\n"),
        "Запуск TUI (лучший вариант!)",
      );
    }

    await prompter.note(
      [
        "Токен Gateway: общая авторизация для Gateway + панели управления.",
        "Хранится в: ~/.openclaw/openclaw.json (gateway.auth.token) или OPENCLAW_GATEWAY_TOKEN.",
        `Посмотреть токен: ${formatCliCommand("neiron config get gateway.auth.token")}`,
        `Сгенерировать токен: ${formatCliCommand("neiron doctor --generate-gateway-token")}`,
        "Веб-интерфейс хранит токены в памяти текущей вкладки и удаляет их из URL после загрузки.",
        `Открыть панель: ${formatCliCommand("neiron dashboard --no-open")}`,
        "При запросе: вставьте токен в настройки панели (или используйте URL с токеном).",
      ].join("\n"),
      "Токен",
    );

    hatchChoice = await prompter.select({
      message: "Как запустить бота?",
      options: [
        { value: "tui", label: "Запустить в TUI (рекомендуется)" },
        { value: "web", label: "Открыть веб-интерфейс" },
        { value: "later", label: "Сделать позже" },
      ],
      initialValue: "tui",
    });

    if (hatchChoice === "tui") {
      restoreTerminalState("pre-onboarding tui", { resumeStdinIfPaused: true });
      await runTui({
        url: links.wsUrl,
        token: settings.authMode === "token" ? settings.gatewayToken : undefined,
        password: settings.authMode === "password" ? resolvedGatewayPassword : "",
        // Safety: onboarding TUI should not auto-deliver to lastProvider/lastTo.
        deliver: false,
        message: hasBootstrap ? "Проснись, друг!" : undefined,
      });
      launchedTui = true;
    } else if (hatchChoice === "web") {
      const browserSupport = await detectBrowserOpenSupport();
      if (browserSupport.ok) {
        controlUiOpened = await openUrl(authedUrl);
        if (!controlUiOpened) {
          controlUiOpenHint = formatControlUiSshHint({
            port: settings.port,
            basePath: controlUiBasePath,
            token: settings.authMode === "token" ? settings.gatewayToken : undefined,
          });
        }
      } else {
        controlUiOpenHint = formatControlUiSshHint({
          port: settings.port,
          basePath: controlUiBasePath,
          token: settings.authMode === "token" ? settings.gatewayToken : undefined,
        });
      }
      await prompter.note(
        [
          `Ссылка на панель (с токеном): ${authedUrl}`,
          controlUiOpened
            ? "Открыто в браузере. Не закрывайте эту вкладку для управления."
            : "Скопируйте эту ссылку и откройте в браузере для управления.",
          controlUiOpenHint,
        ]
          .filter(Boolean)
          .join("\n"),
        "Панель готова",
      );
    } else {
      await prompter.note(
        `Когда будете готовы: ${formatCliCommand("neiron dashboard --no-open")}`,
        "Позже",
      );
    }
  } else if (opts.skipUi) {
    await prompter.note("Пропуск панели управления и TUI.", "Панель управления");
  }

  await prompter.note(
    [
      "Сделайте резервную копию рабочей области агента.",
      "Документация: https://neiron.net/docs/concepts/agent-workspace",
    ].join("\n"),
    "Резервное копирование",
  );

  await prompter.note(
    "Запуск агентов на вашем компьютере несёт риски — укрепите безопасность: https://neiron.net/docs/security",
    "Безопасность",
  );

  await setupOnboardingShellCompletion({ flow, prompter });

  const shouldOpenControlUi =
    !opts.skipUi &&
    settings.authMode === "token" &&
    Boolean(settings.gatewayToken) &&
    hatchChoice === null;
  if (shouldOpenControlUi) {
    const browserSupport = await detectBrowserOpenSupport();
    if (browserSupport.ok) {
      controlUiOpened = await openUrl(authedUrl);
      if (!controlUiOpened) {
        controlUiOpenHint = formatControlUiSshHint({
          port: settings.port,
          basePath: controlUiBasePath,
          token: settings.gatewayToken,
        });
      }
    } else {
      controlUiOpenHint = formatControlUiSshHint({
        port: settings.port,
        basePath: controlUiBasePath,
        token: settings.gatewayToken,
      });
    }

    await prompter.note(
      [
        `Ссылка на панель (с токеном): ${authedUrl}`,
        controlUiOpened
          ? "Открыто в браузере. Не закрывайте эту вкладку для управления."
          : "Скопируйте эту ссылку и откройте в браузере для управления.",
        controlUiOpenHint,
      ]
        .filter(Boolean)
        .join("\n"),
      "Панель готова",
    );
  }

  const webSearchProvider = nextConfig.tools?.web?.search?.provider;
  const webSearchEnabled = nextConfig.tools?.web?.search?.enabled;
  if (webSearchProvider) {
    const { SEARCH_PROVIDER_OPTIONS, resolveExistingKey, hasExistingKey, hasKeyInEnv } =
      await import("../commands/onboard-search.js");
    const entry = SEARCH_PROVIDER_OPTIONS.find((e) => e.value === webSearchProvider);
    const label = entry?.label ?? webSearchProvider;
    const storedKey = resolveExistingKey(nextConfig, webSearchProvider);
    const keyConfigured = hasExistingKey(nextConfig, webSearchProvider);
    const envAvailable = entry ? hasKeyInEnv(entry) : false;
    const hasKey = keyConfigured || envAvailable;
    const keySource = storedKey
      ? "API-ключ: сохранён в конфигурации."
      : keyConfigured
        ? "API-ключ: настроен через секретную ссылку."
        : envAvailable
          ? `API-ключ: предоставлен через переменную ${entry?.envKeys.join(" / ")}.`
          : undefined;
    if (webSearchEnabled !== false && hasKey) {
      await prompter.note(
        [
          "Веб-поиск включён — ваш агент может искать информацию в интернете.",
          "",
          `Провайдер: ${label}`,
          ...(keySource ? [keySource] : []),
          "Документация: https://neiron.net/docs/tools/web",
        ].join("\n"),
        "Веб-поиск",
      );
    } else if (!hasKey) {
      await prompter.note(
        [
          `Провайдер ${label} выбран, но API-ключ не найден.`,
          "Веб-поиск не будет работать, пока ключ не будет добавлен.",
          `  ${formatCliCommand("neiron configure --section web")}`,
          "",
          `Получите ключ: ${entry?.signupUrl ?? "https://neiron.net/docs/tools/web"}`,
          "Документация: https://neiron.net/docs/tools/web",
        ].join("\n"),
        "Веб-поиск",
      );
    } else {
      await prompter.note(
        [
          `Веб-поиск (${label}) настроен, но отключён.`,
          `Включить: ${formatCliCommand("neiron configure --section web")}`,
          "",
          "Документация: https://neiron.net/docs/tools/web",
        ].join("\n"),
        "Веб-поиск",
      );
    }
  } else {
    // Legacy configs may have a working key (e.g. apiKey or BRAVE_API_KEY) without
    // an explicit provider. Runtime auto-detects these, so avoid saying "skipped".
    const { SEARCH_PROVIDER_OPTIONS, hasExistingKey, hasKeyInEnv } =
      await import("../commands/onboard-search.js");
    const legacyDetected = SEARCH_PROVIDER_OPTIONS.find(
      (e) => hasExistingKey(nextConfig, e.value) || hasKeyInEnv(e),
    );
    if (legacyDetected) {
      await prompter.note(
        [
          `Веб-поиск доступен через ${legacyDetected.label} (определён автоматически).`,
          "Документация: https://neiron.net/docs/tools/web",
        ].join("\n"),
        "Веб-поиск",
      );
    } else {
      await prompter.note(
        [
          "Веб-поиск пропущен. Включить позже:",
          `  ${formatCliCommand("neiron configure --section web")}`,
          "",
          "Документация: https://neiron.net/docs/tools/web",
        ].join("\n"),
        "Веб-поиск",
      );
    }
  }

  await prompter.note(
    "Что дальше: https://neiron.net/docs — документация и примеры использования.",
    "Что дальше",
  );

  await prompter.outro(
    controlUiOpened
      ? "Настройка завершена. Панель управления открыта — не закрывайте вкладку."
      : seededInBackground
        ? "Настройка завершена. Веб-интерфейс запущен в фоне — откройте по ссылке выше."
        : "Настройка завершена. Используйте ссылку на панель управления выше.",
  );

  return { launchedTui };
}
