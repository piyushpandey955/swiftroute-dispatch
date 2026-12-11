import { expect, test } from "@playwright/test";

test("a first-time visitor finishes the guided delivery on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const guide = page.getByRole("region", { name: "Guided demo" });
  await expect(page.getByRole("heading", { level: 1, name: "The problem with SwiftRoute" })).toBeVisible();
  await expect(guide.getByRole("heading", { name: "Solution: Dispatch Desk" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Skip 10 minutes" })).toBeHidden();

  await expect(page.getByText("Ready for offline reload")).toBeVisible();
  await guide.getByRole("button", { name: "Start guided demo" }).click();
  await expect(guide.getByRole("heading", { name: "Save the flat number offline" })).toBeVisible();
  await expect(page.getByText("Network check failed. Using saved data.")).toBeVisible();
  await guide.getByRole("button", { name: "Save flat 4B" }).click();
  await expect(guide.getByRole("heading", { name: "Get the change to the driver" })).toBeVisible();

  await page.reload();
  await expect(guide.getByRole("heading", { name: "Get the change to the driver" })).toBeVisible();
  await guide.getByRole("button", { name: "Restore connection" }).click();
  await expect(guide.getByText("The demo driver now sees flat 4B.", { exact: false })).toBeVisible();
  await guide.getByRole("button", { name: "Confirm as driver" }).click();
  await expect(guide.getByRole("heading", { name: "The driver has the right address" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Flat number missing" }).getByText("Confirmed by driver")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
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
  await expect(page.getByText("Demo tools", { exact: true })).toHaveCSS("cursor", "pointer");
  await expect(page.getByRole("combobox", { name: "Filter by city" })).toHaveCSS("cursor", "pointer");
  await start.click();
  await expect(page.getByRole("heading", { name: "Fix the missing flat number" })).toBeVisible();
  await page.getByRole("button", { name: "Save flat 4B" }).click();
  await page.getByRole("button", { name: "Confirm as driver" }).click();
  await expect(page.getByRole("heading", { name: "The driver has the right address" })).toBeVisible();
});

test("a correction survives a real offline reload and reaches the simulated driver", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByText("Ready for offline reload")).toBeVisible();
  await page.evaluate(async () => {
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true }));
  });

  await context.setOffline(true);
  await expect(page.getByText("Your browser is offline")).toBeVisible();
  await expect(page.getByText("Browser offline", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Use example 4B" }).click();
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByRole("region", { name: "Flat number missing" }).getByText("Waiting to send")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Package SR-104 goes to flat 4B.")).toBeVisible();
  await page.getByRole("button", { name: /driver view/i }).click();
  await expect(page.getByText(/Original details: Flat number not provided/)).toBeVisible();

  await context.setOffline(false);
  await page.getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page.getByRole("region", { name: "Flat number missing" }).getByText("Confirmed by driver")).toBeVisible();
});

test("cutting the demo network blocks a live request and the app reloads from saved files", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Demo tools", { exact: true }).click();
  await expect(page.getByText("Network check passed")).toBeVisible();
  await page.getByRole("button", { name: "Cut network" }).click();
  await expect(page.getByText("Network check failed. Using saved data.")).toBeVisible();
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);

  const response = await page.reload();
  expect(response?.fromServiceWorker()).toBe(true);
  await expect(page.getByText("Network cut for this demo", { exact: true })).toBeVisible();
  await expect(page.getByText("Network check failed. Using saved data.")).toBeVisible();
  await page.getByRole("button", { name: "Use example 4B" }).click();
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByRole("region", { name: "Flat number missing" }).getByText("Waiting to send")).toBeVisible();

  await page.getByText("Demo tools", { exact: true }).click();
  await page.getByRole("button", { name: "Restore network" }).click();
  await expect(page.getByText("Network check passed")).toBeVisible();
  await expect(page.getByRole("region", { name: "Flat number missing" }).getByText("Waiting for driver confirmation")).toBeVisible();
});

