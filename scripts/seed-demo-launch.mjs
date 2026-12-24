/**
 * Idempotent launch demo catalog seeder for Chocolana (#586 / #588).
 *
 * Uses verified local `/img/test-catalog/*` photography bundled in `public/img/test-catalog/`
 * and explicitly marks all seeded items with tag `demo` and enables `settings/store.demoMode = true`.
 * All seeded categories & products can be edited or deleted directly from `/admin`.
 *
 * Safety:
 * - Works immediately against Firestore emulator (`FIRESTORE_EMULATOR_HOST`).
 * - Writing to non-emulator Firestore requires `--confirm-live` and `GOOGLE_APPLICATION_CREDENTIALS`.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

export const DEMO_LAUNCH_CATEGORIES = [
  {
    id: "demo-cat-chocolates",
    slug: "luxury-chocolates-demo",
    nameAr: "شوكولاتة فاخرة (تجريبي)",
    nameEn: "Luxury Chocolates (Demo)",
    sortOrder: 1,
    imageUrl: "/img/test-catalog/deep-melt-lotus.jpg",
    active: true,
  },
  {
    id: "demo-cat-wafers",
    slug: "wafers-biscuits-demo",
    nameAr: "ويفر وبسكويت (تجريبي)",
    nameEn: "Wafers & Biscuits (Demo)",
    sortOrder: 2,
    imageUrl: "/img/test-catalog/loacker-break3-hazelnut.jpg",
    active: true,
  },
  {
    id: "demo-cat-coffee-gifts",
    slug: "coffee-gifts-demo",
    nameAr: "قهوة وهدايا (تجريبي)",
    nameEn: "Coffee & Gifts (Demo)",
    sortOrder: 3,
    imageUrl: "/img/test-catalog/ramadan-lantern.jpg",
    active: true,
  },
];

export const DEMO_LAUNCH_PRODUCTS = [
  {
    id: "demo-prod-mulki-kunafa",
    sku: "DEMO-001",
    slug: "mulki-kunafa-chocolate-demo",
    nameAr: "شوكولاتة مولكي بالكنافة والفستق (تجريبي)",
    nameEn: "Mulki Kunafa Chocolate Bar (Demo)",
    descriptionAr: "منتج عرض تجريبي بانتظار اعتماد التشكيلة والأسعار النهائية من إدارة المتجر.",
    descriptionEn: "Sample demo catalog item awaiting final store pricing and product details.",
    categoryId: "demo-cat-chocolates",
    pricePiasters: 18500,
    compareAtPiasters: 21000,
    stock: 15,
    imageUrl: "/img/test-catalog/mulki-kunafa.jpg",
    imageUrls: ["/img/test-catalog/mulki-kunafa.jpg"],
    tags: ["demo"],
    active: true,
  },
  {
    id: "demo-prod-strawberry-kunafa",
    sku: "DEMO-002",
    slug: "mulki-strawberry-kunafa-demo",
    nameAr: "شوكولاتة مولكي كنافة بالفراولة (تجريبي)",
    nameEn: "Mulki Strawberry Kunafa (Demo)",
    descriptionAr: "منتج عرض تجريبي قابل للتعديل والحذف بالكامل من لوحة التحكم.",
    descriptionEn: "Editable and removable sample catalog product for pre-launch showcase.",
    categoryId: "demo-cat-chocolates",
    pricePiasters: 19500,
    compareAtPiasters: null,
    stock: 12,
    imageUrl: "/img/test-catalog/mulki-strawberry-kunafa.jpg",
    imageUrls: ["/img/test-catalog/mulki-strawberry-kunafa.jpg"],
    tags: ["demo"],
    active: true,
  },
  {
    id: "demo-prod-deep-melt-lotus",
    sku: "DEMO-003",
    slug: "deep-melt-lotus-demo",
    nameAr: "ديب ميلت اللوتس (تجريبي)",
    nameEn: "Deep Melt Lotus (Demo)",
    descriptionAr: "منتج عرض تجريبي بوسم تجريبي على السعر.",
    descriptionEn: "Demo sample catalog item with sample pricing badge.",
    categoryId: "demo-cat-chocolates",
    pricePiasters: 14500,
    compareAtPiasters: null,
    stock: 18,
    imageUrl: "/img/test-catalog/deep-melt-lotus.jpg",
    imageUrls: ["/img/test-catalog/deep-melt-lotus.jpg"],
    tags: ["demo"],
    active: true,
  },
  {
    id: "demo-prod-loacker-hazelnut",
    sku: "DEMO-004",
    slug: "loacker-hazelnut-demo",
    nameAr: "ويفر لواكر بالبندق (تجريبي)",
    nameEn: "Loacker Hazelnut Wafer (Demo)",
    descriptionAr: "ويفر مقرمش محشو بكريمة البندق — منتج للعرض التجريبي.",
    descriptionEn: "Crispy hazelnut cream wafer — demo display catalog entry.",
    categoryId: "demo-cat-wafers",
    pricePiasters: 8500,
    compareAtPiasters: null,
    stock: 25,
    imageUrl: "/img/test-catalog/loacker-break3-hazelnut.jpg",
    imageUrls: ["/img/test-catalog/loacker-break3-hazelnut.jpg"],
    tags: ["demo"],
    active: true,
  },
  {
    id: "demo-prod-nutella-go",
    sku: "DEMO-005",
    slug: "nutella-go-demo",
    nameAr: "نوتيلا آند جو (تجريبي)",
    nameEn: "Nutella & Go! (Demo)",
    descriptionAr: "سناك للعرض التجريبي حتى إضافة بيانات التشكيلة الفعلية.",
    descriptionEn: "Demo snack display item prior to merchant catalog import.",
    categoryId: "demo-cat-wafers",
    pricePiasters: 11500,
    compareAtPiasters: null,
    stock: 20,
    imageUrl: "/img/test-catalog/nutella-go.jpg",
    imageUrls: ["/img/test-catalog/nutella-go.jpg"],
    tags: ["demo"],
    active: true,
  },
  {
    id: "demo-prod-galaxy-caramel",
    sku: "DEMO-006",
    slug: "galaxy-caramel-frappe-demo",
    nameAr: "جالاكسي كراميل فرابيه (تجريبي)",
    nameEn: "Galaxy Caramel Frappe (Demo)",
    descriptionAr: "مشروب بارد بنكهة الكراميل — عنصر عرض تجريبي.",
    descriptionEn: "Caramel frappe cold beverage — demo catalog entry.",
    categoryId: "demo-cat-coffee-gifts",
    pricePiasters: 9500,
    compareAtPiasters: null,
    stock: 20,
    imageUrl: "/img/test-catalog/galaxy-caramel-frappe.jpg",
    imageUrls: ["/img/test-catalog/galaxy-caramel-frappe.jpg"],
    tags: ["demo"],
    active: true,
  },
  {
    id: "demo-prod-nescafe-americano",
    sku: "DEMO-007",
    slug: "nescafe-americano-demo",
    nameAr: "نسكافيه أمريكانو (تجريبي)",
    nameEn: "Nescafe Americano (Demo)",
    descriptionAr: "قهوة أمريكانو — عنصر عرض تجريبي.",
    descriptionEn: "Americano coffee — demo catalog entry.",
    categoryId: "demo-cat-coffee-gifts",
    pricePiasters: 12000,
    compareAtPiasters: null,
    stock: 16,
    imageUrl: "/img/test-catalog/nescafe-americano.jpg",
    imageUrls: ["/img/test-catalog/nescafe-americano.jpg"],
    tags: ["demo"],
    active: true,
  },
  {
    id: "demo-prod-gift-lantern",
    sku: "DEMO-008",
    slug: "gift-lantern-box-demo",
    nameAr: "فانوس هدايا شيكولانا (تجريبي)",
    nameEn: "Chocolana Gift Lantern (Demo)",
    descriptionAr: "علبة هدايا موسمية — للعرض التجريبي حتى اعتماد الأسعار.",
    descriptionEn: "Seasonal gift showcase box — demo pricing and imagery.",
    categoryId: "demo-cat-coffee-gifts",
    pricePiasters: 26000,
    compareAtPiasters: 29500,
    stock: 10,
    imageUrl: "/img/test-catalog/ramadan-lantern.jpg",
    imageUrls: ["/img/test-catalog/ramadan-lantern.jpg"],
    tags: ["demo"],
    active: true,
  },
];

async function runSeed() {
  const flags = new Set(process.argv.slice(2));
  const isEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

  if (!isEmulator && !flags.has("--confirm-live")) {
    throw Error("Refusing to seed non-emulator Firestore without --confirm-live.");
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID ??
    process.env.GCLOUD_PROJECT ??
    (isEmulator ? "demo-chocolana" : undefined);
  if (!projectId) throw Error("Set FIREBASE_PROJECT_ID or GCLOUD_PROJECT.");

  if (isEmulator) {
    initializeApp({ projectId });
  } else {
    if (!process.env.GOOGLE_APPLICATION_CREDENTIALS || !existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS)) {
      throw Error("Set GOOGLE_APPLICATION_CREDENTIALS for live seeding.");
    }
    const rawKey = JSON.parse(await readFile(process.env.GOOGLE_APPLICATION_CREDENTIALS, "utf8"));
    initializeApp({ credential: cert(rawKey), projectId });
  }

  const db = getFirestore();
  const now = Timestamp.now();

  await db.collection("settings").doc("store").set(
    {
      orderingOpen: true,
      pickupEnabled: true,
      demoMode: true,
      deliveryCityAr: "ملوي",
      deliveryCityEn: "Mallawi",
      currency: "EGP",
      updatedAt: now,
    },
    { merge: true },
  );

  for (const cat of DEMO_LAUNCH_CATEGORIES) {
    const { id, ...fields } = cat;
    await db.collection("categories").doc(id).set({ ...fields, createdAt: now, updatedAt: now }, { merge: true });
  }
  for (const prod of DEMO_LAUNCH_PRODUCTS) {
    const { id, ...fields } = prod;
    await db.collection("products").doc(id).set({ ...fields, createdAt: now, updatedAt: now }, { merge: true });
  }

  await db.terminate();
  console.log(
    JSON.stringify({
      seeded: true,
      demoMode: true,
      categories: DEMO_LAUNCH_CATEGORIES.length,
      products: DEMO_LAUNCH_PRODUCTS.length,
    }),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runSeed().catch((err) => {
    console.error("Demo seed failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
