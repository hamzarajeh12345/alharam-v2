export default async function run(page, ui) {
  await page.getByRole('button', { name: 'كباتن', exact: true }).click();
  await page.waitForTimeout(800);
  const btns = await page.locator('button').allTextContents();
  const unify = await page.getByText('توحيد').count();
  const snap = await ui.snapshot();
  return { unifyCount: unify, buttons: btns.filter((t) => t.includes('توحيد') || t.includes('تصفير')), snapLines: snap.split('\n').filter((l) => l.includes('توحيد') || l.includes('تصفير') || l.includes('كلمة')) };
}
