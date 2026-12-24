import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { chromium } from "playwright";

const projectId = "demo-chocolana";
if (
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099"
) {
  throw Error("Run under firebase emulators:exec");
}

const port = 3183;
const base = `http://127.0.0.1:${port}`;
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)],
  {
    env: {
      ...process.env,
      FIREBASE_PROJECT_ID: projectId,
      IMAGE_STORAGE_PROVIDER: "none",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: "inherit",
  },
);

const outDir = "/Users/l/.gemini/antigravity/brain/5aaebd79-e048-4cb5-a0c8-2cc08a0661ab/scratch";
initializeApp({ projectId });
const db = getFirestore();

const now = Timestamp.now();
const categories = [
  { id: "cat-1", slug: "choc", sortOrder: 1, nameAr: "شوكولاتة (تجريبي)", nameEn: "Chocolate (Demo)" },
  { id: "cat-2", slug: "snacks", sortOrder: 2, nameAr: "سناكس (تجريبي)", nameEn: "Snacks (Demo)" },
  { id: "cat-3", slug: "coffee", sortOrder: 3, nameAr: "قهوة (تجريبي)", nameEn: "Coffee (Demo)" },
  { id: "cat-4", slug: "sweets", sortOrder: 4, nameAr: "حلوى", nameEn: "Sweets" },
  { id: "cat-5", slug: "gifts", sortOrder: 5, nameAr: "هدايا", nameEn: "Gifts" },
];

const products = [
  {
    id: "seed-test-1",
    sku: "T1",
    slug: "seed-test-1",
    categoryId: "cat-1",
    pricePiasters: 100,
    compareAtPiasters: 200,
    stock: 10,
    nameAr: "ديب ميلت اللوتس بالبسكويت المقرمش (تجريبي)",
    nameEn: "Lotus Biscotti Dip Melt Crisp (Demo)",
    descriptionAr: "بسكويت اللوتس المغطى بالشوكولاتة — السعر للتجربة فقط وليس السعر الحقيقي.",
    descriptionEn: "Lotus biscuit dip — Test price only; actual price and availability are unconfirmed.",
    imageUrl: "/img/test-catalog/mulki-kunafa.jpg",
    imageUrls: [],
    tags: ["demo"],
    active: true,
  },
  {
    id: "seed-test-2",
    sku: "T2",
    slug: "seed-test-2",
    categoryId: "cat-2",
    pricePiasters: 12500,
    compareAtPiasters: null,
    stock: 10,
    nameAr: "ويفر لواكر بالبندق (تجريبي)",
    nameEn: "Loacker Hazelnut Wafer (Demo)",
    descriptionAr: "ويفر مقرمش محشو بكريمة البندق — منتج للعرض التجريبي.",
    descriptionEn: "Crispy hazelnut wafer — For demo display only.",
    imageUrl: "/img/test-catalog/coca-coffee.jpg",
    imageUrls: [],
    tags: ["demo"],
    active: true,
  },
  {
    id: "seed-test-3",
    sku: "T3",
    slug: "seed-test-3",
    categoryId: "cat-3",
    pricePiasters: 4500,
    compareAtPiasters: null,
    stock: 0,
    nameAr: "نسكافيه أمريكانو",
    nameEn: "Nescafe Americano",
    descriptionAr: "قهوة محمصة غنية.",
    descriptionEn: "Rich roasted coffee.",
    imageUrl: "/img/test-catalog/coca-coffee.jpg",
    imageUrls: [],
    tags: [],
    active: true,
  },
  {
    id: "live-prod-1",
    sku: "T4",
    slug: "live-prod-1",
    categoryId: "cat-4",
    pricePiasters: 8500,
    compareAtPiasters: null,
    stock: 5,
    nameAr: "فانوس هدايا شيكولانا",
    nameEn: "Chocolana Gift Box",
    descriptionAr: "علبة هدايا أنيقة للمناسبات.",
    descriptionEn: "Elegant gift assortment box.",
    imageUrl: "/img/test-catalog/mulki-kunafa.jpg",
    imageUrls: [],
    tags: [],
    active: true,
  },
  {
    id: "seed-test-rel-1",
    sku: "T5",
    slug: "seed-test-rel-1",
    categoryId: "cat-1",
    pricePiasters: 9500,
    compareAtPiasters: null,
    stock: 6,
    nameAr: "ترافل كراميل (تجريبي)",
    nameEn: "Caramel Truffle (Demo)",
    descriptionAr: "السعر للتجربة فقط وليس السعر الحقيقي.",
    descriptionEn: "Test price only; actual price and availability are unconfirmed.",
    imageUrl: "/img/test-catalog/mulki-kunafa.jpg",
    imageUrls: [],
    tags: ["demo"],
    active: true,
  },
];

