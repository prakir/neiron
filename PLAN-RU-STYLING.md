# План: русификация OpenClaw + стилизация под Нейрон

## Обзор проекта OpenClaw

- **Тип**: Personal AI Assistant (multi-channel messaging gateway)
- **Стек**: TypeScript, Node.js ≥22, pnpm, Lit 3.3 (Web Components), Express 5, Vite
- **UI**: SPA на Lit в `ui/src/`, кастомный CSS (без Tailwind), CSS custom properties
- **i18n**: Полноценная система — 6 локалей (en, zh-CN, zh-TW, pt-BR, de, es), ~200 ключей
- **Точки входа**: CLI (`src/index.ts`), Web UI (`ui/src/main.ts`), Gateway WS (`src/gateway/boot.ts`)

---

## Часть 1. Добавление русского языка

### 1.1. Создать файл перевода `ru.ts`

**Файл**: `ui/src/i18n/locales/ru.ts`

Создать по образцу `en.ts` (~338 строк). Структура ключей:

```
common      — общие: version, health, ok, offline, save, cancel, delete, confirm...
nav         — навигация: chat, control, agent, settings, expand, collapse...
tabs        — вкладки: agents, overview, channels, instances, sessions, usage, cron, skills, nodes, chat, config, debug, logs
overview    — дашборд: access, snapshot, stats, notes, auth, pairing, insecure...
chat        — чат: disconnected, refreshTitle, placeholder, send...
cron        — планировщик: summary, jobs, runs, form, jobList, jobDetail...
languages   — названия языков: en, zhCN, zhTW, ptBR, de, es, ru
```

Пример перевода ключевых секций:

| Ключ (en)               | Английский                 | Русский                      |
| ----------------------- | -------------------------- | ---------------------------- |
| `common.ok`             | OK                         | ОК                           |
| `common.save`           | Save                       | Сохранить                    |
| `common.cancel`         | Cancel                     | Отмена                       |
| `common.delete`         | Delete                     | Удалить                      |
| `common.confirm`        | Confirm                    | Подтвердить                  |
| `common.health`         | Health                     | Состояние                    |
| `common.offline`        | Offline                    | Не в сети                    |
| `nav.chat`              | Chat                       | Чат                          |
| `nav.control`           | Control                    | Управление                   |
| `nav.settings`          | Settings                   | Настройки                    |
| `tabs.agents`           | Agents                     | Агенты                       |
| `tabs.overview`         | Overview                   | Обзор                        |
| `tabs.channels`         | Channels                   | Каналы                       |
| `tabs.sessions`         | Sessions                   | Сессии                       |
| `tabs.usage`            | Usage                      | Использование                |
| `tabs.cron`             | Cron Jobs                  | Задания                      |
| `tabs.skills`           | Skills                     | Навыки                       |
| `tabs.nodes`            | Nodes                      | Узлы                         |
| `tabs.config`           | Config                     | Конфигурация                 |
| `tabs.logs`             | Logs                       | Журнал                       |
| `overview.pairing.hint` | ...pairing instructions... | ...инструкция по привязке... |
| `chat.disconnected`     | Disconnected               | Отключено                    |

### 1.2. Зарегистрировать локаль

**Файл**: `ui/src/i18n/lib/types.ts`

```diff
- type Locale = "en" | "zh-CN" | "zh-TW" | "pt-BR" | "de" | "es"
+ type Locale = "en" | "zh-CN" | "zh-TW" | "pt-BR" | "de" | "es" | "ru"
```

**Файл**: `ui/src/i18n/lib/registry.ts`

Добавить lazy-import:

```typescript
ru: () => import("../locales/ru.ts"),
```

### 1.3. Обновить секцию `languages` во всех локалях

Добавить `ru: "Русский"` в каждый файл:

| Файл               | Изменение        |
| ------------------ | ---------------- |
| `locales/en.ts`    | `ru: "Russian"`  |
| `locales/zh-CN.ts` | `ru: "俄语"`     |
| `locales/zh-TW.ts` | `ru: "俄語"`     |
| `locales/pt-BR.ts` | `ru: "Russo"`    |
| `locales/de.ts`    | `ru: "Russisch"` |
| `locales/es.ts`    | `ru: "Ruso"`     |
| `locales/ru.ts`    | `ru: "Русский"`  |

### 1.4. Установить русский по умолчанию

