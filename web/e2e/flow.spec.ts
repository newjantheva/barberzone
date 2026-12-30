import { type Page, expect, test } from "@playwright/test";

const noSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("a barber opens a shop, a customer books and cancels", async ({ page, browser }, info) => {
  const shop = `Testshop ${info.project.name} ${Date.now()}`;
  await page.goto("/barber");
  await page.getByRole("link", { name: "Opret din shop" }).click();
  await page.getByLabel("Dit navn").fill("Test Barber");
  await page.getByLabel("Shoppens navn").fill(shop);
  await page.getByLabel("Adresse").fill("Testvej 1");
  await page.getByLabel("Postnr.").fill("8000");
  await page.getByLabel("By", { exact: true }).fill("Testby");
  await page.getByLabel("Telefon").fill("12 34 56 78");
  await page.getByLabel("E-mail").fill(`test${Date.now()}@example.com`);
  await page.getByLabel("Adgangskode").fill("et-langt-kodeord");
  await page.getByRole("button", { name: "Opret shoppen" }).click();

  await expect(page.getByText("Kunderne kan ikke se din shop endnu.")).toBeVisible();
  await page.getByRole("link", { name: "Klipninger", exact: true }).click();
  await page.getByRole("button", { name: "Skægtrim" }).click();
  await page.getByLabel("Pris i kr.").fill("150");
  await page.getByRole("button", { name: "Gem klipningen" }).click();
  await expect(page.getByRole("button", { name: "Ret Skægtrim" })).toBeVisible();
  await page.getByRole("button", { name: "Åbn for booking" }).click();
  await expect(page.getByText("Kunderne kan ikke se din shop endnu.")).toBeHidden();
  await noSidewaysScroll(page);

  // The customer, in another browser
  const context = await browser.newContext(info.project.use);
  const customer = await context.newPage();
  await customer.goto("/");
  await customer.getByRole("searchbox").fill(shop);
  await customer.getByRole("button", { name: "Find en stol" }).click();
  await customer.getByRole("link", { name: shop, exact: true }).click();
  await customer.waitForURL(/testshop/);
  await customer.goto(`${customer.url()}?kilde=instagram`);
  await customer.locator("label", { hasText: "Skægtrim" }).click();
  await customer.locator(".times label").first().click();
  const time = await customer.locator(".times label").first().innerText();
  await noSidewaysScroll(customer);
  await customer.getByLabel("Navn").fill("Kunde Kundesen");
  await customer.getByLabel("Telefon").fill("87654321");
  await customer.getByLabel("E-mail").fill("kunde@example.com");
  await customer.getByRole("button", { name: "Book tiden" }).click();
  await expect(customer.getByRole("heading", { name: "Din tid er booket" })).toBeVisible();
  await expect(customer.locator(".ticket")).toContainText(time);

  // The customer moves it an hour
  await customer.getByRole("button", { name: "Flyt tiden" }).click();
  await customer.getByRole("dialog").locator(".times label").nth(3).click();
  await customer.getByRole("button", { name: /^Flyt til/ }).click();
  await expect(customer.getByRole("dialog")).toBeHidden();
  await expect(customer.locator(".ticket")).not.toContainText(time);
  const moved = await customer.locator(".ticket .big").innerText();
  await noSidewaysScroll(customer);

  // The barber's start page shows it
  await page.getByRole("link", { name: "Overblik" }).click();
  await page.reload();
  await expect(page.locator(".feed").getByRole("link", { name: "Kunde Kundesen" })).toBeVisible();
  await noSidewaysScroll(page);

  // The barber sees it on the first open day
  await page.getByRole("link", { name: "Kalender" }).click();
  const booked = page.locator(".slot", { hasText: "Kunde Kundesen" });
  for (let day = 0; day < 7; day++) {
    if (await booked.waitFor({ timeout: 1000 }).then(() => true, () => false)) break;
    await page.getByRole("button", { name: "Næste" }).click();
  }
  await booked.click();
  await expect(page.getByRole("dialog")).toContainText("87 65 43 21");
  await page.getByRole("button", { name: "Luk", exact: true }).click();

  // Walk-in in a taken place is refused, lunch in a free one is not
  await page.getByRole("button", { name: "Tilføj tid" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Start").selectOption(moved);
  await dialog.getByLabel("Kundens navn").fill("Drop-in");
  await dialog.getByRole("button", { name: "Gem kunden" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Stolen er optaget");
  await dialog.locator("label", { hasText: "Luk tiden" }).click();
  await dialog.getByLabel("Start").selectOption("18.00");
  await dialog.getByRole("button", { name: "Luk tiden" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".slot.block")).toBeVisible();
  await noSidewaysScroll(page);

  // A picture from the phone
  await page.getByRole("link", { name: "Shop", exact: true }).click();
  await page.locator('input[type="file"]').first().setInputFiles("src/demo/cover.jpg");
  await expect(page.getByText("Skift forsidebillede")).toBeVisible();
  await page.getByLabel("MobilePay-nummer").fill("12345");
  await page.getByRole("button", { name: "Gem ændringer" }).click();
  await expect(page.getByText("Gemt", { exact: true })).toBeVisible();

  // Channels: a post on the shop's page, and where the customer came from
  await page.getByRole("link", { name: "Kanaler" }).click();
  await expect(page.getByRole("heading", { name: "Google-profil" })).toBeHidden(); // not set up on this server
  await page.getByLabel("TikTok", { exact: true }).fill("https://www.tiktok.com/@minbarber");
  await page.getByLabel("Opslag 1").fill("https://www.instagram.com/p/AbC123xyz/");
  await page.getByRole("button", { name: "Gem", exact: true }).click();
  await expect(page.getByText("Gemt", { exact: true })).toBeVisible();
  await noSidewaysScroll(page);
  const visitor = await context.newPage();
  const asked: string[] = [];
  await visitor.route(/instagram\.com/, (r) => (asked.push(r.request().url()), r.fulfill({ body: "ok" })));
  await visitor.goto(`/${new URL(await page.evaluate(async (name) => {
    const r = await fetch("/api/listShops", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: name }) });
    return `http://x/${(await r.json())[0].slug}`;
  }, shop)).pathname.slice(1)}`);
  await visitor.getByRole("button", { name: "Vis fra Instagram" }).waitFor();
  expect(asked).toEqual([]);
  await visitor.getByRole("button", { name: "Vis fra Instagram" }).click();
  await expect.poll(() => asked).toEqual(["https://www.instagram.com/p/AbC123xyz/embed/"]);
  await visitor.close();
  await page.getByRole("link", { name: "Kunder" }).click();
  await expect(page.getByText("Kunde Kundesen")).toBeVisible();
  await noSidewaysScroll(page);

  await customer.getByRole("button", { name: "Aflys tiden" }).click();
  await customer.getByRole("button", { name: "Ja, aflys tiden" }).click();
  await expect(customer.getByRole("heading", { name: "Tiden er aflyst" })).toBeVisible();

  await page.getByRole("button", { name: "Log ud" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/barber");
  await expect(page.getByRole("heading", { name: "Log ind som barber" })).toBeVisible();
  await context.close();
});