let browser;
try {
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }

  await db.collection("settings").doc("store").set({
    orderingOpen: false,
    pickupEnabled: true,
    deliveryFeePiasters: null,
    demoMode: true,
    whatsappPhone: "201039033094",
  });
  for (const c of categories) {
    await db.collection("categories").doc(c.id).set({ ...c, imageUrl: null, active: true });
  }
  for (const p of products) {
    await db.collection("products").doc(p.id).set({ ...p, createdAt: now, updatedAt: now });
  }

  browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  const pageErrors = [];
  const viewports = [320, 360, 390, 430, 768, 1440];

  // Phase 1: Closed ordering / Inquiry mode (AR & EN across all 6 viewports)
  for (const lang of ["ar", "en"]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript((l) => localStorage.setItem("chocolana-language", l), lang);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => pageErrors.push(String(e)));

    for (const width of viewports) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(base, { waitUntil: "networkidle" });
      await page.locator("main section#catalog article").first().waitFor();

      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const bodyText = document.body.innerText;
        const cards = [...document.querySelectorAll("main section#catalog article")];
        const firstCard = cards[0];
        const secondCard = cards[1];
        const img = firstCard?.querySelector("img");
        const imgBox = img?.parentElement;
        const waBtn = firstCard?.querySelector('a[href^="https://wa.me/"]');
        const favBtn = firstCard?.querySelector("button[aria-pressed]");
        const headerBtns = [...document.querySelectorAll("header button, header a")];
        const menuBtn = document.querySelector("header button[aria-controls]");

        const cardRect = firstCard.getBoundingClientRect();
        const card2Rect = secondCard.getBoundingClientRect();
        const imgRect = imgBox.getBoundingClientRect();
        const mainContainer = document.querySelector("main").getBoundingClientRect();
        const gridStyle = getComputedStyle(document.querySelector("main section#catalog article").parentElement);
        const colCount = gridStyle.gridTemplateColumns.split(" ").filter(Boolean).length;
        const menuRect = menuBtn ? menuBtn.getBoundingClientRect() : null;

        return {
          dir: doc.dir,
          lang: doc.lang,
          innerWidth: window.innerWidth,
          scrollWidth: doc.scrollWidth,
          containerWidth: mainContainer.width,
          colCount,
          bodyHasArabicDemo: /تجريبي|السعر للتجربة|السعر الحقيقي/.test(bodyText),
          bodyHasEnglishDemo: /\bdemo\b|test price only|unconfirmed/i.test(bodyText),
          bodyHasInStock: /(?:متوفر|In stock)/.test(bodyText),
          bodyHasUnavailableBadge: /(?:غير متاح|Unavailable)/.test(bodyText),
          bodyHasFakeEgpPrice: /(?:١\s*ج\.م|1\s*EGP|١٢٥\s*ج\.م|125\s*EGP)/.test(bodyText),
          hasPriceOnRequest: /(?:السعر والتوفر عند الاستفسار|Price and availability on request)/.test(bodyText),
          waHref: waBtn ? waBtn.getAttribute("href") : null,
          waText: waBtn ? waBtn.innerText.trim() : null,
          waHeight: waBtn ? waBtn.getBoundingClientRect().height : 0,
          cardWidth: cardRect.width,
          sameRowFirstTwoCards: Math.abs(cardRect.top - card2Rect.top) < 5,
          imgBoxWidth: imgRect.width,
          imgBoxHeight: imgRect.height,
          objectFit: img ? getComputedStyle(img).objectFit : null,
          favBtnHeight: favBtn ? favBtn.getBoundingClientRect().height : null,
          nestedInteractiveCount: firstCard.querySelectorAll("a button, button a, a a, button button").length,
          headerRightmost: Math.max(...headerBtns.map((el) => el.getBoundingClientRect().right)),
          headerLeftmost: Math.min(...headerBtns.map((el) => el.getBoundingClientRect().left)),
          menuVisibleInsideViewport: menuRect
            ? getComputedStyle(menuBtn).display === "none" ||
              (menuRect.left >= -1 && menuRect.right <= window.innerWidth + 1)
            : true,
        };
      });

      assert.equal(metrics.lang, lang);
      assert.equal(metrics.dir, lang === "ar" ? "rtl" : "ltr");
      assert(metrics.scrollWidth <= metrics.innerWidth + 1, `Overflow at ${lang} ${width}: ${metrics.scrollWidth} > ${metrics.innerWidth}`);
      assert(metrics.containerWidth <= 1280 + 1, `Container width ${metrics.containerWidth} > 1280`);
      const expectedCols = width < 640 ? 1 : width < 1024 ? 3 : 4;
      assert.equal(metrics.colCount, expectedCols, `Expected ${expectedCols} cols at ${width}, got ${metrics.colCount}`);
      assert.equal(metrics.bodyHasArabicDemo, false, `Found Arabic demo text at ${lang} ${width}`);
      assert.equal(metrics.bodyHasEnglishDemo, false, `Found English demo text at ${lang} ${width}`);
      assert.equal(metrics.bodyHasInStock, false, `Found In-stock badge text at ${lang} ${width}`);
      assert.equal(metrics.bodyHasUnavailableBadge, false, `Found Unavailable badge text in inquiry mode at ${lang} ${width}`);
      assert.equal(metrics.bodyHasFakeEgpPrice, false, `Found fake price at ${lang} ${width}`);
      assert.equal(metrics.hasPriceOnRequest, true, `Missing price-on-request text at ${lang} ${width}`);
      assert(metrics.waHref?.startsWith("https://wa.me/201039033094?text="), `Invalid WA href: ${metrics.waHref}`);
      assert(
        metrics.waText === (lang === "ar" ? "اسأل عن التوفر عبر واتساب" : "Ask about availability on WhatsApp"),
        `Unexpected WA button label: ${metrics.waText}`,
      );
      assert(metrics.waHeight >= 40 - 0.5, `WA button height ${metrics.waHeight} < 40`);
      const maxExpectedWidth = width < 640 ? 420 : 340;
      assert(metrics.cardWidth <= maxExpectedWidth + 1, `Card width ${metrics.cardWidth} > ${maxExpectedWidth}`);
      assert.equal(
        metrics.sameRowFirstTwoCards,
        width >= 640,
        `Unexpected row stacking at ${lang} ${width}: ${metrics.sameRowFirstTwoCards}`,
      );
      assert(Math.abs(metrics.imgBoxWidth - metrics.imgBoxHeight) <= 1.5, `Image not 1:1: ${metrics.imgBoxWidth}x${metrics.imgBoxHeight}`);
      assert.equal(metrics.objectFit, "cover", `Expected object-fit cover, got ${metrics.objectFit}`);
      assert.equal(metrics.nestedInteractiveCount, 0, "Nested interactive elements detected");
      assert.equal(metrics.menuVisibleInsideViewport, true, `Mobile menu button clipped at ${lang} ${width}`);

      if (lang === "ar" && (width === 320 || width === 360 || width === 390 || width === 1440)) {
        await page.screenshot({ path: `${outDir}/preview-ar-${width}.png`, fullPage: width === 390 });
      }
      if (lang === "en" && width === 390) {
        await page.screenshot({ path: `${outDir}/preview-en-390.png`, fullPage: true });
      }
    }

    if (lang === "ar") {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(base, { waitUntil: "networkidle" });
      const demoCard = page.locator("main section#catalog article").filter({ has: page.locator('a[href="/product/seed-test-1"]') });
      await demoCard.locator("button[aria-pressed]").click();
      const zeroStockCard = page.locator("main section#catalog article").filter({ has: page.locator('a[href="/product/seed-test-3"]') });
      await zeroStockCard.locator("button[aria-pressed]").click();
      assert.equal(new URL(page.url()).pathname, "/");
      const contactSectionText = await page.locator("section#contact-visit").innerText();
      assert(contactSectionText.includes("للاستفسار عن التوفر"), `Expected contact availability label, got: ${contactSectionText}`);
      assert(contactSectionText.includes("تواصل عبر واتساب"), `Expected contact WhatsApp button, got: ${contactSectionText}`);
      assert(!contactSectionText.includes("حالة الطلبات"), `Order status leaked in contact section: ${contactSectionText}`);
      await demoCard.locator("img").evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      const imgBox = await demoCard.locator("img").boundingBox();
      assert(imgBox, "Card image boundingBox missing");
      await page.mouse.click(imgBox.x + imgBox.width / 2, imgBox.y + imgBox.height / 2);
      await page.waitForURL("**/product/seed-test-1");
      await page.getByText("السعر والتوفر عند الاستفسار", { exact: true }).first().waitFor();
      assert.equal(await page.getByRole("button", { name: /أضف للسلة/ }).count(), 0);
      assert.equal(await page.locator('a[href^="https://wa.me/201039033094?text="]').count() >= 1, true);
      const pdpText = await page.locator("main").innerText();
      assert(!/المتبقي:/.test(pdpText), "Stock count leaked on inquiry PDP");
      assert(!/السعر للتجربة|السعر الحقيقي|test price only/i.test(pdpText), "Demo test-price disclaimer leaked on PDP");
      assert(!/الاستلام والدفع/.test(pdpText), "Pickup & payment heading leaked when ordering is closed");
      assert(pdpText.includes("للاستفسار عن التوفر"), "Missing Availability enquiries heading on inquiry PDP");
      const pdpMetaDesc = await page.locator('meta[name="description"]').getAttribute("content");
      assert.equal(pdpMetaDesc, "من تشكيلة شيكولانا في ملوي.", `Unexpected demo PDP meta description: ${pdpMetaDesc}`);
      const pdpFooterText = await page.locator("footer").innerText();
      assert(!pdpFooterText.includes("اطلب الآن"), "Footer leaked order CTA when ordering closed");
      assert(pdpFooterText.includes("اسأل عن التوفر عبر واتساب"), "Footer missing WhatsApp CTA when closed");
      const pdpTitle = await page.title();
      assert(!/تجريبي|demo/i.test(pdpTitle), `PDP title leaked demo marker: ${pdpTitle}`);
      const relatedCols = await page.locator("section").filter({ hasText: "منتجات من نفس القسم" }).locator("article").first().evaluate((el) => {
        const gridStyle = el.parentElement ? getComputedStyle(el.parentElement) : null;
        return gridStyle ? gridStyle.gridTemplateColumns.split(" ").filter(Boolean).length : 0;
      });
      assert.equal(relatedCols, 1, `Expected 1 related col at 390px, got ${relatedCols}`);
      await page.goto(`${base}/category/cat-1`, { waitUntil: "networkidle" });
      const catText = await page.locator("main").innerText();
      assert(!/السعر للتجربة|السعر الحقيقي|test price only/i.test(catText), "Demo description leaked on category page");
      const catCols = await page.locator("main article").first().evaluate((el) => {
        const gridStyle = el.parentElement ? getComputedStyle(el.parentElement) : null;
        return gridStyle ? gridStyle.gridTemplateColumns.split(" ").filter(Boolean).length : 0;
      });
      assert.equal(catCols, 1, `Expected 1 category col at 390px, got ${catCols}`);
      const searchRes = await page.evaluate(async () => {
        const res = await fetch("/api/catalog?search=" + encodeURIComponent("التجربة"));
        return res.json();
      });
      assert.equal((searchRes.products ?? []).length, 0, "Demo description matched in /api/catalog search");
      await page.goto(`${base}/contact`, { waitUntil: "networkidle" });
      await page.getByText("للاستفسار عن التوفر", { exact: false }).waitFor();
      assert.equal(await page.locator('main a[href="https://wa.me/201039033094"]').count(), 1);
      await page.goto(`${base}/favorites`, { waitUntil: "networkidle" });
      await page.getByText("نسكافيه أمريكانو").waitFor();
      const favText = await page.locator("main").innerText();
      assert(!/غير متاح/.test(favText), `Unavailable badge leaked on /favorites in inquiry mode: ${favText}`);
      await page.goto(`${base}/checkout`, { waitUntil: "networkidle" });
      assert.equal(await page.getByText(/المتجر في مرحلة التجهيز/).count(), 0, "Demo banner leaked on closed checkout");
    }

    await ctx.close();
  }

  // Phase 2: Empty whatsappPhone hides button cleanly (#735)
  await db.collection("settings").doc("store").update({ whatsappPhone: null });
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    await page.goto(base, { waitUntil: "networkidle" });
    await page.locator("main section#catalog article").first().waitFor();
    assert.equal(await page.locator('main section#catalog article a[href^="https://wa.me/"]').count(), 0);
    assert.equal(await page.locator('main section#contact-visit a[href^="https://wa.me/"]').count(), 0);
    await ctx.close();
  }

  // Phase 3: Live catalog (#780/#782) with orderingOpen: true, demoMode: false, pickupEnabled: true, deliveryFeePiasters: null:
  // - All catalog items show real price + Add to cart pill on 1-column mobile (AR & EN)
  // - Store shows Pickup Only copy (no delivery promise) and zero demo markers
  // - Seeded 12 live-shape fixtures (including demo-prod-* / seed-test-* + tags: ["demo"]) all accept orders (HTTP 201, no isTest)
  // - /checkout completes real order end-to-end
  const liveTwelveProducts = Array.from({ length: 12 }, (_, idx) => ({
    id: `demo-prod-live-${idx + 1}`,
    sku: `LIVE-${idx + 1}`,
    slug: `demo-prod-live-${idx + 1}`,
    categoryId: `cat-${(idx % 4) + 1}`,
    pricePiasters: (idx + 1) * 1000,
    compareAtPiasters: null,
    stock: 10,
    nameAr: `منتج حقيقي ${idx + 1} (تجريبي)`,
    nameEn: `Real Item ${idx + 1} (Demo)`,
    descriptionAr: "السعر للتجربة فقط وليس السعر الحقيقي.",
    descriptionEn: "Test price only; actual price and availability are unconfirmed.",
    imageUrl: "/img/test-catalog/mulki-kunafa.jpg",
    imageUrls: [],
    tags: ["demo"],
    active: true,
    createdAt: now,
    updatedAt: now,
  }));
  await Promise.all(liveTwelveProducts.map((p) => db.collection("products").doc(p.id).set(p)));
  await db.collection("settings").doc("store").set({
    orderingOpen: true,
    pickupEnabled: true,
    deliveryFeePiasters: null,
    demoMode: false,
    whatsappPhone: "201039033094",
  });
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 844 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => pageErrors.push(String(e)));
    await page.goto(base, { waitUntil: "networkidle" });
    const liveCard = page.locator("main section#catalog article").filter({ hasText: "فانوس هدايا شيكولانا" });
    await liveCard.waitFor();
    const liveMetrics = await liveCard.evaluate((card) => {
      const addBtn = card.querySelector("button:not([aria-pressed])");
      const addSpan = addBtn?.querySelector("span");
      return {
        hasPrice: /85|٨٥/.test(card.textContent ?? ""),
        btnHeight: addBtn ? addBtn.getBoundingClientRect().height : 0,
        spanDisplay: addSpan ? getComputedStyle(addSpan).display : null,
      };
    });
    assert.equal(liveMetrics.hasPrice, true, "Expected real price on product");
    assert(liveMetrics.btnHeight >= 40 - 0.5);
    assert.notEqual(liveMetrics.spanDisplay, "none", "Expected full Add button label on 1-col mobile at 320px");

    const demoFixtureCardWhenLive = page.locator("main section#catalog article").filter({ has: page.locator('a[href="/product/seed-test-1"]') });
    await demoFixtureCardWhenLive.waitFor();
    const demoFixtureHasAddBtn = await demoFixtureCardWhenLive.locator("button:not([aria-pressed])").count();
    assert.equal(demoFixtureHasAddBtn, 1, "Expected Add button on live-treated seed-test-1 when orderingOpen=true");
    assert.equal(
      await demoFixtureCardWhenLive.locator('a[href^="https://wa.me/"]').count(),
      0,
      "Expected no WhatsApp inquiry CTA when orderingOpen=true",
    );

    // 390px AR & EN screenshots for Phase 1 owner review (#782)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base, { waitUntil: "networkidle" });
    await page.locator("main section#catalog article").first().waitFor();
    await page.getByText("استلام من المحل • الدفع عند الاستلام", { exact: false }).first().waitFor();
    await page.screenshot({ path: `${outDir}/preview-live-ar-390.png`, fullPage: false });

    await page.getByRole("button", { name: "English", exact: true }).click();
    await page.getByText("Store pickup • Cash on pickup", { exact: false }).first().waitFor();
    await page.screenshot({ path: `${outDir}/preview-live-en-390.png`, fullPage: false });
    await page.getByRole("button", { name: "العربية", exact: true }).click();
    await page.getByText("استلام من المحل • الدفع عند الاستلام", { exact: false }).first().waitFor();

    // Switch back to AR and verify all 12 live-shape fixtures accept POST /api/orders (HTTP 201, no isTest)
    for (let i = 0; i < liveTwelveProducts.length; i++) {
      const p = liveTwelveProducts[i];
      const apiRes = await page.evaluate(
        async ({ productId, expectedTotalPiasters, idx }) => {
          const reqId = `aaaaaaaa-aaaa-4aaa-8aaa-${String(idx + 1).padStart(12, "0")}`;
          const tok = `bbbbbbbb-bbbb-4bbb-8bbb-${String(idx + 1).padStart(12, "0")}`;
          const res = await fetch("/api/orders", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              clientRequestId: reqId,
              receiptToken: tok,
              expectedTotalPiasters,
              items: [{ productId, qty: 1 }],
              fulfillment: "pickup",
              paymentMethod: "cod",
              customer: { name: "Live Customer", phone: `010000000${String(idx + 10)}` },
            }),
          });
          return { status: res.status, body: await res.json() };
        },
        { productId: p.id, expectedTotalPiasters: p.pricePiasters, idx: i },
      );
      assert.equal(apiRes.status, 201, `Expected HTTP 201 for live fixture ${p.id}, got ${apiRes.status}: ${JSON.stringify(apiRes.body)}`);
      assert.equal(apiRes.body.isTest, undefined, `Expected no isTest on real order for ${p.id}`);
      const orderSnap = await db.collection("orders").doc(apiRes.body.orderId).get();
      const orderLine = (orderSnap.data()?.items ?? [])[0];
      assert.equal(orderLine?.nameAr, `منتج حقيقي ${i + 1}`, `Expected clean order line nameAr for ${p.id}`);
      assert.equal(orderLine?.nameEn, `Real Item ${i + 1}`, `Expected clean order line nameEn for ${p.id}`);
    }

    // Complete browser checkout flow on seed-test-1 (previously tagged demo) cleanly (#780/#782)
    await page.evaluate(() => localStorage.setItem("chocolana-cart", JSON.stringify({ "seed-test-1": 1 })));
    await page.goto(`${base}/checkout`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /تأكيد الطلب|Confirm order/ }).waitFor();
    await page.getByLabel(/الاسم|Full name/).fill("عميل شيكولانا");
    await page.getByLabel(/رقم الموبايل|Mobile number/).fill("01012345678");
    await page.getByRole("button", { name: /تأكيد الطلب|Confirm order/ }).click();
    await page.getByText(/طلبك وصلنا!|Order received!/).waitFor();
    assert.equal(await page.getByText("طلب تجريبي").count(), 0);
    await ctx.close();
  }
  assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join("; ")}`);

  console.log("HOMEPAGE MATRIX PASS: all 6 viewports x AR/EN, card geometry, zero demo markers, independent actions, stretched-link OK");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  await db.terminate();
}
