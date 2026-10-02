import { Router, type IRouter, type Request, type Response } from "express";
import {
  AccountantLoginBody,
  AddCaptainToGroupBody,
  ApproveSignupRequestParams,
  CaptainLoginBody,
  CreateAccountantBody,
  CreateCaptainBody,
  CreateCommissionEntryBody,
  DeleteAccountBody,
  GetBotStatusResponse,
  GetAccountantMeResponse,
  GetAdminAccountsResponse,
  GetAdminInventoryResponse,
  GetAdminLedgerResponse,
  GetAdminSettingsResponse,
  GetCaptainMeResponse,
  GetSignupRequestsResponse,
  RemoveCaptainFromGroupBody,
  RejectSignupRequestParams,
  SendAccountantBalanceBody,
  SubmitSignupBody,
  UpdateAdminSettingsBody,
  WithdrawAccountBody,
  TopUpAccountBody,
  CreateTopupRequestBody,
  ApproveTopupRequestParams,
  RejectTopupRequestParams,
  CreateTopupRequestResponse,
  GetTopupRequestsResponse,
  GetTopupRequestsResponseItem,
  GetAccountantTopupRequestsResponse,
  ApproveTopupRequestResponse,
  RejectTopupRequestResponse,
  AccountantApproveTopupRequestResponse,
  AccountantRejectTopupRequestResponse,
  CreateAccountantResponse,
  CreateCaptainResponse,
  CreateCommissionEntryResponse,
  DeleteAccountResponse,
  GetSignupRequestsResponseItem,
  MessageResponse,
  SignupRequest,
} from "@workspace/api-zod";
import {
  addLedger,
  accountantProfile,
  captainProfile,
  createId,
  createPin,
  emptyStats,
  findAccountant,
  findCaptain,
  getState,
  money,
  normalizePhone,
  publicCaptain,
  saveState,
  updateStateAtomically,
  type Account,
  type PaymentMethod,
  type ShahmState,
  type TopupRequest,
  commissionFor,
  commissionQuantity,
  ORDER_COMMISSION_PER_ORDER,
  PASSENGER_COMMISSION_PER_FIVE,
  recordCommission,
} from "../lib/shahm-state";
import {
  getGreenApiInstanceStatus,
  isGreenApiConfigured,
  isGreenApiWebhookAuthorized,
  sendGreenApiMessage,
} from "../lib/green-api";
import { processGreenApiWebhook } from "../lib/inventory-bot";
import { logger } from "../lib/logger";
import { hashPassword, isPasswordHash, verifyPassword } from "../lib/password";
import { portalMode } from "../lib/portal";

const router: IRouter = Router();
const ADMIN_KEY = process.env.ADMIN_KEY;
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
if (portalMode === "staff" && !ADMIN_KEY) {
  throw new Error("ADMIN_KEY must be set to protect administrative routes");
}

function error(res: Response, status: number, message: string): void {
  res.status(status).json({ error: message });
}

function normalizeGroupId(value: string): string | null {
  const groupId = value.trim();
  const normalized = /^\d+$/u.test(groupId) ? `${groupId}@g.us` : groupId;
  return /^\d+(?:-\d+)?@g\.us$/iu.test(normalized) ? normalized : null;
}

function requireAdmin(req: Request, res: Response): boolean {
  if (req.get("x-admin-key") !== ADMIN_KEY) {
    error(res, 401, "كلمة سر الإدارة غير صحيحة");
    return false;
  }
  return true;
}

function requireSession(
  req: Request,
  res: Response,
  state: ShahmState,
  role: "captain" | "accountant",
): Account | null {
  const token = String(req.get("x-token") || "");
  const session = state.sessions[token];
  if (
    !session || session.role !== role ||
    !Number.isFinite(Date.parse(session.createdAt)) ||
    Date.now() - Date.parse(session.createdAt) > SESSION_MAX_AGE_MS
  ) {
    error(res, 401, "الجلسة غير صالحة، سجّل الدخول من جديد");
    return null;
  }
  const account =
    role === "captain"
      ? findCaptain(state, session.phone)
      : findAccountant(state, session.phone);
  if (!account) {
    error(res, 404, "الحساب غير موجود");
    return null;
  }
  return account;
}

function accountInput(body: Record<string, unknown>): {
  name: string;
  phone: string;
  email: string;
  password: string;
} {
  return {
    name: String(body.name || "").trim(),
    phone: normalizePhone(body.phone),
    email: String(body.email || "").trim(),
    password: String(body.password || ""),
  };
}

