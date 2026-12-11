import { expect, test, type Page } from "@playwright/test";

function driverView(page: Page) {
  return page.getByRole("region", { name: "Demo driver view" });
}

function deliveryCard(page: Page, issue: string) {
  return page.getByRole("region", { name: issue, exact: true });
}

function queueEntry(page: Page, id: number) {
  return page.getByRole("region", { name: "Deliveries to fix" }).getByRole("button", { name: new RegExp(`Delivery ${id}`) });
}

async function saveFlat(page: Page) {
  const address = deliveryCard(page, "Flat number missing");
  if (!(await address.isVisible())) await queueEntry(page, 104).click();
  await address.getByRole("textbox", { name: "Flat number", exact: true }).fill("4B");
  await address.getByRole("button", { name: "Save address" }).click();
}

test("the guided demo opens the workspace and advances the queue without losing the driver handoff", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const guide = page.getByRole("region", { name: "Guided demo" });
  await expect(page.getByRole("heading", { level: 1, name: "The problem with SwiftRoute" })).toBeVisible();
  await expect(guide.getByRole("heading", { name: "Solution: Dispatch Desk" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Skip 10 minutes" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cut network" })).toBeVisible();
  await expect(page.getByText("Network check passed")).toBeVisible();

  await expect(page.getByText("Ready for offline reload")).toBeVisible();
  await guide.getByRole("button", { name: "Start guided demo" }).click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await expect(page.getByRole("button", { name: "Skip 10 minutes" })).toBeVisible();
  await expect(page.getByText("Network check failed. Using saved data.")).toBeVisible();
  await guide.getByRole("button", { name: "Enter flat number" }).click();
  await expect(page.getByRole("textbox", { name: "Flat number", exact: true })).toBeFocused();
  await expect(deliveryCard(page, "Flat number missing").getByText("Customer service confirmed the flat number")).toBeVisible();
  await saveFlat(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const next = queueEntry(page, 217);
  await expect(queueEntry(page, 104)).toHaveCount(0);
  await expect(next).toHaveAttribute("data-selected", "true");
  await expect(next.getByText("14 min left")).toHaveClass("urgent-text");
  await expect(driverView(page).getByText("Delivery 104", { exact: true })).toBeVisible();
  await expect(driverView(page).getByText("Maya Rao", { exact: true })).toBeVisible();
  await expect(driverView(page).getByText(/Original details: Flat number not provided/)).toBeVisible();

  await page.reload();
  await expect(guide.getByRole("heading", { name: "Get the change to the driver" })).toBeVisible();
  await guide.getByRole("button", { name: "Restore connection" }).click();
  await expect(driverView(page).getByText(/Delivery 104 goes to flat 4B/)).toBeVisible();
  await guide.getByRole("button", { name: "Confirm as driver" }).click();
  await expect(guide.getByRole("heading", { name: "The driver has the right address" })).toBeVisible();
  await expect(driverView(page).getByText("Confirmed by driver")).toBeVisible();
  await expect(next).toHaveAttribute("data-selected", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("a laptop shows the queue and phone side by side and opens details only on click", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByText("Ready for offline reload")).toBeVisible();
  await page.getByRole("button", { name: "Start guided demo" }).click();
  await expect(page.getByText("Network check failed. Using saved data.")).toBeVisible();

  const queue = page.getByRole("region", { name: "Deliveries to fix" });
  const phone = driverView(page);
  const overview = page.getByRole("region", { name: "Shift overview" });
  await expect(overview).toBeInViewport();
  const totals = await overview.boundingBox();
  await expect(queue).toBeInViewport({ ratio: 0.75 });
  await expect(phone).toBeInViewport({ ratio: 0.75 });
  const [left, right] = await Promise.all([queue.boundingBox(), phone.boundingBox()]);
  expect(totals!.y).toBeLessThan(left!.y);
  expect(left!.x + left!.width).toBeLessThan(right!.x);
  expect(Math.abs(left!.y - right!.y)).toBeLessThan(2);

  const entry = queue.getByRole("button", { name: /Delivery 104/ });
  const dialog = page.getByRole("dialog", { name: "Flat number missing" });
  await expect(dialog).toHaveCount(0);
  await expect(entry.getByText("Open", { exact: true })).toBeVisible();
  await entry.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(entry).toBeFocused();

  await entry.click();
  await saveFlat(page);
  await expect(dialog).toHaveCount(0);
  await expect(driverView(page).getByText(/Update saved, waiting to send/)).toBeVisible();
  await expect(queueEntry(page, 217)).toHaveAttribute("data-selected", "true");
});

test("delivery notices open the right queue and driver view", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Cut network" }).click();
  await saveFlat(page);
  const movement = page.getByRole("region", { name: "Delivery update" });
  await expect(movement.getByText("Delivery 104 saved offline")).toBeVisible();
  await movement.getByRole("button", { name: "Open Waiting for driver" }).click();
  await expect(page.getByRole("button", { name: "Waiting for driver", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(queueEntry(page, 104)).toHaveAttribute("data-selected", "true");
  await expect(page.getByRole("heading", { name: "Deliveries to fix" })).toBeFocused();

  const reconnect = page.getByRole("region", { name: "Reconnect to send Delivery 104" });
  await expect(reconnect.getByText(/send the saved flat number to the driver automatically/)).toBeVisible();
  await expect(reconnect.getByText(/Maya Rao at \+1 \(202\) 555-0147/)).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await reconnect.getByRole("button", { name: "Reconnect demo network" }).click();
  await expect(reconnect).toBeHidden();
  await expect(movement.getByText("Delivery 104 sent to the demo driver")).toBeVisible();
  await expect(movement.getByRole("button", { name: "Open driver view" })).toBeFocused();
  await expect.poll(() => page.getByRole("region", { name: "Guided demo" })
    .evaluate((element) => Math.abs(element.getBoundingClientRect().top))).toBeLessThan(30);
  await movement.getByRole("button", { name: "Open driver view" }).click();
  await expect(page.getByRole("heading", { name: "Demo driver view" })).toBeFocused();
  await driverView(page).getByRole("button", { name: "Confirm receipt" }).click();

  await expect(movement.getByText("Delivery 104 confirmed by the driver")).toBeVisible();
  await movement.getByRole("button", { name: "Open Done or needs a check" }).click();
  await expect(page.getByRole("button", { name: "Done or needs a check", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(queueEntry(page, 104)).toHaveAttribute("data-selected", "true");
});

test("the phone view receives simulated updates from the desk and confirms them", async ({ page, context }) => {
  await page.goto("/");
  const phone = await context.newPage();
  await phone.setViewportSize({ width: 360, height: 800 });
  await phone.goto("/?view=driver");
  const driver = phone.getByRole("region", { name: "Driver phone view" });
  await expect(driver).toBeVisible();
  await expect(driver.getByText("Driver app")).toBeVisible();
  await expect(driver.getByText("Online", {exact: true})).toBeVisible();
  const stops = driver.getByRole("list", { name: "Driver deliveries" }).getByRole("listitem");
  await expect(stops).toHaveCount(5);
  for (const [index, stop] of (await stops.all()).entries()) {
    await expect(stop.getByText(/Original details:/)).toBeVisible();
    const dispatch = stop.getByRole("link", { name: "Call dispatch" });
    const customer = stop.getByRole("link", { name: "Call customer" });
    await expect(dispatch).toHaveAttribute("href", "tel:+12025550100");
    await expect(customer).toHaveAttribute("href", `tel:+1202555010${index + 1}`);
    await expect(customer).toHaveCSS("cursor", "pointer");
    await expect(customer.locator("svg")).toHaveCSS("cursor", "pointer");
  }
  await expect(phone.getByRole("heading", { name: "Deliveries to fix" })).toHaveCount(0);

  await page.getByRole("button", { name: "Cut network" }).click();
  await saveFlat(page);
  await expect(driver.getByText(/Original details: Flat number not provided/)).toBeVisible();
  await expect(driver.getByText("New dispatch update")).toHaveCount(0);
  await expect(driver.getByText("Offline", {exact: true})).toBeVisible();

  await page.getByRole("button", { name: "Restore network" }).click();
  await expect(driver.getByText("New dispatch update")).toBeVisible();
  await expect(driver.getByText(/Delivery 104 goes to flat 4B/)).toBeVisible();
  await expect(stops.first().getByText(/Original details: Flat number not provided/)).toBeVisible();
  await driver.getByRole("button", { name: "Confirm receipt" }).click();
  await expect(driver.getByText("Confirmed by driver")).toBeVisible();
  await expect(page.getByRole("region", { name: "Delivery update" }).getByText("Delivery 104 confirmed by the driver")).toBeVisible();

  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await phone.getByRole("button", { name: "Back to dispatch" }).click();
  await expect(phone.getByRole("heading", { name: "Deliveries to fix" })).toBeVisible();
});

test("the start button works while offline setup is still pending", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.serviceWorker.register = () => new Promise<ServiceWorkerRegistration>(() => {});
  });
  await page.goto("/");
  const start = page.getByRole("button", { name: "Start guided demo" });
  await expect(start).toBeEnabled();
  await expect(start).toHaveCSS("opacity", "1");
  await expect(start).toHaveCSS("cursor", "pointer");
  await expect(page.getByRole("link", { name: "Browse deliveries" })).toHaveCSS("cursor", "pointer");
  await expect(page.getByRole("button", { name: "Skip 10 minutes" })).toHaveCSS("cursor", "pointer");
  await expect(page.getByRole("combobox", { name: "Filter by city" })).toHaveCSS("cursor", "pointer");
  await start.click();
  await expect(page.getByRole("heading", { name: "Fix the missing flat number" })).toBeVisible();
  await saveFlat(page);
  await page.getByRole("button", { name: "Confirm as driver" }).click();
  await expect(page.getByRole("heading", { name: "The driver has the right address" })).toBeVisible();
});

test("hovering an icon keeps the pointer on the clickable control after the app loads", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const start = page.getByRole("button", { name: "Start guided demo" });

  async function expectPointerAtIcon(button: ReturnType<Page["getByRole"]>) {
    const icon = button.locator("svg").first();
    await icon.scrollIntoViewIfNeeded();
    const bounds = await icon.boundingBox();
    if (!bounds) throw new Error("The control icon is missing.");
    const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    await page.mouse.move(point.x, point.y);
    expect(await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y);
      return hit && getComputedStyle(hit).cursor;
    }, point)).toBe("pointer");
  }

  await expectPointerAtIcon(start);
  await expect(page.getByText("Network check passed")).toBeVisible();
  await expectPointerAtIcon(start);
  const cut = page.getByRole("button", { name: "Cut network" });
  await expectPointerAtIcon(cut);
  await cut.click();
  await expect(page.getByText("Network check failed. Using saved data.")).toBeVisible();
  await expectPointerAtIcon(page.getByRole("button", { name: "Restore network" }));
  await queueEntry(page, 104).click();
  await expectPointerAtIcon(page.getByRole("button", { name: "Close delivery details" }));
});

