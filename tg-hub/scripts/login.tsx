import {
  Circle,
  HStack,
  Image,
  ProgressView,
  RoundedRectangle,
  SecureField,
  Text,
  TextField,
  VStack,
  ZStack,
  useEffect,
  useObservable,
  useState,
} from "scripting"
import { currentLang, t, type Lang } from "./i18n"
import {
  pythonAvailable,
  tgPassword,
  tgSendCode,
  tgSetApi,
  tgSignIn,
  tgStatus,
  type TgResult,
} from "./backend"

/**
 * tg-hub login card.
 *
 * Rendered inline in chat via a ` ```scripting-file ` block. Self-service: it
 * drives the vendored Python backend directly, so the verification code and
 * two-step password never leave this card / the on-device Python process and
 * never enter the conversation.
 *
 * - zh/en via `Device.systemLanguageCode`; untranslated strings fall back to
 *   English.
 * - light/dark appearance (no forced color scheme).
 * - Text inputs bind to `Observable<string>` and are inlined directly (no
 *   component-local wrapper components), so the TextField identity stays
 *   stable across re-renders and the keyboard does not dismiss while typing.
 */

type Step = "apiId" | "apiHash" | "phone" | "code" | "password" | "done"

export type LoginProps = {
  step?: Step
  lang?: Lang
  /** Optional override for the color scheme (light/dark); omit to follow the system. */
  preferredColorScheme?: "light" | "dark"
}

function dyn<L extends string, D extends string>(light: L, dark: D): { light: L; dark: D } {
  return { light, dark }
}

/** Telegram palette, light + dark. */
const TG = {
  blue: dyn("#2AABEE", "#4FB7F0"),
  text: dyn("#000000", "#FFFFFF"),
  sub: dyn("#8E8E93", "#7C8797"),
  field: dyn("#F1F4F7", "#232E3C"),
  card: dyn("#FFFFFF", "#17212B"),
  glow: dyn("rgba(42,171,238,0.10)", "rgba(66,174,240,0.14)"),
  error: dyn("#E14258", "#FF6B81"),
}

const STEP_HINT_KEY: Record<Step, string> = {
  apiId: "stepApiId",
  apiHash: "stepApiHash",
  phone: "stepPhone",
  code: "stepCode",
  password: "stepPassword",
  done: "doneTitle",
}

// Module-level helper components (NOT defined inside LoginView): defining them
// inside the component would give them a fresh identity on every render, which
// makes the host treat them as a new component type and rebuild the subtree —
// that is what dismisses the keyboard after each keystroke.

function PrimaryButton(props: { title: string; action: (() => void) | undefined; busy: boolean }) {
  return (
    <ZStack
      alignment="center"
      frame={{ maxWidth: "infinity", height: 50 }}
      onTapGesture={props.action}
    >
      <RoundedRectangle
        fill={TG.blue}
        cornerRadius={12}
        frame={{ maxWidth: "infinity", height: 50 }}
        opacity={props.busy ? 0.5 : 1}
      />
      <Text font={17} fontWeight="semibold" foregroundStyle="white">
        {props.title}
      </Text>
    </ZStack>
  )
}

function TextLink(props: { title: string; action: (() => void) | undefined }) {
  return (
    <Text font={16} foregroundStyle={TG.blue} padding={{ vertical: 8 }} onTapGesture={props.action}>
      {props.title}
    </Text>
  )
}

function TgField(props: { children: any; width?: number }) {
  return (
    <ZStack
      alignment="center"
      frame={props.width ? { width: props.width, height: 52 } : { maxWidth: "infinity", height: 52 }}
    >
      <RoundedRectangle
        fill={TG.field}
        cornerRadius={12}
        frame={props.width ? { width: props.width, height: 52 } : { maxWidth: "infinity", height: 52 }}
      />
      {props.children}
    </ZStack>
  )
}