router.post("/signup", async (req, res): Promise<void> => {
  const parsed = SubmitSignupBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "الاسم ورقم الهاتف وكلمة السر مطلوبة");
    return;
  }
  const state = await getState();
  const input = accountInput(parsed.data);
  if (
    !input.phone || findCaptain(state, input.phone)
  ) {
    error(res, 409, "هذا الرقم مسجل مسبقًا");
    return;
  }
  if (
    state.signupRequests.some(
      (request) => request.phone === input.phone && request.status === "pending",
    )
  ) {
    error(res, 409, "لديك طلب معلق بالفعل");
    return;
  }
  state.signupRequests.unshift({
    id: createId(),
    name: input.name,
    phone: input.phone,
    email: input.email,
    password: hashPassword(input.password),
    status: "pending",
    createdAt: new Date().toISOString(),
  });
  await saveState(state);
  res.status(201).json({ ok: true, message: "تم إرسال طلبك للمراجعة" });
});

async function login(
  req: Request,
  res: Response,
  role: "captain" | "accountant",
): Promise<void> {
  const schema = role === "captain" ? CaptainLoginBody : AccountantLoginBody;
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "رقم الهاتف وكلمة السر مطلوبان");
    return;
  }
  const state = await getState();
  const account =
    role === "captain"
      ? findCaptain(state, parsed.data.phone)
      : findAccountant(state, parsed.data.phone);
  if (!account || !verifyPassword(parsed.data.password, account.password)) {
    error(res, 401, "رقم الهاتف أو كلمة السر غير صحيحة");
    return;
  }
  if (!isPasswordHash(account.password)) {
    account.password = hashPassword(parsed.data.password);
  }
  const now = Date.now();
  for (const [sessionToken, session] of Object.entries(state.sessions)) {
    if (!Number.isFinite(Date.parse(session.createdAt)) || now - Date.parse(session.createdAt) > SESSION_MAX_AGE_MS) {
      delete state.sessions[sessionToken];
    }
  }
  const token = createId();
  state.sessions[token] = {
    phone: account.phone,
    role,
    createdAt: new Date().toISOString(),
  };
  await saveState(state);
  res.json({
    token,
    name: account.name,
    role,
    balance: account.balance,
  });
}

router.post("/captain/login", async (req, res): Promise<void> => {
  await login(req, res, "captain");
});
router.post("/accountant/login", async (req, res): Promise<void> => {
  await login(req, res, "accountant");
});

router.get("/captain/me", async (req, res): Promise<void> => {
  const state = await getState();
  const account = requireSession(req, res, state, "captain");
  if (!account) return;
  res.json(GetCaptainMeResponse.parse(captainProfile(state, account)));
});

router.get("/accountant/me", async (req, res): Promise<void> => {
  const state = await getState();
  const account = requireSession(req, res, state, "accountant");
  if (!account) return;
  res.json(GetAccountantMeResponse.parse(accountantProfile(state, account)));
});

router.get("/admin/accounts", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const state = await getState();
  const captains = state.captains.map(publicCaptain);
  const accountants = state.accountants.map(publicCaptain);
  const result = {
    accountants,
    captains,
    totals: {
      passengers: commissionQuantity(state, "passengers"),
      orders: commissionQuantity(state, "orders"),
    },
    commissions: {
      consumption: money(
        state.ledger
          .filter((entry) => entry.type === "consumption")
          .reduce((sum, entry) => sum + Math.abs(entry.amount), 0),
      ),
      production: money(
        state.ledger
          .filter((entry) => entry.type === "production")
          .reduce((sum, entry) => sum + Math.abs(entry.amount), 0),
      ),
    },
  };
  res.json(GetAdminAccountsResponse.parse(result));
});

router.get("/admin/ledger", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const state = await getState();
  res.json(GetAdminLedgerResponse.parse(state.ledger));
});

router.get("/admin/inventory", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const state = await getState();
  res.json(GetAdminInventoryResponse.parse({
    requests: state.inventoryRequests.map(({
      messageId,
      producerPhone,
      category,
      price,
      commission,
      createdAt,
    }) => ({ messageId, producerPhone, category, price, commission, createdAt })),
    confirmations: state.inventoryConfirmations.map(({
      messageId,
      requestMessageId,
      consumerPhone,
      producerPhone,
      category,
      price,
      commission,
      status,
      createdAt,
    }) => ({
      messageId,
      requestMessageId,
      consumerPhone,
      producerPhone,
      category,
      price,
      commission,
      status,
      createdAt,
    })),
  }));
});

