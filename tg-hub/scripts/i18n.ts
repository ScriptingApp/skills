import { Device } from "scripting"

/**
 * i18n for the tg-hub login card.
 *
 * - "zh": Chinese UI (device system language starts with "zh").
 * - anything else (incl. all untranslated languages): English, which is the
 *   canonical dictionary and always serves as the fallback.
 */

export type Lang = "zh" | "en"

export function currentLang(): Lang {
  try {
    const code = Device?.systemLanguageCode ?? ""
    return code.toLowerCase().startsWith("zh") ? "zh" : "en"
  } catch {
    return "en"
  }
}

type Dict = Record<string, string>

const en: Dict = {
  brand: "TG Hub",
  tagline: "Telegram local message hub",

  // api credentials
  stepApiId: "Enter your API ID (create an app at my.telegram.org)",
  apiIdPlaceholder: "API ID (digits only)",
  stepApiHash: "Now enter the matching API Hash",
  apiHashPlaceholder: "API Hash (32 chars)",

  // phone
  stepPhone: "Enter your phone number to receive a login code",
  countryCode: "86",
  phonePlaceholder: "13800138000",

  // code
  stepCode: "Code sent. Enter it to sign in",
  codePlaceholder: "6-digit code",

  // password
  stepPassword: "This account has two-step verification",
  passwordPlaceholder: "Two-step password",

  // actions
  next: "Next",
  saveContinue: "Save & Continue",
  sendCode: "Send Code",
  signIn: "Sign In",
  confirmSignIn: "Confirm Sign In",
  back: "Back",
  changeApi: "Change API credentials",
  changePhone: "Use another phone",
  useSavedApi: "Use saved credentials",
  restart: "Restart",
  close: "Close",

  // busy
  busySending: "Sending code…",
  busySigning: "Signing in…",
  busy: "Working…",

  // status
  alreadyAuthed: "Signed in",
  doneTitle: "You're in",
  doneBody: "The session is saved and shared with the TG Client panel.",
  unknownError: "Something went wrong",
  noPython: "Python runtime unavailable in this preview",

  // error mapping (by backend etype)
  errCode: "Incorrect code",
  errCodeExpired: "Code expired, request a new one",
  errCodeEmpty: "Enter the code",
  errPassword: "Incorrect two-step password",
  errPhoneInvalid: "Invalid phone number",
  errPhoneBanned: "This number is banned by Telegram",
  errFlood: "Rate limited, please wait and retry",
  errNoApi: "Set your API credentials first",
  errNetwork: "Cannot reach Telegram servers",
  errAuthKey: "Session expired, sign in again",
}

const zh: Dict = {
  tagline: "Telegram 本地消息中枢",

  stepApiId: "先填写 API ID（在 my.telegram.org 创建应用获取）",
  apiIdPlaceholder: "API ID（纯数字）",
  stepApiHash: "再填写对应的 API Hash（32 位）",
  apiHashPlaceholder: "API Hash（32 位）",

  stepPhone: "输入手机号，获取登录验证码",
  phonePlaceholder: "13800138000",

  stepCode: "验证码已发送，查收后输入即可登录",
  codePlaceholder: "6 位验证码",

  stepPassword: "该账号开启了两步验证",
  passwordPlaceholder: "两步验证密码",

  next: "下一步",
  saveContinue: "保存并继续",
  sendCode: "获取验证码",
  signIn: "登录",
  confirmSignIn: "确认登录",
  back: "返回上一步",
  changeApi: "修改 API 凭证",
  changePhone: "更换手机号",
  useSavedApi: "直接使用已保存的凭证",
  restart: "重新开始",
  close: "关闭",

  busySending: "正在发送验证码…",
  busySigning: "正在登录…",
  busy: "处理中…",

  alreadyAuthed: "已登录",
  doneTitle: "登录成功",
  doneBody: "登录会话已保存，并与 TG Client 面板共享。",
  unknownError: "出错了",
  noPython: "当前预览环境没有 Python 运行时",

  errCode: "验证码错误",
  errCodeExpired: "验证码已过期，请重新获取",
  errCodeEmpty: "验证码不能为空",
  errPassword: "两步验证密码错误",
  errPhoneInvalid: "手机号格式不正确",
  errPhoneBanned: "该手机号已被 Telegram 封禁",
  errFlood: "触发限流，请稍后重试",
  errNoApi: "请先填写 API 凭证",
  errNetwork: "无法连接 Telegram 服务器",
  errAuthKey: "会话已失效，请重新登录",
}

export function t(lang: Lang, key: string): string {
  if (lang === "zh") {
    const v = zh[key]
    if (v) return v
  }
  return en[key] ?? key
}
