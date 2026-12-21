import { useState, type FormEvent } from "react";
import {
  apiLogin,
  apiPasswordResetConfirm,
  apiPasswordResetRequest,
  apiRegister,
  apiResendEmailCode,
  apiVerifyEmail,
  type ApiUser,
} from "../game/api";
import { alog } from "../game/actionLog";
import { USER_AGREEMENT_URL } from "../game/legal";
import { getLastLogin, setLastLogin } from "../game/session";
import { unlockSfx } from "../game/sfx";

type Props = {
  onAuthed: (token: string, user: ApiUser) => void;
  /** Уже вошли, но почта не подтверждена — сразу экран кода. */
  forceVerifyLogin?: string;
  forceVerifyEmail?: string | null;
};

type Mode = "login" | "register" | "verify" | "reset" | "reset_code";

export function AuthScreen({
  onAuthed,
  forceVerifyLogin,
  forceVerifyEmail,
}: Props) {
  const [mode, setMode] = useState<Mode>(() =>
    forceVerifyLogin ? "verify" : "login",
  );
  // Одно поле: почта (новые) или старый логин. Ник оракула — отдельно, после входа.
  const [identity, setIdentity] = useState(
    () => forceVerifyLogin || getLastLogin(),
  );
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [maskedEmail, setMaskedEmail] = useState<string | null>(
    () => forceVerifyEmail ?? null,
  );
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [canRestore, setCanRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setHint(null);
    setCanRestore(false);
    setPassword("");
    setCode("");
    if (next === "register") {
      setIdentity("");
      setMaskedEmail(null);
      setAcceptedTerms(false);
    } else if (next === "login") {
      setIdentity(getLastLogin());
    } else if (next === "reset") {
      setIdentity((v) => v || getLastLogin());
      setMaskedEmail(null);
    }
  };

  const goVerify = (
    id: string,
    mailHint?: string | null,
    devCode?: string,
  ) => {
    setIdentity(id);
    setMaskedEmail(mailHint ?? null);
    setMode("verify");
    setCode(devCode ?? "");
    setHint(
      devCode
        ? `Dev-режим: код ${devCode}`
        : `Код отправлен на ${mailHint || "почту"}. Проверь «Входящие» и «Спам».`,
    );
  };

  const goResetCode = (
    id: string,
    mailHint?: string | null,
    devCode?: string,
  ) => {
    setIdentity(id);
    setMaskedEmail(mailHint ?? null);
    setMode("reset_code");
    setCode(devCode ?? "");
    setPassword("");
    setHint(
      devCode
        ? `Dev-режим: код ${devCode}`
        : `Код сброса отправлен на ${mailHint || "почту"}. Проверь «Входящие» и «Спам».`,
    );
  };

  const finish = (token: string, user: ApiUser, remember: string) => {
    const r = remember.trim();
    if (r) setLastLogin(r);
    onAuthed(token, user);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setHint(null);
    setCanRestore(false);
    setBusy(true);
    try {
      unlockSfx();
      const id = identity.trim();

      if (mode === "verify") {
        const res = await apiVerifyEmail(id, code.trim());
        alog("auth", "verify.ok");
        finish(res.token, res.user, id.includes("@") ? id : getLastLogin() || id);
        return;
      }

      if (mode === "reset") {
        const res = await apiPasswordResetRequest(id);
        alog("auth", "pw-reset.request");
        goResetCode(id, res.email, res.devCode);
        return;
      }

      if (mode === "reset_code") {
        const res = await apiPasswordResetConfirm(id, code.trim(), password);
        alog("auth", "pw-reset.ok");
        finish(res.token, res.user, id);
        return;
      }

      if (mode === "login") {
        try {
          const res = await apiLogin(id, password);
          alog("auth", "login.ok");
          finish(res.token, res.user, id);
          return;
        } catch (err) {
          const errCode =
            err && typeof err === "object" && "code" in err
              ? String((err as { code?: string }).code || "")
              : "";
          const msg = err instanceof Error ? err.message : "Ошибка";
          alog("auth", "login.fail", { code: errCode, msg });
          if (errCode === "EMAIL_NOT_VERIFIED") {
            goVerify(
              id,
              err && typeof err === "object" && "email" in err
                ? String((err as { email?: string }).email || "")
                : null,
            );
            return;
          }
          if (errCode === "ACCOUNT_MISSING" || /не найден|сброс/i.test(msg)) {
            setCanRestore(true);
            setError(msg);
            return;
          }
          throw err;
        }
      }

      // Регистрация: только почта + пароль. Ник — у оракула.
      if (!acceptedTerms) {
        setError("Нужно принять пользовательское соглашение");
        return;
      }
      const res = await apiRegister(id, password);
      alog("auth", "register.ok", {
        needsVerify: !!(res.needsEmailVerify || res.user.needsEmailVerify),
      });
      if (res.needsEmailVerify || res.user.needsEmailVerify) {
        goVerify(id, res.user.email, res.devCode);
        if (res.mailWarning) setError(res.mailWarning);
        return;
      }
      finish(res.token, res.user, id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Ошибка";
      alog("auth", "auth.fail", { mode, msg });
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    setBusy(true);
    try {
      if (mode === "reset_code") {
        const res = await apiPasswordResetRequest(identity.trim());
        setHint(
          res.devCode
            ? `Dev-режим: код ${res.devCode}`
            : `Код снова отправлен на ${res.email || maskedEmail || "почту"}`,
        );
        if (res.devCode) setCode(res.devCode);
        return;
      }
      const res = await apiResendEmailCode(identity.trim());
      setHint(
        res.devCode
          ? `Dev-режим: код ${res.devCode}`
          : `Код снова отправлен на ${res.email || maskedEmail || "почту"}`,
      );
      if (res.devCode) setCode(res.devCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка");
    } finally {
      setBusy(false);
    }
  };

  const restoreAccount = async () => {
    setError(null);
    setBusy(true);
    try {
      unlockSfx();
      const id = identity.trim();
      if (!id.includes("@")) {
        setError("Для восстановления укажи почту в поле выше.");
        setMode("register");
        setBusy(false);
        return;
      }
      const res = await apiRegister(id, password);
      setCanRestore(false);
      if (res.needsEmailVerify || res.user.needsEmailVerify) {
        goVerify(id, res.user.email, res.devCode);
        return;
      }
      finish(res.token, res.user, id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Ошибка";
      if (/занята|уже есть/i.test(msg)) {
        setError("Почта снова занята — попробуй обычный вход.");
        setCanRestore(false);
        setMode("login");
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const modeTitle =
    mode === "login"
      ? "Вход"
      : mode === "verify"
        ? "Код"
        : mode === "reset"
          ? "Сброс пароля"
          : mode === "reset_code"
            ? "Новый пароль"
            : "Регистрация";

  const showIdentity = mode === "login" || mode === "register" || mode === "reset";
  const showPasswordField =
    mode === "login" || mode === "register" || mode === "reset_code";
  const showCode = mode === "verify" || mode === "reset_code";

  return (
    <div
      className="auth-screen"
      onPointerDown={() => {
        unlockSfx();
      }}
    >
      <div className="auth-portal-title" aria-hidden>
        <p className="auth-portal-brand">Might of Orakul</p>
        <p className="auth-portal-mode">{modeTitle}</p>
      </div>
      <div className="auth-card">
        <h1 className="sr-only">{modeTitle}</h1>
        <form className="auth-form" onSubmit={submit}>
          {showIdentity && (
            <label>
              {mode === "register"
                ? "Почта"
                : mode === "reset"
                  ? "Почта или логин"
                  : "Почта или старый логин"}
              <input
                type={mode === "register" ? "email" : "text"}
                autoComplete={mode === "register" ? "email" : "username"}
                value={identity}
                onChange={(e) => setIdentity(e.target.value)}
                required
                placeholder={
                  mode === "register"
                    ? "you@mail.ru"
                    : "you@mail.ru или старый_логин"
                }
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </label>
          )}
          {showPasswordField && (
            <label>
              {mode === "reset_code" ? "Новый пароль" : "Пароль"}
              <div className="auth-password-row">
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    mode === "login"
                      ? "current-password"
                      : mode === "reset_code"
                        ? "new-password"
                        : "new-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={4}
                  required
                />
                <button
                  type="button"
                  className="ghost auth-password-toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
                  title={showPassword ? "Скрыть пароль" : "Показать пароль"}
                >
                  {showPassword ? "🙈" : "👁"}
                </button>
              </div>
            </label>
          )}
          {showCode && (
            <label>
              Код из письма
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.replace(/\D/g, "").slice(0, 8))
                }
                minLength={4}
                maxLength={8}
                required
                placeholder="123456"
                autoFocus
              />
            </label>
          )}
          {mode === "register" && (
            <label className="auth-terms">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                required
              />
              <span>
                Принимаю{" "}
                <a
                  href={USER_AGREEMENT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                >
                  пользовательское соглашение
                </a>
              </span>
            </label>
          )}
          {mode === "login" && (
            <p className="hint auth-terms-hint">
              Входя, вы принимаете{" "}
              <a
                href={USER_AGREEMENT_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                соглашение
              </a>
              .
            </p>
          )}
          {mode === "reset" && (
            <p className="hint">
              Пришлём код на почту аккаунта. Если почты нет — сброс недоступен.
            </p>
          )}
          {hint && <p className="hint">{hint}</p>}
          {error && <p className="auth-error">{error}</p>}
          <button
            type="submit"
            className="primary large"
            disabled={busy || (mode === "register" && !acceptedTerms)}
          >
            {busy
              ? "…"
              : mode === "login"
                ? "Войти"
                : mode === "verify"
                  ? "Подтвердить"
                  : mode === "reset"
                    ? "Выслать код"
                    : mode === "reset_code"
                      ? "Сменить пароль"
                      : "Создать аккаунт"}
          </button>
          {(mode === "verify" || mode === "reset_code") && (
            <button
              type="button"
              className="ghost large"
              disabled={busy}
              onClick={() => void resend()}
            >
              Выслать код ещё раз
            </button>
          )}
          {canRestore && (
            <button
              type="button"
              className="primary large"
              disabled={busy || password.length < 4}
              onClick={() => void restoreAccount()}
            >
              Восстановить аккаунт
            </button>
          )}
        </form>
        {mode === "verify" || mode === "reset" || mode === "reset_code" ? (
          <button
            type="button"
            className="ghost"
            onClick={() => switchMode("login")}
          >
            Назад ко входу
          </button>
        ) : (
          <>
            {mode === "login" && (
              <button
                type="button"
                className="ghost"
                onClick={() => switchMode("reset")}
              >
                Забыл пароль
              </button>
            )}
            <button
              type="button"
              className="ghost"
              onClick={() =>
                switchMode(mode === "login" ? "register" : "login")
              }
            >
              {mode === "login"
                ? "Нет аккаунта? Регистрация"
                : "Уже есть аккаунт? Вход"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
