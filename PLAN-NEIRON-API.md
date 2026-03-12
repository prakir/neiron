# План: подключение OpenClaw через API-ключ Нейрона + серверная часть

## Общая архитектура

```
┌─────────────────────┐     API Key      ┌──────────────────────┐
│   neiron.net        │◄────────────────►│  Нейрон Backend      │
│   (сайт)            │  валидация       │  (сервис)            │
│                     │                  │                      │
│  - Регистрация      │                  │  - Валидация ключей  │
│  - Подписки         │                  │  - Маршрутизация AI  │
│  - Генерация ключей │                  │  - Локальные модели  │
│  - Дашборд          │                  │  - Claude API        │
└─────────────────────┘                  │  - ChatGPT API      │
                                         │  - Ollama            │
┌─────────────────────┐     API Key      │                      │
│   OpenClaw App      │◄────────────────►│                      │
│   (клиент)          │  подключение     └──────────────────────┘
│                     │
│  - Чат с ассистентом│
│  - Настройки        │
│  - Каналы           │
└─────────────────────┘
```

**Поток работы пользователя:**

1. Регистрируется на neiron.net, оформляет подписку
2. Генерирует API-ключ в дашборде (`neiron_xxxxx...`)
3. Вводит API-ключ в OpenClaw → подключается к Нейрон Backend
4. Общается с AI-ассистентом через чат, каналы (Telegram, WhatsApp и т.д.)

---

## Часть 1. Нейрон Backend Service (новый проект)

### 1.1. Технический стек

| Компонент       | Технология                                      |
| --------------- | ----------------------------------------------- |
| Язык            | TypeScript (Node.js ≥22)                        |
| Фреймворк       | Fastify 5 или Express 5                         |
| База данных     | PostgreSQL (общая с neiron.net)                 |
| ORM             | Prisma (общая схема с neiron.net)               |
| Кеширование     | Redis (опционально, для сессий и rate limiting) |
| Контейнеризация | Docker + docker-compose                         |
| Протоколы       | HTTP/REST + WebSocket (для стриминга)           |

### 1.2. Структура проекта

```
neiron-backend/
├── src/
│   ├── index.ts                    # Точка входа
│   ├── config.ts                   # Конфигурация (env, defaults)
│   ├── server.ts                   # HTTP + WebSocket сервер
│   │
│   ├── auth/                       # Аутентификация
│   │   ├── api-key-validator.ts    # Валидация API-ключей через БД neiron.net
│   │   ├── rate-limiter.ts         # Rate limiting по плану подписки
│   │   └── middleware.ts           # Auth middleware для Fastify/Express
│   │
│   ├── providers/                  # AI-провайдеры
│   │   ├── types.ts                # Общие типы (ProviderRequest, ProviderResponse)
│   │   ├── router.ts              # Маршрутизация запросов к провайдерам
│   │   ├── claude.ts              # Anthropic Claude (Auth Token)
│   │   ├── openai.ts              # OpenAI ChatGPT (API Key)
│   │   ├── ollama.ts              # Локальные модели через Ollama
│   │   └── local-llm.ts           # Прямое подключение к llama.cpp / vLLM
│   │
│   ├── gateway/                    # Gateway-совместимый протокол
│   │   ├── ws-handler.ts          # WebSocket обработчик (протокол OpenClaw)
│   │   ├── protocol.ts            # Сериализация/десериализация фреймов
│   │   ├── session-manager.ts     # Управление сессиями пользователей
│   │   └── stream-bridge.ts       # Стриминг ответов от провайдеров → WS
│   │
│   ├── api/                        # REST API эндпоинты
│   │   ├── v1/
│   │   │   ├── chat-completions.ts # POST /v1/chat/completions (OpenAI-совместимый)
│   │   │   ├── health.ts          # GET /health
│   │   │   ├── models.ts          # GET /v1/models (список доступных моделей)
│   │   │   └── user.ts            # GET /v1/user (информация о пользователе/лимитах)
│   │   └── internal/
│   │       └── validate-key.ts    # POST /internal/validate-key (для openclaw)
│   │
│   ├── usage/                      # Учёт использования
│   │   ├── tracker.ts             # Трекинг токенов/запросов
│   │   └── billing.ts            # Подсчёт стоимости для биллинга
│   │
│   └── lib/
│       ├── prisma.ts              # Prisma клиент
│       ├── logger.ts              # Логирование
│       └── errors.ts              # Типизированные ошибки
│
├── prisma/
│   └── schema.prisma              # Расширенная схема (может импортировать из neiron.net)
│
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── package.json
└── tsconfig.json
```