**Файл**: `ui/src/i18n/lib/translate.ts`

```diff
- const DEFAULT_LOCALE = "en";
+ const DEFAULT_LOCALE = "ru";
```

Текущая логика уже проверяет `navigator.language` и ищет совпадение в `SUPPORTED_LOCALES`. Изменение `DEFAULT_LOCALE` гарантирует, что при отсутствии совпадения (или при первом запуске) используется русский.

### 1.5. Перевести захардкоженные строки в компонентах

Строки, которые находятся вне системы i18n и требуют выноса:

| Файл                          | Строка                                    | Действие                                         |
| ----------------------------- | ----------------------------------------- | ------------------------------------------------ |
| `ui/src/ui/views/overview.ts` | `"Docs: Device pairing"`                  | Вынести в i18n: `t("overview.pairing.docsLink")` |
| `ui/src/ui/views/overview.ts` | `"opens in new tab"`                      | `t("common.opensInNewTab")`                      |
| `ui/src/ui/views/overview.ts` | `"Device pairing docs"`                   | `t("overview.pairing.docsTitle")`                |
| `ui/src/ui/views/*.ts`        | Различные `title` и `aria-label` атрибуты | Вынести в i18n                                   |
| `ui/src/ui/app.ts`            | Текст переключателя языка                 | Проверить, используется ли `t()`                 |

> CLI-команды (`openclaw devices list` и т.п.) оставляются без перевода — это код.

---

## Часть 2. Стилизация под Нейрон

### 2.1. Замена цветовой палитры

**Файл**: `ui/src/styles/base.css`

Текущая тема OpenClaw — тёмная. Нейрон — светлая.

#### Основные фоны

```css
/* БЫЛО (OpenClaw — тёмная тема) */
--bg: #12141a;
--bg-accent: #14161d;
--bg-elevated: #1a1d25;
--bg-hover: #262a35;

/* СТАЛО (Нейрон — светлая тема) */
--bg: #ffffff;
--bg-accent: #f8fafc; /* slate-50 */
--bg-elevated: #f1f5f9; /* slate-100 */
--bg-hover: #e2e8f0; /* slate-200 */
```

#### Текст

```css
/* БЫЛО */
--text: #e4e4e7;
--text-strong: #fafafa;
--muted: #71717a;

/* СТАЛО */
--text: #475569; /* slate-600 */
--text-strong: #0f172a; /* slate-900 */
--muted: #94a3b8; /* slate-400 */
```

#### Акцентные цвета

```css
/* БЫЛО */
--accent: #ff5c5c; /* красный */
--accent-hover: #ff7070;
--accent-2: #14b8a6; /* teal */

/* СТАЛО */
--accent: #0ea5e9; /* brand-500 — sky blue */
--accent-hover: #0284c7; /* brand-600 */
--accent-2: #14b8a6; /* accent-500 — teal (совпадает) */
```

#### Дополнительные цвета Нейрона (добавить)

```css
--brand-50: #f0f9ff;
--brand-100: #e0f2fe;
--brand-200: #bae6fd;
--brand-300: #7dd3fc;
--brand-400: #38bdf8;
--brand-500: #0ea5e9;
--brand-600: #0284c7;
--brand-700: #0369a1;

--accent-50: #f0fdfa;
--accent-100: #ccfbf1;
--accent-200: #99f6e4;
--accent-300: #5eead4;
--accent-400: #2dd4bf;
--accent-500: #14b8a6;
--accent-600: #0d9488;
--accent-700: #0f766e;
```

#### Семантические цвета (оставить как есть)

```css
--ok: #22c55e; /* green — без изменений */
--destructive: #ef4444; /* red — без изменений */
```

#### Бордеры (добавить/обновить)

```css
--border: #e2e8f0; /* slate-200 */
--border-light: #f1f5f9; /* slate-100 */
```

### 2.2. Подключение шрифтов

**Файл**: `ui/index.html`

Добавить в `<head>`:

```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap"
  rel="stylesheet"
/>
```

**Файл**: `ui/src/styles/base.css`

```css
:root {
  --font-sans: "Inter", ui-sans-serif, system-ui, -apple-system, sans-serif;
  --font-display: "Space Grotesk", var(--font-sans);
}

body {
  font-family: var(--font-sans);
}

h1,
h2,
h3 {
  font-family: var(--font-display);
}
```

### 2.3. Border-radius и скругления

