// Seeds TEST data into the local Firestore emulator only.
// Usage: npm run emulators   (terminal 1)
//        FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_PROJECT_ID=demo-chocolana npm run seed:emulator
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error("Refusing to seed: FIRESTORE_EMULATOR_HOST is not set (emulator only).");
  process.exit(1);
}
initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID || "demo-chocolana" });
const db = getFirestore();
const now = Timestamp.now();

await db.collection("settings").doc("store").set({
  orderingOpen: true, deliveryFeePiasters: 0, deliveryCityAr: "ملوي", deliveryCityEn: "Mallawi", pickupEnabled: true, currency: "EGP",
  note: "TEST seed — set the real delivery fee before launch",
});
const cat = await db.collection("categories").add({
  slug: "test-chocolate", nameAr: "شوكولاتة (اختبار)", nameEn: "Chocolate (test)",
  sortOrder: 1, imageUrl: null, active: true, createdAt: now, updatedAt: now,
});
await db.collection("products").add({
  sku: "TEST-001", slug: "test-product", nameAr: "منتج اختبار", nameEn: "Test product",
  descriptionAr: "", descriptionEn: "", categoryId: cat.id,
  pricePiasters: 10000, compareAtPiasters: null, stock: 5,
  imageUrl: null, imageUrls: [], tags: ["test"], active: true, createdAt: now, updatedAt: now,
});
if (process.env.SEED_ADMIN_UID) {
  await db.collection("admins").doc(process.env.SEED_ADMIN_UID).set({ active: true, note: "test admin" });
}
console.log("Seeded emulator test data.");