### 1.3. API-эндпоинты сервиса

#### Аутентификация

```
Все запросы требуют заголовок:
Authorization: Bearer neiron_xxxxx...
```

#### Основные эндпоинты

| Метод  | Путь                     | Описание                                         |
| ------ | ------------------------ | ------------------------------------------------ |
| `GET`  | `/health`                | Healthcheck                                      |
| `GET`  | `/v1/models`             | Список доступных моделей для пользователя        |
| `GET`  | `/v1/user`               | Информация о пользователе, лимиты, использование |
| `POST` | `/v1/chat/completions`   | OpenAI-совместимый чат (stream + non-stream)     |
| `POST` | `/v1/responses`          | Расширенный формат (файлы, изображения)          |
| `WS`   | `/v1/gateway`            | WebSocket для OpenClaw протокола                 |
| `POST` | `/internal/validate-key` | Валидация API-ключа (для OpenClaw bootstrap)     |

#### POST `/v1/chat/completions`

```json
// Request
{
  "model": "claude-sonnet-4",           // или "gpt-4o", "local/llama3"
  "messages": [
    { "role": "system", "content": "..." },
    { "role": "user", "content": "..." }
  ],
  "stream": true,
  "temperature": 0.7,
  "max_tokens": 4096
}

// Response (stream: false)
{
  "id": "chatcmpl-xxx",
  "model": "claude-sonnet-4",
  "choices": [{
    "message": { "role": "assistant", "content": "..." },
    "finish_reason": "stop"
  }],
  "usage": { "prompt_tokens": 100, "completion_tokens": 200 }
}
```

#### GET `/v1/models`

```json
{
  "models": [
    {
      "id": "claude-sonnet-4",
      "name": "Claude Sonnet 4",
      "provider": "anthropic",
      "available": true,
      "contextWindow": 200000,
      "maxTokens": 8192
    },
    {
      "id": "gpt-4o",
      "name": "GPT-4o",
      "provider": "openai",
      "available": true,
      "contextWindow": 128000,
      "maxTokens": 16384
    },
    {
      "id": "local/llama3-70b",
      "name": "Llama 3 70B (локальная)",
      "provider": "local",
      "available": true,
      "contextWindow": 8192,
      "maxTokens": 4096
    }
  ]
}
```

#### GET `/v1/user`

```json
{
  "id": "user_xxx",
  "name": "Иван Петров",
  "email": "ivan@example.com",
  "plan": "business",
  "usage": {
    "requestsToday": 142,
    "requestsLimit": 50000,
    "tokensToday": 245000,
    "tokensLimit": null
  },
  "rateLimit": {
    "remaining": 858,
    "resetAt": "2026-03-11T00:00:00Z"
  }
}
```

### 1.4. Провайдеры AI-моделей

#### 1.4.1. Anthropic Claude

**Файл**: `src/providers/claude.ts`

```typescript
interface ClaudeProviderConfig {
  authToken: string; // Anthropic Auth Token (из .env)
  baseUrl?: string; // default: https://api.anthropic.com
  defaultModel?: string; // default: claude-sonnet-4-20250514
  maxRetries?: number;
}
```

**Подключение**:

- Используем `@anthropic-ai/sdk`
- Аутентификация через `x-api-key` header
- Стриминг через SSE (server-sent events)
- Поддержка tool_use, thinking, vision

**Доступные модели**:

- `claude-opus-4` — Opus 4
- `claude-sonnet-4` — Sonnet 4
- `claude-haiku-4` — Haiku 4

#### 1.4.2. OpenAI ChatGPT

**Файл**: `src/providers/openai.ts`

```typescript
interface OpenAIProviderConfig {
  apiKey: string; // OpenAI API Key (из .env)
  baseUrl?: string; // default: https://api.openai.com/v1
  organization?: string;
  defaultModel?: string; // default: gpt-4o
}
```

**Подключение**:

- Используем `openai` SDK
- Аутентификация через `Authorization: Bearer` header
- Стриминг через SSE
- Поддержка function calling, vision, JSON mode

