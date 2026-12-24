// Cloud/CI only: admin & guest pickup E2E suite against a fresh isolated demo project.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { chromium } from "playwright";

if (
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
  process.env.GCLOUD_PROJECT !== "demo-chocolana"
) {
  throw Error("Refusing to run admin E2E suite outside local demo emulators");
}

const projectId = "demo-chocolana";
const port = 3186;
const base = `http://127.0.0.1:${port}`;
const password = "Cloud-emulator-qa-123!";
const env = {
  ...process.env,
  FIREBASE_PROJECT_ID: projectId,
  NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: projectId,
  NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL: "http://127.0.0.1:9099",
  IMAGE_STORAGE_PROVIDER: "none",
  NEXT_TELEMETRY_DISABLED: "1",
};

if (process.env.CHOCOLANA_QA_SKIP_BUILD !== "1") {
  const build = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
    env,
    stdio: "inherit",
  });
  if (build.status !== 0) throw Error("Admin E2E build failed");
}

initializeApp({ projectId });
const db = getFirestore();
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)], {
  env,
  stdio: "inherit",
});

let browser;
let passed = 0;
const pass = (name) => {
  console.log("PASS", name);
  passed++;
};
const btn = (p, name) => p.getByRole("button", { name, exact: true });
const label = (p, name) => p.getByLabel(name, { exact: true });
const screenshots = process.env.CHOCOLANA_QA_SCREENSHOTS;

