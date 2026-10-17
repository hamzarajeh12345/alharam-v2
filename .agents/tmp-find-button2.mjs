export default async function run(page, ui) {
  await page.getByRole('button', { name: 'كباتن', exact: true }).click();
  await page.waitForTimeout(1000);
  const unifyCount = await page.getByText('توحيد').count();
  const snap = await ui.snapshot();
  const lines = snap.split('\n').filter((l) => l.includes('توحيد') || l.includes('تصفير') || l.includes('كلمة') || l.includes('tablist') || l.includes('tab'));
  return { unifyCount, lines: lines.slice(0, 20) };
}