router.get("/admin/settings", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const state = await getState();
  res.json(GetAdminSettingsResponse.parse(state.settings));
});

router.post("/admin/settings", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = UpdateAdminSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "إعدادات غير صالحة");
    return;
  }
  const state = await getState();
  const input = parsed.data;
  if (input.groupId !== undefined) {
    const groupId = normalizeGroupId(input.groupId);
    if (!groupId) {
      error(res, 400, "معرف مجموعة واتساب غير صالح");
      return;
    }
    state.settings.groupId = groupId;
  }
  if (input.groupLink !== undefined) {
    state.settings.groupLink = input.groupLink.trim();
  }
  if (input.whatsappNumber !== undefined) {
    state.settings.whatsappNumber = normalizePhone(input.whatsappNumber);
  }
  state.settings.passengerCommission = PASSENGER_COMMISSION_PER_FIVE;
  state.settings.orderCommission = ORDER_COMMISSION_PER_ORDER;
  if (input.paymentMethods !== undefined) {
    const paymentMethods: PaymentMethod[] = input.paymentMethods.map((method) => ({
      id: method.id.trim(),
      name: method.name.trim(),
      details: method.details.trim(),
      whatsappNumbers: [...new Set(method.whatsappNumbers.map(normalizePhone).filter(Boolean))],
    }));
    if (paymentMethods.some((method) => !method.id || !method.name || !method.details || !method.whatsappNumbers.length)) {
      error(res, 400, "كل طريقة دفع تحتاج اسمًا وتفاصيل ورقم واتساب صالحًا واحدًا على الأقل");
      return;
    }
    state.settings.paymentMethods = paymentMethods;
  }
  await saveState(state);
  res.json(GetAdminSettingsResponse.parse(state.settings));
});

router.get("/admin/bot/status", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const state = await getState();
  if (!isGreenApiConfigured() || !state.settings.groupId) {
    res.json(GetBotStatusResponse.parse({
      configured: false,
      connected: false,
      status: "unconfigured",
    }));
    return;
  }
  try {
    const status = await getGreenApiInstanceStatus();
    res.json(GetBotStatusResponse.parse({
      configured: true,
      connected: status === "authorized",
      status,
    }));
  } catch (err) {
    logger.error({ err }, "Failed to check GREEN-API status");
    error(res, 502, "تعذر التحقق من اتصال بوت واتساب");
  }
});

function newAccount(
  input: ReturnType<typeof accountInput>,
  isCaptain = false,
): Account {
  return {
    id: createId(),
    name: input.name,
    phone: input.phone,
    email: input.email,
    password: isPasswordHash(input.password) ? input.password : hashPassword(input.password),
    pin: createPin(),
    balance: 0,
    removedFromGroup: false,
    ...(isCaptain ? { stats: emptyStats() } : {}),
    createdAt: new Date().toISOString(),
  };
}

router.post("/admin/accountants", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = CreateAccountantBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "بيانات المحاسب غير مكتملة");
    return;
  }
  const state = await getState();
  const input = accountInput(parsed.data);
  if (!input.phone || findAccountant(state, input.phone)) {
    error(res, 409, "الحساب موجود مسبقًا");
    return;
  }
  if (findCaptain(state, input.phone)) {
    for (const entry of state.ledger) {
      if (entry.phone === input.phone && !entry.accountType) entry.accountType = "captain";
    }
  }
  const account = newAccount(input);
  state.accountants.unshift(account);
  await saveState(state);
  res.status(201).json(CreateAccountantResponse.parse(publicCaptain(account)));
});

router.post("/admin/captains", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = CreateCaptainBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "بيانات الكابتن غير مكتملة");
    return;
  }
  const state = await getState();
  const input = accountInput(parsed.data);
  if (!input.phone || findCaptain(state, input.phone)) {
    error(res, 409, "الحساب موجود مسبقًا");
    return;
  }
  if (findAccountant(state, input.phone)) {
    for (const entry of state.ledger) {
      if (entry.phone === input.phone && !entry.accountType) entry.accountType = "accountant";
    }
  }
  const captain = newAccount(input, true);
  state.captains.unshift(captain);
  await saveState(state);
  res.status(201).json(CreateCaptainResponse.parse(publicCaptain(captain)));
});