**Доступные модели**:

- `gpt-4o` — GPT-4o
- `gpt-4o-mini` — GPT-4o Mini
- `o3` — o3 (reasoning)
- `o4-mini` — o4 Mini

#### 1.4.3. Локальные модели (Ollama)

**Файл**: `src/providers/ollama.ts`

```typescript
interface OllamaProviderConfig {
  baseUrl: string; // default: http://localhost:11434
  models?: string[]; // whitelist моделей
  pullOnDemand?: boolean; // скачивать модель если нет
}
```

**Подключение**:

- HTTP API: `POST /api/chat` (Ollama native) или OpenAI-совместимый `POST /v1/chat/completions`
- Без аутентификации (localhost)
- Стриминг через NDJSON

**Доступные модели** (определяются автоматически):

- `local/llama3-70b`
- `local/mistral-7b`
- `local/codellama-34b`
- И любые другие установленные в Ollama

#### 1.4.4. Прямое подключение к llama.cpp / vLLM

**Файл**: `src/providers/local-llm.ts`

```typescript
interface LocalLLMProviderConfig {
  type: "llama-cpp" | "vllm";
  baseUrl: string; // http://localhost:8080
  models: LocalModelDef[];
}

interface LocalModelDef {
  id: string;
  name: string;
  contextWindow: number;
  maxTokens: number;
}
```

**Подключение**:

- OpenAI-совместимый API (llama.cpp и vLLM оба поддерживают)
- Без аутентификации
- Стриминг через SSE

### 1.5. Маршрутизация моделей

**Файл**: `src/providers/router.ts`

```typescript
class ModelRouter {
  // Маршрутизация по префиксу модели
  // "claude-*"      → ClaudeProvider
  // "gpt-*", "o3*"  → OpenAIProvider
  // "local/*"       → OllamaProvider или LocalLLMProvider

  async route(request: ChatRequest, apiKey: ValidatedKey): Promise<ChatResponse> {
    const provider = this.resolveProvider(request.model);

    // Проверка доступности модели для плана пользователя
    this.checkModelAccess(request.model, apiKey.plan);

    // Трекинг использования
    this.usageTracker.trackRequest(apiKey.userId, request);

    // Выполнение запроса
    return provider.chat(request);
  }
}
```

**Ограничения по планам**:

| Модель            | Standard | Business |
| ----------------- | -------- | -------- |
| `claude-haiku-4`  | ✅       | ✅       |
| `claude-sonnet-4` | ❌       | ✅       |
| `claude-opus-4`   | ❌       | ✅       |
| `gpt-4o-mini`     | ✅       | ✅       |
| `gpt-4o`          | ❌       | ✅       |
| `local/*`         | ✅       | ✅       |

### 1.6. Валидация API-ключей

**Файл**: `src/auth/api-key-validator.ts`

```typescript
interface ValidatedKey {
  userId: string;
  plan: "standard" | "business";
  name?: string;
  enabled: boolean;
  rateLimitMax: number;
  rateLimitTimeWindow: number;
  remaining: number;
  expiresAt?: Date;
}

class ApiKeyValidator {
  // Прямой запрос к PostgreSQL (общая БД с neiron.net)
  // Таблица: api_keys (Prisma модель apikey)

  async validate(rawKey: string): Promise<ValidatedKey | null> {
    // 1. Хешируем ключ (better-auth хранит хеш)
    // 2. Ищем в БД по хешу
    // 3. Проверяем enabled, expiresAt
    // 4. Проверяем rate limit (requestCount, remaining, refill)
    // 5. Получаем plan из subscription через user_id
    // 6. Инкрементим requestCount
    // 7. Возвращаем ValidatedKey или null
  }
}
```

**Кеширование**:

- Валидированные ключи кешируются в памяти на 5 минут
- Rate limiting проверяется в реальном времени (без кеша)
- Инвалидация кеша при revoke ключа (через webhook из neiron.net)

### 1.7. WebSocket Gateway протокол

**Файл**: `src/gateway/ws-handler.ts`

Нейрон Backend реализует подмножество протокола OpenClaw Gateway, чтобы OpenClaw-приложение могло подключаться напрямую.

**Поддерживаемые фреймы**:

| Фрейм             | Направление     | Описание                          |
| ----------------- | --------------- | --------------------------------- |
| `connect`         | Client → Server | Аутентификация с API-ключом       |
| `hello-ok`        | Server → Client | Успешное подключение + метаданные |
| `hello-fail`      | Server → Client | Ошибка аутентификации             |
| `chat.send`       | Client → Server | Отправка сообщения                |
| `chat.stream`     | Server → Client | Потоковый ответ ассистента        |
| `chat.done`       | Server → Client | Завершение ответа                 |
| `models.list`     | Client → Server | Запрос списка моделей             |
| `models.response` | Server → Client | Список доступных моделей          |
| `session.new`     | Client → Server | Новая сессия                      |
| `session.list`    | Client → Server | Список сессий                     |

**Подключение из OpenClaw**:

```
WS wss://api.neiron.net/v1/gateway

Frame: connect
{
  "auth": {
    "mode": "neiron-api-key",
    "apiKey": "neiron_xxxxx..."
  }
}

Frame: hello-ok
{
  "version": "1.0.0",
  "user": { "name": "Иван Петров", "plan": "business" },
  "models": [...],
  "features": ["chat", "stream", "tools"]
}
```

### 1.8. Конфигурация сервиса

**Файл**: `.env.example`

```bash
# Сервер
PORT=3100
HOST=0.0.0.0
NODE_ENV=production

# База данных (общая с neiron.net)
DATABASE_URL=postgresql://user:pass@localhost:5432/neiron

# Redis (опционально)
REDIS_URL=redis://localhost:6379

# Провайдеры AI
ANTHROPIC_AUTH_TOKEN=sk-ant-xxxxx
OPENAI_API_KEY=sk-xxxxx

# Локальные модели
OLLAMA_BASE_URL=http://localhost:11434
LOCAL_LLM_BASE_URL=http://localhost:8080
LOCAL_LLM_TYPE=llama-cpp

# Безопасность
CORS_ORIGINS=https://neiron.net,http://localhost:4322
API_KEY_CACHE_TTL=300

# Логирование
LOG_LEVEL=info
```

### 1.9. Docker-конфигурация

**Файл**: `docker-compose.yml`

```yaml
services:
  neiron-backend:
    build: .
    ports:
      - "3100:3100"
    environment:
      - DATABASE_URL=postgresql://neiron:pass@postgres:5432/neiron
      - ANTHROPIC_AUTH_TOKEN=${ANTHROPIC_AUTH_TOKEN}
      - OPENAI_API_KEY=${OPENAI_API_KEY}
      - OLLAMA_BASE_URL=http://ollama:11434
    depends_on:
      - postgres
    restart: unless-stopped

  ollama:
    image: ollama/ollama:latest
    ports:
      - "11434:11434"
    volumes:
      - ollama_data:/root/.ollama
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: all
              capabilities: [gpu]

  postgres:
    image: postgres:17
    environment:
      POSTGRES_DB: neiron
      POSTGRES_USER: neiron
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - pg_data:/var/lib/postgresql/data
    ports:
      - "5432:5432"

volumes:
  ollama_data:
  pg_data:
```

---

## Часть 2. Изменения в OpenClaw (клиент)

### 2.1. Новый режим подключения — «Нейрон API-ключ»

Добавить как **первый** (приоритетный) вариант подключения в UI Overview.

#### Файлы для изменения

| Файл                                            | Что менять                                                            |
| ----------------------------------------------- | --------------------------------------------------------------------- |
| `ui/src/ui/views/overview.ts`                   | Добавить блок «Подключение через Нейрон» выше текущего Gateway Access |
| `ui/src/ui/controllers/control-ui-bootstrap.ts` | Поддержка нового режима подключения                                   |
| `ui/src/ui/gateway.ts`                          | Новый метод `connectViaNeiron(apiKey)`                                |
| `ui/src/i18n/locales/ru.ts`                     | Новые ключи перевода                                                  |
| `ui/src/i18n/locales/en.ts`                     | Английские строки                                                     |
| `ui/src/styles/components.css`                  | Стили для блока подключения                                           |

#### UI блок «Подключение через Нейрон»