test("a correction survives a real offline reload and reaches the simulated driver", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByText("Ready for offline reload")).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText("Browser offline", { exact: true })).toBeVisible();
  await saveFlat(page);
  await expect(driverView(page).getByText(/Update saved, waiting to send/)).toBeVisible();

  await page.reload();
  await expect(driverView(page).getByText(/Original details: Flat number not provided/)).toBeVisible();
  await driverView(page).getByRole("button", { name: "Open saved change" }).click();
  await expect(deliveryCard(page, "Flat number missing").getByText(/Delivery 104 goes to flat 4B/)).toBeVisible();
  await page.getByRole("button", { name: "Close delivery details" }).click();

  await context.setOffline(false);
  await driverView(page).getByRole("button", { name: "Confirm receipt" }).click();
  await expect(driverView(page).getByText("Confirmed by driver")).toBeVisible();
});

test("cutting the demo network blocks a live request and the app reloads from saved files", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Network check passed")).toBeVisible();
  await page.getByRole("button", { name: "Cut network" }).click();
  await expect(page.getByText("Network check failed. Using saved data.")).toBeVisible();
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);

  const response = await page.reload();
  expect(response?.fromServiceWorker()).toBe(true);
  await expect(page.getByText("Network cut for this demo", { exact: true })).toBeVisible();
  await saveFlat(page);
  await expect(driverView(page).getByText(/Update saved, waiting to send/)).toBeVisible();
  await page.getByRole("button", { name: "Restore network" }).click();
  await expect(page.getByText("Network check passed")).toBeVisible();
  await expect(driverView(page).getByRole("button", { name: "Confirm receipt" })).toBeVisible();
});