router.post("/admin/topup", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = TopUpAccountBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "أدخل رقمًا ومبلغًا صحيحين");
    return;
  }
  const state = await getState();
  const phone = normalizePhone(parsed.data.phone);
  const account = parsed.data.accountType === "accountant"
    ? findAccountant(state, phone)
    : parsed.data.accountType === "captain"
      ? findCaptain(state, phone)
      : findCaptain(state, phone) || findAccountant(state, phone);
  if (!account) {
    error(res, 404, "الرقم غير موجود");
    return;
  }
  account.balance = money(account.balance + parsed.data.amount);
  if (account.balance > 0) account.removedFromGroup = false;
  addLedger(state, {
    type: "topup",
    accountType: parsed.data.accountType || (account === findCaptain(state, phone) ? "captain" : "accountant"),
    phone,
    amount: parsed.data.amount,
    note: "شحن رصيد من غرفة الإدارة",
    linkedPhone: "",
  });

  await saveState(state);
  res.json({ balance: account.balance });
});

router.post("/admin/group-wallet/topup", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  error(res, 410, "تم إيقاف شحن محفظة الجروب؛ تُحسب الأرضية تلقائيًا من خصومات الكباتن الأسبوعية");
});

router.post("/admin/withdraw", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = WithdrawAccountBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "أدخل رقمًا ومبلغًا صحيحين");
    return;
  }
  const state = await getState();
  const phone = normalizePhone(parsed.data.phone);
  const account = parsed.data.accountType === "accountant"
    ? findAccountant(state, phone)
    : parsed.data.accountType === "captain"
      ? findCaptain(state, phone)
      : findCaptain(state, phone) || findAccountant(state, phone);
  if (!account) {
    error(res, 404, "الرقم غير موجود");
    return;
  }
  if (account.balance < parsed.data.amount) {
    error(res, 400, "الرصيد غير كافٍ للسحب");
    return;
  }
  account.balance = money(account.balance - parsed.data.amount);
  addLedger(state, {
    type: "withdraw",
    accountType: parsed.data.accountType || (account === findCaptain(state, phone) ? "captain" : "accountant"),
    phone,
    amount: -parsed.data.amount,
    note: "سحب رصيد من غرفة الإدارة",
    linkedPhone: "",
  });
  if (parsed.data.accountType === "captain" || (!parsed.data.accountType && account === findCaptain(state, phone))) {
    account.removedFromGroup = account.balance <= 0;
  }
  await saveState(state);
  res.json({ balance: account.balance });
});

router.post("/admin/delete-account", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const parsed = DeleteAccountBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "رقم الهاتف مطلوب");
    return;
  }
  const state = await getState();
  const phone = normalizePhone(parsed.data.phone);
  const accountType = parsed.data.accountType;
  const captainExists = state.captains.some((account) => account.phone === phone);
  const accountantExists = state.accountants.some((account) => account.phone === phone);
  if ((accountType === "captain" && !captainExists) || (accountType === "accountant" && !accountantExists) || (!accountType && !captainExists && !accountantExists)) {
    error(res, 404, "الحساب غير موجود");
    return;
  }
  if (!accountType || accountType === "captain") state.captains = state.captains.filter((account) => account.phone !== phone);
  if (!accountType || accountType === "accountant") state.accountants = state.accountants.filter((account) => account.phone !== phone);
  for (const [token, session] of Object.entries(state.sessions)) {
    if (session.phone === phone && (!accountType || session.role === accountType)) delete state.sessions[token];
  }
  addLedger(state, {
    type: "system",
    ...(accountType ? { accountType } : {}),
    phone,
    amount: 0,
    note: accountType ? `حذف حساب ${accountType === "captain" ? "كابتن" : "محاسب"}` : "حذف الحسابات المرتبطة بالرقم",
    linkedPhone: "",
  });
  await saveState(state);
  res.json({ ok: true, message: "تم حذف الحساب" });
});

