import { readFileSync } from 'node:fs';
export default async function run(page, ui) {
  const envText = readFileSync('C:/Users/hamza rajeh/Desktop/شهم/.env', 'utf8');
  const key = envText.match(/^ADMIN_KEY=(.*)$/m)?.[1]?.trim() ?? '';
  const snap = await ui.snapshot();
  const input = snap.match(/@(e\d+) textbox "أدخل المفتاح"/)?.[1];
  if (!input) return { error: 'no input', snap };
  await ui.fill(input, key);
  const after = await ui.snapshot();
  const btn = after.match(/@(e\d+) button "دخول لوحة الإدارة"/)?.[1];
  if (!btn) return { error: 'no button', after };
  await ui.click(btn);
  await page.waitForTimeout(1500);
  return { afterLogin: await ui.snapshot() };
}