test("dispatch can confirm by phone while the demo network is cut", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Demo tools", { exact: true }).click();
  await page.getByRole("button", { name: "Cut network" }).click();
  await expect(page.getByText("Network cut for this demo", { exact: true })).toBeVisible();
  await expect(page.getByText("App offline", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "Flat number", exact: true }).fill("4B");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByText("Maya Rao · +1 (202) 555-0147")).toBeVisible();
  await page.getByLabel("Record call outcome").selectOption("No answer");
  await expect(page.getByText(/Last call · No answer/)).toBeVisible();
  await page.getByLabel("Record call outcome").selectOption("Confirmed");
  await expect(page.getByRole("region", { name: "Flat number missing" }).getByText("Confirmed by phone")).toBeVisible();
});

test("reconnecting never sends a change after its cutoff", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Demo tools", { exact: true }).click();
  await page.getByRole("button", { name: "Cut network" }).click();
  await page.getByRole("textbox", { name: "Flat number", exact: true }).fill("4B");
  await page.getByRole("button", { name: "Save address" }).click();
  await page.getByRole("button", { name: "Skip 10 minutes" }).click();
  await expect(page.getByText(/It’s past 09:18/)).toBeVisible();
  await page.getByRole("button", { name: "Restore network" }).click();
  await page.getByRole("button", { name: /driver view/i }).click();
  await expect(page.getByText(/Original details: Flat number not provided/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm receipt" })).toHaveCount(0);
});

test("the queue exposes all three exception types and checks confirmed times", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("500", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /SR-129/ }).click();
  await expect(page.getByRole("textbox", { name: "House number", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /SR-217/ }).click();
  await page.getByLabel("New delivery time").fill("10:45");
  await expect(page.getByRole("button", { name: "Save new time" })).toBeDisabled();
  await page.getByRole("button", { name: "11:30", exact: true }).click();
  await page.getByRole("button", { name: "Save new time" }).click();
  await expect(page.getByText("Deliver package SR-217 at 11:30.")).toBeVisible();
  await page.getByRole("button", { name: /SR-308/ }).click();
  const timing = page.getByRole("region", { name: "Customer won’t be home" });
  await expect(timing.getByText("12:30", { exact: true })).toBeVisible();
  await expect(timing.getByText("Pick a time from 14:00 to 15:00.")).toBeVisible();
  await page.getByLabel("New delivery time").fill("13:30");
  await expect(page.getByRole("button", { name: "Save new time" })).toBeDisabled();
  await page.getByLabel("New delivery time").fill("15:30");
  await expect(page.getByRole("button", { name: "Save new time" })).toBeDisabled();
  await page.getByRole("button", { name: "14:30", exact: true }).click();
  await page.getByRole("button", { name: "Save new time" }).click();
  await expect(page.getByText("Deliver package SR-308 at 14:30.")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /SR-308/ }).click();
  await expect(page.getByText("Deliver package SR-308 at 14:30.")).toBeVisible();
});

test("an older tab cannot overwrite a correction saved in another tab", async ({ page, context }) => {
  const other = await context.newPage();
  await Promise.all([page.goto("/"), other.goto("/")]);
  await expect(page.getByRole("button", { name: "Start guided demo" })).toBeEnabled();
  await expect(other.getByRole("button", { name: "Start guided demo" })).toBeEnabled();

  await page.getByRole("textbox", { name: "Flat number", exact: true }).fill("4B");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByText(/Package SR-104 goes to flat 4B/)).toBeVisible();

  await other.getByRole("textbox", { name: "Flat number", exact: true }).fill("7C");
  await other.getByRole("button", { name: "Save address" }).click();
  await expect(other.getByRole("alert").filter({ hasText: "Another tab changed the shift" })).toContainText("Another tab changed the shift");
  await expect(other.getByText(/Package SR-104 goes to flat 4B/)).toBeVisible();
});