async function markGroupMembership(
  req: Request,
  res: Response,
  source: "admin" | "accountant",
  added: boolean,
): Promise<void> {
  const state = await getState();
  if (source === "admin" && !requireAdmin(req, res)) return;
  const account =
    source === "admin"
      ? findCaptain(state, (req.body as Record<string, unknown>).phone)
      : (() => {
          const accountant = requireSession(req, res, state, "accountant");
          if (!accountant) return undefined;
          return findCaptain(state, (req.body as Record<string, unknown>).phone);
        })();
  const parsed = (added ? AddCaptainToGroupBody : RemoveCaptainFromGroupBody).safeParse(req.body);
  if (!parsed.success || !account) {
    error(res, 404, "الكابتن غير موجود");
    return;
  }
  if (added && account.balance <= 0) {
    error(res, 400, "اشحن الرصيد أولًا قبل الإضافة للجروب");
    return;
  }
  account.removedFromGroup = !added;
  addLedger(state, {
    type: "system",
    accountType: "captain",
    phone: account.phone,
    amount: 0,
    note: added ? "إعادة إلى الجروب" : "إزالة من الجروب",
    linkedPhone: "",
  });
  await saveState(state);
  res.json({ ok: true, message: added ? "تمت إعادة الحساب" : "تم تسجيل الإزالة" });
}

router.post("/admin/remove-from-group", async (req, res): Promise<void> => {
  await markGroupMembership(req, res, "admin", false);
});
router.post("/admin/add-to-group", async (req, res): Promise<void> => {
  await markGroupMembership(req, res, "admin", true);
});
router.post("/accountant/remove-from-group", async (req, res): Promise<void> => {
  await markGroupMembership(req, res, "accountant", false);
});

router.get("/admin/signup-requests", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const state = await getState();
  const requests = state.signupRequests
    .filter((request) => request.status === "pending")
    .map(({ password: _password, status: _status, ...request }) => request);
  res.json(GetSignupRequestsResponse.parse(requests));
});

async function resolveSignupRequest(
  req: Request,
  res: Response,
  role: "admin" | "accountant",
  approve: boolean,
): Promise<void> {
  if (role === "admin" && !requireAdmin(req, res)) return;
  const state = await getState();
  if (role === "accountant" && !requireSession(req, res, state, "accountant")) return;
  const params = (approve ? ApproveSignupRequestParams : RejectSignupRequestParams).safeParse(req.params);
  if (!params.success) {
    error(res, 400, "معرف الطلب غير صحيح");
    return;
  }
  const request = state.signupRequests.find(
    (candidate) => candidate.id === params.data.id && candidate.status === "pending",
  );
  if (!request) {
    error(res, 404, "الطلب غير موجود");
    return;
  }
  if (approve) {
    if (findCaptain(state, request.phone)) {
      error(res, 409, "حساب الكابتن موجود مسبقًا");
      return;
    }
    if (findAccountant(state, request.phone)) {
      for (const entry of state.ledger) {
        if (entry.phone === request.phone && !entry.accountType) entry.accountType = "accountant";
      }
    }
    const captain = newAccount(
      {
        name: request.name,
        phone: request.phone,
        email: request.email,
        password: request.password,
      },
      true,
    );
    state.captains.unshift(captain);
    request.status = "approved";
    addLedger(state, {
      type: "opening",
      accountType: "captain",
      phone: captain.phone,
      amount: 0,
      note: "إنشاء حساب بعد الموافقة",
      linkedPhone: "",
    });
    await saveState(state);
    res.status(201).json(CreateCaptainResponse.parse(publicCaptain(captain)));
    return;
  }
  request.status = "rejected";
  await saveState(state);
  res.json({ ok: true, message: "تم رفض الطلب" });
}

router.post("/admin/signup-requests/:id/approve", async (req, res): Promise<void> => {
  await resolveSignupRequest(req, res, "admin", true);
});

router.post("/admin/signup-requests/:id/reject", async (req, res): Promise<void> => {
  await resolveSignupRequest(req, res, "admin", false);
});

function topupRequestView(request: TopupRequest) {
  return {
    id: request.id,
    name: request.name,
    phone: request.phone,
    amount: request.amount,
    note: request.note,
    receiptUrl: request.receiptUrl || "",
    paymentMethodName: request.paymentMethodName || "",
    paymentMethodDetails: request.paymentMethodDetails || "",
    status: request.status,
    createdAt: request.createdAt,
  };
}

const MAX_RECEIPT_BASE64_LENGTH = 3_500_000; // ~2.6MB image
const RECEIPT_DATA_URL_PATTERN = /^data:image\/(?:png|jpeg|webp|gif);base64,/iu;

