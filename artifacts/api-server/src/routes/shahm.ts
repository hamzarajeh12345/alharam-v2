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
  TopUpGroupWalletBody,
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
  type Account,
  type ShahmState,
  commissionFor,
  commissionQuantity,
  recordCommission,
} from "../lib/shahm-state";
import {
  getGreenApiInstanceStatus,
  isGreenApiConfigured,
  isGreenApiWebhookAuthorized,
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
    !input.phone ||
    findCaptain(state, input.phone) ||
    findAccountant(state, input.phone)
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
  if (input.passengerCommission !== undefined) {
    state.settings.passengerCommission = money(Math.max(0, input.passengerCommission));
  }
  if (input.orderCommission !== undefined) {
    state.settings.orderCommission = money(Math.max(0, input.orderCommission));
  }
  if (input.groupFloorFee !== undefined) {
    state.settings.groupFloorFee = money(Math.max(0, input.groupFloorFee));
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
  if (!input.phone || findCaptain(state, input.phone) || findAccountant(state, input.phone)) {
    error(res, 409, "الحساب موجود مسبقًا");
    return;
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
  if (!input.phone || findCaptain(state, input.phone) || findAccountant(state, input.phone)) {
    error(res, 409, "الحساب موجود مسبقًا");
    return;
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
  const account = findCaptain(state, phone) || findAccountant(state, phone);
  if (!account) {
    error(res, 404, "الرقم غير موجود");
    return;
  }
  account.balance = money(account.balance + parsed.data.amount);
  if (account.balance > 0) account.removedFromGroup = false;
  addLedger(state, {
    type: "topup",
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
  const parsed = TopUpGroupWalletBody.safeParse(req.body);
  if (!parsed.success) {
    error(res, 400, "أدخل مبلغًا صحيحًا لشحن محفظة الجروب");
    return;
  }
  const state = await getState();
  state.settings.groupWalletBalance = money(
    state.settings.groupWalletBalance + parsed.data.amount,
  );
  addLedger(state, {
    type: "topup",
    phone: "group",
    amount: parsed.data.amount,
    note: "شحن محفظة الجروب من الإدارة",
    linkedPhone: "",
  });
  await saveState(state);
  res.json({ balance: state.settings.groupWalletBalance });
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
  const account = findCaptain(state, phone) || findAccountant(state, phone);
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
    phone,
    amount: -parsed.data.amount,
    note: "سحب رصيد من غرفة الإدارة",
    linkedPhone: "",
  });
  if (findCaptain(state, phone)) account.removedFromGroup = account.balance <= 0;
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
  const before = state.captains.length + state.accountants.length;
  state.captains = state.captains.filter((account) => account.phone !== phone);
  state.accountants = state.accountants.filter((account) => account.phone !== phone);
  if (before === state.captains.length + state.accountants.length) {
    error(res, 404, "الحساب غير موجود");
    return;
  }
  for (const [token, session] of Object.entries(state.sessions)) {
    if (session.phone === phone) delete state.sessions[token];
  }
  addLedger(state, {
    type: "system",
    phone,
    amount: 0,
    note: "حذف حساب نهائي",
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

router.post("/admin/signup-requests/:id/approve", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const params = ApproveSignupRequestParams.safeParse(req.params);
  if (!params.success) {
    error(res, 400, "معرف الطلب غير صحيح");
    return;
  }
  const state = await getState();
  const request = state.signupRequests.find(
    (candidate) => candidate.id === params.data.id && candidate.status === "pending",
  );
  if (!request) {
    error(res, 404, "الطلب غير موجود");
    return;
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
    phone: captain.phone,
    amount: 0,
    note: "إنشاء حساب بعد الموافقة",
    linkedPhone: "",
  });
  await saveState(state);
  res.status(201).json(CreateCaptainResponse.parse(publicCaptain(captain)));
});

router.post("/admin/signup-requests/:id/reject", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const params = RejectSignupRequestParams.safeParse(req.params);
  if (!params.success) {
    error(res, 400, "معرف الطلب غير صحيح");
    return;
  }
  const state = await getState();
  const request = state.signupRequests.find(
    (candidate) => candidate.id === params.data.id && candidate.status === "pending",
  );
  if (!request) {
    error(res, 404, "الطلب غير موجود");
    return;
  }
  request.status = "rejected";
  await saveState(state);
  res.json({ ok: true, message: "تم رفض الطلب" });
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
    phone: accountant.phone,
    amount: -parsed.data.amount,
    note: `تحويل إلى ${target.phone}`,
    linkedPhone: target.phone,
  });
  addLedger(state, {
    type: "transfer",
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