```html
<!-- Новый блок, первый на странице Overview -->
<div class="card neiron-connect-card">
  <div class="card-title">🔗 Подключение через Нейрон</div>
  <div class="card-sub">
    Введите API-ключ из личного кабинета neiron.net для подключения к облачному сервису.
  </div>

  <div class="form-row">
    <label>API-ключ</label>
    <input type="password" placeholder="neiron_xxxxx..." id="neiron-api-key" />
  </div>

  <div class="form-row">
    <label>Сервер</label>
    <input type="text" value="https://api.neiron.net" id="neiron-server-url" />
  </div>

  <button class="btn primary" id="neiron-connect-btn">Подключить</button>

  <div class="neiron-status" id="neiron-status">
    <!-- Статус подключения: имя пользователя, план, лимиты -->
  </div>
</div>

<!-- Разделитель -->
<div class="divider-text">или подключитесь к локальному шлюзу</div>

<!-- Существующий блок Gateway Access -->
<div class="card">
  <div class="card-title">Gateway Access</div>
  ...
</div>
```

#### Новые i18n ключи

```typescript
// ru.ts
neiron: {
  connect: {
    title: "Подключение через Нейрон",
    subtitle: "Введите API-ключ из личного кабинета neiron.net для подключения к облачному сервису.",
    apiKeyLabel: "API-ключ",
    apiKeyPlaceholder: "neiron_xxxxx...",
    serverLabel: "Сервер",
    connectBtn: "Подключить",
    disconnectBtn: "Отключить",
    orLocalGateway: "или подключитесь к локальному шлюзу",
    status: {
      connecting: "Подключение...",
      connected: "Подключено",
      error: "Ошибка подключения",
      invalidKey: "Недействительный API-ключ",
      expired: "Ключ истёк",
      rateLimited: "Превышен лимит запросов",
    },
    user: {
      plan: "Тариф: {plan}",
      usage: "Использовано: {used} из {total} запросов",
      models: "Доступные модели",
    },
    getKey: "Получить API-ключ на neiron.net",
  },
},
```

### 2.2. Логика подключения в gateway.ts

**Файл**: `ui/src/ui/gateway.ts`

```typescript
class GatewayBrowserClient {
  // Новый метод
  async connectViaNeiron(apiKey: string, serverUrl: string): Promise<void> {
    // 1. Валидация формата ключа (начинается с "neiron_")
    // 2. POST ${serverUrl}/internal/validate-key с Bearer auth
    // 3. Если ОК — открываем WebSocket к ${serverUrl}/v1/gateway
    // 4. Отправляем connect фрейм с auth.mode = "neiron-api-key"
    // 5. Ждём hello-ok
    // 6. Сохраняем apiKey и serverUrl в localStorage
  }
}
```

### 2.3. Сохранение настроек

**localStorage ключи**:

- `neiron.apiKey` — зашифрованный API-ключ (или просто base64)
- `neiron.serverUrl` — URL сервера
- `neiron.connectionMode` — `"neiron"` | `"local-gateway"`
- `neiron.lastUser` — имя пользователя для отображения

---

## Часть 3. Изменения в neiron.net (сайт)

### 3.1. Улучшение дашборда

#### Текущее состояние

- API-ключи уже генерируются (`POST /api/keys`)
- Уже есть лимиты по планам (`api-key-limits.ts`)
- Уже есть отображение в дашборде (tab «API-ключи»)

#### Нужно добавить

**Файл**: `src/pages/dashboard.astro`

1. **Инструкция по подключению** — после создания ключа показать:

   ```
   Как подключить:
   1. Скачайте приложение Нейрон (ссылка)
   2. Откройте приложение
   3. Вставьте API-ключ: neiron_xxxxx...
   4. Нажмите «Подключить»
   ```

2. **Статистика использования** — для каждого ключа:
   - Количество запросов сегодня / лимит
   - Последний запрос (дата/время)
   - Использованные модели

3. **Выбор провайдеров** — пользователь может подключить свои ключи:
   - Свой OpenAI API Key (для экономии)
   - Свой Anthropic API Key
   - Ollama URL (для локальных моделей)

### 3.2. Новые API-эндпоинты на neiron.net

| Метод | Путь                       | Описание                        |
| ----- | -------------------------- | ------------------------------- |
| `GET` | `/api/keys/{id}/usage`     | Статистика использования ключа  |
| `PUT` | `/api/keys/{id}/providers` | Настройка провайдеров для ключа |
| `GET` | `/api/keys/{id}/providers` | Получить настройки провайдеров  |