export default function LoginView(props?: LoginProps) {
  const lang = props?.lang ?? currentLang()
  const T = (key: string) => t(lang, key)

  const [step, setStep] = useState<Step>(props?.step ?? "phone")
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hasApi, setHasApi] = useState<boolean | null>(null)

  // Observable bindings keep the TextField identity stable while typing.
  const apiId = useObservable("")
  const apiHash = useObservable("")
  const countryCode = useObservable("86")
  const phoneNumber = useObservable("")
  const code = useObservable("")
  const password = useObservable("")

  // Probe status once on mount (skipped in preview mode, which passes `step`).
  useEffect(() => {
    if (props?.step) return
    if (!pythonAvailable()) return
    tgStatus()
      .then((r) => {
        if (!r.ok) return
        if (r.need_api) {
          setHasApi(false)
          setStep("apiId")
        } else if (r.authorized) {
          setStep("done")
        } else {
          setHasApi(true)
          setStep("phone")
        }
      })
      .catch(() => {})
  }, [])

  function mapError(r: TgResult): string {
    const e = r.etype ?? ""
    const key =
      e === "PhoneCodeInvalidError"
        ? "errCode"
        : e === "PhoneCodeExpiredError"
          ? "errCodeExpired"
          : e === "PhoneCodeEmptyError"
            ? "errCodeEmpty"
            : e === "PasswordHashInvalidError"
              ? "errPassword"
              : e === "PhoneNumberInvalidError"
                ? "errPhoneInvalid"
                : e === "PhoneNumberBannedError"
                  ? "errPhoneBanned"
                  : e === "FloodWaitError"
                    ? "errFlood"
                    : e === "NoApiConfig"
                      ? "errNoApi"
                      : e === "ConnectionError" || e === "OSError" || e === "TimeoutError"
                        ? "errNetwork"
                        : e === "AuthKeyUnregisteredError" ||
                            e === "AuthKeyInvalidError" ||
                            e === "AuthKeyDuplicatedError" ||
                            e === "SessionRevokedError"
                          ? "errAuthKey"
                          : ""
    if (key) return T(key)
    if (r.error) {
      if (r.error === "no response") {
        const detail = (r.raw || "").trim()
        return detail
          ? `no response · root: ${r.root ?? "?"}\n${detail.slice(0, 400)}`
          : `no response · root: ${r.root ?? "?"} (empty output)`
      }
      return r.error
    }
    return T("unknownError")
  }

  async function run(fn: () => Promise<TgResult>, busyText: string, onOk: (r: TgResult) => void) {
    setBusy(busyText)
    setError(null)
    try {
      const r = await fn()
      if (r.ok) onOk(r)
      else setError(mapError(r))
    } catch (e: any) {
      setError(String(e?.message ?? e) || T("unknownError"))
    } finally {
      setBusy(null)
    }
  }

  const fullPhone = () => {
    const cc = countryCode.value.replace(/^\+/, "")
    return `+${cc}${phoneNumber.value}`
  }

  const submitApi = () => run(() => tgSetApi(apiId.value, apiHash.value), T("busy"), () => setStep("phone"))
  const sendCode = () => run(() => tgSendCode(fullPhone()), T("busySending"), () => setStep("code"))
  const doSignIn = () =>
    run(() => tgSignIn(code.value), T("busySigning"), (r) => setStep(r.need_password ? "password" : "done"))
  const doPassword = () => run(() => tgPassword(password.value), T("busySigning"), () => setStep("done"))

  const hint = T(STEP_HINT_KEY[step])

  const inputBase = (title: string, value: any, keyboardType?: any) => ({
    title,
    value,
    font: 20,
    frame: { maxWidth: "infinity" } as any,
    padding: { leading: 16, trailing: 16 } as any,
    ...(keyboardType ? { keyboardType } : {}),
  })

  return (
    <VStack
      alignment="center"
      spacing={0}
      padding={24}
      preferredColorScheme={props?.preferredColorScheme}
      background={{ style: TG.card, shape: { type: "rect", cornerRadius: 24 } }}
    >
      {/* glow behind the badge */}
      <ZStack alignment="center" frame={{ width: 140, height: 120 }}>
        <Circle fill={TG.glow} frame={{ width: 120, height: 120 }} />
        <ZStack alignment="center" frame={{ width: 64, height: 64 }}>
          <Circle
            fill={{ colors: ["#5CC8F8", "#2299D6"], startPoint: "topLeading", endPoint: "bottomTrailing" }}
            frame={{ width: 64, height: 64 }}
          />
          <Image
            systemName="paperplane.fill"
            foregroundStyle="white"
            frame={{ width: 28, height: 28 }}
          />
        </ZStack>
      </ZStack>

      <VStack alignment="center" spacing={6} padding={{ top: 8, bottom: 20 }}>
        <Text font={24} fontWeight="semibold" foregroundStyle={TG.text}>
          {T("brand")}
        </Text>
        <Text font={15} foregroundStyle={TG.sub} multilineTextAlignment="center">
          {hint}
        </Text>
      </VStack>

      <VStack alignment="center" spacing={14} frame={{ maxWidth: 340 }}>
        {step === "apiId" ? (
          <>
            <TgField>
              <TextField {...inputBase(T("apiIdPlaceholder"), apiId, "numberPad")} />
            </TgField>
            <PrimaryButton title={T("next")} action={busy ? undefined : () => setStep("apiHash")} busy={!!busy} />
            {hasApi ? <TextLink title={T("useSavedApi")} action={busy ? undefined : () => setStep("phone")} /> : null}
          </>
        ) : step === "apiHash" ? (
          <>
            <TgField>
              <TextField {...inputBase(T("apiHashPlaceholder"), apiHash, "asciiCapable")} />
            </TgField>
            <PrimaryButton title={T("saveContinue")} action={busy ? undefined : submitApi} busy={!!busy} />
            <TextLink title={T("back")} action={busy ? undefined : () => setStep("apiId")} />
          </>
        ) : step === "phone" ? (
          <>
            <HStack spacing={8}>
              <TgField width={84}>
                <TextField {...inputBase(T("countryCode"), countryCode, "numberPad")} />
              </TgField>
              <TgField>
                <TextField {...inputBase(T("phonePlaceholder"), phoneNumber, "phonePad")} />
              </TgField>
            </HStack>
            <PrimaryButton title={T("sendCode")} action={busy ? undefined : sendCode} busy={!!busy} />
            <TextLink title={T("changeApi")} action={busy ? undefined : () => setStep("apiId")} />
          </>
        ) : step === "code" ? (
          <>
            <TgField>
              <TextField {...inputBase(T("codePlaceholder"), code, "numberPad")} />
            </TgField>
            <PrimaryButton title={T("signIn")} action={busy ? undefined : doSignIn} busy={!!busy} />
            <TextLink title={T("changePhone")} action={busy ? undefined : () => setStep("phone")} />
          </>
        ) : step === "password" ? (
          <>
            <TgField>
              <SecureField {...inputBase(T("passwordPlaceholder"), password)} />
            </TgField>
            <PrimaryButton title={T("confirmSignIn")} action={busy ? undefined : doPassword} busy={!!busy} />
            <TextLink title={T("back")} action={busy ? undefined : () => setStep("code")} />
          </>
        ) : (
          <VStack alignment="center" spacing={12} padding={{ top: 4, bottom: 12 }}>
            <Image systemName="checkmark.circle.fill" foregroundStyle={TG.blue} frame={{ width: 56, height: 56 }} />
            <Text font={18} fontWeight="semibold" foregroundStyle={TG.text}>
              {T("doneTitle")}
            </Text>
            <Text font={14} foregroundStyle={TG.sub} multilineTextAlignment="center">
              {T("doneBody")}
            </Text>
          </VStack>
        )}

        {busy ? (
          <VStack alignment="center" spacing={8} padding={{ top: 8 }}>
            <ProgressView progressViewStyle="circular" tint={TG.blue} />
            <Text font={14} foregroundStyle={TG.sub}>
              {busy}
            </Text>
          </VStack>
        ) : null}

        {error ? (
          <Text font={13} foregroundStyle={TG.error} multilineTextAlignment="center" frame={{ maxWidth: 340 }}>
            {error}
          </Text>
        ) : null}
      </VStack>
    </VStack>
  )
}