test("dispatch can confirm by phone while the demo network is cut", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Cut network" }).click();
  await expect(page.getByText("App offline", { exact: true })).toBeVisible();
  await saveFlat(page);
  await driverView(page).getByRole("button", { name: "Open saved change" }).click();
  const address = deliveryCard(page, "Flat number missing");
  await expect(address.getByText("Maya Rao · +1 (202) 555-0147")).toBeVisible();
  await address.getByLabel("Record call outcome").selectOption("No answer");
  await expect(address.getByText(/Last call · No answer/)).toBeVisible();
  await address.getByLabel("Record call outcome").selectOption("Confirmed");
  await expect(driverView(page).getByText("Confirmed by phone")).toBeVisible();
});

test("reconnecting never sends a change after its cutoff", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Cut network" }).click();
  await saveFlat(page);
  await page.getByRole("button", { name: "Skip 10 minutes" }).click();
  await expect(driverView(page).getByText("Check with driver", { exact: true })).toBeVisible();
  const movement = page.getByRole("region", { name: "Delivery update" });
  await expect(movement.getByText("Delivery 104 needs a check")).toBeVisible();
  await movement.getByRole("button", { name: "Open Done or needs a check" }).click();
  await expect(queueEntry(page, 104)).toHaveAttribute("data-selected", "true");
  await page.getByRole("button", { name: "Restore network" }).click();
  await expect(driverView(page).getByText(/Original details: Flat number not provided/)).toBeVisible();
  await expect(driverView(page).getByRole("button", { name: "Confirm receipt" })).toHaveCount(0);
});