### 3.3. Расширение схемы БД

**Файл**: `prisma/schema.prisma`

```prisma
// Добавить новую модель для пользовательских провайдеров
model UserProvider {
  id          String   @id @default(cuid())
  userId      String
  provider    String   // "anthropic", "openai", "ollama"
  apiKey      String?  // зашифрованный ключ провайдера
  baseUrl     String?  // кастомный URL (для Ollama)
  enabled     Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  user        User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, provider])
  @@map("user_providers")
}

// Добавить модель для учёта использования
model UsageLog {
  id          String   @id @default(cuid())
  userId      String
  apiKeyId    String
  model       String   // "claude-sonnet-4", "gpt-4o", etc.
  provider    String   // "anthropic", "openai", "local"
  promptTokens    Int
  completionTokens Int
  totalTokens     Int
  costUsd     Float?   // себестоимость запроса
  createdAt   DateTime @default(now())

  user        User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, createdAt])
  @@index([apiKeyId, createdAt])
  @@map("usage_logs")
}
```

---

## Часть 4. Безопасность

### 4.1. Передача API-ключей

- Все соединения **только через HTTPS/WSS**
- API-ключи передаются в `Authorization: Bearer` заголовке (не в URL/query)
- Ключи хешируются в БД (better-auth использует SHA-256)
- В логах ключи маскируются (`neiron_xxx...xxx`)

### 4.2. Rate Limiting

**Уровни**:

1. **По ключу** — определяется планом подписки (100/1000 req/min)
2. **По IP** — глобальный лимит для защиты от DDoS (1000 req/min с одного IP)
3. **По модели** — дополнительные лимиты для дорогих моделей (Claude Opus)

**Реализация**:

