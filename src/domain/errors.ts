export enum ErrorCode {
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN_ROLE = "FORBIDDEN_ROLE",
  NOT_FOUND = "NOT_FOUND",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_TRANSITION = "INVALID_TRANSITION",
  RATE_LIMITED = "RATE_LIMITED",
  AGE_POLICY_BLOCKED = "AGE_POLICY_BLOCKED",
  FEATURE_DISABLED = "FEATURE_DISABLED",
  SAFETY_BLOCKED = "SAFETY_BLOCKED",
  CONFLICT = "CONFLICT",
  IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT",
  TWO_FA_REQUIRED = "TWO_FA_REQUIRED",
  INTERNAL_ERROR = "INTERNAL_ERROR",
}

const ERROR_MESSAGES_RU: Record<string, string> = {
  "err.unauthorized": "Не удалось подтвердить вход через Telegram. Открой приложение из бота ещё раз.",
  "err.forbidden_role": "Недостаточно прав для этого действия.",
  "err.not_found": "Объект не найден.",
  "err.validation": "Проверь корректность введённых данных.",
  "err.invalid_transition": "Это действие сейчас недоступно для текущего статуса.",
  "err.rate_limited": "Слишком много запросов. Подожди немного и попробуй снова.",
  "err.age_policy_blocked": "Функция отключена для текущей возрастной полосы или ожидает юридического одобрения.",
  "err.feature_disabled": "Функция временно отключена администратором.",
  "err.safety_blocked": "Сообщение или запрос остановлены проверкой безопасности.",
  "err.conflict": "Конфликт состояния. Обнови экран и попробуй снова.",
  "err.two_fa_required": "Требуется подтверждение 2FA.",
  "err.internal": "Внутренняя ошибка сервиса. Попробуй чуть позже.",
};

export function translateError(key: string): string {
  return ERROR_MESSAGES_RU[key] || key;
}

export class DomainError extends Error {
  public readonly code: ErrorCode;
  public readonly httpStatus: number;
  public readonly i18nKey: string;
  public readonly detail: string;

  constructor(code: ErrorCode, httpStatus: number, i18nKey: string, detail = "") {
    super(`${code}: ${detail || i18nKey}`);
    this.code = code;
    this.httpStatus = httpStatus;
    this.i18nKey = i18nKey;
    this.detail = detail;
  }
}