router.post("/captain/topup-requests/receipt", async (req, res): Promise<void> => {
  const state = await getState();
  const captain = requireSession(req, res, state, "captain");
  if (!captain) return;
  const dataUrl = String((req.body as Record<string, unknown> | undefined)?.dataUrl || "");
  if (!RECEIPT_DATA_URL_PATTERN.test(dataUrl)) {
    error(res, 400, "الملف المرفق ليس صورة صالحة (png أو jpg أو webp)");
    return;
  }
  if (dataUrl.length > MAX_RECEIPT_BASE64_LENGTH) {
    error(res, 413, "حجم الصورة كبير جداً، حاول صورة أصغر من 2.5 ميجابايت");
    return;
  }
  const imageId = createId();
  await updateStateAtomically((next) => {
    next.receiptImages = next.receiptImages || {};
    next.receiptImages[imageId] = dataUrl;
    return { stored: true as const };
  });
  res.status(201).json({ ok: true, url: `/api/receipts/${imageId}` });
});

router.get("/receipts/:id", async (req, res): Promise<void> => {
  const state = await getState();
  const image = state.receiptImages?.[req.params.id];
  if (!image) {
    error(res, 404, "الصورة غير موجودة");
    return;
  }
  const match = RECEIPT_DATA_URL_PATTERN.exec(image);
  if (!match) {
    error(res, 404, "الصورة غير موجودة");
    return;
  }
  const mimeType = match[0].slice(5, -7); // e.g. image/png
  const base64 = image.slice(match[0].length);
  res.setHeader("Content-Type", mimeType);
  res.setHeader("Cache-Control", "private, max-age=86400");
  res.send(Buffer.from(base64, "base64"));
});

router.post("/captain/topup-requests", async (req, res): Promise<void> => {
  const state = await getState();
  const captain = requireSession(req, res, state, "captain");
  if (!captain) return;
  const parsed = CreateTopupRequestBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "اختر طريقة دفع وأدخل مبلغ شحن صحيحًا");
    return;
  }
  const paymentMethod = state.settings.paymentMethods.find(
    (method) => method.id === parsed.data.paymentMethodId,
  );
  if (!paymentMethod || !paymentMethod.whatsappNumbers.length) {
    error(res, 400, "طريقة الدفع غير متاحة حاليًا");
    return;
  }
  const submittedReceiptUrl = String((parsed.data as { receiptUrl?: string }).receiptUrl || "").trim();
  const isInternalReceiptPath = /^\/api\/receipts\/[a-z0-9_-]+$/iu.test(submittedReceiptUrl);
  if (!isInternalReceiptPath && !/^https?:\/\//iu.test(submittedReceiptUrl)) {
    error(res, 400, "أرفق صورة الوصل (رابط صحيح) قبل إرسال الطلب");
    return;
  }
  const receiptUrl = isInternalReceiptPath
    ? new URL(submittedReceiptUrl, `${req.protocol}://${req.get("host")}`).toString()
    : submittedReceiptUrl;
  const request: TopupRequest = {
    id: createId(),
    name: captain.name,
    phone: captain.phone,
    amount: money(parsed.data.amount),
    note: String(parsed.data.note || "").trim(),
    receiptUrl,
    paymentMethodId: paymentMethod.id,
    paymentMethodName: paymentMethod.name,
    paymentMethodDetails: paymentMethod.details,
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  state.topupRequests.unshift(request);
  addLedger(state, {
    type: "system",
    accountType: "captain",
    phone: captain.phone,
    amount: 0,
    note: `طلب شحن رصيد بمبلغ ${request.amount} د.أ`,
    linkedPhone: "",
  });
  await saveState(state);
  const notification = [
    "طلب شحن رصيد جديد",
    `الكابتن: ${request.name}`,
    `رقم الكابتن: ${request.phone}`,
    `المبلغ: ${request.amount} د.أ`,
    `طريقة الدفع: ${request.paymentMethodName}`,
    `تفاصيل الدفع: ${request.paymentMethodDetails}`,
    `صورة الوصل: ${request.receiptUrl}`,
    ...(request.note ? [`ملاحظة: ${request.note}`] : []),
  ].join("\n");
  const recipients = [...new Set(
    [...paymentMethod.whatsappNumbers, ...state.accountants.map((accountant) => accountant.phone)]
      .map(normalizePhone)
      .filter(Boolean),
  )];
  const sends = await Promise.allSettled(
    recipients.map((phone) => sendGreenApiMessage(`${phone}@c.us`, notification)),
  );
  const failedNotifications = sends.filter((result) => result.status === "rejected").length;
  if (failedNotifications) {
    logger.warn({ failedNotifications, recipientCount: recipients.length }, "Some top-up WhatsApp notifications failed");
  }
  res.status(201).json(CreateTopupRequestResponse.parse({ ok: true, message: "تم إرسال طلب الشحن إلى الإدارة والمحاسبة وأرقام واتساب المحددة" }));
});