- Sliding window counter в Redis (или in-memory для dev)
- HTTP заголовки: `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `Retry-After`

### 4.3. Пользовательские ключи провайдеров

- Шифруются AES-256-GCM перед сохранением в БД
- Ключ шифрования в переменных окружения (`ENCRYPTION_KEY`)
- Никогда не возвращаются клиенту в открытом виде
- При запросе к провайдеру расшифровываются в памяти

### 4.4. Изоляция сессий

- Каждый пользователь имеет отдельный пул сессий
- Сессии изолированы на уровне WebSocket соединения
- История сообщений хранится в памяти (или Redis) с TTL

---

## Часть 5. Порядок реализации

### Фаза 1 — MVP Нейрон Backend (1-2 недели)

| #    | Задача                                                | Приоритет |
| ---- | ----------------------------------------------------- | --------- |
| 1.1  | Инициализация проекта (Fastify + Prisma + TypeScript) | Высокий   |
| 1.2  | Валидация API-ключей из БД neiron.net                 | Высокий   |
| 1.3  | Rate limiting middleware                              | Высокий   |
| 1.4  | Claude провайдер (Anthropic SDK)                      | Высокий   |
| 1.5  | OpenAI провайдер (OpenAI SDK)                         | Высокий   |
| 1.6  | `POST /v1/chat/completions` (без стриминга)           | Высокий   |
| 1.7  | `POST /v1/chat/completions` (стриминг SSE)            | Высокий   |
| 1.8  | `GET /v1/models` и `GET /v1/user`                     | Средний   |
| 1.9  | Docker + docker-compose                               | Средний   |
| 1.10 | Healthcheck и базовый мониторинг                      | Средний   |

### Фаза 2 — WebSocket Gateway (1 неделя)

| #   | Задача                                              | Приоритет |
| --- | --------------------------------------------------- | --------- |
| 2.1 | WebSocket сервер с OpenClaw-совместимым протоколом  | Высокий   |
| 2.2 | Обработка `connect` / `hello-ok` / `hello-fail`     | Высокий   |
| 2.3 | Обработка `chat.send` / `chat.stream` / `chat.done` | Высокий   |
| 2.4 | Менеджер сессий (in-memory)                         | Средний   |
| 2.5 | `models.list` / `models.response` фреймы            | Средний   |

### Фаза 3 — OpenClaw UI (3-5 дней)

| #   | Задача                                            | Приоритет |
| --- | ------------------------------------------------- | --------- |
| 3.1 | UI блок «Подключение через Нейрон» в Overview     | Высокий   |
| 3.2 | `connectViaNeiron()` в gateway.ts                 | Высокий   |
| 3.3 | Сохранение API-ключа в localStorage               | Высокий   |
| 3.4 | Автоподключение при загрузке (если ключ сохранён) | Средний   |
| 3.5 | i18n строки (ru + en)                             | Средний   |
| 3.6 | Стили для блока подключения                       | Средний   |

### Фаза 4 — Локальные модели (3-5 дней)

| #   | Задача                             | Приоритет |
| --- | ---------------------------------- | --------- |
| 4.1 | Ollama провайдер                   | Высокий   |
| 4.2 | Авто-определение доступных моделей | Средний   |
| 4.3 | llama.cpp / vLLM провайдер         | Низкий    |
| 4.4 | Настройка GPU/CPU в docker-compose | Средний   |

### Фаза 5 — Расширения neiron.net (3-5 дней)

| #   | Задача                                                 | Приоритет |
| --- | ------------------------------------------------------ | --------- |
| 5.1 | Инструкция по подключению после генерации ключа        | Средний   |
| 5.2 | Статистика использования API-ключей                    | Средний   |
| 5.3 | Пользовательские провайдеры (свои ключи OpenAI/Claude) | Средний   |
| 5.4 | Модели UserProvider и UsageLog в Prisma                | Средний   |
| 5.5 | API эндпоинты для провайдеров и статистики             | Средний   |

### Фаза 6 — Продакшн (1 неделя)

| #   | Задача                                       | Приоритет |
| --- | -------------------------------------------- | --------- |
| 6.1 | Деплой Нейрон Backend (VPS / Cloud)          | Высокий   |
| 6.2 | SSL-сертификаты (Let's Encrypt)              | Высокий   |
| 6.3 | Мониторинг (Prometheus + Grafana или Sentry) | Средний   |
| 6.4 | Резервное копирование БД                     | Средний   |
| 6.5 | CI/CD пайплайн                               | Средний   |
| 6.6 | Нагрузочное тестирование                     | Низкий    |

---

## Часть 6. Затрагиваемые файлы (сводка)

### Новый проект: neiron-backend/

```
neiron-backend/
├── src/index.ts
├── src/config.ts
├── src/server.ts
├── src/auth/api-key-validator.ts
├── src/auth/rate-limiter.ts
├── src/auth/middleware.ts
├── src/providers/types.ts
├── src/providers/router.ts
├── src/providers/claude.ts
├── src/providers/openai.ts
├── src/providers/ollama.ts
├── src/providers/local-llm.ts
├── src/gateway/ws-handler.ts
├── src/gateway/protocol.ts
├── src/gateway/session-manager.ts
├── src/gateway/stream-bridge.ts
├── src/api/v1/chat-completions.ts
├── src/api/v1/health.ts
├── src/api/v1/models.ts
├── src/api/v1/user.ts
├── src/api/internal/validate-key.ts
├── src/usage/tracker.ts
├── src/lib/prisma.ts
├── src/lib/logger.ts
├── prisma/schema.prisma
├── Dockerfile
├── docker-compose.yml
├── package.json
└── tsconfig.json
```

### OpenClaw (изменения)

| Файл                                            | Действие                                 |
| ----------------------------------------------- | ---------------------------------------- |
| `ui/src/ui/views/overview.ts`                   | Добавить блок «Подключение через Нейрон» |
| `ui/src/ui/gateway.ts`                          | Метод `connectViaNeiron()`               |
| `ui/src/ui/controllers/control-ui-bootstrap.ts` | Поддержка нового режима                  |
| `ui/src/i18n/locales/ru.ts`                     | Секция `neiron.*`                        |
| `ui/src/i18n/locales/en.ts`                     | Секция `neiron.*`                        |
| `ui/src/styles/components.css`                  | Стили `.neiron-connect-card`             |

### neiron.net (изменения)

| Файл                                   | Действие                               |
| -------------------------------------- | -------------------------------------- |
| `prisma/schema.prisma`                 | Модели `UserProvider`, `UsageLog`      |
| `src/pages/dashboard.astro`            | Инструкция подключения, статистика     |
| `src/pages/api/keys/[id]/usage.ts`     | **Создать** — статистика использования |
| `src/pages/api/keys/[id]/providers.ts` | **Создать** — настройки провайдеров    |
| `src/lib/db.ts`                        | Функции для usage logs и providers     |
