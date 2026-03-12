import { resolveAgentWorkspaceDir, resolveDefaultAgentId } from "../agents/agent-scope.js";
import { formatCliCommand } from "../cli/command-format.js";
import type { OpenClawConfig } from "../config/config.js";
import { buildWorkspaceHookStatus } from "../hooks/hooks-status.js";
import type { RuntimeEnv } from "../runtime.js";
import type { WizardPrompter } from "../wizard/prompts.js";

export async function setupInternalHooks(
  cfg: OpenClawConfig,
  runtime: RuntimeEnv,
  prompter: WizardPrompter,
): Promise<OpenClawConfig> {
  await prompter.note(
    [
      "Хуки позволяют автоматизировать действия при выполнении команд агента.",
      "Пример: сохранение контекста сессии в память при /new или /reset.",
      "",
      "Подробнее: https://neiron.net/docs/automation/hooks",
    ].join("\n"),
    "Хуки",
  );

  // Discover available hooks using the hook discovery system
  const workspaceDir = resolveAgentWorkspaceDir(cfg, resolveDefaultAgentId(cfg));
  const report = buildWorkspaceHookStatus(workspaceDir, { config: cfg });

  // Show every eligible hook so users can opt in during onboarding.
  const eligibleHooks = report.hooks.filter((h) => h.eligible);

  if (eligibleHooks.length === 0) {
    await prompter.note(
      "Подходящие хуки не найдены. Настроить хуки можно позже в конфигурации.",
      "Хуки недоступны",
    );
    return cfg;
  }

  const toEnable = await prompter.multiselect({
    message: "Включить хуки?",
    options: [
      { value: "__skip__", label: "Пропустить" },
      ...eligibleHooks.map((hook) => ({
        value: hook.name,
        label: `${hook.emoji ?? "🔗"} ${hook.name}`,
        hint: hook.description,
      })),
    ],
  });

  const selected = toEnable.filter((name) => name !== "__skip__");
  if (selected.length === 0) {
    return cfg;
  }

  // Enable selected hooks using the new entries config format
  const entries = { ...cfg.hooks?.internal?.entries };
  for (const name of selected) {
    entries[name] = { enabled: true };
  }

  const next: OpenClawConfig = {
    ...cfg,
    hooks: {
      ...cfg.hooks,
      internal: {
        enabled: true,
        entries,
      },
    },
  };

  await prompter.note(
    [
      `Включено хуков: ${selected.length}: ${selected.join(", ")}`,
      "",
      "Управление хуками:",
      `  ${formatCliCommand("neiron hooks list")}`,
      `  ${formatCliCommand("neiron hooks enable <name>")}`,
      `  ${formatCliCommand("neiron hooks disable <name>")}`,
    ].join("\n"),
    "Хуки настроены",
  );

  return next;
}