router.get("/accountant/signup-requests", async (req, res): Promise<void> => {
  const state = await getState();
  if (!requireSession(req, res, state, "accountant")) return;
  const requests = state.signupRequests
    .filter((request) => request.status === "pending")
    .map(({ password: _password, status: _status, ...request }) => request);
  res.json(GetSignupRequestsResponse.parse(requests));
});

router.post("/accountant/signup-requests/:id/approve", async (req, res): Promise<void> => {
  await resolveSignupRequest(req, res, "accountant", true);
});

router.post("/accountant/signup-requests/:id/reject", async (req, res): Promise<void> => {
  await resolveSignupRequest(req, res, "accountant", false);
});

router.get("/admin/topup-requests", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const state = await getState();
  const requests = state.topupRequests
    .filter((request) => request.status === "pending")
    .map(topupRequestView);
  res.json(GetTopupRequestsResponse.parse(requests));
});

async function resolveTopupRequest(
  req: Request,
  res: Response,
  byAdmin: boolean,
  approve: boolean,
): Promise<void> {
  if (byAdmin) {
    if (!requireAdmin(req, res)) return;
  }
  const params = (approve ? ApproveTopupRequestParams : RejectTopupRequestParams).safeParse(req.params);
  if (!params.success) {
    error(res, 400, "معرف الطلب غير صحيح");
    return;
  }
  const token = String(req.get("x-token") || "");
  const result = await updateStateAtomically((state) => {
    const accountant = byAdmin
      ? undefined
      : (() => {
          const session = state.sessions[token];
          return session?.role === "accountant" &&
            Number.isFinite(Date.parse(session.createdAt)) &&
            Date.now() - Date.parse(session.createdAt) <= SESSION_MAX_AGE_MS
            ? findAccountant(state, session.phone)
            : undefined;
        })();
    if (!byAdmin && !accountant) {
      return { error: { status: 401, message: "الجلسة غير صالحة، سجّل الدخول من جديد" } };
    }
    const request = state.topupRequests.find(
      (candidate) => candidate.id === params.data.id && candidate.status === "pending",
    );
    if (!request) {
      return { error: { status: 404, message: "الطلب غير موجود أو تم معالجته" } };
    }
    if (!approve) {
      request.status = "rejected";
      return { rejected: true as const };
    }
    const account = findCaptain(state, request.phone) || findAccountant(state, request.phone);
    if (!account) {
      return { error: { status: 404, message: "حساب الطالب غير موجود" } };
    }
    if (accountant && accountant.balance < request.amount) {
      return { error: { status: 400, message: "رصيد محفظة المحاسب لا يكفي لاعتماد الشحنة" } };
    }
    if (accountant) {
      accountant.balance = money(accountant.balance - request.amount);
      addLedger(state, {
        type: "topup",
        accountType: "accountant",
        phone: accountant.phone,
        amount: -request.amount,
        note: `شحن رصيد ${account.name} (${account.phone})`,
        linkedPhone: account.phone,
      });
    }
    account.balance = money(account.balance + request.amount);
    if (account.balance > 0) account.removedFromGroup = false;
    request.status = "approved";
    addLedger(state, {
      type: "topup",
      accountType: "captain",
      phone: account.phone,
      amount: request.amount,
      note: byAdmin ? "شحن رصيد بعد موافقة الإدارة على طلب" : `شحن رصيد من محفظة المحاسب ${accountant?.phone}`,
      linkedPhone: accountant?.phone || "",
    });
    return { balance: account.balance };
  });
  if (result.error) {
    error(res, result.error.status, result.error.message);
    return;
  }
  if ("rejected" in result) {
    const message = { ok: true, message: "تم رفض طلب الشحن" };
    res.json(byAdmin ? RejectTopupRequestResponse.parse(message) : AccountantRejectTopupRequestResponse.parse(message));
    return;
  }
  const balance = { balance: result.balance };
  res.json(byAdmin ? ApproveTopupRequestResponse.parse(balance) : AccountantApproveTopupRequestResponse.parse(balance));
}