async function snap(page, name) {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${screenshots}/${name}.png`, fullPage: true });
}

async function signup() {
  const email = `qa-${randomUUID()}@example.test`;
  const r = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert(r.ok);
  return { ...(await r.json()), email };
}

async function open(p, path) {
  const r = await p.goto(base + path, { waitUntil: "domcontentloaded" });
  assert.equal(r.status(), 200);
}

async function login(p, a) {
  await open(p, "/admin");
  await btn(p, "English").click();
  await label(p, "Email").fill(a.email);
  await label(p, "Password").fill(password);
  await btn(p, "Sign in").click();
}

async function placeGuestPickupOrder(p, productId, qty, name) {
  await open(p, `/product/${productId}`);
  await btn(p, "Add to cart").waitFor();
  for (let i = 1; i < qty; i++) await btn(p, "Increase quantity").click();
  await btn(p, "Add to cart").click();
  await open(p, "/checkout");
  await label(p, "Store pickup").check();
  await label(p, "Full name").fill(name);
  await label(p, "Mobile number").fill("01000001111");
  const request = p.waitForRequest((r) => r.url().endsWith("/api/orders") && r.method() === "POST");
  await btn(p, "Place order").click();
  const sent = await request;
  assert(!sent.headers().authorization);
  const body = sent.postDataJSON();
  assert.equal(body.fulfillment, "pickup");
  assert.equal(body.paymentMethod, "cod");
  assert.equal(body.items[0].qty, qty);
  await p.getByRole("heading", { name: "We've received your order!" }).waitFor();
  await snap(p, "guest-order");
  const s = await db.collection("orders").where("clientRequestId", "==", body.clientRequestId).get();
  assert.equal(s.size, 1);
  return s.docs[0];
}

try {
  await db.collection("settings").doc("store").set({ orderingOpen: true, pickupEnabled: true, deliveryFeePiasters: null });
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(`${base}/api/settings`)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  assert(ready);

  const [admin, nonadmin] = await Promise.all([signup(), signup()]);
  await db.collection("admins").doc(admin.localId).set({ active: true });

  browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH } : {}),
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  const bad = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await login(bad, nonadmin);
  await bad.getByText("This account is not authorized to manage the store.").waitFor();
  pass("non-admin login rejected by server");
  await bad.close();

  const a = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  a.setDefaultTimeout(20000);
  await login(a, admin);
  await a.getByRole("heading", { name: "Orders", exact: true }).waitFor();
  pass("authorized admin login");

  await btn(a, "Categories").click();
  await btn(a, "Add category").click();
  await label(a, "Slug").fill("qa-category");
  await label(a, "Arabic name").fill("قسم اختبار");
  await label(a, "English name").fill("QA Chocolate");
  await btn(a, "Save category").click();
  await a.getByRole("heading", { name: "QA Chocolate", exact: true }).waitFor();
  pass("create bilingual category via admin");

  await btn(a, "Products").click();
  await btn(a, "Add product").click();
  await label(a, "SKU").fill("QA-ABC");
  await label(a, "Slug").fill("qa-truffle");
  await label(a, "Arabic name").fill("ترافل اختبار");
  await label(a, "English name").fill("QA Truffle");
  await label(a, "Arabic description").fill("حشوة كاجو");
  await label(a, "English description").fill("Pecan filling");
  await a.locator("form select").selectOption({ label: "QA Chocolate" });
  await label(a, "Stock").fill("5");
  await label(a, "Price (EGP)").fill("123.45");
  await a.locator("form textarea").nth(2).fill(`${base}/img/test-catalog/coca-coffee.jpg`);
  await btn(a, "Save product").click();
  await a.getByRole("heading", { name: "QA Truffle", exact: true }).waitFor();

  const ref = (await db.collection("products").where("sku", "==", "QA-ABC").get()).docs[0].ref;
  const data = (await ref.get()).data();
  assert.equal(data.pricePiasters, 12345);
  assert.equal(data.stock, 5);
  assert(data.imageUrl.includes("/img/test-catalog/"));
  pass("admin product creation price in piasters + URL image");

  await btn(a, "Edit").click();
  await label(a, "Stock").fill("6");
  await btn(a, "Save product").click();
  await a.getByText(/Stock: 6/).waitFor();
  assert.equal((await ref.get()).data().stock, 6);
  pass("admin stock edit persists");

  await btn(a, "Settings").click();
  assert.equal(await label(a, "Delivery city (fixed)").inputValue(), "Mallawi");
  await a.locator("form input[inputmode=decimal]").fill("25.00");
  await btn(a, "Save settings").click();
  await a.locator('[aria-live="polite"]').getByText("Changes saved", { exact: true }).waitFor();
  assert.equal((await db.collection("settings").doc("store").get()).data().deliveryFeePiasters, 2500);
  pass("admin delivery settings persist");

  const upload = await fetch(`${base}/api/admin/uploads`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.idToken}` },
    body: JSON.stringify({ filename: "test.jpg", contentType: "image/jpeg" }),
  });
  assert.equal(upload.status, 501);
  assert.equal((await upload.json()).error.code, "IMAGE_STORAGE_NOT_CONFIGURED");
  pass("unconfigured upload fails explicitly (501)");

  const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await c.addInitScript(() => localStorage.setItem("chocolana-language", "en"));
  const p = await c.newPage();
  p.setDefaultTimeout(20000);
  await open(p, "/shop");
  await p.getByRole("link", { name: "QA Truffle", exact: true }).waitFor();
  await p.getByRole("searchbox").fill("pecan");
  await p.getByRole("link", { name: "QA Truffle", exact: true }).waitFor();
  pass("admin-created product appears in catalog and search");

  const o = await placeGuestPickupOrder(p, ref.id, 2, "QA pickup");
  assert.equal(o.data().totalPiasters, 24690);
  assert.equal(o.data().deliveryFeePiasters, 0);
  assert.equal((await ref.get()).data().stock, 4);
  pass("guest COD pickup: server total, stock atomically deducted");

  await btn(a, "Orders").click();
  await btn(a, "Refresh").click();
  const row = a.locator("article").filter({ has: a.getByRole("heading", { name: o.data().orderNumber, exact: true }) });
  await row.waitFor();
  await row.getByText("QA pickup", { exact: false }).waitFor();
  pass("guest order visible in authenticated admin");

  for (const [button, status] of [["Confirmed", "confirmed"], ["Preparing", "preparing"], ["Delivered", "delivered"]]) {
    await btn(row, button).click();
    await row.locator(".ca-badge").filter({ hasText: button }).waitFor();
    assert.equal((await o.ref.get()).data().status, status);
    if (status === "preparing") {
      assert.equal(await row.getByRole("button", { name: "Out for delivery" }).count(), 0);
    }
  }
  assert.equal((await ref.get()).data().stock, 4);
  pass("pickup status progression without courier step");

  await a.locator(".ca-filter select").selectOption("delivered");
  await row.waitFor();
  await a.locator(".ca-filter select").selectOption("pending");
  await a.getByText("No matching orders.").waitFor();
  pass("order status filtering");

  const o2 = await placeGuestPickupOrder(p, ref.id, 1, "QA cancel");
  assert.equal((await ref.get()).data().stock, 3);
  await a.locator(".ca-filter select").selectOption("");
  await btn(a, "Refresh").click();
  const row2 = a.locator("article").filter({ has: a.getByRole("heading", { name: o2.data().orderNumber, exact: true }) });
  await row2.waitFor();
  a.once("dialog", (d) => void d.accept());
  await btn(row2, "Cancelled").click();
  await row2.locator(".ca-badge").filter({ hasText: "Cancelled" }).waitFor();
  assert.equal((await o2.ref.get()).data().status, "cancelled");
  assert.equal((await ref.get()).data().stock, 4);
  assert.equal(await row2.getByRole("button", { name: "Cancelled" }).count(), 0);
  pass("cancelled by admin restores stock once");

  await a.setViewportSize({ width: 390, height: 844 });
  assert(await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await snap(a, "admin-mobile");
  pass("admin mobile responsive");

  await btn(a, "Sign out").click();
  await btn(a, "Sign in").waitFor();
  assert.equal(await a.getByText("QA pickup", { exact: false }).count(), 0);
  pass("admin logout removes order data");

  console.log("ADMIN/UI E2E CHECKS PASSED:", passed);
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  await db.terminate();
}
