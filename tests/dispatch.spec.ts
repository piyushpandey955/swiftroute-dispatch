import { expect, test } from "@playwright/test";

test("a correction survives a real offline reload and reaches the simulated driver", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByText("Ready for offline reload")).toBeVisible();
  await page.evaluate(async () => {
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true }));
  });

  await context.setOffline(true);
  await expect(page.getByText("Dispatch is offline")).toBeVisible();
  await page.getByLabel("Confirmed unit or building").fill("Unit 4B");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByRole("region", { name: "Missing delivery details" }).getByText("Waiting to send")).toBeVisible();

  await page.reload();
  await expect(page.getByText("For package SR-104, deliver to Unit 4B.")).toBeVisible();
  await page.getByRole("button", { name: /driver view/i }).click();
  await expect(page.getByText(/Original instructions: Unit not provided/)).toBeVisible();

  await context.setOffline(false);
  await page.getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page.getByRole("region", { name: "Missing delivery details" }).getByText("Confirmed by driver")).toBeVisible();
});

test("dispatch can record a failed call and then confirm by phone while offline", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Simulate outage" }).click();
  await page.getByLabel("Confirmed unit or building").fill("Unit 4B");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText("Maya Rao · +1 (202) 555-0147")).toBeVisible();
  await page.getByLabel("Record call outcome").selectOption("No answer");
  await expect(page.getByText(/Last call · No answer/)).toBeVisible();
  await page.getByLabel("Record call outcome").selectOption("Confirmed");
  await expect(page.getByRole("region", { name: "Missing delivery details" }).getByText("Confirmed by phone")).toBeVisible();
});

test("reconnecting never sends a change after its cutoff", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Simulate outage" }).click();
  await page.getByLabel("Confirmed unit or building").fill("Unit 4B");
  await page.getByRole("button", { name: "Save correction" }).click();
  await page.getByRole("button", { name: "+10 minutes" }).click();
  await expect(page.getByText(/The cutoff passed/)).toBeVisible();
  await page.getByRole("button", { name: "Restore connection" }).click();
  await page.getByRole("button", { name: /driver view/i }).click();
  await expect(page.getByText(/Original instructions: Unit not provided/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm receipt" })).toHaveCount(0);
});

test("the queue exposes all three exception types and checks confirmed times", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("500", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /SR-217/ }).click();
  await page.getByLabel("Customer-confirmed time").fill("10:45");
  await expect(page.getByRole("button", { name: "Save correction" })).toBeDisabled();
  await page.getByLabel("Customer-confirmed time").fill("11:30");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText(/For package SR-217, use the customer-confirmed time of 11:30/)).toBeVisible();
  await page.getByRole("button", { name: /SR-308/ }).click();
  await page.getByLabel("Customer-confirmed time").fill("13:30");
  await expect(page.getByRole("button", { name: "Save correction" })).toBeDisabled();
  await page.getByLabel("Customer-confirmed time").fill("14:30");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText(/For package SR-308, use the customer-confirmed time of 14:30/)).toBeVisible();
});

test("an older tab cannot overwrite a correction saved in another tab", async ({ page, context }) => {
  const other = await context.newPage();
  await Promise.all([page.goto("/"), other.goto("/")]);
  await expect(page.getByRole("button", { name: "Simulate outage" })).toBeEnabled();
  await expect(other.getByRole("button", { name: "Simulate outage" })).toBeEnabled();

  await page.getByLabel("Confirmed unit or building").fill("Unit 4B");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByText(/For package SR-104, deliver to Unit 4B/)).toBeVisible();

  await other.getByLabel("Confirmed unit or building").fill("Unit 7C");
  await other.getByRole("button", { name: "Save correction" }).click();
  await expect(other.getByRole("alert").filter({ hasText: "Another tab changed the shift" })).toContainText("Another tab changed the shift");
  await expect(other.getByText(/For package SR-104, deliver to Unit 4B/)).toBeVisible();
});