router.post("/admin/topup-requests/:id/approve", async (req, res): Promise<void> => {
  await resolveTopupRequest(req, res, true, true);
});
router.post("/admin/topup-requests/:id/reject", async (req, res): Promise<void> => {
  await resolveTopupRequest(req, res, true, false);
});

router.get("/accountant/topup-requests", async (req, res): Promise<void> => {
  const state = await getState();
  if (!requireSession(req, res, state, "accountant")) return;
  const requests = state.topupRequests
    .filter((request) => request.status === "pending")
    .map(topupRequestView);
  res.json(GetAccountantTopupRequestsResponse.parse(requests));
});

router.post("/accountant/topup-requests/:id/approve", async (req, res): Promise<void> => {
  await resolveTopupRequest(req, res, false, true);
});
router.post("/accountant/topup-requests/:id/reject", async (req, res): Promise<void> => {
  await resolveTopupRequest(req, res, false, false);
});

router.post("/accountant/send-balance", async (req, res): Promise<void> => {
  const state = await getState();
  const accountant = requireSession(req, res, state, "accountant");
  if (!accountant) return;
  const parsed = SendAccountantBalanceBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "أدخل رقمًا ومبلغًا صحيحين");
    return;
  }
  const targetPhone = normalizePhone(parsed.data.phone);
  const target = findCaptain(state, targetPhone) || findAccountant(state, targetPhone);
  if (!target || target.phone === accountant.phone) {
    error(res, 400, "رقم المستلم غير صحيح");
    return;
  }
  if (accountant.balance < parsed.data.amount) {
    error(res, 400, "رصيد المحفظة غير كافٍ");
    return;
  }
  accountant.balance = money(accountant.balance - parsed.data.amount);
  target.balance = money(target.balance + parsed.data.amount);
  target.removedFromGroup = false;
  addLedger(state, {
    type: "transfer",
    accountType: "accountant",
    phone: accountant.phone,
    amount: -parsed.data.amount,
    note: `تحويل إلى ${target.phone}`,
    linkedPhone: target.phone,
  });
  addLedger(state, {
    type: "transfer",
    accountType: state.captains.some((account) => account.phone === target.phone) ? "captain" : "accountant",
    phone: target.phone,
    amount: parsed.data.amount,
    note: `استلام من المحاسب ${accountant.phone}`,
    linkedPhone: accountant.phone,
  });
  await saveState(state);
  res.json({ balance: accountant.balance });
});

router.post("/accountant/entry", async (req, res): Promise<void> => {
  const state = await getState();
  const accountant = requireSession(req, res, state, "accountant");
  if (!accountant) return;
  const parsed = CreateCommissionEntryBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "بيانات العمولة غير صحيحة");
    return;
  }
  const consumer = findCaptain(state, parsed.data.consumerPhone);
  const producer = findCaptain(state, parsed.data.producerPhone);
  if (!consumer || !producer) {
    error(res, 400, "رقم المستهلك أو المنتج غير موجود");
    return;
  }
  if (consumer.phone === producer.phone) {
    error(res, 400, "يجب أن يكون رقم المستهلك مختلفًا عن رقم المنتج");
    return;
  }
  const amount = commissionFor(state, parsed.data.category, parsed.data.price);
  if (consumer.balance < amount) {
    error(res, 400, "محفظة المستهلك لا تكفي");
    return;
  }
  recordCommission(
    state,
    consumer,
    producer,
    parsed.data.category,
    parsed.data.price,
    "manual",
  );
  await saveState(state);
  res.json(
    CreateCommissionEntryResponse.parse({
      ok: true,
      amount,
      price: parsed.data.price,
      category: parsed.data.category,
    }),
  );
});

router.post("/green-api/webhook", async (req, res): Promise<void> => {
  if (!isGreenApiConfigured()) {
    error(res, 503, "تكامل واتساب غير مهيأ على الخادم");
    return;
  }
  if (!isGreenApiWebhookAuthorized(req.get("authorization"))) {
    error(res, 401, "مصادقة إشعار واتساب غير صحيحة");
    return;
  }
  try {
    await processGreenApiWebhook(req.body);
    res.sendStatus(200);
  } catch (err) {
    logger.error({ err }, "Failed to process GREEN-API webhook");
    error(res, 502, "تعذر معالجة إشعار واتساب");
  }
});

export default router;
