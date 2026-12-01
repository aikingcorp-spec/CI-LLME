import { i18n } from "@lingui/core";
import { ph, t } from "@lingui/core/macro";
import {
  COMPUTER_RECOVERY_REQUIRED_ERROR,
  COMPUTER_RUNNING_ERROR,
  CONNECTOR_AUTH_UNAVAILABLE,
  EMAIL_NOT_INVITED,
  HOST_COMPUTER_PERMISSION_DENIED,
  isVoiceAccountErrorCode,
  MCP_OAUTH_CLIENT_REQUIRED,
} from "@rakazo/contracts";
import type { CredentialField } from "@rakazo/core";
import {
  authErrorMessage,
  CALL_NOT_RINGING_ERROR,
  errorCode,
  MAX_PASSWORD_LENGTH,
  MODEL_IMAGE_INPUT_ERROR,
  MODEL_IMAGE_INPUT_UNKNOWN,
  userErrorMessage,
} from "@rakazo/core";
import { translateRunError } from "@rakazo/i18n/run-error";

/** Text for a failure: human messages pass through; network and implementation detail become copy. */
export function errorText(error: unknown, fallback?: string, source?: "provider"): string {
  const message =
    typeof error === "string"
      ? error
      : error && typeof error === "object" && "message" in error
        ? error.message
        : undefined;
  const code =
    errorCode(error) ??
    (error && typeof error === "object" && "kind" in error ? error.kind : undefined);
  // The sender supplies its localized channel name in the account-specific message.
  if (code === "PHONE_ACCOUNT_MISSING" && typeof message === "string") return message;
  if (code === "PHONE_DELIVERY_UNAVAILABLE")
    return i18n.locale?.startsWith("vi")
      ? "Hiện chưa thể gửi mã. Vui lòng thử lại sau."
      : t`Cannot send a code right now. Try again later.`;
  if (code === "PHONE_NUMBER_INVALID")
    return i18n.locale?.startsWith("vi")
      ? "Số điện thoại không hợp lệ."
      : t`Enter a valid phone number.`;
  if (code === HOST_COMPUTER_PERMISSION_DENIED)
    return t`Máy này chưa cho phép bot sử dụng. Trong ứng dụng máy tính, mở Cài đặt → Máy bot và bật “Cho phép bot dùng máy tính này”.`;
  if (typeof message === "string" && message.trim() === MODEL_IMAGE_INPUT_ERROR)
    return t`This model cannot read images. Choose a model that supports images.`;
  if (typeof message === "string" && message.trim() === MODEL_IMAGE_INPUT_UNKNOWN)
    return t`Image input is not configured for this model.`;
  if (typeof message === "string" && message.trim() === CALL_NOT_RINGING_ERROR)
    return t`This call is no longer ringing.`;
  if (typeof message === "string" && message.trim() === COMPUTER_RECOVERY_REQUIRED_ERROR)
    return translateRunError(COMPUTER_RECOVERY_REQUIRED_ERROR);
  if (errorCode(error) === CONNECTOR_AUTH_UNAVAILABLE)
    return t`This app needs its own sign-in setup to connect.`;
  if (errorCode(error) === MCP_OAUTH_CLIENT_REQUIRED) return t`Needs an OAuth client ID`;
  if (errorCode(error) === COMPUTER_RUNNING_ERROR) return t`Stop the computer first.`;
  const data = error && typeof error === "object" && "data" in error ? error.data : undefined;
  const kind =
    code === "BAD_REQUEST" && data && typeof data === "object" && "kind" in data ? data.kind : code;
  switch (kind) {
    case "credit":
      return t`Dịch vụ đã hết hạn mức.`;
    case "rate":
    case "TOO_MANY_REQUESTS":
      return t`Có quá nhiều yêu cầu. Vui lòng thử lại sau.`;
    case "key":
      return t`Khóa API không hợp lệ. Hãy kiểm tra lại kết nối.`;
    case "timeout":
      return t`Dịch vụ phản hồi quá chậm. Vui lòng thử lại.`;
    case "access":
      return t`Bạn chưa cấp đủ quyền cho kết nối này.`;
  }
  if (source === "provider") return fallback ?? t`Đã xảy ra lỗi. Vui lòng thử lại.`;
  const generic = fallback ?? t`Something went wrong. Try again.`;
  const shown =
    voiceAccountErrorText(error) ??
    userErrorMessage(error, { fallback: generic, offline: t`Could not reach the server` });
  return serverSentence(error, shown) ? `${generic} (${shown})` : shown;
}

/** A server-authored sentence that reached the fallback path outside the English locale. */
function serverSentence(error: unknown, shown: string): boolean {
  const locale = i18n.locale || "en";
  if (locale === "en" || locale.startsWith("en-")) return false;
  if (!error || typeof error !== "object" || !("status" in error)) return false;
  if (typeof error.status !== "number" || !("message" in error)) return false;
  return typeof error.message === "string" && error.message.trim() === shown;
}

/** Text for an error or `/api/voice` body whose code says the voice account needs attention. */
export function voiceAccountErrorText(error: unknown): string | undefined {
  const code = errorCode(error);
  if (!isVoiceAccountErrorCode(code)) return undefined;
  return code === "VOICE_OUT_OF_CREDIT"
    ? t`Your voice provider is out of credit.`
    : t`Your voice provider key was rejected.`;
}

export function credentialIssueText(field: CredentialField): string {
  return field === "email" ? t`Enter a valid email` : t`Enter a password`;
}

/** Text for a failed auth client result or response body (`{ code, message }`). */
export function authErrorText(body: unknown, fallback: string): string {
  const code = errorCode(body);
  if (code === "SSO_UNAVAILABLE") return t`SSO is temporarily unavailable. Try again.`;
  if (code === "account_not_linked")
    return t`Sign in to your account, then link this provider in settings`;
  if (code === "email_does_not_match") return t`Use an account with the same email address`;
  if (code === "ACCOUNT_DEACTIVATED") return t`This account is deactivated`;
  if (code === "REGISTRATION_CLOSED") return t`Registration is closed`;
  if (code === "EMAIL_NOT_ALLOWED") return t`Email is not allowed to register`;
  if (code === "EMAIL_VERIFICATION_REQUIRED" || code === "unable_to_link_account")
    return t`Email verification required`;
  if (code === "REAUTHENTICATION_REQUIRED") return t`Sign in again`;
  if (code === "PASSWORD_AUTH_DISABLED") return t`Password sign-in is turned off on this server`;
  if (code === "PASSWORD_TOO_LONG")
    return t`Password must be ${ph({ max: MAX_PASSWORD_LENGTH })} characters or fewer`;
  if (code === "EMAIL_DELETION_UNAVAILABLE") return t`Could not continue`;
  if (code === EMAIL_NOT_INVITED) return t`This email is not approved for VNBot yet`;
  if (code === "INVALID_OTP") return t`Invalid code`;
  if (code === "OTP_EXPIRED" || code === "TOO_MANY_ATTEMPTS") return t`Request a new code`;
  const status = body && typeof body === "object" && "status" in body ? body.status : undefined;
  if (code === "TOO_MANY_REQUESTS" || status === 429) {
    return t`Too many attempts. Try again in a few minutes.`;
  }
  return authErrorMessage(body, {
    fallback,
    email: credentialIssueText("email"),
    password: credentialIssueText("password"),
  });
}