**Файл**: `ui/src/styles/base.css`

```css
:root {
  --radius-sm: 8px;
  --radius: 12px; /* основной — rounded-xl */
  --radius-lg: 16px; /* rounded-2xl */
  --radius-full: 9999px; /* rounded-full (пилюля) */
}
```

Обновить компоненты:

| Элемент     | Было                   | Стало                                    |
| ----------- | ---------------------- | ---------------------------------------- |
| Карточки    | `border-radius: 4-6px` | `border-radius: var(--radius)` (12px)    |
| Кнопки      | `border-radius: 4px`   | `border-radius: var(--radius)` (12px)    |
| Бейджи/теги | `border-radius: 4px`   | `border-radius: var(--radius-full)`      |
| Модалки     | `border-radius: 8px`   | `border-radius: var(--radius-lg)` (16px) |
| Инпуты      | `border-radius: 4px`   | `border-radius: var(--radius-sm)` (8px)  |

### 2.4. Тени

**Файл**: `ui/src/styles/base.css`

```css
:root {
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.05);
  --shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1);
  --shadow-lg: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1);
  --shadow-xl: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1);
  --shadow-brand: 0 10px 15px -3px rgba(14, 165, 233, 0.25);
}
```

### 2.5. Кнопки

**Файл**: `ui/src/styles/components.css`

```css
/* Primary (градиент brand → accent) */
.btn-primary {
  background: linear-gradient(to right, var(--brand-500), var(--accent-500));
  color: #ffffff;
  border: none;
  border-radius: var(--radius);
  padding: 10px 24px;
  font-weight: 600;
  font-size: 14px;
  box-shadow: var(--shadow-brand);
  transition: all 0.2s ease;
  cursor: pointer;
}

.btn-primary:hover {
  background: linear-gradient(to right, var(--brand-600), var(--accent-600));
  box-shadow: 0 10px 20px -3px rgba(14, 165, 233, 0.3);
  transform: translateY(-1px);
}

/* Secondary (бордер) */
.btn-secondary {
  background: transparent;
  color: var(--text);
  border: 2px solid var(--border);
  border-radius: var(--radius);
  padding: 10px 24px;
  font-weight: 600;
  font-size: 14px;
  transition: all 0.2s ease;
  cursor: pointer;
}

.btn-secondary:hover {
  border-color: var(--brand-300);
  color: var(--brand-600);
}
```

### 2.6. Хедер и навигация

**Файл**: `ui/src/ui/app.ts` + `ui/src/styles/layout.css`

```css
/* Хедер в стиле Нейрона */
.app-header {
  background: rgba(255, 255, 255, 0.8);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border-light);
  position: sticky;
  top: 0;
  z-index: 50;
  transition: box-shadow 0.3s ease;
}

.app-header.scrolled {
  box-shadow: var(--shadow-sm);
}

/* Навигация */
.nav-link {
  color: var(--text);
  font-size: 14px;
  font-weight: 500;
  transition: color 0.2s;
}

.nav-link:hover,
.nav-link.active {
  color: var(--accent); /* brand-500 */
}
```

### 2.7. Логотип

Заменить логотип OpenClaw на логотип Нейрона:

- Скопировать `neiron-net/public/images/logo-sm.png` → `openclaw/ui/public/images/logo.png`
- Обновить ссылку на логотип в `ui/src/ui/app.ts`
- В тёмных зонах (сайдбар, если есть) использовать `filter: invert(1)` или отдельный белый вариант

### 2.8. Анимации

**Файл**: `ui/src/styles/base.css`

```css
/* Fade-in-up (появление секций) */
@keyframes fade-in-up {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.animate-fade-in-up {
  animation: fade-in-up 0.6s ease-out both;
}

.animation-delay-200 {
  animation-delay: 0.2s;
}
.animation-delay-400 {
  animation-delay: 0.4s;
}
.animation-delay-600 {
  animation-delay: 0.6s;
}

/* Hover-подъём для карточек */
.card-hover {
  transition: all 0.3s ease;
}

.card-hover:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-xl);
}

/* Gradient text */
.text-gradient {
  background: linear-gradient(135deg, var(--brand-600), var(--accent-500));
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
```

### 2.9. Фоновые декоративные элементы (опционально)

На странице Overview / Dashboard можно добавить:

```css
/* Blur-круги как на лендинге Нейрона */
.bg-decoration-1 {
  position: absolute;
  top: 80px;
  left: 25%;
  width: 288px;
  height: 288px;
  background: rgba(186, 230, 253, 0.2); /* brand-200/20 */
  border-radius: 9999px;
  filter: blur(48px);
  pointer-events: none;
  z-index: -1;
}

.bg-decoration-2 {
  position: absolute;
  top: 160px;
  right: 25%;
  width: 384px;
  height: 384px;
  background: rgba(153, 246, 228, 0.15); /* accent-200/15 */
  border-radius: 9999px;
  filter: blur(48px);
  pointer-events: none;
  z-index: -1;
}
```

---

## Часть 3. Затрагиваемые файлы

### i18n (русский язык)

| Файл                            | Действие                                  |
| ------------------------------- | ----------------------------------------- |
| `ui/src/i18n/locales/ru.ts`     | **Создать** — полный перевод (~338 строк) |
| `ui/src/i18n/lib/types.ts`      | Добавить `"ru"` в `Locale`                |
| `ui/src/i18n/lib/registry.ts`   | Добавить lazy-import `ru`                 |
| `ui/src/i18n/lib/translate.ts`  | Изменить `DEFAULT_LOCALE` на `"ru"`       |
| `ui/src/i18n/locales/en.ts`     | Добавить `ru: "Russian"` в `languages`    |
| `ui/src/i18n/locales/zh-CN.ts`  | Добавить `ru: "俄语"`                     |
| `ui/src/i18n/locales/zh-TW.ts`  | Добавить `ru: "俄語"`                     |
| `ui/src/i18n/locales/pt-BR.ts`  | Добавить `ru: "Russo"`                    |
| `ui/src/i18n/locales/de.ts`     | Добавить `ru: "Russisch"`                 |
| `ui/src/i18n/locales/es.ts`     | Добавить `ru: "Ruso"`                     |
| `ui/src/ui/views/overview.ts`   | Вынести хардкод строки в i18n             |
| `ui/src/ui/views/*.ts` (~10 шт) | Проверить и вынести `title`/`aria-label`  |

### Стилизация

| Файл                           | Действие                                       |
| ------------------------------ | ---------------------------------------------- |
| `ui/index.html`                | Подключить Google Fonts (Inter, Space Grotesk) |
| `ui/src/styles/base.css`       | Заменить цвета, шрифты, добавить переменные    |
| `ui/src/styles/components.css` | Кнопки, карточки, бейджи                       |
| `ui/src/styles/layout.css`     | Хедер, навигация, сайдбар                      |
| `ui/src/styles/config.css`     | Формы конфигурации                             |
| `ui/src/styles/chat/*.css`     | Стили чата                                     |
| `ui/src/ui/app.ts`             | Логотип, структура хедера                      |
| `ui/src/ui/views/overview.ts`  | Фоновые декорации                              |
| `ui/public/images/logo.png`    | **Создать** — скопировать логотип Нейрона      |

---

## Часть 4. Порядок выполнения

### Фаза 1 — Русский язык (приоритет)

1. Создать `ru.ts` с полным переводом всех ключей из `en.ts`
2. Зарегистрировать `ru` в `types.ts` и `registry.ts`
3. Добавить `ru: "Русский"` / `"Russian"` во все существующие локали
4. Изменить `DEFAULT_LOCALE` на `"ru"` в `translate.ts`
5. Пройти по view-компонентам и вынести оставшиеся хардкод-строки в i18n
6. Проверить: запустить UI, переключить язык, убедиться что всё отображается

### Фаза 2 — Цвета и шрифты

7. Подключить Inter + Space Grotesk в `index.html`
8. Заменить все CSS-переменные цветов в `base.css`
9. Обновить `font-family` на Inter / Space Grotesk
10. Проверить контрастность текста на светлом фоне

### Фаза 3 — Компоненты

11. Обновить border-radius (карточки, кнопки, инпуты, модалки)
12. Обновить тени (добавить shadow-переменные)
13. Переделать кнопки (gradient primary, border secondary)
14. Обновить хедер (frosted glass, логотип)
15. Обновить навигацию (цвета, hover-эффекты)

### Фаза 4 — Полировка

16. Добавить анимации (fade-in-up, hover-подъём, text-gradient)
17. Добавить фоновые декорации на дашборд
18. Финальная проверка всех страниц и состояний
19. Тестирование на мобильных breakpoints