test("distinct scheduling, gate access, and loading fixes reach the driver", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("500", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Deliveries to fix" }).getByRole("listitem")).toHaveCount(5);
  await queueEntry(page, 217).click();
  const late = deliveryCard(page, "Driver will arrive late");
  await expect(late.getByText("Customer expects delivery by")).toBeVisible();
  await late.getByLabel("New delivery time").fill("10:45");
  await expect(late.getByRole("button", { name: "Save new time" })).toBeDisabled();
  await late.getByRole("button", { name: "11:30", exact: true }).click();
  await late.getByRole("button", { name: "Save new time" }).click();
  await expect(driverView(page).getByText("Make delivery 217 at 11:30.")).toBeVisible();

  await queueEntry(page, 308).click();
  const timing = deliveryCard(page, "Customer won’t be home");
  await expect(timing.getByText("12:30", { exact: true })).toBeVisible();
  await expect(timing.getByText("Pick a time from 14:00 to 15:00.")).toBeVisible();
  await timing.getByLabel("New delivery time").fill("15:30");
  await expect(timing.getByRole("button", { name: "Save new time" })).toBeDisabled();
  await timing.getByRole("button", { name: "14:30", exact: true }).click();
  await timing.getByRole("button", { name: "Save new time" }).click();
  await expect(driverView(page).getByText("Make delivery 308 at 14:30.")).toBeVisible();

  await queueEntry(page, 412).click();
  const access = deliveryCard(page, "Gate code missing");
  await access.getByRole("textbox", { name: "Gate code" }).fill("2048");
  await access.getByRole("button", { name: "Save gate code" }).click();
  await expect(driverView(page).getByText("Use gate code 2048 for delivery 412.")).toBeVisible();

  await queueEntry(page, 509).click();
  const misload = deliveryCard(page, "Parcel on the wrong van");
  await expect(misload.getByText("Van 12", { exact: true })).toBeVisible();
  await expect(misload.getByText(/Fifth Avenue Road and Warehouse Lane/)).toBeVisible();
  await misload.getByRole("button", { name: "Send move request to driver" }).click();
  const phone = driverView(page);
  await expect(phone.getByText(/Meet Van 12 at the corner of Fifth Avenue Road and Warehouse Lane/)).toBeVisible();
  await expect(phone.getByText(/Parcel 47 is now on Van 7/)).toHaveCount(0);

  const collect = phone.getByRole("button", { name: "Confirm parcel collected" });
  for (let i = 0; i < 6; i += 1) await page.getByRole("button", { name: "Skip 10 minutes" }).click();
  await expect(collect).toBeEnabled();
  await collect.click();
  await expect(phone.getByText("Parcel moved", { exact: true })).toBeVisible();
  await expect(phone.getByText("Parcel 47 is now on Van 7.")).toBeVisible();
});

test("an older tab cannot overwrite a correction saved in another tab", async ({ page, context }) => {
  const other = await context.newPage();
  await Promise.all([page.goto("/"), other.goto("/")]);
  await queueEntry(other, 104).click();
  const otherAddress = deliveryCard(other, "Flat number missing");
  await otherAddress.getByRole("textbox", { name: "Flat number", exact: true }).fill("7C");
  await expect(otherAddress.getByRole("button", { name: "Save address" })).toBeEnabled();

  await saveFlat(page);
  await expect(driverView(page).getByText(/Delivery 104 goes to flat 4B/)).toBeVisible();
  await otherAddress.getByRole("button", { name: "Save address" }).click();
  await expect(other.getByRole("alert").filter({ hasText: "Another tab changed the shift" })).toBeVisible();
  await expect(otherAddress.getByText(/Delivery 104 goes to flat 4B/)).toBeVisible();
});
